package dev.edji.assistant

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.provider.Settings
import android.view.Choreographer
import android.view.View
import kotlin.math.min

/**
 * The Edji in the voice session, drawn on a [Canvas]; the shapes come from
 * [BalloonShape]. Frames run only while attached and shown; with animations
 * off in the system settings it draws each mood still. The movement is visual
 * only: the vibration motor stays off while the mic records.
 */
class BalloonView(context: Context) : View(context), Choreographer.FrameCallback {

    var mood: Mood = Mood.IDLE
        set(value) {
            field = value
            if (value != Mood.LISTENING) target = 0f
            if (reducedMotion) face = BalloonShape.face(value)
            scheduleFrame()
            invalidate()
        }

    private var face = BalloonShape.face(Mood.IDLE)
    private var level = 0f
    private var target = 0f
    private var startNanos = System.nanoTime()
    private var framing = false

    private val reducedMotion: Boolean
        get() = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

    private val bodyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = EdjiColors.PINE }
    private val eyePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = EdjiColors.MINT }
    private val path = Path()
    private val rect = RectF()

    /** Speech level from 0 to 1; the eyes ease toward it frame by frame. */
    fun setLevel(value: Float) {
        target = value.coerceIn(0f, 1f)
        scheduleFrame()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        startNanos = System.nanoTime()
        scheduleFrame()
    }

    override fun onDetachedFromWindow() {
        stop()
        super.onDetachedFromWindow()
    }

    override fun onVisibilityChanged(changedView: View, visibility: Int) {
        super.onVisibilityChanged(changedView, visibility)
        if (isShown) scheduleFrame() else stop()
    }

    /** Stops the frame callbacks, e.g. when the session hides. */
    fun stop() {
        if (framing) Choreographer.getInstance().removeFrameCallback(this)
        framing = false
    }

    private fun scheduleFrame() {
        if (framing || !isAttachedToWindow || !isShown || reducedMotion) return
        framing = true
        Choreographer.getInstance().postFrameCallback(this)
    }

    override fun doFrame(frameTimeNanos: Long) {
        framing = false
        level = BalloonShape.smooth(level, target)
        face = face.toward(BalloonShape.face(mood), MORPH)
        invalidate()
        scheduleFrame()
    }

    override fun onDraw(canvas: Canvas) {
        val still = reducedMotion
        val t = if (still) 0.0 else (System.nanoTime() - startNanos) / 1e9
        val k = min(width, height) / BalloonShape.SIZE
        canvas.save()
        canvas.translate((width - BalloonShape.SIZE * k) / 2f, (height - BalloonShape.SIZE * k) / 2f)
        canvas.scale(k, k)

        drawShape(canvas, face.body, 1f, bodyPaint, BalloonShape.CORNER)
        listOf(face.left, face.right).forEachIndexed { i, eye ->
            drawShape(canvas, eye, if (still) 1f else BalloonShape.eyeScale(i, t, level, mood), eyePaint, null)
        }
        canvas.restore()
    }

    /** [scaleY] shrinks around the middle; [corner] is the bottom left radius when it isn't the shape's. */
    private fun drawShape(canvas: Canvas, s: Shape, scaleY: Float, paint: Paint, corner: Float?) {
        canvas.save()
        canvas.rotate(s.rotate, s.x + s.w / 2, s.y + s.h / 2)
        val h = s.h * scaleY
        val top = s.y + (s.h - h) / 2
        rect.set(s.x, top, s.x + s.w, top + h)
        val r = min(s.r, min(s.w, h) / 2)
        val bl = corner ?: r
        path.reset()
        path.addRoundRect(rect, floatArrayOf(r, r, r, r, r, r, bl, bl), Path.Direction.CW)
        canvas.drawPath(path, paint)
        canvas.restore()
    }

    private companion object {
        /** How much of the way to the next mood each frame covers. */
        const val MORPH = 0.2f
    }
}
