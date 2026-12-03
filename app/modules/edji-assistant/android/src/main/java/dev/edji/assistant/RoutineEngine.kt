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
import java.time.ZonedDateTime
import java.util.concurrent.Executors

/** How one firing ended: `done`, `failed`, `blocked` or `skipped` (a step stopped it on purpose). */
data class RunResult(val outcome: String, val detail: String)

/**
 * The routines engine (ADR 0005). [sync] registers with Android what the
 * enabled routines listen to (alarms, proximity alerts, network callbacks);
 * the receivers and the notification listener call the `on*` methods, which
 * match routines, run their steps ([RoutinePipeline]) and then their actions
 * on a background thread. Failed firings go to the failure queue.
 *
 * Bluetooth (ACL broadcasts) and notifications (listener service) are
 * declared in the manifest and filtered here, so they need no registration.
 */
object RoutineEngine {

    private const val PREFS = "edji-routines"
    private const val KEY_AGENT_ALLOWED = "agent_allowed"
    private const val KEY_WIFI_SSID = "wifi_last_ssid"
    private const val KEY_TIME_IDS = "time_routine_ids"
    private const val KEY_PLACES = "proximity_places"
    private const val KEY_PAUSED = "paused"
    /** Ignore a second firing of the same routine this soon (Bluetooth and Wi-Fi flap). */
    private const val COOLDOWN_MS = 30_000L
    private const val MAX_SEEN_KEYS = 200

    private val worker = Executors.newSingleThreadExecutor()
    private val seenKeys = LinkedHashSet<String>()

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

    /** Paused when the user turns the Rotinas plugin off: nothing fires, nothing is registered. */
    fun isPaused(context: Context): Boolean = prefs(context).getBoolean(KEY_PAUSED, false)

    fun setPaused(context: Context, paused: Boolean) {
        prefs(context).edit().putBoolean(KEY_PAUSED, paused).apply()
    }

    /** Routines that may fire now: none while paused. */
    private fun active(context: Context): List<Routine> =
        if (isPaused(context)) emptyList() else RoutineStore.get(context).enabledRoutines()

    // Registration

    /**
     * Brings Android's registrations in line with the enabled routines. Call
     * after any change. [afterBoot]: Android forgot the proximity alerts
     * (boot, app update), so they are all added again.
     */
    fun sync(context: Context, afterBoot: Boolean = false) {
        val app = context.applicationContext
        val routines = active(app)
        // The signal log (ADR 0018) watches Wi-Fi and every saved place even with no routine for them.
        val recording = SignalLog.isRecording(app)
        syncTime(app, routines)
        syncPlaces(app, routines, afterBoot, allPlaces = recording)
        syncWifi(app, recording || routines.any { it.trigger.optString("kind") == "wifi" })
        val due = RoutineStore.get(app).nextDueAt()
        if (due != null) scheduleQueueWakeup(app, due)
    }

    private fun syncTime(context: Context, routines: List<Routine>) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val timed = routines.filter { it.trigger.optString("kind") == "time" }
        val previous = prefs(context).getStringSet(KEY_TIME_IDS, emptySet()).orEmpty()
        for (id in previous - timed.map { it.id }.toSet()) alarms.cancel(timePendingIntent(context, id))
        for (r in timed) {
            val days = r.trigger.optJSONArray("days")?.let { a -> (0 until a.length()).map { a.getInt(it) } }.orEmpty()
            val next = nextTime(r.trigger.getString("at"), days, ZonedDateTime.now()).toInstant().toEpochMilli()
            val pi = timePendingIntent(context, r.id)
            if (DevicePermissions.canScheduleExact(context)) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
            else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
        }
        prefs(context).edit().putStringSet(KEY_TIME_IDS, timed.map { it.id }.toSet()).apply()
    }

    /**
     * Diff-based: an alert added while the phone is already inside the
     * radius reports "entering", so re-adding unchanged places on every sync
     * would fire their routines again. Each place is kept as `id|lat|lng|radius`.
     */
    private fun syncPlaces(context: Context, routines: List<Routine>, afterBoot: Boolean, allPlaces: Boolean) {
        val location = context.getSystemService(LocationManager::class.java)
        val ids = routines.filter { it.trigger.optString("kind") == "place" }.map { it.trigger.getString("placeId") }.toSet()
        val places = RoutineStore.get(context).listPlaces().filter { allPlaces || it.id in ids }
        val wanted = places.associateBy { "${it.id}|${it.latitude}|${it.longitude}|${it.radiusM}" }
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

    // Events

    fun onBluetooth(context: Context, address: String, name: String, connected: Boolean) {
        val event = if (connected) "connected" else "disconnected"
        AssistantLog.log("rotinas: Bluetooth $event: $name")
        SignalLog.record(context, "bluetooth.$event", address.uppercase(), name)
        fire(context, mapOf("device_name" to name, "device_address" to address), null) { t ->
            t.optString("kind") == "bluetooth" && t.optString("event") == event &&
                t.optJSONObject("device")?.optString("address").equals(address, ignoreCase = true)
        }
    }

    /** Compares the current Wi-Fi with the last one seen and fires disconnect and connect transitions. */
    fun onNetworkChanged(context: Context) {
        val prefs = prefs(context)
        val last = prefs.getString(KEY_WIFI_SSID, null)
        val now = currentSsid(context)
        if (last == now) return
        prefs.edit().putString(KEY_WIFI_SSID, now).apply()
        AssistantLog.log("rotinas: Wi-Fi ${last ?: "nenhum"} → ${now ?: "nenhum"}")
        if (last != null) SignalLog.record(context, "wifi.disconnected", last, last)
        if (now != null) SignalLog.record(context, "wifi.connected", now, now)
        if (last != null) fire(context, mapOf("ssid" to last), null) { t -> isWifi(t, "disconnected", last) }
        if (now != null) fire(context, mapOf("ssid" to now), null) { t -> isWifi(t, "connected", now) }
    }

    fun onPlace(context: Context, placeId: String, entering: Boolean) {
        val event = if (entering) "enter" else "exit"
        val name = RoutineStore.get(context).listPlaces().firstOrNull { it.id == placeId }?.name ?: placeId
        AssistantLog.log("rotinas: lugar $event: $name")
        SignalLog.record(context, "place.$event", placeId, name)
        fire(context, mapOf("place_name" to name), null) { t ->
            t.optString("kind") == "place" && t.optString("event") == event && t.optString("placeId") == placeId
        }
    }

    fun onTime(context: Context, routineId: String) {
        val routine = RoutineStore.get(context).getRoutine(routineId)
        if (routine != null && routine.enabled && !isPaused(context)) runRoutine(context, routine, mapOf("time" to routine.trigger.optString("at")), null)
        sync(context) // schedules the next occurrence
    }

    fun onNotification(context: Context, packageName: String, title: String, text: String, postedAt: Long, key: String) {
        val dedupe = "$key|$postedAt"
        synchronized(seenKeys) {
            if (!seenKeys.add(dedupe)) return
            if (seenKeys.size > MAX_SEEN_KEYS) seenKeys.remove(seenKeys.first())
        }
        val label = SignalLog.appLabel(context, packageName)
        // Only which app posted it: notification text never goes to the signal log (ADR 0018).
        SignalLog.record(context, "notification.posted", packageName, label, postedAt)
        val input = mapOf(
            "app_name" to label,
            "notification_title" to title,
            "notification_message" to text,
            "notification_id" to dedupe,
            "posted_at" to java.time.Instant.ofEpochMilli(postedAt).toString(),
        )
        // Filtering by text is a `match` step since schema 2.
        fire(context, input, dedupe, cooldown = false) { t ->
            t.optString("kind") == "notification" && t.optString("packageName") == packageName
        }
    }

    private fun fire(
        context: Context,
        input: Map<String, String>,
        dedupeKey: String?,
        cooldown: Boolean = true,
        matches: (org.json.JSONObject) -> Boolean,
    ) {
        for (r in active(context)) {
            if (!matches(r.trigger)) continue
            // From the stored last run: the receiver's process may have died since.
            if (cooldown && System.currentTimeMillis() - (r.lastRunAt ?: 0L) < COOLDOWN_MS) continue
            runRoutine(context, r, input, dedupeKey)
        }
    }

    /**
     * Runs the steps on the trigger's [input], then every action in order,
     * and logs one run. A skipped firing logs nothing; a failed one also goes
     * to the failure queue. `ask_agent` and `run_tool` log their own result
     * when JS reports back. [dedupeKey] is null when retrying a failure.
     */
    fun runRoutine(context: Context, routine: Routine, input: Map<String, String>, dedupeKey: String?): RunResult {
        val store = RoutineStore.get(context)
        val values = when (val r = RoutinePipeline.run(routine.steps, input)) {
            is PipelineResult.Skipped -> {
                AssistantLog.log("rotinas: ${routine.name} ignorada na etapa ${r.stepId}")
                return RunResult("skipped", "Ignorada na etapa ${r.stepId}")
            }
            is PipelineResult.Failed -> {
                store.recordRun(routine.id, "failed", r.reason)
                reportFailure(context, routine, "step", r.stepId, r.reason, input)
                AssistantLog.log("rotinas: ${routine.name} → failed na etapa ${r.stepId}")
                return RunResult("failed", r.reason)
            }
            is PipelineResult.Completed -> r.values
        }
        val outcomes = (0 until routine.actions.length()).map { i ->
            ActionRunner.run(context, routine, routine.actions.getJSONObject(i), i, values, input, dedupeKey)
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

    /** Wakes the JS runtime when the next queued `ask_agent` firing is due. */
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

    private fun isWifi(t: org.json.JSONObject, event: String, ssid: String) =
        t.optString("kind") == "wifi" && t.optString("event") == event && t.optString("ssid") == ssid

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

    private fun timePendingIntent(context: Context, routineId: String): PendingIntent =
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
