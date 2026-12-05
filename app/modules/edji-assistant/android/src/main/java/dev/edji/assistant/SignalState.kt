package dev.edji.assistant

/** One thing the phone noticed (ADR 0018). [subject] identifies it (address, SSID, place id, package); [label] names it for people. */
data class Signal(val id: Long, val at: Long, val kind: String, val subject: String, val label: String)

/** Something that started at [since] and, as far as the log knows, is still going on. */
data class Ongoing(val subject: String, val label: String, val since: Long)

/** What the log says about now: links still up, the place entered and not left, the last app opened. */
data class SignalSnapshot(val bluetooth: List<Ongoing>, val place: Ongoing?, val lastApp: Ongoing?)

/** An app brought to the foreground, as the usage stats report it. */
data class AppEvent(val at: Long, val packageName: String)

/**
 * Pure rules over the signal log (ADR 0018), no Android: tested on the JVM.
 */
object SignalState {

    /** Signal kinds the log accepts, in the order the plugin documents them. */
    val KINDS = listOf(
        "bluetooth.connected",
        "bluetooth.disconnected",
        "wifi.connected",
        "wifi.disconnected",
        "place.enter",
        "place.exit",
        "notification.posted",
        "app.opened",
    )

    /** Kinds the snapshot rebuilds from; the rest can't crowd them out of the rows it reads. */
    val SNAPSHOT_KINDS = listOf("bluetooth.connected", "bluetooth.disconnected", "place.enter", "place.exit")

    /**
     * Rebuilds the current state from [signals] (any order). Per device and
     * per place only the newest event counts: connected or entered means it
     * still holds, unless it began more than [maxAgeMs] before [now]: a missed
     * disconnect or exit must not tell the agent a stale fact every turn.
     * Of several places entered and not left, the newest wins.
     */
    fun snapshot(signals: List<Signal>, now: Long, maxAgeMs: Long): SignalSnapshot {
        val newest = signals.sortedByDescending { it.at }
        fun stillOn(prefix: String, on: String): List<Ongoing> =
            newest.filter { it.kind.startsWith(prefix) }
                .distinctBy { it.subject }
                .filter { it.kind == on && now - it.at <= maxAgeMs }
                .map { Ongoing(it.subject, it.label, it.at) }
        val app = newest.firstOrNull { it.kind == "app.opened" }
        return SignalSnapshot(
            bluetooth = stillOn("bluetooth.", "bluetooth.connected"),
            place = stillOn("place.", "place.enter").firstOrNull(),
            lastApp = app?.let { Ongoing(it.subject, it.label, it.at) },
        )
    }

    /** Notifications from one app this close together are one signal: a chat app must not push the rest out of the log. */
    const val NOTIFICATION_GAP_MS = 10L * 60 * 1000

    /** Whether a notification from an app last logged at [lastAt] (null: never) is a new signal at [at]. */
    fun isNewNotification(lastAt: Long?, at: Long): Boolean = lastAt == null || at - lastAt >= NOTIFICATION_GAP_MS || at < lastAt

    /**
     * The app openings worth logging from [events] (oldest first): drops
     * [skip] (Edji itself, the home screen, the system UI) and an app opened
     * again right after itself, counting [lastPackage], the last one logged.
     * Switching to the home screen and back to the same app is not a new opening.
     */
    fun appOpenings(events: List<AppEvent>, lastPackage: String?, skip: Set<String>): List<AppEvent> {
        val out = mutableListOf<AppEvent>()
        var last = lastPackage
        for (e in events.sortedBy { it.at }) {
            if (e.packageName in skip || e.packageName == last) continue
            out.add(e)
            last = e.packageName
        }
        return out
    }
}
