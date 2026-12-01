package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BalloonShapeTest {
    private val times = (0..200).map { it * 0.05 }

    private fun spread(level: Float): Float {
        val s = times.map { BalloonShape.eyeScale(0, it, level, Mood.LISTENING) }
        return s.max() - s.min()
    }

    @Test
    fun everyMoodKeepsTheEyesInsideTheBody() {
        for (mood in Mood.values()) {
            val (body, left, right) = BalloonShape.face(mood)
            for (e in listOf(left, right)) {
                assertTrue("$mood", e.x >= body.x && e.x + e.w <= body.x + body.w)
                assertTrue("$mood", e.y >= body.y && e.y + e.h <= body.y + body.h)
            }
            assertTrue("$mood", body.x >= 0f && body.x + body.w <= BalloonShape.SIZE)
            assertTrue("$mood", left.x < right.x)
        }
    }

    @Test
    fun itLooksToTheSideOfTheButton() {
        for (mood in Mood.values()) {
            val (body, left, right) = BalloonShape.face(mood)
            assertTrue("$mood", (left.x + right.x + right.w) / 2 > body.x + body.w / 2)
        }
    }

    @Test
    fun silenceKeepsTheEyesStillAndALouderVoiceMovesThemMore() {
        assertEquals(0f, spread(0f), 1e-6f)
        assertTrue(spread(0.9f) > spread(0.3f))
        assertTrue(spread(0.3f) > 0f)
    }

    @Test
    fun aLouderVoiceOpensTheEyes() {
        val quiet = times.map { BalloonShape.eyeScale(0, it, 0f, Mood.LISTENING) }.max()
        val loud = times.map { BalloonShape.eyeScale(0, it, 1f, Mood.LISTENING) }.min()
        assertTrue(loud > quiet)
    }

    @Test
    fun eyesStayWithinTheirBounds() {
        for (mood in Mood.values()) for (t in times) for (i in 0..1) {
            val s = BalloonShape.eyeScale(i, t, 5f, mood) // level is clamped to 1
            assertTrue("$mood", s in BalloonShape.MIN_EYE..1f)
        }
    }

    @Test
    fun aFaceMorphsFromOneMoodToTheOther() {
        val from = BalloonShape.face(Mood.IDLE)
        val to = BalloonShape.face(Mood.FAILED)
        assertEquals(from, from.toward(to, 0f))
        assertEquals(to, from.toward(to, 1f))
        assertEquals((from.body.h + to.body.h) / 2, from.toward(to, 0.5f).body.h, 1e-4f)
    }

    @Test
    fun levelFollowsTheRecognizerRms() {
        assertEquals(0f, BalloonShape.levelFromRms(-2f), 0f)
        assertEquals(0.5f, BalloonShape.levelFromRms(5f), 1e-6f)
        assertEquals(1f, BalloonShape.levelFromRms(14f), 0f)
    }
}
