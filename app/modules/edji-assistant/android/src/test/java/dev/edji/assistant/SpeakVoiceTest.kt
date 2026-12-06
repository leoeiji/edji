package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Choosing the device voice and the race between the cloud and the fallback (ADR 0024). */
class SpeakVoiceTest {

    private fun v(name: String, lang: String = "pt", country: String = "BR", quality: Int = 300, latency: Int = 300, network: Boolean = false, installed: Boolean = true) =
        SpeakRules.VoiceInfo(name, lang, country, quality, latency, network, installed)

    @Test
    fun `picks the best offline Brazilian voice`() {
        val voices = listOf(
            v("pt-br-x-afs-network", quality = 500, network = true),
            v("pt-br-x-low", quality = 200),
            v("pt-br-x-high-slow", quality = 400, latency = 400),
            v("pt-br-x-high-fast", quality = 400, latency = 200),
            v("pt-pt-x-best", country = "PT", quality = 500),
            v("pt-br-x-missing", quality = 500, installed = false),
            v("en-us-x-best", lang = "en", country = "US", quality = 500),
        )
        assertEquals("pt-br-x-high-fast", SpeakRules.pickVoice(voices)?.name)
    }

    @Test
    fun `accepts three-letter locale codes and returns null without a Brazilian voice`() {
        assertEquals("a", SpeakRules.pickVoice(listOf(v("a", lang = "por", country = "BRA")))?.name)
        assertNull(SpeakRules.pickVoice(listOf(v("b", country = "PT"), v("c", network = true))))
    }

    @Test
    fun `only the first claim of a notice wins, and only an open one`() {
        val claims = SpeakRules.Claims()
        assertFalse(claims.claim("s1"))
        claims.open("s1")
        assertTrue(claims.claim("s1"))
        assertFalse(claims.claim("s1"))
    }
}
