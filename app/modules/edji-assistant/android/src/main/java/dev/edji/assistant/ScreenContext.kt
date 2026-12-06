package dev.edji.assistant

import android.app.assist.AssistStructure
import android.content.Context
import android.service.voice.VoiceInteractionSession
import android.view.View

/**
 * "O que tem na tela" (ADR 0025): what was on screen when the side button was
 * held. With the `screen` plugin on, the voice session keeps the text Android
 * hands the assistant (`onHandleAssist`), the app's name and the page's
 * address, in memory, for that session only; the agent reads it with
 * `screen.read` when the request is about the screen. Nothing is written to
 * disk, and it is dropped when the session closes.
 */
object ScreenContext {

    /** What the session saw: [text] already passed through [ScreenRules]. */
    data class Snapshot(val app: String?, val packageName: String?, val url: String?, val text: String, val at: Long) {
        fun toMap(): Map<String, Any?> = mapOf("app" to app, "packageName" to packageName, "url" to url, "text" to text, "at" to at.toDouble())
    }

    private const val PREFS = "edji-screen"
    private const val KEY_ON = "reading"

    @Volatile private var current: Pair<String, Snapshot>? = null

    fun isReading(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ON, false)

    /** Mirrors the `screen` plugin's switch; off also drops what is held. */
    fun setReading(context: Context, on: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ON, on).apply()
        if (!on) current = null
    }

    fun put(sessionId: String, snapshot: Snapshot) {
        current = sessionId to snapshot
    }

    /** The snapshot of [sessionId], or null: another session's is never returned. */
    fun get(sessionId: String): Snapshot? = current?.takeIf { it.first == sessionId }?.second

    fun clear() {
        current = null
    }

    /** Reads the assist data Android gave the session; null when the system sent nothing (its own switch is off, or a secure window). */
    fun read(context: Context, state: VoiceInteractionSession.AssistState): Snapshot? {
        val structure = state.assistStructure
        val url = runCatching { state.assistContent?.webUri?.toString() }.getOrNull()
        if (structure == null && url == null) return null
        val pieces = ArrayList<ScreenRules.Piece>()
        if (structure != null) {
            for (i in 0 until structure.windowNodeCount) collect(structure.getWindowNodeAt(i).rootViewNode, pieces)
        }
        val pkg = structure?.activityComponent?.packageName
        return Snapshot(appLabel(context, pkg), pkg, url, ScreenRules.text(pieces), System.currentTimeMillis())
    }

    private fun collect(node: AssistStructure.ViewNode?, out: MutableList<ScreenRules.Piece>, depth: Int = 0) {
        if (node == null || depth > 64 || node.visibility != View.VISIBLE) return
        val type = node.inputType
        node.text?.toString()?.let { out.add(ScreenRules.Piece(it, type)) }
        // A button or image often says what it is only in its description.
        if (node.text.isNullOrBlank()) node.contentDescription?.toString()?.let { out.add(ScreenRules.Piece(it, type)) }
        for (i in 0 until node.childCount) collect(node.getChildAt(i), out, depth + 1)
    }

    private fun appLabel(context: Context, pkg: String?): String? {
        if (pkg == null) return null
        return runCatching {
            val pm = context.packageManager
            @Suppress("DEPRECATION")
            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
        }.getOrDefault(pkg)
    }
}
