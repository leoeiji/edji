package dev.edji.assistant

import java.net.URI

/**
 * Pure rules of the quick-access sheet (ADR 0034): what the "Lendo a tela" chip
 * says, the preview of what was captured, what the composer's button does, and
 * what typed text is sent. No Android types, so the JVM tests cover it.
 */
object SheetRules {
    const val PREVIEW_CHARS = 600
    const val MAX_TYPED_CHARS = 2_000

    /** What the round button at the end of the composer does. */
    enum class Action { MIC, MIC_ACTIVE, SEND }

    fun action(listening: Boolean, hasText: Boolean): Action = when {
        hasText -> Action.SEND
        listening -> Action.MIC_ACTIVE
        else -> Action.MIC
    }

    /** The typed text ready to send: trimmed and capped, or null when there is nothing to send. */
    fun typed(raw: String): String? = raw.trim().take(MAX_TYPED_CHARS).trimEnd().takeIf { it.isNotEmpty() }

    /** Only the address' host: no path, query or fragment (as ADR 0025 does for the model's "Tela" line). */
    fun host(url: String?): String? {
        if (url.isNullOrBlank()) return null
        val host = runCatching { URI(url.trim()).host }.getOrNull() ?: return null
        return host.removePrefix("www.").takeIf { it.isNotEmpty() }
    }

    /** "Chrome · exemplo.com.br", or just the part that is known. */
    fun source(app: String?, url: String?): String =
        listOfNotNull(app?.takeIf { it.isNotBlank() }, host(url)).joinToString(" · ").ifEmpty { "Tela atual" }

    /** "1.240 caracteres" (pt-BR thousands separator). */
    fun count(chars: Int): String {
        val digits = chars.coerceAtLeast(0).toString()
        val grouped = digits.reversed().chunked(3).joinToString(".").reversed()
        return if (chars == 1) "1 caractere" else "$grouped caracteres"
    }

    /** The captured text for the "Ver" preview: blank lines folded, cut at [max] with an ellipsis. */
    fun preview(text: String, max: Int = PREVIEW_CHARS): String {
        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
        return if (lines.length <= max) lines else lines.take(max).trimEnd() + "…"
    }
}
