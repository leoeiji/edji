package dev.edji.assistant

import kotlin.math.PI
import kotlin.math.sin

/** What the Edji is doing. */
enum class Mood { IDLE, LISTENING, THINKING, REPLYING, ASKING, FAILED, ASLEEP }

/** A rounded shape on the 200 x 200 drawing; [rotate] in degrees. */
data class Shape(val x: Float, val y: Float, val w: Float, val h: Float, val r: Float, val rotate: Float = 0f) {
    /** The shape a fraction [k] of the way to [to]. */
    fun toward(to: Shape, k: Float) = Shape(
        x + (to.x - x) * k, y + (to.y - y) * k, w + (to.w - w) * k, h + (to.h - h) * k, r + (to.r - r) * k, rotate + (to.rotate - rotate) * k,
    )
}

data class Face(val body: Shape, val left: Shape, val right: Shape) {
    fun toward(to: Face, k: Float) = Face(body.toward(to.body, k), left.toward(to.left, k), right.toward(to.right, k))
}

/**
 * The Edji's drawing, kept free of Android so it runs on the JVM: a speech
 * balloon and two eyes that only move and stretch (ADR 0014). Same shapes as
 * `app/src/ui/edji/moods.ts`. While listening the eyes follow the voice.
 */
object BalloonShape {
    const val SIZE = 200f

    /** The balloon's straight corner, bottom left. */
    const val CORNER = 7f

    /** Shortest an eye gets while the voice moves it, as a fraction of its height. */
    const val MIN_EYE = 0.35f

    private fun eye(x: Int, y: Int, w: Int, h: Int, rotate: Int = 0) =
        Shape(x.toFloat(), y.toFloat(), w.toFloat(), h.toFloat(), minOf(w, h) / 2f, rotate.toFloat())

    private fun body(x: Int, y: Int, w: Int, h: Int, r: Int, rotate: Int = 0) =
        Shape(x.toFloat(), y.toFloat(), w.toFloat(), h.toFloat(), r.toFloat(), rotate.toFloat())

    fun face(mood: Mood): Face = when (mood) {
        Mood.IDLE -> Face(body(20, 24, 160, 156, 80), eye(82, 78, 15, 42), eye(122, 78, 15, 42))
        Mood.LISTENING -> Face(body(8, 4, 184, 178, 90), eye(86, 54, 18, 72), eye(131, 54, 18, 72))
        Mood.THINKING -> Face(body(20, 24, 160, 156, 80, -6), eye(104, 52, 15, 24), eye(142, 48, 15, 24))
        Mood.REPLYING -> Face(body(14, 18, 172, 162, 81), eye(82, 66, 16, 54), eye(124, 76, 16, 36))
        Mood.ASKING -> Face(body(20, 24, 160, 156, 80, 5), eye(82, 84, 15, 34), eye(122, 66, 15, 52))
        Mood.FAILED -> Face(body(14, 88, 172, 92, 46), eye(68, 128, 34, 11, -24), eye(118, 128, 34, 11, 24))
        Mood.ASLEEP -> Face(body(10, 80, 180, 100, 50), eye(72, 134, 34, 8), eye(122, 134, 34, 8))
    }

    /** Speech level from 0 to 1, from `SpeechRecognizer.onRmsChanged` (about -2 to 10 dB). */
    fun levelFromRms(rmsDb: Float): Float = (rmsDb.coerceIn(0f, 10f) / 10f)

    /** Moves [current] a step toward [target], so the eyes follow the voice without jitter. */
    fun smooth(current: Float, target: Float, factor: Float = 0.28f): Float = current + (target - current) * factor

    /**
     * Height factor of eye [index] (0 left, 1 right) at [timeSec], within
     * [MIN_EYE]..1. Silence rests short; a loud voice opens the eyes, out of step.
     */
    fun eyeScale(index: Int, timeSec: Double, level: Float, mood: Mood): Float {
        val k = when (mood) {
            Mood.LISTENING -> 0.6 + level.coerceIn(0f, 1f) * (0.3 + 0.1 * sin(timeSec * 14 + index * PI / 2))
            Mood.REPLYING -> 0.82 + 0.18 * sin(timeSec * 7 + index * PI)
            Mood.THINKING -> 0.9 + 0.1 * sin(timeSec * 4)
            Mood.IDLE, Mood.ASKING -> blink(timeSec)
            Mood.FAILED, Mood.ASLEEP -> 1.0
        }
        return k.toFloat().coerceIn(MIN_EYE, 1f)
    }

    /** Eyes open but for a short blink every few seconds. */
    private fun blink(timeSec: Double): Double = if (timeSec % 4.8 > 4.65) MIN_EYE.toDouble() else 1.0
}
