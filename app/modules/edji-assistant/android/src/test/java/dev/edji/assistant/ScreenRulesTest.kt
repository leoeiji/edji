package dev.edji.assistant

import dev.edji.assistant.ScreenRules.Piece
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenRulesTest {

    @Test
    fun `knows password fields by their input type`() {
        assertTrue(ScreenRules.isPassword(0x81)) // text, password
        assertTrue(ScreenRules.isPassword(0x91)) // text, visible password
        assertTrue(ScreenRules.isPassword(0xe1)) // text, web password
        assertTrue(ScreenRules.isPassword(0x12)) // number, password (PIN)
        assertFalse(ScreenRules.isPassword(0x01)) // plain text
        assertFalse(ScreenRules.isPassword(0x21)) // e-mail address
        assertFalse(ScreenRules.isPassword(0x02)) // number
        assertFalse(ScreenRules.isPassword(0))
    }

    @Test
    fun `keeps the screen's lines in order without passwords, blanks or repeats`() {
        val pieces = listOf(
            Piece("Bolo de cenoura"),
            Piece("  3 ovos\n  2 cenouras "),
            Piece(""),
            Piece("Bolo de cenoura"),
            Piece("segredo123", inputType = 0x81),
            Piece("Salvar"),
        )
        assertEquals("Bolo de cenoura\n3 ovos 2 cenouras\nSalvar", ScreenRules.text(pieces))
    }

    @Test
    fun `cuts a long screen on a line boundary`() {
        val pieces = listOf(Piece("a".repeat(8)), Piece("b".repeat(8)), Piece("c".repeat(8)))
        assertEquals("aaaaaaaa\nbbbbbbbb\n…", ScreenRules.text(pieces, max = 20))
        assertEquals("aaaaa…", ScreenRules.text(listOf(Piece("a".repeat(30))), max = 5))
        assertEquals("", ScreenRules.text(emptyList()))
    }
}
