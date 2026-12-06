package dev.edji.assistant

import android.util.Log

/** Diagnostic log of the voice path (latencies, recognizer, inbox): writes to logcat, tag `Edji`. */
object AssistantLog {
    const val TAG = "Edji"

    fun log(message: String) {
        Log.d(TAG, message)
    }
}
