package dev.edji.assistant

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.BatteryManager
import android.os.Build
import android.os.Process

/**
 * Records what the phone notices while the Contexto plugin is on (ADR 0018).
 * The routines engine reports each signal here before matching routines; app
 * openings have no broadcast, so they are imported from the usage stats on
 * every signal and every read, when "Acesso ao uso" is granted.
 * Call from a background thread (the engine's, or a bridge async function).
 */
object SignalLog {

    private const val PREFS = "edji-signals"
    private const val KEY_RECORDING = "recording"
    private const val KEY_USAGE_IMPORTED_AT = "usage_imported_at"
    private const val KEY_LAST_APP = "last_app"
    /** Never import more app history than this: the first import, or after a long silence. */
    private const val MAX_IMPORT_MS = 24L * 60 * 60 * 1000
    /** A link still up or a place not left counts as "now" for this long; older ones were likely missed events. */
    private const val ONGOING_MAX_MS = 24L * 60 * 60 * 1000
    private const val SNAPSHOT_ROWS = 500

    /** When each app's last notification was logged; in memory, so a restart may log one more. */
    private val lastNotification = HashMap<String, Long>()

    private fun prefs(context: Context): SharedPreferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isRecording(context: Context): Boolean = prefs(context).getBoolean(KEY_RECORDING, false)

    /** Turning it on starts the app history now, never in the past. Returns whether it changed. */
    fun setRecording(context: Context, recording: Boolean): Boolean {
        if (recording == isRecording(context)) return false
        val edit = prefs(context).edit().putBoolean(KEY_RECORDING, recording)
        if (recording) edit.putLong(KEY_USAGE_IMPORTED_AT, System.currentTimeMillis())
        edit.commit()
        return true
    }

    /** Logs one signal, after the app openings that came before it. Nothing while recording is off. */
    fun record(context: Context, kind: String, subject: String, label: String, at: Long = System.currentTimeMillis()) {
        if (!isRecording(context)) return
        if (kind == "notification.posted") {
            synchronized(lastNotification) {
                if (!SignalState.isNewNotification(lastNotification[subject], at)) return
                lastNotification[subject] = at
            }
        }
        importAppUsage(context)
        try {
            SignalStore.get(context).insert(kind, subject, label, at)
        } catch (e: Exception) {
            AssistantLog.log("sinais: erro ao gravar $kind: ${e.javaClass.simpleName}")
        }
    }

    /** Signals since [since], newest first, as the bridge returns them. */
    fun recent(context: Context, since: Long, limit: Int, kinds: List<String>): List<Map<String, Any>> {
        importAppUsage(context)
        return SignalStore.get(context).recent(since, limit, kinds).map(::toMap)
    }

    /**
     * Now, for the Contexto line: the Wi-Fi read live, the links and place
     * rebuilt from the log, the battery read live and the last app opened.
     */
    fun currentContext(context: Context): Map<String, Any?> {
        importAppUsage(context)
        val now = System.currentTimeMillis()
        val state = if (isRecording(context)) {
            val store = SignalStore.get(context)
            val links = store.recent(now - ONGOING_MAX_MS, SNAPSHOT_ROWS, SignalState.SNAPSHOT_KINDS)
            val app = store.recent(now - ONGOING_MAX_MS, 1, listOf("app.opened"))
            SignalState.snapshot(links + app, now, ONGOING_MAX_MS)
        } else {
            SignalSnapshot(emptyList(), null, null)
        }
        return mapOf(
            "wifi" to RoutineEngine.currentSsid(context),
            "bluetooth" to state.bluetooth.map(::ongoingMap),
            "place" to state.place?.let(::ongoingMap),
            "lastApp" to state.lastApp?.let(::ongoingMap),
            "battery" to battery(context),
        )
    }

    fun clear(context: Context): Int {
        prefs(context).edit().remove(KEY_LAST_APP).apply()
        return SignalStore.get(context).clear()
    }

    fun hasUsageAccess(context: Context): Boolean {
        val ops = context.getSystemService(AppOpsManager::class.java) ?: return false
        val mode = if (Build.VERSION.SDK_INT >= 29) {
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    /** Short app name for [packageName], or the package itself. */
    fun appLabel(context: Context, packageName: String): String =
        try {
            val pm = context.packageManager
            pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString()
        } catch (e: Exception) {
            packageName
        }

    @Synchronized
    private fun importAppUsage(context: Context) {
        if (!isRecording(context) || !hasUsageAccess(context)) return
        val prefs = prefs(context)
        val now = System.currentTimeMillis()
        val from = maxOf(prefs.getLong(KEY_USAGE_IMPORTED_AT, now), now - MAX_IMPORT_MS)
        if (from >= now) return
        val usage = context.getSystemService(UsageStatsManager::class.java) ?: return
        val raw = mutableListOf<AppEvent>()
        try {
            val events = usage.queryEvents(from, now)
            val e = UsageEvents.Event()
            while (events.hasNextEvent()) {
                events.getNextEvent(e)
                @Suppress("DEPRECATION")
                if (e.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND) raw.add(AppEvent(e.timeStamp, e.packageName))
            }
        } catch (e: Exception) {
            AssistantLog.log("sinais: uso de apps indisponível: ${e.javaClass.simpleName}")
            return
        }
        val openings = SignalState.appOpenings(raw, prefs.getString(KEY_LAST_APP, null), skipped(context))
        val store = SignalStore.get(context)
        for (o in openings) store.insert("app.opened", o.packageName, appLabel(context, o.packageName), o.at)
        val edit = prefs.edit().putLong(KEY_USAGE_IMPORTED_AT, now)
        openings.lastOrNull()?.let { edit.putString(KEY_LAST_APP, it.packageName) }
        edit.apply()
    }

    /** Edji, the home screen and the system UI are not "apps opened". */
    private fun skipped(context: Context): Set<String> {
        val home = context.packageManager
            .resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)
            ?.activityInfo?.packageName
        return setOfNotNull(context.packageName, home, "com.android.systemui")
    }

    /** Whether the phone is charging now; null when Android doesn't say. */
    fun charging(context: Context): Boolean? = battery(context)?.get("charging") as? Boolean

    private fun battery(context: Context): Map<String, Any>? {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return null
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        if (level < 0 || scale <= 0) return null
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        return mapOf("level" to (level * 100 / scale).toDouble(), "charging" to charging)
    }

    private fun toMap(s: Signal): Map<String, Any> =
        mapOf("id" to s.id.toDouble(), "at" to s.at.toDouble(), "kind" to s.kind, "subject" to s.subject, "label" to s.label)

    private fun ongoingMap(o: Ongoing): Map<String, Any> = mapOf("subject" to o.subject, "label" to o.label, "since" to o.since.toDouble())
}
