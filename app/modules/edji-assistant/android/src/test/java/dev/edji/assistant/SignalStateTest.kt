package dev.edji.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SignalStateTest {

    private val NOW = 100L
    private val DAY = 1_000L
    private var nextId = 0L
    private fun s(at: Long, kind: String, subject: String, label: String = subject) = Signal(++nextId, at, kind, subject, label)

    @Test
    fun `a device stays connected until its newest event is a disconnect`() {
        val snap = SignalState.snapshot(
            listOf(
                s(10, "bluetooth.connected", "AA", "Carro"),
                s(20, "bluetooth.connected", "BB", "Fone"),
                s(30, "bluetooth.disconnected", "AA", "Carro"),
                s(40, "bluetooth.connected", "AA", "Carro"),
                s(50, "bluetooth.disconnected", "BB", "Fone"),
            ).shuffled(),
            NOW,
            DAY,
        )
        assertEquals(listOf(Ongoing("AA", "Carro", 40)), snap.bluetooth)
    }

    @Test
    fun `the place is the newest one entered and not left`() {
        val snap = SignalState.snapshot(
            listOf(
                s(10, "place.enter", "casa", "Casa"),
                s(20, "place.exit", "casa", "Casa"),
                s(30, "place.enter", "trabalho", "Trabalho"),
                s(35, "wifi.connected", "Escritorio"),
            ),
            NOW,
            DAY,
        )
        assertEquals(Ongoing("trabalho", "Trabalho", 30), snap.place)
        assertNull(SignalState.snapshot(listOf(s(10, "place.enter", "casa"), s(20, "place.exit", "casa")), NOW, DAY).place)
    }

    @Test
    fun `a link or place too old to trust is left out`() {
        val snap = SignalState.snapshot(
            listOf(s(10, "bluetooth.connected", "AA", "Carro"), s(10, "place.enter", "casa", "Casa"), s(50, "bluetooth.connected", "BB", "Fone")),
            now = 70,
            maxAgeMs = 30,
        )
        assertEquals(listOf(Ongoing("BB", "Fone", 50)), snap.bluetooth)
        assertNull(snap.place)
    }

    @Test
    fun `the last app is the newest opening`() {
        val snap = SignalState.snapshot(
            listOf(s(10, "app.opened", "com.spotify.music", "Spotify"), s(20, "app.opened", "com.whatsapp", "WhatsApp"), s(30, "notification.posted", "com.nubank")),
            NOW,
            DAY,
        )
        assertEquals(Ongoing("com.whatsapp", "WhatsApp", 20), snap.lastApp)
    }

    @Test
    fun `app openings skip the home screen, Edji and repeats of the same app`() {
        val events = listOf(
            AppEvent(5, "com.spotify.music"),
            AppEvent(1, "com.whatsapp"),
            AppEvent(2, "com.sec.android.app.launcher"),
            AppEvent(3, "com.whatsapp"),
            AppEvent(4, "dev.edji.app"),
        )
        val out = SignalState.appOpenings(events, lastPackage = null, skip = setOf("com.sec.android.app.launcher", "dev.edji.app"))
        assertEquals(listOf(AppEvent(1, "com.whatsapp"), AppEvent(5, "com.spotify.music")), out)
    }

    @Test
    fun `notifications from one app close together are one signal`() {
        val gap = SignalState.NOTIFICATION_GAP_MS
        assertEquals(true, SignalState.isNewNotification(null, 1_000))
        assertEquals(false, SignalState.isNewNotification(1_000, 1_000 + gap - 1))
        assertEquals(true, SignalState.isNewNotification(1_000, 1_000 + gap))
        assertEquals(true, SignalState.isNewNotification(5_000, 1_000)) // the clock went back
    }

    @Test
    fun `an app already logged last is not logged again`() {
        val out = SignalState.appOpenings(listOf(AppEvent(1, "com.whatsapp"), AppEvent(2, "com.nubank")), lastPackage = "com.whatsapp", skip = emptySet())
        assertEquals(listOf(AppEvent(2, "com.nubank")), out)
    }
}
