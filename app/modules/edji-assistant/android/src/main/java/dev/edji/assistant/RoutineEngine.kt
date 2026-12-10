package dev.edji.assistant

import android.Manifest
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.wifi.WifiManager
import org.json.JSONArray
import org.json.JSONObject
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/** How one firing ended: `done`, `failed`, `blocked` or `skipped` (a step stopped it on purpose). */
data class RunResult(val outcome: String, val detail: String)

/**
 * One consumer's branch of a signal's trace (ADR 0019), filled while the
 * signal is dispatched. [flush] writes it before work is handed to JS, which
 * extends it when it reports back.
 */
class TraceBranch(private val store: RoutineStore, val traceId: Long, val index: Int, private val all: JSONArray, val branch: JSONObject) {
    fun add(vararg nodes: String) {
        val path = branch.getJSONArray("path")
        for (n in nodes) path.put(n)
    }

    fun end(outcome: String, reason: String) {
        branch.put("outcome", outcome).put("reason", reason)
    }

    fun flush() = store.setBranches(traceId, all)
}

/**
 * The event engine (ADR 0019, grown from the routines engine of ADR 0005).
 * Sources (receivers, the notification listener, the network and proximity
 * callbacks, the calendar) turn what Android reports into an [EngineSignal];
 * the timers table turns a due time into one too. [dispatch] logs it
 * (Contexto), updates the state, and hands it to the consumers that listen:
 * routines (the person's and the Edji's moments) and the agent's wake-ups.
 * Everything here runs on the engine thread, without JS and without network;
 * only work that needs JS goes to the queue, after the gate.
 */
object RoutineEngine {

    private const val PREFS = "edji-routines"
    private const val KEY_AGENT_ALLOWED = "agent_allowed"
    private const val KEY_PROACTIVE_ALLOWED = "proactive_allowed"
    private const val KEY_SPOKEN_DAY = "spoken_day"
    private const val KEY_SPOKEN_COUNT = "spoken_count"
    private const val KEY_WIFI_SSID = "wifi_last_ssid"
    /** Alarms of the per-routine time triggers before ADR 0019; cancelled once by [sync]. */
    private const val KEY_TIME_IDS = "time_routine_ids"
    private const val KEY_PLACES = "proximity_places"
    private const val KEY_PAUSED = "paused"
    /** Ignore a second firing of the same routine this soon (Bluetooth and Wi-Fi flap). */
    private const val COOLDOWN_MS = 30_000L
    private const val MAX_SEEN_KEYS = 200
    /** A timer this close counts as due now. */
    private const val TIMER_SLACK_MS = 1_000L
    /** Routine id of the agent's wake-ups in the queue and the run log. */
    const val WAKE_ROUTINE_ID = "edji:wake"
    const val MAX_WAKES = 20

    private val TIMER_KINDS = setOf("time.due", "calendar.upcoming", "agent.wake")
    private val LOGGED_KINDS = SignalState.KINDS.toSet()

    private val worker = Executors.newSingleThreadExecutor()
    private val seenKeys = LinkedHashSet<String>()
    private val traceListeners = CopyOnWriteArraySet<(StoredTrace) -> Unit>()

    /** Runs [block] on the engine thread; never on the main thread (no I/O there). */
    fun post(block: () -> Unit) {
        worker.execute {
            try {
                block()
            } catch (e: Exception) {
                AssistantLog.log("rotinas: erro: ${e.javaClass.simpleName} ${e.message}")
            }
        }
    }

    fun prefs(context: Context): SharedPreferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isAgentAllowed(context: Context): Boolean = prefs(context).getBoolean(KEY_AGENT_ALLOWED, false)

    fun setAgentAllowed(context: Context, allowed: Boolean) {
        prefs(context).edit().putBoolean(KEY_AGENT_ALLOWED, allowed).apply()
    }

    /** "O Edji pode falar sozinho" (ADR 0019): the Edji's moments and wake-ups may reach the agent. Off by default. */
    fun isProactiveAllowed(context: Context): Boolean = prefs(context).getBoolean(KEY_PROACTIVE_ALLOWED, false)

    fun setProactiveAllowed(context: Context, allowed: Boolean) {
        prefs(context).edit().putBoolean(KEY_PROACTIVE_ALLOWED, allowed).apply()
    }

    /** How many times the Edji spoke on its own today (local day). */
    fun spokenToday(context: Context): Int {
        val p = prefs(context)
        return if (p.getString(KEY_SPOKEN_DAY, null) == today()) p.getInt(KEY_SPOKEN_COUNT, 0) else 0
    }

    private fun countSpoken(context: Context) {
        prefs(context).edit().putString(KEY_SPOKEN_DAY, today()).putInt(KEY_SPOKEN_COUNT, spokenToday(context) + 1).apply()
    }

    private fun today(): String = ZonedDateTime.now().toLocalDate().toString()

    /** Paused when the user turns the Rotinas plugin off: nothing fires, nothing is registered. */
    fun isPaused(context: Context): Boolean = prefs(context).getBoolean(KEY_PAUSED, false)

    fun setPaused(context: Context, paused: Boolean) {
        prefs(context).edit().putBoolean(KEY_PAUSED, paused).apply()
    }

    /** Routines that may fire now: none while paused. */
    private fun active(context: Context): List<Routine> =
        if (isPaused(context)) emptyList() else RoutineStore.get(context).enabledRoutines()

    fun addTraceListener(l: (StoredTrace) -> Unit) = traceListeners.add(l)

    fun removeTraceListener(l: (StoredTrace) -> Unit) = traceListeners.remove(l)

    fun emitTrace(trace: StoredTrace) {
        for (l in traceListeners) {
            try {
                l(trace)
            } catch (_: Exception) {
                // A screen that went away.
            }
        }
    }

    // Subscriptions: arm the sources someone listens to

    /**
     * Brings Android's registrations in line with what the consumers listen
     * to: the routines' triggers, and every place and the Wi-Fi while the
     * signal log records. Plans the timers and arms one alarm for the next.
     * Call after any change. [afterBoot]: Android forgot the proximity alerts.
     */
    fun sync(context: Context, afterBoot: Boolean = false) {
        val app = context.applicationContext
        val routines = active(app)
        val recording = SignalLog.isRecording(app)
        cancelLegacyTimeAlarms(app)
        syncPlaces(app, routines, afterBoot, allPlaces = recording)
        syncWifi(app, recording || routines.any { it.trigger.optString("kind") == "wifi" })
        planTimers(app, routines)
        val due = RoutineStore.get(app).nextDueAt()
        if (due != null) scheduleQueueWakeup(app, due)
        // Last: scheduling the watcher stops it if it is the job running this sync (ADR 0020).
        CalendarWatchJob.watch(app, EngineRules.wantsCalendar(routines))
    }

    /** Before ADR 0019 each time routine had its own alarm; they would fire twice next to the timers. */
    private fun cancelLegacyTimeAlarms(context: Context) {
        val previous = prefs(context).getStringSet(KEY_TIME_IDS, null) ?: return
        val alarms = context.getSystemService(AlarmManager::class.java)
        for (id in previous) alarms.cancel(legacyTimePendingIntent(context, id))
        prefs(context).edit().remove(KEY_TIME_IDS).apply()
    }

    /** Time routines, calendar events and the calendar refresh become timers; wake-ups stay as they are. */
    private fun planTimers(context: Context, routines: List<Routine>) {
        val store = RoutineStore.get(context)
        val now = ZonedDateTime.now()
        store.replaceTimers(setOf("routine"), EngineRules.routineTimers(routines, now))
        if (EngineRules.wantsCalendar(routines)) {
            val nowMs = now.toInstant().toEpochMilli()
            val events = CalendarSource.read(context, nowMs, nowMs + EngineRules.CALENDAR_AHEAD_MS)
            val refresh = PlannedTimer("refresh:calendar", EngineRules.nextRefresh(now), "refresh", "refresh:calendar", "Ler a agenda")
            val planned = EngineRules.calendarTimers(routines, events, nowMs)
            store.replaceTimers(setOf("calendar", "refresh"), planned + refresh)
            for (t in planned) store.setTimerPayload(t.key, calendarPayload(events, t, now.zone))
        } else {
            store.replaceTimers(setOf("calendar", "refresh"), emptyList())
        }
        armTimers(context)
    }

    private fun calendarPayload(events: List<CalendarEvent>, t: PlannedTimer, zone: ZoneId): JSONObject {
        val eventId = t.key.split(":").getOrNull(2)?.toLongOrNull()
        val e = events.firstOrNull { it.id == eventId } ?: return JSONObject()
        return JSONObject(EngineRules.calendarInput(e, zone))
    }

    /** One alarm for the soonest timer (ADR 0019); none when there is no timer. */
    fun armTimers(context: Context) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val pi = timerPendingIntent(context)
        val next = RoutineStore.get(context).nextTimerAt()
        if (next == null) {
            alarms.cancel(pi)
            return
        }
        if (DevicePermissions.canScheduleExact(context)) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
    }

    private fun syncPlaces(context: Context, routines: List<Routine>, afterBoot: Boolean, allPlaces: Boolean) {
        val location = context.getSystemService(LocationManager::class.java)
        val ids = routines.flatMap(::placeIdsOf).toSet()
        val places = RoutineStore.get(context).listPlaces().filter { allPlaces || it.id in ids }
        val wanted = places.associateBy { "${it.id}|${it.latitude}|${it.longitude}|${it.radiusM}" }
        // Diff-based: an alert added while the phone is already inside reports "entering".
        val previous = if (afterBoot) emptySet() else prefs(context).getStringSet(KEY_PLACES, emptySet()).orEmpty()
        for (key in previous - wanted.keys) location.removeProximityAlert(placePendingIntent(context, key.substringBefore('|')))
        if (wanted.isNotEmpty() && !DevicePermissions.has(context, Manifest.permission.ACCESS_FINE_LOCATION)) {
            AssistantLog.log("rotinas: sem localização, lugares não são vigiados")
            prefs(context).edit().putStringSet(KEY_PLACES, emptySet()).apply()
            return
        }
        val registered = previous.intersect(wanted.keys).toMutableSet()
        for ((key, p) in wanted) {
            if (key in registered) continue
            try {
                location.addProximityAlert(p.latitude, p.longitude, p.radiusM.toFloat(), -1, placePendingIntent(context, p.id))
                registered.add(key)
            } catch (e: SecurityException) {
                AssistantLog.log("rotinas: proximidade negada para ${p.name}")
            }
        }
        prefs(context).edit().putStringSet(KEY_PLACES, registered).apply()
    }

    /** Places a routine needs watched: its trigger, and `at_place` conditions and `after` steps (ADR 0019). */
    private fun placeIdsOf(r: Routine): List<String> {
        val ids = mutableListOf<String>()
        if (r.trigger.optString("kind") == "place") ids.add(r.trigger.getString("placeId"))
        for (i in 0 until r.steps.length()) {
            val s = r.steps.getJSONObject(i)
            if (s.optString("kind") == "after" && s.optString("signal").startsWith("place.")) ids.add(s.getString("subject"))
            val all = s.optJSONArray("all") ?: continue
            for (c in 0 until all.length()) all.getJSONObject(c).takeIf { it.optString("is") == "at_place" }?.let { ids.add(it.getString("placeId")) }
        }
        return ids
    }

    private fun syncWifi(context: Context, wanted: Boolean) {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val wifi = networkPendingIntent(context, 1)
        val other = networkPendingIntent(context, 2)
        for (pi in listOf(wifi, other)) {
            try {
                cm.unregisterNetworkCallback(pi)
            } catch (_: Exception) {
                // Not registered yet.
            }
        }
        if (!wanted) return
        // The current network first: the callbacks deliver right away and must not see a change.
        prefs(context).edit().putString(KEY_WIFI_SSID, currentSsid(context)).commit()
        // Available Wi-Fi tells us we connected; available cellular usually means Wi-Fi was lost.
        cm.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), wifi)
        cm.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR).build(), other)
    }

    // Sources

    fun onBluetooth(context: Context, address: String, name: String, connected: Boolean) {
        val event = if (connected) "connected" else "disconnected"
        AssistantLog.log("rotinas: Bluetooth $event: $name")
        dispatch(context, EngineSignal("bluetooth.$event", address.uppercase(), name, System.currentTimeMillis(), mapOf("device_name" to name, "device_address" to address)))
    }

    /** Compares the current Wi-Fi with the last one seen and dispatches disconnect and connect transitions. */
    fun onNetworkChanged(context: Context) {
        val prefs = prefs(context)
        val last = prefs.getString(KEY_WIFI_SSID, null)
        val now = currentSsid(context)
        if (last == now) return
        prefs.edit().putString(KEY_WIFI_SSID, now).apply()
        AssistantLog.log("rotinas: Wi-Fi ${last ?: "nenhum"} → ${now ?: "nenhum"}")
        val at = System.currentTimeMillis()
        if (last != null) dispatch(context, EngineSignal("wifi.disconnected", last, last, at, mapOf("ssid" to last)))
        if (now != null) dispatch(context, EngineSignal("wifi.connected", now, now, at, mapOf("ssid" to now)))
    }

    fun onPlace(context: Context, placeId: String, entering: Boolean) {
        val event = if (entering) "enter" else "exit"
        val name = RoutineStore.get(context).listPlaces().firstOrNull { it.id == placeId }?.name ?: placeId
        AssistantLog.log("rotinas: lugar $event: $name")
        dispatch(context, EngineSignal("place.$event", placeId, name, System.currentTimeMillis(), mapOf("place_name" to name)))
    }

    fun onNotification(context: Context, packageName: String, content: EdjiNotificationListener.NotificationContent, postedAt: Long, key: String) {
        val dedupe = EngineRules.notificationDedupeKey(key, postedAt)
        synchronized(seenKeys) {
            if (!seenKeys.add(dedupe)) return
            if (seenKeys.size > MAX_SEEN_KEYS) seenKeys.remove(seenKeys.first())
        }
        val label = SignalLog.appLabel(context, packageName)
        val input = mapOf(
            "app_name" to label,
            "notification_title" to content.title,
            "notification_message" to content.text,
            "notification_sender" to content.sender,
            "notification_conversation" to content.conversation,
            "notification_id" to dedupe,
            "posted_at" to java.time.Instant.ofEpochMilli(postedAt).toString(),
        )
        // The label is only the app: notification text and sender never reach the log or the traces (ADR 0018, 0019).
        dispatch(context, EngineSignal("notification.posted", packageName, label, postedAt, input, dedupeKey = dedupe, cooldown = false))
    }

    /** The timer alarm went off: dispatches every due timer, then plans and arms the next. */
    fun onTimers(context: Context) {
        val store = RoutineStore.get(context)
        val now = System.currentTimeMillis()
        try {
            for (t in store.dueTimers(now + TIMER_SLACK_MS)) {
                store.deleteTimer(t.id)
                val zoned = ZonedDateTime.now()
                // One timer failing must not stop the others.
                try {
                    when (t.kind) {
                        "routine" -> dispatch(context, EngineSignal("time.due", t.subject, t.label, now, mapOf("time" to "%02d:%02d".format(zoned.hour, zoned.minute))))
                        "calendar" -> dispatch(context, EngineSignal("calendar.upcoming", t.subject, t.label, now, RoutineJson.stringMap(t.payload)))
                        "wake" -> dispatch(context, EngineSignal("agent.wake", t.key, "Lembrete", now, RoutineJson.stringMap(t.payload)))
                        // "refresh": only the sync below.
                    }
                } catch (e: Exception) {
                    AssistantLog.log("motor: despertador ${t.kind} falhou: ${e.javaClass.simpleName} ${e.message}")
                }
            }
        } finally {
            // There is a single alarm: always arm the next one, or every timer would stop until the app opens.
            try {
                sync(context)
            } catch (e: Exception) {
                AssistantLog.log("motor: sync falhou: ${e.javaClass.simpleName}")
                armTimers(context)
            }
        }
    }

    /** Before ADR 0019: a per-routine alarm that may still be armed after an update. The timers replace it. */
    fun onLegacyTime(context: Context) = sync(context)

    /**
     * Stores a wake-up the agent asked for: at [at], [prompt] goes to the
     * agent and the answer to [conversationId]. Null with a short reason when it
     * can't be stored.
     */
    fun scheduleWake(context: Context, at: Long, prompt: String, conversationId: Long?): String? {
        val store = RoutineStore.get(context)
        if (at <= System.currentTimeMillis()) return "Esse horário já passou."
        if (store.countWakes() >= MAX_WAKES) return "Já há $MAX_WAKES lembretes marcados."
        val payload = JSONObject().put("prompt", prompt)
        if (conversationId != null) payload.put("conversation_id", conversationId.toString())
        store.addWake(at, prompt.take(60), payload)
        armTimers(context)
        return null
    }

    // Dispatcher

    /**
     * Hands [signal] to everyone who listens (ADR 0019): the signal log, the
     * state, the routines and the wake-ups. Keeps one trace of what happened,
     * without any notification text.
     */
    fun dispatch(context: Context, signal: EngineSignal) {
        val store = RoutineStore.get(context)
        val logged = signal.kind in LOGGED_KINDS
        if (logged) SignalLog.record(context, signal.kind, signal.subject, signal.label, signal.at)
        val changes = EngineRules.stateChanges(signal, store.facts())
        if (changes.isNotEmpty()) store.applyState(changes)
        val recorded = logged && SignalLog.isRecording(context)
        // The trace is stored only once someone listened, or the log kept the signal anyway (ADR 0019):
        // with Contexto off, a signal nobody listens to leaves no history.
        var traceId: Long? = null
        fun trace(): Long = traceId ?: store.insertTrace(signal.at, signal.kind, signal.label, recorded).also { traceId = it }
        val branches = JSONArray()
        val start = if (signal.kind in TIMER_KINDS) "despertador" else "fontes"
        fun open(who: String, consumer: String): TraceBranch {
            val b = EngineRules.branch(who, consumer, listOf(start, "despachante", consumer), "done", "")
            branches.put(b)
            return TraceBranch(store, trace(), branches.length() - 1, branches, b)
        }
        for (r in active(context)) {
            if (!EngineRules.triggerMatches(r.trigger, r.id, signal)) continue
            // From the stored last run: the receiver's process may have died since.
            if (signal.cooldown && System.currentTimeMillis() - (r.lastRunAt ?: 0L) < COOLDOWN_MS) continue
            val trace = open(r.name, if (r.createdBy == RoutineJson.EDJI) "momentos" else "rotinas")
            // The same notification (notification_id + posted_at) delivered again never runs the actions again (issue #28).
            // Stored, so it holds after the process died; the in-memory set in onNotification is only the fast path.
            val firing = EngineRules.firingKey(r.id, signal)
            if (firing != null && !store.claimFiring(firing)) {
                AssistantLog.log("rotinas: ${r.name} ignorada: sinal repetido")
                trace.end("skipped", EngineRules.REPEATED)
                continue
            }
            runRoutine(context, r, signal.input, signal.dedupeKey, trace)
        }
        if (signal.kind == "agent.wake") wake(context, signal, open("Lembrete", "momentos"))
        if (EngineRules.keepTrace(branches.length(), recorded)) {
            val id = trace()
            store.setBranches(id, branches)
            store.getTrace(id)?.let(::emitTrace)
        }
    }

    /** A wake-up the agent scheduled: through the gate (it fires at a chosen time), then to the agent. */
    private fun wake(context: Context, signal: EngineSignal, trace: TraceBranch) {
        val prompt = signal.input["prompt"].orEmpty()
        if (prompt.isBlank()) return trace.end("failed", "Lembrete sem pedido")
        trace.add("porteiro")
        val decision = gate(context, proactive = true, scheduled = true)
        if (!decision.ok) return trace.end("denied", decision.reason)
        countSpoken(context)
        trace.add("tarefa")
        trace.end("queued", "Na fila do agente")
        trace.flush()
        val payload = JSONObject().put("proactive", true).put("trace_id", trace.traceId).put("branch", trace.index)
        signal.input["conversation_id"]?.toLongOrNull()?.let { payload.put("conversation_id", it) }
        val queued = RoutineStore.get(context).enqueue(WAKE_ROUTINE_ID, "ask_agent", 0, prompt, "conversation", payload, emptyMap(), signal.subject)
        if (queued && !EdjiCommandTaskService.start(context, "routine")) scheduleQueueWakeup(context)
    }

    /** The gate (ADR 0019) for a firing that sends text to the agent. */
    fun gate(context: Context, proactive: Boolean, scheduled: Boolean): GateDecision =
        EngineRules.gate(
            GateRequest(
                proactive = proactive,
                scheduled = scheduled,
                agentAllowed = isAgentAllowed(context),
                proactiveAllowed = isProactiveAllowed(context),
                spokenToday = spokenToday(context),
                now = ZonedDateTime.now(),
            ),
        )

    /** Lets a proactive firing through the gate: counts it for the daily limit. */
    fun admitSpoken(context: Context) = countSpoken(context)

    /**
     * Runs the steps on the trigger's [input], then every action in order,
     * and logs one run. A skipped firing logs nothing; a failed one also goes
     * to the failure queue. `ask_agent` and `run_tool` log their own result
     * when JS reports back. [dedupeKey] is null when retrying a failure.
     */
    fun runRoutine(context: Context, routine: Routine, input: Map<String, String>, dedupeKey: String?, trace: TraceBranch? = null): RunResult {
        val store = RoutineStore.get(context)
        if (routine.graph != null) {
            // A graph routine (ADR 0044): the JS interpreter runs it, calling the native steps and actions back.
            val queued = ActionRunner.queueGraph(context, routine, input, dedupeKey, trace)
            AssistantLog.log("rotinas: ${routine.name} → grafo na fila")
            return RunResult(queued.outcome, queued.detail)
        }
        val values = when (val r = RoutinePipeline.run(routine.steps, input, EngineEnv(context))) {
            is PipelineResult.Skipped -> {
                AssistantLog.log("rotinas: ${routine.name} ignorada na etapa ${r.stepId}")
                trace?.end("skipped", r.reason.ifEmpty { "Ignorada na etapa ${r.stepId}" })
                return RunResult("skipped", "Ignorada na etapa ${r.stepId}")
            }
            is PipelineResult.Failed -> {
                store.recordRun(routine.id, "failed", r.reason)
                reportFailure(context, routine, "step", r.stepId, r.reason, input)
                AssistantLog.log("rotinas: ${routine.name} → failed na etapa ${r.stepId}")
                trace?.end("failed", r.reason)
                return RunResult("failed", r.reason)
            }
            is PipelineResult.Completed -> r.values
        }
        val outcomes = (0 until routine.actions.length()).map { i ->
            ActionRunner.run(context, routine, routine.actions.getJSONObject(i), i, values, input, dedupeKey, trace)
        }
        val outcome = when {
            outcomes.any { it.outcome == "blocked" } -> "blocked"
            outcomes.any { it.outcome == "failed" } -> "failed"
            else -> "done"
        }
        val detail = outcomes.joinToString(" · ") { it.detail }
        store.recordRun(routine.id, outcome, detail)
        val failed = outcomes.indexOfFirst { it.outcome == "failed" }
        if (failed >= 0) reportFailure(context, routine, "action", "ação ${failed + 1}", outcomes[failed].detail, input)
        if (trace != null && trace.branch.optString("outcome") == "done") trace.end(if (outcome == "done") "done" else outcome, detail)
        AssistantLog.log("rotinas: ${routine.name} → $outcome")
        return RunResult(outcome, detail)
    }

    /** Keeps the failed firing with its input and tells the user, once per routine (the notification is replaced). */
    fun reportFailure(context: Context, routine: Routine, stage: String, where: String, reason: String, input: Map<String, String>) {
        val store = RoutineStore.get(context)
        store.recordFailure(routine.id, stage, where, reason, input)
        ActionRunner.notifyFailure(context, routine, reason, store.countFailures(routine.id))
    }

    /**
     * Runs a failure's stored input again with the routine as it is now, then
     * drops the failure (a new failure is kept if it fails again). Dropped only
     * after the run returns, so a crash never loses the input. The queue's
     * dedupe key is left out on purpose; the tool avoids duplicates (e.g.
     * `input.notification_id`). Null when the failure or its routine is gone.
     */
    fun retryFailure(context: Context, failureId: Long): RunResult? {
        val store = RoutineStore.get(context)
        val failure = store.getFailure(failureId) ?: return null
        val routine = store.getRoutine(failure.routineId) ?: return null
        val result = runRoutine(context, routine, failure.input, null)
        store.deleteFailure(failureId)
        return result
    }

    /** Wakes the JS runtime when the next queued firing is due. */
    fun scheduleQueueWakeup(context: Context, at: Long = System.currentTimeMillis() + 60_000L) {
        val pi = PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, RoutineInternalReceiver::class.java).setAction(RoutineInternalReceiver.ACTION_QUEUE),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }

    // Helpers

    /** The connected Wi-Fi name, or null. Needs location permission; Android hides it otherwise. */
    @Suppress("DEPRECATION")
    fun currentSsid(context: Context): String? {
        val info = context.getSystemService(WifiManager::class.java)?.connectionInfo ?: return null
        val ssid = info.ssid?.removeSurrounding("\"") ?: return null
        return ssid.takeUnless { it.isBlank() || it == WifiManager.UNKNOWN_SSID.removeSurrounding("\"") || it == "<unknown ssid>" }
    }

    /** Next local time at [at] (`HH:mm`) on one of [days] (ISO; empty = every day), strictly after [now]. */
    fun nextTime(at: String, days: List<Int>, now: ZonedDateTime): ZonedDateTime {
        val (h, m) = at.split(":").map { it.toInt() }
        for (offset in 0..7) {
            val candidate = now.toLocalDate().plusDays(offset.toLong()).atTime(h, m).atZone(now.zone)
            if (candidate.isAfter(now) && (days.isEmpty() || candidate.dayOfWeek.value in days)) return candidate
        }
        return now.plusDays(1)
    }

    private fun timerPendingIntent(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            3,
            Intent(context, RoutineInternalReceiver::class.java).setAction(RoutineInternalReceiver.ACTION_TIMER),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    private fun legacyTimePendingIntent(context: Context, routineId: String): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, RoutineInternalReceiver::class.java)
                .setAction(RoutineInternalReceiver.ACTION_TIME)
                .setData(Uri.parse("edji://routine-time/$routineId")),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    // Mutable: the system adds the proximity and network extras.
    private fun placePendingIntent(context: Context, placeId: String): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, RoutineInternalReceiver::class.java)
                .setAction(RoutineInternalReceiver.ACTION_PLACE)
                .setData(Uri.parse("edji://place/$placeId")),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    private fun networkPendingIntent(context: Context, code: Int): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            code,
            Intent(context, RoutineInternalReceiver::class.java).setAction(RoutineInternalReceiver.ACTION_NETWORK),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
}

/** What `when` and `after` steps read on the device (ADR 0019): the engine state, live reads and the signal log. */
class EngineEnv(private val context: Context) : PipelineEnv {
    override val dry = false
    private val facts by lazy { RoutineStore.get(context).facts() }
    private val live by lazy { LiveState(RoutineEngine.currentSsid(context), SignalLog.charging(context)) }

    override fun holds(condition: JSONObject): Boolean = EngineRules.holds(condition, facts, live, ZonedDateTime.now())

    override fun happened(kind: String, subject: String, withinMs: Long): Boolean? {
        if (!SignalLog.isRecording(context)) return null
        val since = System.currentTimeMillis() - withinMs
        return SignalLog.recent(context, since, 200, listOf(kind)).any { (it["subject"] as? String).equals(subject, ignoreCase = true) }
    }
}
