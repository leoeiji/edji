package dev.edji.assistant

import android.content.Context
import android.graphics.Typeface

/** The app's font for native views, embedded in `assets/fonts` by the `expo-font` plugin. Falls back to the system's. */
enum class EdjiFont(private val file: String, private val fallback: Typeface) {
    REGULAR("BricolageGrotesque_400Regular", Typeface.DEFAULT),
    BOLD("BricolageGrotesque_700Bold", Typeface.DEFAULT_BOLD),
    EXTRABOLD("BricolageGrotesque_800ExtraBold", Typeface.DEFAULT_BOLD);

    private var loaded: Typeface? = null

    fun get(context: Context): Typeface = loaded ?: load(context).also { loaded = it }

    private fun load(context: Context): Typeface = try {
        Typeface.createFromAsset(context.assets, "fonts/$file.ttf")
    } catch (e: RuntimeException) {
        AssistantLog.log("fonte $file ausente; usando a do sistema")
        fallback
    }
}
