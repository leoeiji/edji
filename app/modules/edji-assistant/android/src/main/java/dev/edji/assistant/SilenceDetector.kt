package dev.edji.assistant

import kotlin.math.log10
import kotlin.math.sqrt

/**
 * Decides when a cloud capture ends (ADR 0026): the system recognizer does
 * this itself, but recording raw audio needs its own end of speech. Speech
 * starts after [SPEECH_MS] above [threshold]; the capture ends after
 * [SILENCE_MS] of quiet following speech, after [NO_SPEECH_MS] without any,
 * or at [MAX_MS]. Plain Kotlin, fed 16-bit frames, tested on the JVM.
 */
class SilenceDetector(private val threshold: Double = DEFAULT_THRESHOLD_DB) {

    enum class Result { LISTENING, DONE, NO_SPEECH, TOO_LONG }

    private var elapsedMs = 0L
    private var loudMs = 0L
    private var quietMs = 0L

    var heardSpeech = false
        private set

    /** Feeds [samples] (mono, 16-bit) lasting [durationMs]; returns whether to keep going. */
    fun feed(samples: ShortArray, count: Int, durationMs: Long): Result {
        elapsedMs += durationMs
        val loud = levelDb(samples, count) >= threshold
        if (loud) {
            loudMs += durationMs
            quietMs = 0
            if (loudMs >= SPEECH_MS) heardSpeech = true
        } else {
            loudMs = 0
            quietMs += durationMs
        }
        return when {
            elapsedMs >= MAX_MS -> Result.TOO_LONG
            heardSpeech && quietMs >= SILENCE_MS -> Result.DONE
            !heardSpeech && elapsedMs >= NO_SPEECH_MS -> Result.NO_SPEECH
            else -> Result.LISTENING
        }
    }

    companion object {
        const val SPEECH_MS = 150L
        const val SILENCE_MS = 1_200L
        const val NO_SPEECH_MS = 6_000L
        const val MAX_MS = 30_000L
        /** dBFS; normal speech near the phone sits well above, a quiet room below. */
        const val DEFAULT_THRESHOLD_DB = -40.0

        /** RMS level of [samples] in dBFS (0 is full scale); -100 for silence. */
        fun levelDb(samples: ShortArray, count: Int): Double {
            if (count <= 0) return -100.0
            var sum = 0.0
            for (i in 0 until count) {
                val s = samples[i] / 32768.0
                sum += s * s
            }
            val rms = sqrt(sum / count)
            return if (rms <= 0.0) -100.0 else 20 * log10(rms)
        }
    }
}
