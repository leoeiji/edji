package dev.edji.assistant

/** Pure rules of "O que tem na tela" (ADR 0025), tested on the JVM. */
object ScreenRules {
    /** Most characters of screen text kept: about a screenful, a few thousand tokens at most. */
    const val MAX_CHARS = 6000

    private const val CLASS_MASK = 0x0000000f
    private const val VARIATION_MASK = 0x00000ff0
    private const val CLASS_TEXT = 0x00000001
    private const val CLASS_NUMBER = 0x00000002
    private val TEXT_PASSWORDS = setOf(0x00000080, 0x00000090, 0x000000e0) // password, visible password, web password
    private const val NUMBER_PASSWORD = 0x00000010

    /** A piece of text on screen, in drawing order: what the view shows and its input type (0 when not a field). */
    data class Piece(val text: String, val inputType: Int = 0)

    /** Whether [inputType] is a password field, whose text never leaves the session (`android.text.InputType`). */
    fun isPassword(inputType: Int): Boolean {
        val variation = inputType and VARIATION_MASK
        return when (inputType and CLASS_MASK) {
            CLASS_TEXT -> variation in TEXT_PASSWORDS
            CLASS_NUMBER -> variation == NUMBER_PASSWORD
            else -> false
        }
    }

    /**
     * The screen as lines: password fields dropped, blanks and repeats removed
     * (a label and its content description often say the same), whitespace
     * squeezed, cut at [max] characters on a line boundary with "…".
     */
    fun text(pieces: List<Piece>, max: Int = MAX_CHARS): String {
        val seen = HashSet<String>()
        val out = StringBuilder()
        for (p in pieces) {
            if (isPassword(p.inputType)) continue
            val line = p.text.replace(Regex("\\s+"), " ").trim()
            if (line.isEmpty() || !seen.add(line)) continue
            val extra = (if (out.isEmpty()) 0 else 1) + line.length
            if (out.length + extra > max) {
                if (out.isEmpty()) out.append(line.take(max)).append('…') else out.append("\n…")
                break
            }
            if (out.isNotEmpty()) out.append('\n')
            out.append(line)
        }
        return out.toString()
    }
}
