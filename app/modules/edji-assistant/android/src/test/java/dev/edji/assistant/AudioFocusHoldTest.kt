package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioFocusHoldTest {
    private val calls = mutableListOf<String>()
    private var grant = true
    private val hold = AudioFocusHold(
        request = { calls.add("request"); grant },
        abandon = { calls.add("abandon") },
    )

    @Test
    fun `asks once and gives back once per session`() {
        assertTrue(hold.acquire())
        assertTrue(hold.acquire())
        hold.release() // onHide
        hold.release() // onDestroy
        assertEquals(listOf("request", "abandon"), calls)
    }

    @Test
    fun `asks again in the next session`() {
        hold.acquire()
        hold.release()
        hold.acquire()
        assertEquals(listOf("request", "abandon", "request"), calls)
    }

    @Test
    fun `does not give back a refused focus, and asks again`() {
        grant = false
        assertFalse(hold.acquire())
        hold.release()
        grant = true
        assertTrue(hold.acquire())
        assertEquals(listOf("request", "request"), calls)
    }
}
