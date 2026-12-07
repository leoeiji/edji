package dev.edji.assistant

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable

/** The few line icons of the quick-access sheet, drawn on a 24-unit grid (same shapes as the Figma ones). */
class Glyph(private val kind: Kind, color: Int) : Drawable() {
    enum class Kind { MIC, UP, CHEVRON, CLOSE, EYE }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        this.color = color
    }
    private val path = Path()

    override fun draw(canvas: Canvas) {
        val b = bounds
        canvas.save()
        canvas.translate(b.left.toFloat(), b.top.toFloat())
        canvas.scale(b.width() / 24f, b.height() / 24f)
        path.reset()
        when (kind) {
            Kind.MIC -> {
                path.addRoundRect(RectF(9f, 2f, 15f, 14f), 3f, 3f, Path.Direction.CW)
                path.addArc(RectF(5f, 4f, 19f, 18f), 0f, 180f)
                path.moveTo(12f, 18f); path.lineTo(12f, 22f)
            }
            Kind.UP -> {
                path.moveTo(12f, 19f); path.lineTo(12f, 5f)
                path.moveTo(5f, 12f); path.lineTo(12f, 5f); path.lineTo(19f, 12f)
            }
            Kind.CHEVRON -> {
                path.moveTo(18f, 15f); path.lineTo(12f, 9f); path.lineTo(6f, 15f)
            }
            Kind.CLOSE -> {
                path.moveTo(18f, 6f); path.lineTo(6f, 18f)
                path.moveTo(6f, 6f); path.lineTo(18f, 18f)
            }
            Kind.EYE -> {
                path.moveTo(2f, 12f)
                path.cubicTo(5f, 6.5f, 8.5f, 5f, 12f, 5f)
                path.cubicTo(15.5f, 5f, 19f, 6.5f, 22f, 12f)
                path.cubicTo(19f, 17.5f, 15.5f, 19f, 12f, 19f)
                path.cubicTo(8.5f, 19f, 5f, 17.5f, 2f, 12f)
                path.addCircle(12f, 12f, 3f, Path.Direction.CW)
            }
        }
        canvas.drawPath(path, paint)
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(filter: ColorFilter?) { paint.colorFilter = filter }
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}
