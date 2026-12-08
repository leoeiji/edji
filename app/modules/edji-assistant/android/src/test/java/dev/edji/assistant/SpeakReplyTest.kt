package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** When the voice session reads its reply aloud, and how the reply is cleaned for speech. */
class SpeakReplyTest {

    private fun reason(
        enabled: Boolean = true,
        speaker: Boolean = false,
        devices: Set<String> = emptySet(),
        bluetooth: Set<String> = emptySet(),
        otherPrivate: Boolean = false,
        inCall: Boolean = false,
        ringerNormal: Boolean = true,
    ) = SpeakRules.replyReason(SpeakRules.ReplyConfig(enabled, speaker, devices), SpeakRules.Output(bluetooth, otherPrivate), inCall, ringerNormal)

    @Test
    fun `off or in a call stays quiet`() {
        assertEquals("Resposta falada desligada", reason(enabled = false, bluetooth = setOf("A")))
        assertEquals("Em ligação: não falou", reason(inCall = true, bluetooth = setOf("A")))
    }

    @Test
    fun `bluetooth plays for any device when none is chosen, else only the chosen ones`() {
        assertNull(reason(bluetooth = setOf("A")))
        assertNull(reason(devices = setOf("A", "B"), bluetooth = setOf("B")))
        assertEquals("Bluetooth não escolhido: não falou", reason(devices = setOf("A"), bluetooth = setOf("B")))
    }

    @Test
    fun `an unchosen bluetooth does not fall through to the speaker setting`() {
        assertEquals("Bluetooth não escolhido: não falou", reason(speaker = true, devices = setOf("A"), bluetooth = setOf("B")))
    }

    @Test
    fun `the speaker needs its switch and a ringer that is not silent`() {
        assertEquals("No alto-falante: não falou", reason(speaker = false))
        assertNull(reason(speaker = true))
        assertEquals("Celular no silencioso: não falou", reason(speaker = true, ringerNormal = false))
    }

    @Test
    fun `wired headsets count as private`() {
        assertNull(reason(otherPrivate = true))
    }

    @Test
    fun `spoken drops markdown, links and code`() {
        val md = "## Título\n- **item** um\n- veja [o site](https://x.com/a) e https://y.com\n```py\nprint(1)\n```\nFim `ok`"
        assertEquals("Título item um veja o site e Fim ok", SpeakRules.spoken(md))
    }

    @Test
    fun `spoken cuts long replies`() {
        assertEquals(SpeakRules.REPLY_MAX, SpeakRules.spoken("a ".repeat(2000)).length)
    }
}
