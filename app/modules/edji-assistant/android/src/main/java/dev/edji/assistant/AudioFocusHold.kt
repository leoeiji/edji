package dev.edji.assistant

/**
 * Holds the audio focus once for as long as a voice session lasts (issue #17).
 * [acquire] and [release] may repeat: the session is shown, hidden and
 * destroyed through separate callbacks. A refused [request] (a phone call,
 * say) is not held, so the next [acquire] asks again.
 *
 * Plain Kotlin, tested on the JVM; [VoiceAudioFocus] is the Android side.
 */
class AudioFocusHold(private val request: () -> Boolean, private val abandon: () -> Unit) {
    private var held = false

    /** Whether the focus is held after asking. */
    fun acquire(): Boolean {
        if (!held) held = request()
        return held
    }

    fun release() {
        if (!held) return
        held = false
        abandon()
    }
}
