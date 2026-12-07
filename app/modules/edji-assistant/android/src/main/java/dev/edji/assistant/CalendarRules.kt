package dev.edji.assistant

import java.time.LocalDate
import java.time.ZoneOffset

/**
 * Pure rules of the calendar integration (ADR 0020), tested on the JVM: how
 * an event instance is named to JS, when a change needs the person's
 * approval first, and the formats the calendar provider wants.
 */
object CalendarRules {

    /** `123@1765465200000`: an event and the begin of one of its instances (recurring events have many). */
    fun ref(eventId: Long, begin: Long): String = "$eventId@$begin"

    /** The event id and instance begin of a [ref], or null when malformed. */
    fun parseRef(ref: String): Pair<Long, Long>? {
        val parts = ref.trim().split("@")
        if (parts.size != 2) return null
        val id = parts[0].toLongOrNull() ?: return null
        val begin = parts[1].toLongOrNull() ?: return null
        return if (id > 0) id to begin else null
    }

    /**
     * Moving or cancelling an event the person organizes, with guests, makes
     * the account email every guest, which no undo takes back: those ask
     * first (ADR 0020). Everything else is written right away.
     */
    fun needsApproval(isOrganizer: Boolean, guests: Int): Boolean = isOrganizer && guests > 0

    /**
     * Guests of an event: attendees other than the organizer and the calendar's
     * owner. Emails never leave the native side; only this count does.
     */
    fun guestCount(attendees: List<Pair<String?, Boolean>>, owner: String?): Int =
        attendees.count { (email, organizer) -> !organizer && (email == null || owner == null || !email.equals(owner, ignoreCase = true)) }

    /** Whether the calendar's owner organizes the event; an event with no organizer is the owner's own. */
    fun isOrganizer(organizer: String?, owner: String?): Boolean =
        organizer.isNullOrBlank() || (owner != null && organizer.equals(owner, ignoreCase = true))

    /** `P3600S`: a recurring event's length, as the provider stores it (RFC 5545 duration). */
    fun duration(ms: Long): String = "P${maxOf(ms, 0L) / 1000}S"

    /** Duration of a new repeating event: whole days (`P2D`) for all-day ones, which the provider requires, else seconds. */
    fun recurringDuration(ms: Long, allDay: Boolean): String =
        if (allDay) "P${maxOf(1L, ms / 86_400_000L)}D" else duration(ms)

    /** Milliseconds of an RFC 5545 duration (`P3600S`, `PT1H30M`, `P1D`, `P1W`), or null. */
    fun parseDuration(text: String?): Long? {
        val m = Regex("^([+-])?P(?:(\\d+)W)?(?:(\\d+)D)?(?:T(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?)?(?:(\\d+)S)?$").find(text?.trim().orEmpty()) ?: return null
        val g = m.groupValues
        if (g.drop(2).all { it.isEmpty() }) return null
        fun n(i: Int) = g[i].toLongOrNull() ?: 0L
        val seconds = n(2) * 604_800 + n(3) * 86_400 + n(4) * 3_600 + n(5) * 60 + n(6) + n(7)
        return (if (g[1] == "-") -seconds else seconds) * 1000
    }

    /** All-day events are stored at UTC midnight: [day] (`YYYY-MM-DD`) and the day after [lastDay]. */
    fun allDayBounds(day: String, lastDay: String = day): Pair<Long, Long>? = try {
        val first = LocalDate.parse(day)
        val last = LocalDate.parse(lastDay)
        if (last.isBefore(first)) null
        else first.atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli() to last.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()
    } catch (e: Exception) {
        null
    }

    /**
     * How a calendar's account reads for the agent, never its address:
     * "Conta Google", "Conta Samsung", "No aparelho" or "Outra conta".
     */
    fun accountLabel(accountType: String?): String = when (accountType) {
        "com.google" -> "Conta Google"
        "com.osp.app.signin" -> "Conta Samsung"
        "LOCAL" -> "No aparelho"
        else -> "Outra conta"
    }

    /**
     * Where a new event goes when the person names no calendar: the account's
     * primary calendar if it takes writes, else the first one that does.
     */
    fun defaultCalendar(calendars: List<DeviceCalendar>): DeviceCalendar? =
        calendars.firstOrNull { it.primary && it.writable } ?: calendars.firstOrNull { it.writable }
}

/** A visible calendar of the phone, as the agent may see it: no account address. */
data class DeviceCalendar(val id: Long, val name: String, val account: String, val writable: Boolean, val primary: Boolean)
