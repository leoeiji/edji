package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** End of speech of the cloud capture (ADR 0027), on 20 ms frames. */
class SilenceDetectorTest {

    private val loud = ShortArray(320) { if (it % 2 == 0) 8000 else -8000 }
    private val quiet = ShortArray(320) { if (it % 2 == 0) 50 else -50 }

    private fun SilenceDetector.run(frame: ShortArray, ms: Long): SilenceDetector.Result {
        var r = SilenceDetector.Result.LISTENING
        repeat((ms / 20).toInt()) { r = feed(frame, frame.size, 20) }
        return r
    }

    @Test fun levels() {
        assertEquals(-100.0, SilenceDetector.levelDb(ShortArray(4), 4), 0.0)
        assertEquals(-100.0, SilenceDetector.levelDb(ShortArray(0), 0), 0.0)
        assertTrue(SilenceDetector.levelDb(loud, loud.size) > -20)
        assertTrue(SilenceDetector.levelDb(quiet, quiet.size) < -40)
    }

    @Test fun endsAfterSilenceFollowingSpeech() {
        val d = SilenceDetector()
        assertEquals(SilenceDetector.Result.LISTENING, d.run(loud, 400))
        assertTrue(d.heardSpeech)
        assertEquals(SilenceDetector.Result.LISTENING, d.run(quiet, 1_100))
        assertEquals(SilenceDetector.Result.DONE, d.run(quiet, 100))
    }

    @Test fun aClickIsNotSpeech() {
        val d = SilenceDetector()
        d.run(loud, 100)
        assertFalse(d.heardSpeech)
        assertEquals(SilenceDetector.Result.LISTENING, d.run(quiet, 2_000))
    }

    @Test fun pausesInsideSpeechKeepListening() {
        val d = SilenceDetector()
        d.run(loud, 300)
        d.run(quiet, 800)
        assertEquals(SilenceDetector.Result.LISTENING, d.run(loud, 300))
        assertEquals(SilenceDetector.Result.LISTENING, d.run(quiet, 1_000))
    }

    @Test fun givesUpWithoutSpeechAndCapsLength() {
        assertEquals(SilenceDetector.Result.NO_SPEECH, SilenceDetector().run(quiet, 6_000))
        assertEquals(SilenceDetector.Result.TOO_LONG, SilenceDetector().run(loud, 30_000))
    }
}
