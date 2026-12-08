package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class CronRulesTest {
    private val zone = ZoneId.of("America/Sao_Paulo")
    private fun at(mo: Int, d: Int, h: Int, m: Int, y: Int = 2026) = ZonedDateTime.of(y, mo, d, h, m, 0, 0, zone)
    private fun next(expr: String, now: ZonedDateTime) = CronRules.next(expr, now)

    @Test fun severalTimesADay() {
        assertEquals(at(12, 8, 12, 0), next("0 8,12,18 * * *", at(12, 8, 8, 0)))
        assertEquals(at(12, 9, 8, 0), next("0 8,12,18 * * *", at(12, 8, 18, 0)))
    }

    @Test fun weekdaysOnly() {
        // 2026-12-11 is a Friday.
        assertEquals(at(12, 14, 9, 30), next("30 9 * * 1-5", at(12, 11, 10, 0)))
        assertEquals(at(12, 14, 9, 30), next("30 9 * * mon-fri", at(12, 11, 10, 0)))
    }

    @Test fun dayOfMonthOrWeekdayWhenBothAreSet() {
        assertEquals(at(12, 14, 8, 0), next("0 8 1 * 1", at(12, 8, 9, 0)))
    }

    @Test fun stepsAndSunday7() {
        assertEquals(at(12, 8, 13, 0), next("0 8-18/5 * * *", at(12, 8, 9, 0)))
        assertEquals(at(12, 13, 0, 0), next("0 0 * * 7", at(12, 8, 9, 0))) // Sunday
    }

    @Test fun leapDay() {
        assertEquals(at(2, 29, 0, 0, 2028), next("0 0 29 2 *", at(12, 8, 9, 0)))
    }

    @Test fun aliasesAndSpaces() {
        assertEquals("0 0 * * *", CronRules.normalize("  @daily "))
        assertEquals("0 8 * * *", CronRules.normalize(" 0   8 * * * "))
    }

    @Test fun rejectsBadExpressions() {
        for (bad in listOf("", "0 8 * *", "60 8 * * *", "0 24 * * *", "0 8 32 * *", "0 8 * 13 *", "0 8 * * 8", "a b c d e", "5-1 8 * * *", "0 8 */0 * *", "*/15 * * * *", "0 8 31 2 *")) {
            try {
                CronRules.parse(bad)
                fail("deveria recusar: $bad")
            } catch (e: IllegalArgumentException) {
                assertTrue(e.message!!.isNotBlank())
            }
        }
    }

    @Test fun neverFiresIsNull() {
        assertNull(CronRules.next(CronRules.Spec(listOf(0), listOf(8), emptySet(), setOf(1), emptySet(), false, true), at(12, 8, 9, 0)))
    }
}
