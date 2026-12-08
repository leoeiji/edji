package dev.edji.assistant

import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * One signal on its way through the engine (ADR 0019). [input] is what a
 * routine trigger hands to its steps and may hold notification text, so it
 * lives only while the signal is dispatched. [label] names the subject for
 * people (device, network, place, app, routine) and never holds that text.
 */
data class EngineSignal(
    val kind: String,
    val subject: String,
    val label: String,
    val at: Long,
    val input: Map<String, String> = emptyMap(),
    val dedupeKey: String? = null,
    val cooldown: Boolean = true,
)

/** Something that holds now, kept by the engine (ADR 0019): a link up, a network, a place entered. */
data class StateFact(val key: String, val label: String, val since: Long)

/** A change to the engine state: [label] null removes [key]. */
data class StateChange(val key: String, val label: String?, val since: Long)

/** What the device says right now, read live when a condition needs it. */
data class LiveState(val wifi: String?, val charging: Boolean?)

/** A timer the engine wants armed (ADR 0019). [key] is stable, so a sync replaces it instead of adding another. */
data class PlannedTimer(val key: String, val at: Long, val kind: String, val subject: String, val label: String)

/**
 * An event instance of the phone's calendar, as the calendar source reads it.
 * The rest (ADR 0020) is for the agent's tools: which calendar, whether it
 * repeats, whether the person organizes it and how many guests it has.
 */
data class CalendarEvent(
    val id: Long,
    val title: String,
    val begin: Long,
    val end: Long,
    val allDay: Boolean,
    val location: String?,
    val calendarId: Long = 0,
    val calendarName: String = "",
    val recurring: Boolean = false,
    val organizer: Boolean = true,
    val guests: Int = 0,
    val writable: Boolean = false,
)

/** What the gate decided (ADR 0019). [reason] is short Portuguese, shown in "Ao vivo". */
data class GateDecision(val ok: Boolean, val reason: String)

/**
 * What a gate check needs. [proactive]: the Edji speaks on its own (a routine
 * of the Edji or a wake-up the agent scheduled). [scheduled]: it fires at a
 * time someone chose, so the quiet hours don't hold it back.
 */
data class GateRequest(
    val proactive: Boolean,
    val scheduled: Boolean,
    val agentAllowed: Boolean,
    val proactiveAllowed: Boolean,
    val spokenToday: Int,
    val now: ZonedDateTime,
)

/**
 * Pure rules of the event engine (ADR 0019), no Android: which routine a
 * signal fires, how a signal changes the state, whether a condition holds,
 * what the gate lets through and which timers to arm. Tested on the JVM.
 */
object EngineRules {

    /** Why "Ao vivo" shows a firing as skipped when its signal had already run the routine. */
    const val REPEATED = "Notificação repetida"

    /**
     * The dedupe key of a posted notification: its `notification_id` and when it
     * was posted (`StatusBarNotification.key` and `postTime`). Android may hand
     * the listener the same notification more than once; an update to it gets a
     * new `postTime` and counts as new. Also the `input.notification_id` a tool
     * gets as `dedupKey`.
     */
    fun notificationDedupeKey(key: String, postedAt: Long): String = "$key|$postedAt"

    /**
     * Key of one firing of [routineId] for [signal], or null when the signal can
     * repeat on purpose (no dedupe key: Wi-Fi, places, timers). The engine
     * stores it before running the actions and skips the routine if it is
     * already there (issue #28).
     */
    fun firingKey(routineId: String, signal: EngineSignal): String? =
        signal.dedupeKey?.takeIf { it.isNotEmpty() }?.let { "$routineId|${signal.kind}|$it" }


    /** The Edji speaks on its own at most this many times a day. */
    const val DAILY_LIMIT = 5
    /** Quiet hours for moments that a signal (not a chosen time) starts. */
    val QUIET_FROM: LocalTime = LocalTime.of(22, 0)
    val QUIET_UNTIL: LocalTime = LocalTime.of(8, 0)
    /** A link up or a place entered longer ago than this is likely a missed event: conditions ignore it (as ADR 0018). */
    const val FACT_MAX_AGE_MS = 24L * 60 * 60 * 1000
    /** Calendar events are read this far ahead; a daily refresh reads the next ones. */
    const val CALENDAR_AHEAD_MS = 24L * 60 * 60 * 1000

    /** Signal kinds an `after` step can look back for. They are the ones the signal log keeps. */
    val AFTER_SIGNALS = setOf(
        "bluetooth.connected", "bluetooth.disconnected", "wifi.connected", "wifi.disconnected", "place.enter", "place.exit", "app.opened",
    )

    /** Conditions a `when` step accepts. */
    val CONDITIONS = setOf("weekday", "weekend", "after", "before", "at_place", "bluetooth", "wifi", "charging")

    // Matching

    /** Whether [signal] fires a routine with [trigger] and id [routineId]. */
    fun triggerMatches(trigger: JSONObject, routineId: String, signal: EngineSignal): Boolean =
        when (trigger.optString("kind")) {
            "bluetooth" -> signal.kind == "bluetooth.${trigger.optString("event")}" &&
                trigger.optJSONObject("device")?.optString("address").equals(signal.subject, ignoreCase = true)
            "wifi" -> signal.kind == "wifi.${trigger.optString("event")}" && trigger.optString("ssid") == signal.subject
            "place" -> signal.kind == "place.${trigger.optString("event")}" && trigger.optString("placeId") == signal.subject
            "notification" -> signal.kind == "notification.posted" && trigger.optString("packageName") == signal.subject &&
                senderMatches(trigger, signal.input)
            "time" -> signal.kind == "time.due" && signal.subject == "routine:$routineId"
            "calendar" -> signal.kind == "calendar.upcoming" && signal.subject == "routine:$routineId"
            else -> false
        }

    /**
     * The optional `senders` of a notification trigger (ADR 0021): the
     * notification fires only if its sender is one of them. Also used by
     * examples and dry runs, which hand the same input.
     */
    fun senderMatches(trigger: JSONObject, input: Map<String, String>): Boolean {
        val raw = trigger.optJSONArray("senders") ?: return true
        val names = (0 until raw.length()).map { raw.optString(it) }
        return NotificationText.senderMatches(names, input["notification_sender"].orEmpty())
    }

    // State

    /** How [signal] changes the state. Signals that say nothing about "now" (notifications, timers) change nothing. */
    fun stateChanges(signal: EngineSignal, facts: Map<String, StateFact>): List<StateChange> =
        when (signal.kind) {
            "bluetooth.connected" -> listOf(StateChange("bluetooth:${signal.subject.uppercase()}", signal.label, signal.at))
            "bluetooth.disconnected" -> listOf(StateChange("bluetooth:${signal.subject.uppercase()}", null, signal.at))
            "wifi.connected" -> listOf(StateChange("wifi", signal.subject, signal.at))
            "wifi.disconnected" -> if (facts["wifi"]?.label == signal.subject) listOf(StateChange("wifi", null, signal.at)) else emptyList()
            "place.enter" -> listOf(StateChange("place:${signal.subject}", signal.label, signal.at))
            "place.exit" -> listOf(StateChange("place:${signal.subject}", null, signal.at))
            else -> emptyList()
        }

    /** Applies [changes] to [facts]. */
    fun applyChanges(facts: Map<String, StateFact>, changes: List<StateChange>): Map<String, StateFact> {
        val out = facts.toMutableMap()
        for (c in changes) if (c.label == null) out.remove(c.key) else out[c.key] = StateFact(c.key, c.label, c.since)
        return out
    }

    /**
     * Whether [condition] (one entry of a `when` step) holds at [now]. Links and
     * places come from [facts], ignored past [FACT_MAX_AGE_MS]; Wi-Fi and
     * charging are read live. `not: true` inverts it.
     */
    fun holds(condition: JSONObject, facts: Map<String, StateFact>, live: LiveState, now: ZonedDateTime): Boolean {
        val nowMs = now.toInstant().toEpochMilli()
        fun fresh(key: String) = facts[key]?.takeIf { nowMs - it.since <= FACT_MAX_AGE_MS } != null
        val time = now.toLocalTime()
        val weekend = now.dayOfWeek == DayOfWeek.SATURDAY || now.dayOfWeek == DayOfWeek.SUNDAY
        val raw = when (condition.optString("is")) {
            "weekday" -> !weekend
            "weekend" -> weekend
            "after" -> !time.isBefore(LocalTime.parse(condition.getString("time")))
            "before" -> time.isBefore(LocalTime.parse(condition.getString("time")))
            "at_place" -> fresh("place:${condition.getString("placeId")}")
            "bluetooth" -> fresh("bluetooth:${condition.getString("address").uppercase()}")
            "wifi" -> (live.wifi ?: facts["wifi"]?.label) == condition.getString("ssid")
            "charging" -> live.charging == true
            else -> false
        }
        return if (condition.optBoolean("not", false)) !raw else raw
    }

    // Gate

    /**
     * Whether a firing that sends text to the agent may go. A routine of the
     * person needs the routines opt-in (ADR 0005), as before. The Edji speaking
     * on its own needs "O Edji pode falar sozinho", stays under the daily
     * limit and, unless it fires at a chosen time, keeps quiet at night.
     */
    fun gate(r: GateRequest): GateDecision {
        if (!r.proactive) {
            return if (r.agentAllowed) GateDecision(true, "Passou") else GateDecision(false, "Rotinas com agente desligadas")
        }
        if (!r.proactiveAllowed) return GateDecision(false, "Falar sozinho está desligado")
        if (r.spokenToday >= DAILY_LIMIT) return GateDecision(false, "Limite do dia: ${r.spokenToday} de $DAILY_LIMIT")
        if (!r.scheduled && isQuiet(r.now.toLocalTime())) return GateDecision(false, "Silêncio das 22h às 8h")
        return GateDecision(true, "Passou")
    }

    fun isQuiet(t: LocalTime): Boolean = !t.isBefore(QUIET_FROM) || t.isBefore(QUIET_UNTIL)

    // Timers

    /** The next run of every enabled `time` routine, strictly after [now]. */
    fun routineTimers(routines: List<Routine>, now: ZonedDateTime): List<PlannedTimer> =
        routines.filter { it.enabled && it.trigger.optString("kind") == "time" }.map { r ->
            val cron = r.trigger.optString("cron").takeIf { it.isNotBlank() }
            // A cron that no longer parses must not stop the other timers: it just never fires.
            val next = if (cron != null) runCatching { CronRules.next(cron, now) }.getOrNull()
            else RoutineEngine.nextTime(r.trigger.getString("at"), r.trigger.optJSONArray("days").ints(), now)
            val at = (next ?: now.plusYears(1)).toInstant().toEpochMilli()
            PlannedTimer("routine:${r.id}", at, "routine", "routine:${r.id}", r.name)
        }

    /**
     * One timer per enabled `calendar` routine and upcoming event, `minutesBefore`
     * the start, still in the future. All-day events never fire.
     */
    fun calendarTimers(routines: List<Routine>, events: List<CalendarEvent>, now: Long): List<PlannedTimer> =
        routines.filter { it.enabled && it.trigger.optString("kind") == "calendar" }.flatMap { r ->
            val before = r.trigger.optInt("minutesBefore", 15) * 60_000L
            events.filter { !it.allDay && it.begin - before > now }.map { e ->
                PlannedTimer("calendar:${r.id}:${e.id}:${e.begin}", e.begin - before, "calendar", "routine:${r.id}", r.name)
            }
        }

    /** Whether any routine listens to the calendar, so the source reads it and keeps a daily refresh. */
    fun wantsCalendar(routines: List<Routine>): Boolean = routines.any { it.enabled && it.trigger.optString("kind") == "calendar" }

    /** The next local midnight plus five minutes after [now]: when the calendar is read again. */
    fun nextRefresh(now: ZonedDateTime): Long = now.toLocalDate().plusDays(1).atTime(0, 5).atZone(now.zone).toInstant().toEpochMilli()

    /** What a calendar timer hands to the routine as `input.*`. The title is the person's own calendar text. */
    fun calendarInput(e: CalendarEvent, zone: ZoneId): Map<String, String> {
        val begin = Instant.ofEpochMilli(e.begin).atZone(zone)
        return mapOf(
            "event_title" to e.title,
            "event_start" to "%02d:%02d".format(begin.hour, begin.minute),
            "event_location" to (e.location ?: ""),
        )
    }

    // Traces

    /** A trace keeps this long (ADR 0019). */
    const val TRACE_TTL_MS = 24L * 60 * 60 * 1000

    /**
     * Whether a signal's trace is stored: only when some consumer listened, or
     * the Contexto log kept the signal anyway. With Contexto off, a signal no
     * one listens to (any Bluetooth device, any app's notification) leaves no history.
     */
    fun keepTrace(branches: Int, recorded: Boolean): Boolean = branches > 0 || recorded

    /** One consumer's way through the engine for a signal: the nodes it passed, and how it ended. */
    fun branch(who: String, consumer: String, path: List<String>, outcome: String, reason: String): JSONObject =
        JSONObject().put("who", who).put("consumer", consumer).put("path", JSONArray(path)).put("outcome", outcome).put("reason", reason)

    private fun JSONArray?.ints(): List<Int> = if (this == null) emptyList() else (0 until length()).map { getInt(it) }
}
