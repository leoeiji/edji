package dev.edji.assistant

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import kotlin.math.min

/** The Edji's eyes alone, in the corner of a [SpeechCard]. Decoration: the text says the state. */
class EyesView(context: Context) : View(context) {
    var mood: Mood = Mood.IDLE
        set(value) {
            field = value
            invalidate()
        }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = EdjiColors.MINT }
    private val rect = RectF()

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onDraw(canvas: Canvas) {
        val face = BalloonShape.face(mood)
        val eyes = listOf(face.left, face.right)
        val left = eyes.minOf { it.x }
        val right = eyes.maxOf { it.x + it.w }
        val top = eyes.minOf { it.y }
        val bottom = eyes.maxOf { it.y + it.h }
        val k = min(min(width / (right - left), height / (bottom - top)), resources.displayMetrics.density * MAX_SCALE)
        canvas.translate(width - (right - left) * k, (height - (bottom - top) * k) / 2)
        canvas.scale(k, k)
        canvas.translate(-left, -top)
        for (e in eyes) {
            canvas.save()
            canvas.rotate(e.rotate, e.x + e.w / 2, e.y + e.h / 2)
            rect.set(e.x, e.y, e.x + e.w, e.y + e.h)
            canvas.drawRoundRect(rect, e.r, e.r, paint)
            canvas.restore()
        }
    }

    private companion object {
        /** Dp per unit of the drawing, so every mood's eyes have the same thickness. */
        const val MAX_SCALE = 0.85f
    }
}
