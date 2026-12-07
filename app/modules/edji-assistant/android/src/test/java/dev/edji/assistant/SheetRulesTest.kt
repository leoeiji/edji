package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SheetRulesTest {
    @Test fun buttonFollowsTextThenListening() {
        assertEquals(SheetRules.Action.SEND, SheetRules.action(listening = true, hasText = true))
        assertEquals(SheetRules.Action.MIC_ACTIVE, SheetRules.action(listening = true, hasText = false))
        assertEquals(SheetRules.Action.MIC, SheetRules.action(listening = false, hasText = false))
    }

    @Test fun typedIsTrimmedCappedAndNeverBlank() {
        assertNull(SheetRules.typed("  \n "))
        assertEquals("oi", SheetRules.typed("  oi \n"))
        assertEquals(SheetRules.MAX_TYPED_CHARS, SheetRules.typed("a".repeat(5_000))!!.length)
    }

    @Test fun hostDropsPathQueryAndWww() {
        assertEquals("exemplo.com.br", SheetRules.host("https://www.exemplo.com.br/economia?token=abc#x"))
        assertNull(SheetRules.host(null))
        assertNull(SheetRules.host("não é url"))
    }

    @Test fun sourceUsesWhatIsKnown() {
        assertEquals("Chrome · exemplo.com.br", SheetRules.source("Chrome", "https://exemplo.com.br/a"))
        assertEquals("Chrome", SheetRules.source("Chrome", null))
        assertEquals("exemplo.com.br", SheetRules.source(null, "https://exemplo.com.br"))
        assertEquals("Tela atual", SheetRules.source(" ", null))
    }

    @Test fun countGroupsThousands() {
        assertEquals("1.240 caracteres", SheetRules.count(1240))
        assertEquals("6.000 caracteres", SheetRules.count(6000))
        assertEquals("12 caracteres", SheetRules.count(12))
        assertEquals("1 caractere", SheetRules.count(1))
    }

    @Test fun previewFoldsBlankLinesAndCuts() {
        assertEquals("a\nb", SheetRules.preview("a\n\n  \n b  "))
        val cut = SheetRules.preview("x".repeat(700))
        assertEquals(SheetRules.PREVIEW_CHARS + 1, cut.length)
        assertEquals('…', cut.last())
    }
}
