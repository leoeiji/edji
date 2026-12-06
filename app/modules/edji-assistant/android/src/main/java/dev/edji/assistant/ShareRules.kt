package dev.edji.assistant

import java.io.InputStream
import java.io.OutputStream

/** Pure rules of "Compartilhar com o Edji" (ADR 0025), tested on the JVM. */
object ShareRules {
    /** Same as the chat's `MAX_ATTACHMENTS` (ADR 0009): more would be dropped there anyway. */
    const val MAX_ITEMS = 4
    /** Same as the chat's `MAX_ATTACHMENT_BYTES`; a bigger file is listed but not copied. */
    const val MAX_BYTES = 10L * 1024 * 1024
    /** Copies left in the cache longer than this were never picked up by the chat. */
    const val STALE_MS = 24L * 60 * 60 * 1000

    private val EXTENSIONS = mapOf(
        "image/jpeg" to "jpg",
        "image/png" to "png",
        "image/webp" to "webp",
        "image/heic" to "heic",
        "application/pdf" to "pdf",
        "text/plain" to "txt",
        "text/csv" to "csv",
        "text/markdown" to "md",
        "application/json" to "json",
    )

    /**
     * The name shown in the chat: the provider's, or the last path segment, or
     * "arquivo"; with the extension the type says when the name has none, so
     * the chat can tell a PDF from a picture.
     */
    fun displayName(name: String?, mime: String?): String {
        val base = name?.substringAfterLast('/')?.trim().orEmpty().ifEmpty { "arquivo" }
        if (base.contains('.')) return base
        val ext = mime?.lowercase()?.let { EXTENSIONS[it] } ?: return base
        return "$base.$ext"
    }

    /** A file name safe for the cache: the extension kept, anything odd turned into `-`, at most 80 characters. */
    fun fileName(display: String): String {
        val safe = display.replace(Regex("[^A-Za-z0-9._-]+"), "-").trim('-').ifEmpty { "arquivo" }
        return if (safe.length <= 80) safe else safe.takeLast(80)
    }

    /**
     * Copies at most [max] bytes; returns how many were copied, or -1 when the
     * input is bigger (the caller drops the partial copy). The provider's SIZE
     * column is optional, so the limit is enforced while copying.
     */
    fun copyCapped(input: InputStream, output: OutputStream, max: Long): Long {
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
            val n = input.read(buffer)
            if (n < 0) return total
            total += n
            if (total > max) return -1
            output.write(buffer, 0, n)
        }
    }

    /** Names of cached copies older than [STALE_MS], given (name, last modified) pairs. */
    fun staleFiles(files: List<Pair<String, Long>>, now: Long): List<String> =
        files.filter { (_, modified) -> now - modified > STALE_MS }.map { it.first }
}
