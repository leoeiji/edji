package dev.edji.assistant

import dev.edji.assistant.DepartureSignal.Kind.BLUETOOTH_CONNECTED
import dev.edji.assistant.DepartureSignal.Kind.PLACE_ENTER
import dev.edji.assistant.DepartureSignal.Kind.PLACE_EXIT
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CarDepartureCorrelatorTest {
    private val correlator = CarDepartureCorrelator("home", "AA:01")
    private val exit = DepartureSignal("exit", 1_000L, PLACE_EXIT, "home")
    private val connect = DepartureSignal("connect", 121_000L, BLUETOOTH_CONNECTED, "aa:01")
    private val entry = DepartureSignal("entry", 61_000L, PLACE_ENTER, "home")

    @Test
    fun `matches by occurrence time when the exit arrives later`() {
        val noise = DepartureSignal("office", 21_000L, PLACE_ENTER, "office")
        assertEquals(listOf(CarDeparture(exit, connect)), correlator.correlate(listOf(connect, noise, exit)))
    }

    @Test
    fun `ignores isolated signals and other Bluetooth devices`() {
        assertTrue(correlator.correlate(listOf(connect)).isEmpty())
        assertTrue(correlator.correlate(listOf(exit, connect.copy(entityId = "AA:02"))).isEmpty())
    }

    @Test
    fun `requires the connection to follow the exit within five minutes`() {
        for (at in listOf(999L, 1_000L, 301_001L)) {
            assertTrue(correlator.correlate(listOf(exit, connect.copy(occurredAtMs = at))).isEmpty())
        }
        val boundary = connect.copy(occurredAtMs = 301_000L)
        assertEquals(listOf(CarDeparture(exit, boundary)), correlator.correlate(listOf(exit, boundary)))
    }

    @Test
    fun `a return home cancels a pending exit even with delayed delivery`() {
        assertTrue(correlator.correlate(listOf(connect, exit, entry)).isEmpty())
        assertTrue(correlator.correlate(listOf(exit, connect, entry.copy(occurredAtMs = connect.occurredAtMs))).isEmpty())
    }

    @Test
    fun `does not count repeat exits and reconnects as a second departure`() {
        val anotherExit = exit.copy(id = "late-exit", occurredAtMs = 131_000L)
        val reconnect = connect.copy(id = "reconnect", occurredAtMs = 141_000L)
        assertEquals(
            listOf(CarDeparture(exit, connect)),
            correlator.correlate(listOf(reconnect, exit, connect, exit, connect, anotherExit)),
        )
    }

    @Test
    fun `can match a new departure after the user returns home`() {
        val returnHome = entry.copy(occurredAtMs = 125_000L)
        val secondExit = exit.copy(id = "second-exit", occurredAtMs = 131_000L)
        val secondConnect = connect.copy(id = "second-connect", occurredAtMs = 141_000L)
        assertEquals(
            listOf(CarDeparture(exit, connect), CarDeparture(secondExit, secondConnect)),
            correlator.correlate(listOf(secondConnect, returnHome, connect, secondExit, exit)),
        )
    }

    @Test
    fun `a repeat exit inside the first window does not extend it`() {
        val repeatExit = exit.copy(id = "repeat", occurredAtMs = 295_000L)
        val lateConnect = connect.copy(occurredAtMs = 302_000L)
        assertTrue(correlator.correlate(listOf(exit, repeatExit, lateConnect)).isEmpty())
    }

    @Test
    fun `a new exit can replace an unmatched expired exit`() {
        val secondExit = exit.copy(id = "second-exit", occurredAtMs = 400_000L)
        val laterConnect = connect.copy(occurredAtMs = 411_000L)
        assertEquals(
            listOf(CarDeparture(secondExit, laterConnect)),
            correlator.correlate(listOf(exit, secondExit, laterConnect)),
        )
    }
}
