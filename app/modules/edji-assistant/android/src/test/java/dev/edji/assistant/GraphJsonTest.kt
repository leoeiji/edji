package dev.edji.assistant

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class GraphJsonTest {

    private fun node(id: String, kind: String, next: String? = null, build: JSONObject.() -> Unit = {}): JSONObject =
        JSONObject().put("id", id).put("kind", kind).also { n -> next?.let { n.put("next", it) }; n.build() }

    private fun graph(start: String, vararg nodes: JSONObject) = JSONObject().put("start", start).put("nodes", JSONArray(nodes.toList()))

    private fun reason(g: JSONObject, trigger: String = "notification"): String? =
        try {
            GraphJson.validate(g, trigger, emptySet())
            null
        } catch (e: IllegalArgumentException) {
            e.message
        }

    private val notify = node("avisar", "notify") { put("text", "Oi {input.notification_title}") }

    @Test
    fun `accepts a branch with a condition and derives steps and actions`() {
        val cond = node("urgente", "condition") {
            put("mode", "all")
            put(
                "rows",
                JSONArray().put(
                    JSONObject().put("field", JSONObject().put("ref", "input.notification_title")).put("type", "text").put("op", "contains").put("value", "urgente"),
                ),
            )
            put("branches", JSONObject().put("true", "avisar"))
        }
        val checked = GraphJson.validate(graph("urgente", cond, notify), "notification", emptySet())
        assertEquals(0, checked.steps.length())
        assertEquals(1, checked.actions.length())
        assertEquals("avisar", checked.graph.getJSONArray("nodes").getJSONObject(1).getString("id"))
        // The unset exit is kept as null so JS ends that path.
        assertTrue(checked.graph.getJSONArray("nodes").getJSONObject(0).getJSONObject("branches").isNull("false"))
    }

    @Test
    fun `rejects cycles, strays and missing targets`() {
        assertEquals("O nó a leva a b, que não existe.", reason(graph("a", node("a", "stop", "b"))))
        assertEquals("O grafo tem um ciclo.", reason(graph("a", node("a", "stop", "b"), node("b", "stop", "a"))))
        assertEquals("O nó solto não é alcançado a partir do primeiro.", reason(graph("a", node("a", "stop"), node("solto", "stop"))))
        assertEquals("O primeiro nó x não existe.", reason(graph("x", node("a", "stop"))))
    }

    @Test
    fun `rejects unknown kinds and repeated ids`() {
        assertEquals("Não conheço o tipo do nó a.", reason(graph("a", node("a", "teleport"))))
        assertEquals("O id de nó a se repete.", reason(graph("a", node("a", "stop"), node("a", "stop"))))
    }

    @Test
    fun `http only goes to https and never to the home network`() {
        fun http(url: String) = graph("h", node("h", "http") { put("method", "GET"); put("url", url) })
        assertEquals("O endereço do nó h precisa começar com https://.", reason(http("http://example.com")))
        assertEquals("O nó h não pode chamar a rede do próprio aparelho ou da casa.", reason(http("https://192.168.0.10/x")))
        assertEquals("O nó h não pode chamar a rede do próprio aparelho ou da casa.", reason(http("https://localhost/x")))
        assertEquals(null, reason(http("https://api.exemplo.com/x")))
    }

    @Test
    fun `blocks private hosts`() {
        assertTrue(GraphJson.blockedHost("https://10.0.0.1"))
        assertTrue(GraphJson.blockedHost("https://172.20.1.1"))
        assertTrue(GraphJson.blockedHost("https://169.254.169.254/latest"))
        assertTrue(GraphJson.blockedHost("https://impressora.local"))
        assertTrue(!GraphJson.blockedHost("https://172.32.0.1"))
        assertTrue(!GraphJson.blockedHost("https://example.com"))
    }

    @Test
    fun `a wait takes seconds or until, not both`() {
        assertEquals("O nó w espera por seconds ou until, só um dos dois.", reason(graph("w", node("w", "wait") { put("seconds", 5); put("until", "08:00") })))
        assertEquals(null, reason(graph("w", node("w", "wait", "avisar") { put("seconds", 5) }, notify)))
    }

    @Test
    fun `a graph draft goes through the routine validation with its derived lists`() {
        val draft = JSONObject().put("name", "Grafo").put("trigger", JSONObject().put("kind", "notification").put("packageName", "com.whatsapp").put("appLabel", "WhatsApp"))
            .put("graph", graph("avisar", notify))
        val clean = RoutineJson.validate(draft, emptySet())
        assertEquals(1, clean.getJSONArray("actions").length())
        assertEquals("avisar", clean.getJSONObject("graph").getString("start"))
    }
}
