package dev.edji.assistant

import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The Edji speaking with its body: a pine balloon with the reply inside and
 * the eyes in the corner. The current one is large; [compact] turns it into a
 * line of the conversation when the next turn starts.
 */
class SpeechCard(context: Context) : LinearLayout(context) {
    private val density = resources.displayMetrics.density
    private fun px(dp: Int) = (dp * density).toInt()

    private val eyes = EyesView(context)
    private val label = TextView(context).apply {
        setTextColor(EdjiColors.WHITE)
        includeFontPadding = false
    }
    private var button: TextView? = null

    init {
        orientation = VERTICAL
        setPadding(px(30), px(30), px(30), px(30))
        minimumHeight = px(300)
        background = shape(px(72).toFloat(), px(8).toFloat())
        addView(eyes, LayoutParams(px(80), px(60)).apply { gravity = Gravity.END })
        addView(View(context), LayoutParams(LayoutParams.MATCH_PARENT, px(20), 1f))
        addView(label, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        text("")
    }

    /** Whether the next turn already pushed it up into the conversation. */
    var isCompact = false
        private set

    var mood: Mood
        get() = eyes.mood
        set(value) {
            eyes.mood = value
        }

    private var sheet = false

    /**
     * The quick-access sheet's reply (ADR 0034): plain pine text on the white sheet, no
     * body and no eyes (the header's Edji shows the mood), the same size however long.
     */
    fun asSheet() {
        sheet = true
        eyes.visibility = GONE
        for (i in 0 until childCount) if (getChildAt(i) !== label) getChildAt(i).visibility = GONE
        minimumHeight = 0
        setPadding(0, 0, 0, 0)
        background = null
        label.setTextColor(EdjiColors.PINE)
        label.textSize = 17f
        label.typeface = EdjiFont.REGULAR.get(context)
        label.setLineSpacing(0f, 1.25f)
        isClickable = false
    }

    /** Shows [value]; long replies get smaller, and it never grows back while it streams. */
    fun text(value: String) {
        label.text = value
        if (isCompact || sheet) return
        val short = value.length <= SHORT_CHARS
        label.textSize = if (short) 30f else if (value.length <= MEDIUM_CHARS) 22f else 18f
        label.typeface = (if (value.length <= MEDIUM_CHARS) EdjiFont.EXTRABOLD else EdjiFont.REGULAR).get(context)
        label.setLineSpacing(0f, if (short) 1.05f else 1.2f)
    }

    /** Adds the one button of the card. */
    fun action(title: String, onClick: () -> Unit) {
        val view = TextView(context).apply {
            text = title
            textSize = 16f
            typeface = EdjiFont.BOLD.get(context)
            includeFontPadding = false
            gravity = Gravity.CENTER
            minHeight = px(48)
            setPadding(px(20), px(6), px(20), px(6))
            setTextColor(EdjiColors.PINE)
            background = GradientDrawable().apply {
                setColor(EdjiColors.MINT)
                cornerRadii = corners(px(24).toFloat(), br = px(6).toFloat())
            }
            setOnClickListener { onClick() }
        }
        button = view
        addView(view, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
            gravity = Gravity.END
            topMargin = px(20)
        })
    }

    /** A past reply: small, with no eyes, beside the question above it. */
    fun compact(maxWidth: Int) {
        if (isCompact) return
        isCompact = true
        if (sheet) {
            button?.visibility = GONE
            return
        }
        setOnClickListener(null)
        isClickable = false
        button?.visibility = GONE
        eyes.visibility = GONE
        for (i in 0 until childCount) if (getChildAt(i) !== label) getChildAt(i).visibility = GONE
        minimumHeight = 0
        setPadding(px(18), px(12), px(18), px(12))
        background = shape(px(24).toFloat(), px(6).toFloat())
        label.textSize = 16f
        label.typeface = EdjiFont.REGULAR.get(context)
        label.setLineSpacing(0f, 1.2f)
        label.maxWidth = maxWidth
        label.layoutParams = (label.layoutParams as LayoutParams).apply { width = ViewGroup.LayoutParams.WRAP_CONTENT }
        layoutParams = (layoutParams as LayoutParams).apply { width = ViewGroup.LayoutParams.WRAP_CONTENT }
    }

    private fun shape(r: Float, corner: Float) = GradientDrawable().apply {
        setColor(EdjiColors.PINE)
        cornerRadii = corners(r, bl = corner)
    }

    companion object {
        private const val SHORT_CHARS = 90
        private const val MEDIUM_CHARS = 220

        /** Corner radii with one straight corner: the Edji's on the left, the person's on the right. */
        fun corners(r: Float, br: Float = r, bl: Float = r) = floatArrayOf(r, r, r, r, br, br, bl, bl)
    }
}
