package dev.edji.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import java.io.File
import java.util.UUID

/**
 * "Compartilhar com o Edji" (ADR 0025): what another app's share sheet sent
 * (`ACTION_SEND` or `ACTION_SEND_MULTIPLE`). The text and subject come as they
 * are; each file is copied into the app's cache right away, because the read
 * grant on a shared `content://` uri ends with the activity that received it.
 * The JS side decides what the chat accepts and moves the copies into the
 * attachments folder (ADR 0009). Nothing here touches the network.
 */
object SharedContent {

    /** Marks an intent already handed to JS, so a recreated activity does not share it twice. */
    private const val TAKEN = "dev.edji.share.taken"
    private const val FOLDER = "shared"

    fun isShare(intent: Intent?): Boolean =
        intent != null && (intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE)

    /**
     * The shared text and files of [intent], or null when it is not a share or
     * was taken before. Files above [ShareRules.MAX_BYTES] are listed with their
     * size and no copy, so the chat can say why they were left out.
     */
    fun take(context: Context, intent: Intent?): Map<String, Any?>? {
        if (!isShare(intent) || intent!!.getBooleanExtra(TAKEN, false)) return null
        intent.putExtra(TAKEN, true)
        val dir = File(context.cacheDir, FOLDER).apply { mkdirs() }
        ShareRules.staleFiles(dir.listFiles()?.map { it.name to it.lastModified() } ?: emptyList(), System.currentTimeMillis())
            .forEach { File(dir, it).delete() }
        val items = streams(intent).take(ShareRules.MAX_ITEMS).map { uri -> copy(context, uri, intent.type, dir) }
        AssistantLog.log("compartilhar: ${items.size} arquivo(s), texto=${intent.getCharSequenceExtra(Intent.EXTRA_TEXT) != null}")
        return mapOf(
            "text" to intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
            "subject" to (intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: intent.getStringExtra(Intent.EXTRA_TITLE)),
            "items" to items,
        )
    }

    @Suppress("DEPRECATION")
    private fun streams(intent: Intent): List<Uri> {
        val out = mutableListOf<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            list?.let(out::addAll)
        } else {
            val one = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            one?.let(out::add)
        }
        // Some apps only fill the clip data.
        if (out.isEmpty()) intent.clipData?.let { clip -> for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let(out::add) }
        return out.distinct()
    }

    private fun copy(context: Context, uri: Uri, intentType: String?, dir: File): Map<String, Any?> {
        val resolver = context.contentResolver
        var name: String? = null
        var size = -1L
        runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    name = c.getString(0)
                    if (!c.isNull(1)) size = c.getLong(1)
                }
            }
        }
        val mime = runCatching { resolver.getType(uri) }.getOrNull() ?: intentType
        val display = ShareRules.displayName(name ?: uri.lastPathSegment, mime)
        if (size > ShareRules.MAX_BYTES) return item(null, display, mime, size)
        return try {
            val target = File(dir, "${UUID.randomUUID()}-${ShareRules.fileName(display)}")
            val input = resolver.openInputStream(uri) ?: return item(null, display, mime, 0)
            val copied = input.use { i -> target.outputStream().use { o -> ShareRules.copyCapped(i, o, ShareRules.MAX_BYTES) } }
            if (copied < 0) {
                // Bigger than the provider said (or it did not say): no partial copy.
                target.delete()
                item(null, display, mime, ShareRules.MAX_BYTES + 1)
            } else {
                item(Uri.fromFile(target).toString(), display, mime, copied)
            }
        } catch (e: Exception) {
            AssistantLog.log("compartilhar: não abri um arquivo: ${e.javaClass.simpleName}")
            item(null, display, mime, 0)
        }
    }

    private fun item(uri: String?, name: String, mime: String?, size: Long) =
        mapOf("uri" to uri, "name" to name, "mime" to mime, "size" to size.toDouble())
}
