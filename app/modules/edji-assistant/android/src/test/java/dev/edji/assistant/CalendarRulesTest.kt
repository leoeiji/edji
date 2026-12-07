package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarRulesTest {

    @Test
    fun refRoundTrips() {
        assertEquals("123@1765465200000", CalendarRules.ref(123, 1765465200000))
        assertEquals(123L to 1765465200000L, CalendarRules.parseRef(" 123@1765465200000 "))
    }

    @Test
    fun malformedRefsAreRefused() {
        for (bad in listOf("", "123", "abc@1", "0@1", "-4@1", "1@2@3", "1@x")) assertNull(bad, CalendarRules.parseRef(bad))
    }

    @Test
    fun onlyAnOrganizerWithGuestsAsksFirst() {
        assertTrue(CalendarRules.needsApproval(isOrganizer = true, guests = 4))
        assertFalse(CalendarRules.needsApproval(isOrganizer = true, guests = 0))
        assertFalse(CalendarRules.needsApproval(isOrganizer = false, guests = 4))
    }

    @Test
    fun guestsLeaveOutTheOrganizerAndTheOwner() {
        val attendees = listOf("eu@exemplo.com" to false, "chefe@exemplo.com" to true, "ana@exemplo.com" to false, null to false)
        assertEquals(2, CalendarRules.guestCount(attendees, "EU@exemplo.com"))
        assertEquals(0, CalendarRules.guestCount(emptyList(), "eu@exemplo.com"))
    }

    @Test
    fun theOwnerOrganizesTheirOwnEvents() {
        assertTrue(CalendarRules.isOrganizer("Eu@Exemplo.com", "eu@exemplo.com"))
        assertTrue(CalendarRules.isOrganizer(null, "eu@exemplo.com"))
        assertFalse(CalendarRules.isOrganizer("chefe@exemplo.com", "eu@exemplo.com"))
    }

    @Test
    fun durationsRoundTrip() {
        assertEquals("P3600S", CalendarRules.duration(3_600_000))
        assertEquals(3_600_000L, CalendarRules.parseDuration("P3600S"))
        assertEquals(5_400_000L, CalendarRules.parseDuration("PT1H30M"))
        assertEquals(86_400_000L, CalendarRules.parseDuration("P1D"))
        assertEquals(604_800_000L, CalendarRules.parseDuration("P1W"))
        assertNull(CalendarRules.parseDuration("P"))
        assertNull(CalendarRules.parseDuration("1 hora"))
        assertNull(CalendarRules.parseDuration(null))
    }

    @Test
    fun allDayEventsSitAtUtcMidnight() {
        assertEquals(1796947200000L to 1797033600000L, CalendarRules.allDayBounds("2026-12-11"))
        assertEquals(1796947200000L to 1797120000000L, CalendarRules.allDayBounds("2026-12-11", "2026-12-12"))
        assertNull(CalendarRules.allDayBounds("2026-12-12", "2026-12-11"))
        assertNull(CalendarRules.allDayBounds("amanhã"))
    }

    @Test
    fun accountsReadAsLabelsNeverAddresses() {
        assertEquals("Conta Google", CalendarRules.accountLabel("com.google"))
        assertEquals("No aparelho", CalendarRules.accountLabel("LOCAL"))
        assertEquals("Outra conta", CalendarRules.accountLabel(null))
    }

    @Test
    fun newEventsGoToThePrimaryCalendarThatTakesWrites() {
        val holidays = DeviceCalendar(1, "Feriados", "Conta Google", writable = false, primary = false)
        val work = DeviceCalendar(2, "Trabalho", "Conta Google", writable = true, primary = false)
        val mine = DeviceCalendar(3, "Pessoal", "Conta Google", writable = true, primary = true)
        assertEquals(mine, CalendarRules.defaultCalendar(listOf(holidays, work, mine)))
        assertEquals(work, CalendarRules.defaultCalendar(listOf(holidays, work)))
        assertNull(CalendarRules.defaultCalendar(listOf(holidays)))
    }

    @Test
    fun recurringDurationIsWholeDaysForAllDayAndSecondsOtherwise() {
        assertEquals("P3D", CalendarRules.recurringDuration(3 * 86_400_000L, true))
        assertEquals("P1D", CalendarRules.recurringDuration(0, true))
        assertEquals("P3600S", CalendarRules.recurringDuration(3_600_000L, false))
    }
}
