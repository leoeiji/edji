package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TaskRulesTest {

    @Test
    fun onlyFeedFiringsAndGraphsRunLong() {
        assertTrue(TaskRules.isLong("graph", "silent"))
        assertTrue(TaskRules.isLong("ask_agent", "feed"))
        assertFalse(TaskRules.isLong("ask_agent", "conversation"))
        assertFalse(TaskRules.isLong("ask_agent", "notify"))
        assertFalse(TaskRules.isLong("run_tool", "feed"))
    }

    @Test
    fun aLongTaskGetsMinutesAndAPlainOneAMinute() {
        assertEquals(60_000L, TaskRules.timeoutMs(false))
        assertEquals(330_000L, TaskRules.timeoutMs(true))
    }
}
