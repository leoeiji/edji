package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Test

class LauncherIconTest {
    @Test
    fun christmasHasItsOwnAlias() {
        assertEquals("MainActivityChristmas", LauncherIcon.aliasFor("christmas"))
    }

    @Test
    fun anythingElseIsTheDefault() {
        assertEquals("MainActivityDefault", LauncherIcon.aliasFor("default"))
        assertEquals("MainActivityDefault", LauncherIcon.aliasFor("easter"))
    }
}
