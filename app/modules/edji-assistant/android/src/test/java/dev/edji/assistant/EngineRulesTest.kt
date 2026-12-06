package dev.edji.assistant

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** The event engine's pure rules (ADR 0019): matching, state, conditions, the gate, timers and the new steps. */
class EngineRulesTest {

    private val zone = ZoneId.of("America/Sao_Paulo")
    /** Thursday 2026-12-03. */
    private fun at(day: Int, h: Int, m: Int) = ZonedDateTime.of(2026, 12, day, h, m, 0, 0, zone)
    private fun ms(z: ZonedDateTime) = z.toInstant().toEpochMilli()

    private fun routine(id: String, trigger: JSONObject, enabled: Boolean = true, createdBy: String = "agent", steps: JSONArray = JSONArray()) =
        Routine(id, "Rotina $id", enabled, trigger, steps, JSONArray(), JSONArray(), createdBy, 0, 0, null)

    private val car = JSONObject().put("kind", "bluetooth").put("event", "connected")
        .put("device", JSONObject().put("address", "AA:BB:CC:DD:EE:FF").put("name", "Carro"))

    @Test
    fun `matches a signal to the trigger it fires`() {
        val signal = EngineSignal("bluetooth.connected", "aa:bb:cc:dd:ee:ff", "Carro", 0)
        assertTrue(EngineRules.triggerMatches(car, "r1", signal))
        assertFalse(EngineRules.triggerMatches(car, "r1", signal.copy(kind = "bluetooth.disconnected")))
        val time = JSONObject().put("kind", "time").put("at", "07:00")
        assertTrue(EngineRules.triggerMatches(time, "r1", EngineSignal("time.due", "routine:r1", "x", 0)))
        assertFalse(EngineRules.triggerMatches(time, "r1", EngineSignal("time.due", "routine:r2", "x", 0)))
        val calendar = JSONObject().put("kind", "calendar").put("minutesBefore", 15)
        assertTrue(EngineRules.triggerMatches(calendar, "r3", EngineSignal("calendar.upcoming", "routine:r3", "x", 0)))
        assertFalse(EngineRules.triggerMatches(calendar, "r3", EngineSignal("time.due", "routine:r3", "x", 0)))
    }

    @Test
    fun `keeps links, networks and places as state, and forgets them on the way out`() {
        var facts = emptyMap<String, StateFact>()
        for (s in listOf(
            EngineSignal("bluetooth.connected", "aa:bb:cc:dd:ee:ff", "Carro", 1),
            EngineSignal("wifi.connected", "Casa", "Casa", 2),
            EngineSignal("place.enter", "p_home", "Casa", 3),
            EngineSignal("notification.posted", "com.example", "App", 4),
        )) facts = EngineRules.applyChanges(facts, EngineRules.stateChanges(s, facts))
        assertEquals(setOf("bluetooth:AA:BB:CC:DD:EE:FF", "wifi", "place:p_home"), facts.keys)
        // Leaving another network says nothing about the current one.
        val other = EngineSignal("wifi.disconnected", "Escritório", "Escritório", 5)
        assertTrue(EngineRules.stateChanges(other, facts).isEmpty())
        facts = EngineRules.applyChanges(facts, EngineRules.stateChanges(EngineSignal("place.exit", "p_home", "Casa", 6), facts))
        assertFalse("place:p_home" in facts)
    }

    @Test
    fun `evaluates when conditions on the day, the time, the state and live reads`() {
        val now = at(3, 18, 30)
        val facts = mapOf(
            "place:p_home" to StateFact("place:p_home", "Casa", ms(now) - 60_000),
            "bluetooth:AA:BB:CC:DD:EE:FF" to StateFact("bluetooth:AA:BB:CC:DD:EE:FF", "Carro", ms(now) - 30 * 60 * 60 * 1000L),
        )
        val live = LiveState(wifi = "Casa", charging = true)
        fun c(json: String) = EngineRules.holds(JSONObject(json), facts, live, now)
        assertTrue(c("""{"is":"weekday"}"""))
        assertFalse(c("""{"is":"weekend"}"""))
        assertTrue(c("""{"is":"after","time":"18:00"}"""))
        assertFalse(c("""{"is":"before","time":"09:00"}"""))
        assertTrue(c("""{"is":"at_place","placeId":"p_home"}"""))
        assertFalse(c("""{"is":"at_place","placeId":"p_home","not":true}"""))
        // Connected 30 h ago: likely a missed disconnect, so it doesn't hold.
        assertFalse(c("""{"is":"bluetooth","address":"AA:BB:CC:DD:EE:FF","name":"Carro"}"""))
        assertTrue(c("""{"is":"wifi","ssid":"Casa"}"""))
        assertTrue(c("""{"is":"charging"}"""))
    }

    private fun gate(proactive: Boolean, scheduled: Boolean = false, agent: Boolean = true, allowed: Boolean = true, spoken: Int = 0, now: ZonedDateTime = at(3, 14, 0)) =
        EngineRules.gate(GateRequest(proactive, scheduled, agent, allowed, spoken, now))

    @Test
    fun `the gate keeps the person's routines as before and holds the Edji to its opt-in, limit and quiet hours`() {
        assertTrue(gate(proactive = false).ok)
        assertFalse(gate(proactive = false, agent = false).ok)
        assertTrue(gate(proactive = true).ok)
        assertEquals("Falar sozinho está desligado", gate(proactive = true, allowed = false).reason)
        assertEquals("Limite do dia: 5 de 5", gate(proactive = true, spoken = 5).reason)
        assertEquals("Silêncio das 22h às 8h", gate(proactive = true, now = at(3, 22, 30)).reason)
        assertFalse(gate(proactive = true, now = at(3, 7, 59)).ok)
        // A time someone chose (the morning brief at 7h, a reminder) is not held by the quiet hours.
        assertTrue(gate(proactive = true, scheduled = true, now = at(3, 7, 0)).ok)
    }

    @Test
    fun `plans one timer per time routine and per upcoming timed event`() {
        val now = at(3, 21, 0)
        val time = JSONObject().put("kind", "time").put("at", "07:00").put("days", JSONArray(listOf(1, 2, 3, 4, 5)))
        val timers = EngineRules.routineTimers(listOf(routine("t", time), routine("off", time, enabled = false), routine("c", car)), now)
        assertEquals(1, timers.size)
        assertEquals("routine:t", timers[0].key)
        assertEquals(ms(at(4, 7, 0)), timers[0].at)

        val calendar = routine("cal", JSONObject().put("kind", "calendar").put("minutesBefore", 15))
        val events = listOf(
            CalendarEvent(1, "Reunião", ms(at(4, 10, 0)), ms(at(4, 11, 0)), false, null),
            CalendarEvent(2, "Feriado", ms(at(4, 0, 0)), ms(at(5, 0, 0)), true, null),
            CalendarEvent(3, "Já começando", ms(now) + 5 * 60_000, ms(now) + 60 * 60_000, false, null),
        )
        val planned = EngineRules.calendarTimers(listOf(calendar), events, ms(now))
        assertEquals(listOf(ms(at(4, 9, 45))), planned.map { it.at })
        assertEquals("routine:cal", planned[0].subject)
        assertTrue(EngineRules.wantsCalendar(listOf(calendar)))
        assertEquals(ms(at(4, 0, 5)), EngineRules.nextRefresh(now))
        assertEquals("10:00", EngineRules.calendarInput(events[0], zone)["event_start"])
    }

    @Test
    fun `keeps a trace only when someone listened or the log kept the signal`() {
        assertFalse(EngineRules.keepTrace(branches = 0, recorded = false))
        assertTrue(EngineRules.keepTrace(branches = 0, recorded = true))
        assertTrue(EngineRules.keepTrace(branches = 1, recorded = false))
    }

    // Steps `when` and `after` (validation and runs)

    private val whenStep = JSONObject().put("id", "manha").put("kind", "when")
        .put("all", JSONArray().put(JSONObject().put("is", "weekday")).put(JSONObject().put("is", "before").put("time", "09:00")))
    private val afterStep = JSONObject().put("id", "saiu").put("kind", "after")
        .put("signal", "place.exit").put("subject", "p_work").put("label", "Trabalho").put("withinMin", 15)

    private fun env(holds: Boolean, happened: Boolean?) = object : PipelineEnv {
        override val dry = false
        override fun holds(condition: JSONObject) = holds
        override fun happened(kind: String, subject: String, withinMs: Long) = happened
    }

    @Test
    fun `validates when and after steps`() {
        val (steps, _) = RoutinePipeline.validateSteps(JSONArray().put(whenStep).put(afterStep), emptyMap(), setOf("p_work"))
        assertEquals("skip", steps.getJSONObject(0).getString("onNoMatch"))
        assertEquals(15, steps.getJSONObject(1).getInt("withinMin"))
        fun reason(step: JSONObject, places: Set<String> = setOf("p_work")) =
            try {
                RoutinePipeline.validateSteps(JSONArray().put(step), emptyMap(), places)
                null
            } catch (e: IllegalArgumentException) {
                e.message
            }
        assertEquals("Não conheço esse lugar. Salve o lugar antes.", reason(afterStep, emptySet()))
        assertEquals("Na etapa saiu, use de 1 a 240 minutos.", reason(JSONObject(afterStep.toString()).put("withinMin", 0)))
        assertEquals("Não conheço essa condição na etapa x.", reason(JSONObject().put("id", "x").put("kind", "when").put("all", JSONArray().put(JSONObject().put("is", "raining")))))
        assertEquals("A etapa x precisa de pelo menos uma condição.", reason(JSONObject().put("id", "x").put("kind", "when").put("all", JSONArray())))
    }

    @Test
    fun `runs when and after steps against the environment`() {
        val steps = JSONArray().put(whenStep).put(afterStep)
        assertTrue(RoutinePipeline.run(steps, emptyMap(), env(holds = true, happened = true)) is PipelineResult.Completed)
        val notNow = RoutinePipeline.run(steps, emptyMap(), env(holds = false, happened = true)) as PipelineResult.Skipped
        assertEquals("manha", notNow.stepId)
        assertEquals("Condição não vale: dia útil", notNow.reason)
        val notAfter = RoutinePipeline.run(steps, emptyMap(), env(holds = true, happened = false)) as PipelineResult.Skipped
        assertEquals("Não houve Trabalho nos últimos 15 min", notAfter.reason)
        // Without the Contexto log a sequence can't be checked: skipped, never a failure.
        val noLog = RoutinePipeline.run(steps, emptyMap(), env(holds = true, happened = null)) as PipelineResult.Skipped
        assertEquals("Sem histórico de sinais: ligue o Contexto", noLog.reason)
    }

    @Test
    fun `a dry run never depends on the day and reports conditions as not evaluated`() {
        val r = RoutinePipeline.run(JSONArray().put(whenStep).put(afterStep), emptyMap()) as PipelineResult.Completed
        assertEquals(listOf("manha", "saiu"), r.unchecked)
        // So examples of a routine with conditions pass on any day.
        val draft = JSONObject().put("name", "Carro").put("trigger", car).put("steps", JSONArray().put(whenStep))
            .put("actions", JSONArray().put(JSONObject().put("kind", "open_app").put("packageName", "com.example.maps").put("label", "Mapas")))
            .put("examples", JSONArray().put(JSONObject().put("input", JSONObject().put("device_name", "Carro"))))
        RoutineJson.validate(draft, emptySet())
    }

    @Test
    fun `accepts the calendar trigger and the conversation reply`() {
        val draft = JSONObject().put("name", "Antes da reunião")
            .put("trigger", JSONObject().put("kind", "calendar").put("minutesBefore", 15))
            .put("actions", JSONArray().put(JSONObject().put("kind", "ask_agent").put("prompt", "Prepare a reunião {input.event_title}.").put("reply", "conversation")))
        val clean = RoutineJson.validate(draft, emptySet())
        assertEquals(15, clean.getJSONObject("trigger").getInt("minutesBefore"))
        assertEquals("conversation", clean.getJSONArray("actions").getJSONObject(0).getString("reply"))
    }

    @Test
    fun `accepts the feed reply (ADR 0030)`() {
        val draft = JSONObject().put("name", "Resumo da manhã")
            .put("trigger", JSONObject().put("kind", "time").put("at", "08:00"))
            .put("actions", JSONArray().put(JSONObject().put("kind", "ask_agent").put("prompt", "Escreva o resumo da manhã.").put("reply", "feed")))
        val clean = RoutineJson.validate(draft, emptySet())
        assertEquals("feed", clean.getJSONArray("actions").getJSONObject(0).getString("reply"))
    }

    @Test
    fun `keys a notification firing by routine, notification_id and posted_at (issue 28)`() {
        val id = EngineRules.notificationDedupeKey("0|com.bank|7|null|10123", 1_765_000_000_000)
        assertEquals("0|com.bank|7|null|10123|1765000000000", id)
        val purchase = EngineSignal("notification.posted", "com.bank", "Banco", 1_765_000_000_000, dedupeKey = id, cooldown = false)
        // The same notification delivered twice gives the same key, so the engine runs the routine once.
        assertEquals(EngineRules.firingKey("r1", purchase), EngineRules.firingKey("r1", purchase.copy()))
        // Each routine listening to it fires once, independently.
        assertNotEquals(EngineRules.firingKey("r1", purchase), EngineRules.firingKey("r2", purchase))
        // An update to the notification has a new posted_at and counts as new.
        val update = purchase.copy(dedupeKey = EngineRules.notificationDedupeKey("0|com.bank|7|null|10123", 1_765_000_001_000))
        assertNotEquals(EngineRules.firingKey("r1", purchase), EngineRules.firingKey("r1", update))
        // Signals that repeat on purpose are never deduplicated.
        assertNull(EngineRules.firingKey("r1", EngineSignal("wifi.connected", "Casa", "Casa", 0)))
        assertNull(EngineRules.firingKey("r1", purchase.copy(dedupeKey = "")))
    }
}
