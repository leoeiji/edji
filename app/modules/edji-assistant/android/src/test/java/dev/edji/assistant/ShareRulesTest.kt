package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

class ShareRulesTest {

    @Test
    fun `keeps the provider's name and adds the extension only when missing`() {
        assertEquals("nota.pdf", ShareRules.displayName("nota.pdf", "application/pdf"))
        assertEquals("IMG_2041.jpg", ShareRules.displayName("IMG_2041", "image/jpeg"))
        assertEquals("1000023.png", ShareRules.displayName("media/external/images/1000023", "image/png"))
        assertEquals("arquivo.pdf", ShareRules.displayName(null, "application/pdf"))
        assertEquals("arquivo", ShareRules.displayName("  ", "application/zip"))
    }

    @Test
    fun `makes a safe cache name and keeps the extension of long names`() {
        assertEquals("Extrato-de-mar-o.pdf", ShareRules.fileName("Extrato de março.pdf"))
        assertEquals("arquivo", ShareRules.fileName("???"))
        val long = "a".repeat(200) + ".pdf"
        val safe = ShareRules.fileName(long)
        assertEquals(80, safe.length)
        assertEquals(true, safe.endsWith(".pdf"))
    }

    @Test
    fun `copies up to the limit and refuses anything bigger`() {
        val out = ByteArrayOutputStream()
        assertEquals(10L, ShareRules.copyCapped(ByteArrayInputStream(ByteArray(10)), out, 10))
        assertEquals(10, out.size())
        assertEquals(-1L, ShareRules.copyCapped(ByteArrayInputStream(ByteArray(11)), ByteArrayOutputStream(), 10))
        assertEquals(0L, ShareRules.copyCapped(ByteArrayInputStream(ByteArray(0)), ByteArrayOutputStream(), 10))
    }

    @Test
    fun `drops copies the chat never picked up after a day`() {
        val now = 10L * ShareRules.STALE_MS
        val files = listOf("old" to now - ShareRules.STALE_MS - 1, "fresh" to now - 1000)
        assertEquals(listOf("old"), ShareRules.staleFiles(files, now))
    }
}
