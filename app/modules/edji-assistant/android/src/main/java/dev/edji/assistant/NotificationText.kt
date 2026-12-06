package dev.edji.assistant

/**
 * Picks the body of a notification from the candidates apps put in the extras.
 * Many apps leave `EXTRA_TEXT` empty and use InboxStyle lines, MessagingStyle
 * messages or only the sub text, so the first non-blank one wins, in this order.
 * Pure Kotlin so the order is tested on the JVM.
 */
object NotificationText {
    fun pick(
        bigText: CharSequence?,
        text: CharSequence?,
        lines: List<CharSequence>,
        messages: List<CharSequence>,
        subText: CharSequence?,
        ticker: CharSequence?,
        title: String,
    ): String {
        bigText?.toString()?.takeIf { it.isNotBlank() }?.let { return it }
        text?.toString()?.takeIf { it.isNotBlank() }?.let { return it }
        lines.map { it.toString() }.filter { it.isNotBlank() }.takeIf { it.isNotEmpty() }?.let { return it.joinToString("\n") }
        messages.map { it.toString() }.filter { it.isNotBlank() }.takeIf { it.isNotEmpty() }?.let { return it.joinToString("\n") }
        subText?.toString()?.takeIf { it.isNotBlank() }?.let { return it }
        // The ticker often repeats the title; only use it when it adds something.
        ticker?.toString()?.takeIf { it.isNotBlank() && it != title }?.let { return it }
        return ""
    }

    /**
     * Who sent a notification and, in a group, the group's name (ADR 0021).
     * Messaging apps put the sender of each message in MessagingStyle; the
     * newest one wins. Without it, the title is the sender, minus the
     * "Group: " prefix some apps add in groups. Both stay on the device like
     * the text: never in the signal log or the traces.
     */
    fun sender(lastMessageSender: CharSequence?, title: String, conversationTitle: CharSequence?, isGroup: Boolean): Pair<String, String> {
        val conversation = if (isGroup) conversationTitle?.toString()?.trim().orEmpty() else ""
        lastMessageSender?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { return it to conversation }
        var who = title.trim()
        // "Família: Ana" or "Família (3 mensagens): Ana".
        if (isGroup && conversation.isNotEmpty() && who.startsWith(conversation)) {
            val colon = who.indexOf(':', conversation.length)
            if (colon >= 0) who = who.substring(colon + 1).trim()
        }
        return who to conversation
    }

    /**
     * Whether [sender] is one of [names] (ADR 0021): case and accents ignored,
     * and a name matches whole words, so "Ana" finds "Ana Clara ❤️" but not
     * "Mariana". An empty list matches everyone.
     */
    fun senderMatches(names: List<String>, sender: String): Boolean {
        if (names.isEmpty()) return true
        val who = fold(sender)
        return names.any { raw ->
            val name = fold(raw).trim()
            if (name.isEmpty()) return@any false
            var i = who.indexOf(name)
            while (i >= 0) {
                val before = i == 0 || !who[i - 1].isLetterOrDigit()
                val end = i + name.length
                val after = end == who.length || !who[end].isLetterOrDigit()
                if (before && after) return@any true
                i = who.indexOf(name, i + 1)
            }
            false
        }
    }

    private val MARKS = Regex("\\p{Mn}+")

    private fun fold(s: String): String = MARKS.replace(java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD), "").lowercase()
}
