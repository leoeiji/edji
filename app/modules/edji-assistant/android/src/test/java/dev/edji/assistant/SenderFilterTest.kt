package dev.edji.assistant

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Who sent a notification, the trigger's `senders` and the `speak` action (ADR 0021). Names are made up. */
class SenderFilterTest {

    private fun trigger(vararg senders: String) =
        JSONObject().put("kind", "notification").put("packageName", "com.example.chat").put("appLabel", "Chat")
            .apply { if (senders.isNotEmpty()) put("senders", JSONArray(senders.toList())) }

    private fun signal(sender: String) =
        EngineSignal("notification.posted", "com.example.chat", "Chat", 0, mapOf("notification_sender" to sender, "notification_message" to "oi"))

    private val speak = JSONObject().put("kind", "speak").put("text", "{input.notification_sender} disse: {input.notification_message}")

    private fun draft(trigger: JSONObject, actions: List<JSONObject> = listOf(speak), examples: List<JSONObject> = emptyList()) =
        JSONObject().put("name", "Ler no carro").put("trigger", trigger).put("steps", JSONArray())
            .put("actions", JSONArray(actions)).put("examples", JSONArray(examples))

    private fun example(sender: String, skip: Boolean = false) =
        JSONObject().put("input", JSONObject().put("notification_sender", sender).put("notification_message", "chego às 8")).apply { if (skip) put("skip", true) }

    @Test
    fun `the newest MessagingStyle sender wins over the title`() =
        assertEquals("Ana Clara" to "", NotificationText.sender("Ana Clara", "2 mensagens", null, isGroup = false))

    @Test
    fun `in a group without a message sender, the title prefix is dropped`() {
        assertEquals("Bruno" to "Família", NotificationText.sender(null, "Família: Bruno", "Família", isGroup = true))
        assertEquals("Bruno" to "Família", NotificationText.sender(null, "Família (3 mensagens): Bruno", "Família", isGroup = true))
        assertEquals("Bruno" to "Família", NotificationText.sender(" Bruno ", "Família: Bruno", "Família", isGroup = true))
    }

    @Test
    fun `outside a group the title is the sender and there is no conversation`() =
        assertEquals("Ana" to "", NotificationText.sender(null, "Ana", "ignorado", isGroup = false))

    @Test
    fun `sender names match whole words, ignoring case and accents`() {
        assertTrue(NotificationText.senderMatches(listOf("Ana"), "Ana Clara ❤️"))
        assertTrue(NotificationText.senderMatches(listOf("joao"), "João Pedro"))
        assertTrue(NotificationText.senderMatches(listOf("ANA CLARA"), "ana clara"))
        assertFalse(NotificationText.senderMatches(listOf("Ana"), "Mariana"))
        assertFalse(NotificationText.senderMatches(listOf("Ana"), ""))
        assertTrue(NotificationText.senderMatches(listOf("Bruno", "Ana"), "Ana"))
        assertTrue(NotificationText.senderMatches(emptyList(), "qualquer um"))
    }

    @Test
    fun `a trigger with senders fires only for them`() {
        assertTrue(EngineRules.triggerMatches(trigger("Ana"), "r1", signal("Ana Clara")))
        assertFalse(EngineRules.triggerMatches(trigger("Ana"), "r1", signal("Chefe")))
        assertTrue(EngineRules.triggerMatches(trigger(), "r1", signal("Chefe")))
        assertFalse(EngineRules.triggerMatches(trigger("Ana"), "r1", signal("Ana").copy(subject = "com.other")))
    }

    @Test
    fun `validation keeps senders and speak, and fills the default route`() {
        val clean = RoutineJson.validate(draft(trigger(" Ana ", "Ana", "Bruno")), emptySet())
        assertEquals(JSONArray(listOf("Ana", "Bruno")).toString(), clean.getJSONObject("trigger").getJSONArray("senders").toString())
        val action = clean.getJSONArray("actions").getJSONObject(0)
        assertEquals("headset", action.getString("route"))
        val any = RoutineJson.validate(draft(trigger(), listOf(JSONObject(speak.toString()).put("route", "any"))), emptySet())
        assertEquals("any", any.getJSONArray("actions").getJSONObject(0).getString("route"))
        assertFalse(RoutineJson.validate(draft(trigger()), emptySet()).getJSONObject("trigger").has("senders"))
    }

    @Test
    fun `validation rejects bad senders and bad speak actions`() {
        assertThrows(IllegalArgumentException::class.java) { RoutineJson.validate(draft(trigger(*Array(11) { "P$it" })), emptySet()) }
        assertThrows(IllegalArgumentException::class.java) { RoutineJson.validate(draft(trigger(" ")), emptySet()) }
        assertThrows(IllegalArgumentException::class.java) {
            RoutineJson.validate(draft(trigger(), listOf(JSONObject(speak.toString()).put("route", "speaker"))), emptySet())
        }
        assertThrows(IllegalArgumentException::class.java) {
            RoutineJson.validate(draft(trigger(), listOf(JSONObject().put("kind", "speak").put("text", "{input.nope}"))), emptySet())
        }
    }

    @Test
    fun `examples and dry runs apply the senders`() {
        assertNull(reason(draft(trigger("Ana"), examples = listOf(example("Ana"), example("Chefe", skip = true)))))
        assertTrue(reason(draft(trigger("Ana"), examples = listOf(example("Chefe"))))!!.contains("remetente"))
        val routine = RoutineJson.validate(draft(trigger("Ana")), emptySet())
        val results = RoutineJson.test(
            routine,
            listOf("a" to mapOf("notification_sender" to "Ana", "notification_message" to "oi"), "b" to mapOf("notification_sender" to "Chefe")),
        )
        @Suppress("UNCHECKED_CAST")
        val action = (results[0]["actions"] as List<Map<String, Any?>>)[0]
        assertEquals(mapOf("kind" to "speak", "text" to "Ana disse: oi"), action)
        assertEquals("skip", results[1]["outcome"])
        assertEquals(RoutineJson.SENDER_STEP, results[1]["step"])
    }

    @Test
    fun `speak stays quiet in a call, on the speaker for headset, and on silent for any`() {
        val car = SpeakRules.Device(inCall = false, privateOutput = true, ringerNormal = false)
        val speaker = SpeakRules.Device(inCall = false, privateOutput = false, ringerNormal = true)
        assertNull(SpeakRules.quietReason("headset", car))
        assertNull(SpeakRules.quietReason("any", car))
        assertTrue(SpeakRules.quietReason("headset", speaker)!!.contains("Sem fone"))
        assertNull(SpeakRules.quietReason("any", speaker))
        assertTrue(SpeakRules.quietReason("any", speaker.copy(ringerNormal = false))!!.contains("silencioso"))
        assertTrue(SpeakRules.quietReason("any", car.copy(inCall = true))!!.contains("ligação"))
    }

    @Test
    fun `a long notice is clipped`() {
        assertEquals("oi tudo bem", SpeakRules.clip("  oi\n tudo   bem "))
        val clipped = SpeakRules.clip("a".repeat(400))
        assertEquals(RoutineJson.MAX_SPEAK_LENGTH, clipped.length)
        assertTrue(clipped.endsWith("…"))
    }

    private fun reason(d: JSONObject): String? =
        try {
            RoutineJson.validate(d, emptySet())
            null
        } catch (e: IllegalArgumentException) {
            e.message
        }
}
