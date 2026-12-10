package dev.edji.assistant

import org.json.JSONArray
import org.json.JSONObject

/**
 * Second check of a routine graph on the native side (ADR 0044); the first is `parseGraph` in JS. The native
 * side is the source of truth, so it never stores a shape it can't read: known kinds, valid ids, exits that exist,
 * no cycles, every node reachable, and the fields that guard safety (HTTPS only, no private hosts, wait and
 * question limits). References are checked only for existing, because JS already checked that each one comes
 * from a node that always runs before. Native steps and actions go through the same validators as a chain.
 */
object GraphJson {

    const val MAX_NODES = 30
    private const val MAX_NODE_JSON = 4000
    private const val MAX_LOOP = 50

    val STEP_KINDS = setOf("match", "extract", "number", "when", "after")
    val ACTION_KINDS = setOf("open_app", "open_url", "notify", "speak", "sound_mode", "ask_agent", "run_tool")
    val JS_KINDS = setOf(
        "condition", "switch", "foreach", "limit", "split", "json", "format", "count", "join", "replace", "math", "set_var", "get_var", "wait", "ask_user", "http", "classify", "once", "stop",
    )

    /** Fields each JS kind keeps; the rest is dropped from the clean copy. */
    private val JS_FIELDS: Map<String, Set<String>> = mapOf(
        "condition" to setOf("mode", "rows"),
        "switch" to setOf("value", "cases"),
        "foreach" to setOf("items", "max"),
        "limit" to setOf("items", "count"),
        "split" to setOf("input", "separator"),
        "json" to setOf("input", "path", "as"),
        "format" to setOf("template"),
        "count" to setOf("items"),
        "join" to setOf("items", "separator"),
        "replace" to setOf("input", "find", "with"),
        "math" to setOf("op", "a", "b"),
        "set_var" to setOf("name", "value"),
        "get_var" to setOf("name", "default"),
        "wait" to setOf("seconds", "until"),
        "ask_user" to setOf("question", "options", "timeoutMin"),
        "http" to setOf("method", "url", "body"),
        "classify" to setOf("input", "labels", "hint"),
        "once" to setOf("key", "withinMin"),
        "stop" to emptySet(),
    )

    private val OPERATORS: Map<String, Set<String>> = mapOf(
        "text" to setOf("equals", "not_equals", "contains", "not_contains", "starts_with", "ends_with", "in_list", "not_in_list", "is_empty", "not_empty"),
        "number" to setOf("equals", "not_equals", "gt", "gte", "lt", "lte", "between", "is_empty"),
        "bool" to setOf("is_true", "is_false"),
        "date" to setOf("before", "after", "is_today", "is_empty"),
    )
    private val NO_VALUE = setOf("is_empty", "not_empty", "is_true", "is_false", "is_today")
    private val ID = Regex("^[a-z][a-z0-9_]{0,39}$")
    private val TIME = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")

    /** A validated graph with what the store keeps beside it. */
    data class Checked(val graph: JSONObject, val steps: JSONArray, val actions: JSONArray, val refs: Map<String, RoutinePipeline.Type>)

    fun validate(raw: JSONObject, triggerKind: String, placeIds: Set<String>): Checked {
        val rawNodes = raw.optJSONArray("nodes") ?: fail("Não entendi o grafo da rotina.")
        if (rawNodes.length() == 0) fail("O grafo precisa de pelo menos um nó.")
        if (rawNodes.length() > MAX_NODES) fail("Um grafo pode ter no máximo $MAX_NODES nós.")
        val byId = linkedMapOf<String, JSONObject>()
        for (i in 0 until rawNodes.length()) {
            val n = rawNodes.optJSONObject(i) ?: fail("Não entendi o nó ${i + 1}.")
            val id = n.optString("id").trim()
            if (!ID.matches(id) || id == "input") fail("Cada nó precisa de um id em snake_case.")
            if (byId.put(id, n) != null) fail("O id de nó $id se repete.")
            if (n.toString().length > MAX_NODE_JSON) fail("O nó $id é grande demais.")
        }
        val start = raw.optString("start").trim()
        if (start !in byId) fail("O primeiro nó $start não existe.")

        // Exits and links.
        val edges = linkedMapOf<String, List<String>>()
        for ((id, n) in byId) {
            val kind = n.optString("kind")
            if (kind !in STEP_KINDS && kind !in ACTION_KINDS && kind !in JS_KINDS) fail("Não conheço o tipo do nó $id.")
            val exits = exitsOf(n, kind)
            val targets = mutableListOf<String>()
            fun target(v: Any?) {
                if (v == null || v == JSONObject.NULL || v == "") return
                val to = (v as? String)?.trim() ?: fail("O nó $id leva a um destino inválido.")
                if (to !in byId) fail("O nó $id leva a $to, que não existe.")
                if (to == id) fail("O grafo tem um ciclo.")
                targets.add(to)
            }
            target(n.opt("next"))
            target(n.opt("onError"))
            val branches = n.optJSONObject("branches")
            if (branches != null) {
                for (key in branches.keys()) {
                    if (key !in exits) fail("O nó $id não tem a saída $key.")
                    target(branches.opt(key))
                }
            } else if (exits.isNotEmpty()) {
                // A node that chooses may leave exits unset: they end the path.
            }
            if (kind == "foreach" && branches?.optString("each").isNullOrBlank()) fail("O laço $id precisa de uma saída each.")
            edges[id] = targets
        }

        // Order: Kahn from start; leftovers are cycles or unreachable nodes.
        val reach = mutableSetOf(start)
        val queue = ArrayDeque(listOf(start))
        while (queue.isNotEmpty()) {
            for (to in edges.getValue(queue.removeFirst())) if (reach.add(to)) queue.add(to)
        }
        for (id in byId.keys) if (id !in reach) fail("O nó $id não é alcançado a partir do primeiro.")
        val indegree = byId.keys.associateWith { 0 }.toMutableMap()
        for (list in edges.values) for (to in list) indegree[to] = indegree.getValue(to) + 1
        if (indegree.getValue(start) > 0) fail("O grafo tem um ciclo.")
        val order = mutableListOf<String>()
        val ready = ArrayDeque(listOf(start))
        while (ready.isNotEmpty()) {
            val id = ready.removeFirst()
            order.add(id)
            for (to in edges.getValue(id)) {
                indegree[to] = indegree.getValue(to) - 1
                if (indegree.getValue(to) == 0) ready.add(to)
            }
        }
        if (order.size != byId.size) fail("O grafo tem um ciclo.")

        // References any node may read: the trigger's and every node's outputs.
        val refs = RoutinePipeline.inputRefs(triggerKind).toMutableMap()
        for ((id, n) in byId) for (name in outputsOf(n, id)) refs["$id.output.$name"] = RoutinePipeline.Type.TEXT

        val cleanNodes = linkedMapOf<String, JSONObject>()
        val steps = JSONArray()
        val actions = JSONArray()
        for (id in order) {
            val n = byId.getValue(id)
            val kind = n.getString("kind")
            val body: JSONObject = when {
                kind in STEP_KINDS -> {
                    val (clean, _) = RoutinePipeline.validateSteps(JSONArray().put(stripLinks(n)), refs, placeIds, max = 1)
                    clean.getJSONObject(0).also { steps.put(JSONObject(it.toString())) }
                }
                kind in ACTION_KINDS -> {
                    val clean = RoutineJson.action(stripLinks(n), refs, graph = true)
                    actions.put(JSONObject(clean.toString()))
                    clean.put("id", id)
                }
                else -> jsNode(n, id, kind, refs)
            }
            body.put("id", id)
            n.optString("next").trim().takeIf { it.isNotEmpty() }?.let { body.put("next", it) }
            n.optString("onError").trim().takeIf { it.isNotEmpty() }?.let { body.put("onError", it) }
            n.optString("title").trim().take(40).takeIf { it.isNotEmpty() }?.let { body.put("title", it) }
            val exits = exitsOf(n, kind)
            if (exits.isNotEmpty()) {
                val given = n.optJSONObject("branches") ?: JSONObject()
                val branches = JSONObject()
                for (key in exits) branches.put(key, given.optString(key).trim().takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
                body.put("branches", branches)
            }
            cleanNodes[id] = body
        }
        // The loop body can't share nodes with what follows the loop.
        for ((id, n) in cleanNodes) {
            if (n.getString("kind") != "foreach") continue
            val body = reachFrom(n.optJSONObject("branches")?.optString("each"), edges)
            val after = reachFrom(n.optString("next").ifEmpty { null }, edges)
            if (body.any { it in after }) fail("Há nós no laço $id e também depois dele.")
        }
        val graph = JSONObject().put("start", start).put("nodes", JSONArray().also { a -> for (id in byId.keys) a.put(cleanNodes.getValue(id)) })
        return Checked(graph, steps, actions, refs)
    }

    private fun reachFrom(from: String?, edges: Map<String, List<String>>): Set<String> {
        val seen = mutableSetOf<String>()
        val stack = ArrayDeque<String>()
        if (!from.isNullOrEmpty()) stack.add(from)
        while (stack.isNotEmpty()) {
            val id = stack.removeLast()
            if (!seen.add(id)) continue
            edges[id]?.forEach { stack.add(it) }
        }
        return seen
    }

    private fun stripLinks(n: JSONObject): JSONObject {
        val copy = JSONObject(n.toString())
        copy.remove("next"); copy.remove("branches"); copy.remove("onError")
        return copy
    }

    /** Exits of a node that chooses, besides `next` and `onError`. */
    fun exitsOf(n: JSONObject, kind: String): Set<String> =
        when (kind) {
            "condition" -> setOf("true", "false")
            "switch" -> (0 until (n.optJSONArray("cases")?.length() ?: 0)).map { "case_$it" }.toSet() + "default"
            "foreach" -> setOf("each")
            "classify" -> {
                val labels = n.optJSONArray("labels") ?: JSONArray()
                (0 until labels.length()).map { labels.optString(it) }.toSet() + "default"
            }
            else -> emptySet()
        }

    /** Names a node adds as `<id>.output.<name>`. */
    private fun outputsOf(n: JSONObject, id: String): List<String> =
        when (n.optString("kind")) {
            "extract" -> RoutinePipeline.groupNames(n.optString("pattern"), id).toList()
            "number" -> listOf("value")
            "ask_agent" -> if (n.optString("reply") == "return") listOf("text") else emptyList()
            "run_tool" -> listOf("text")
            "foreach" -> listOf("item", "index", "count")
            "limit", "split" -> listOf("items")
            "count", "math" -> listOf("value")
            "json", "get_var" -> listOf("value")
            "format", "join", "replace" -> listOf("text")
            "ask_user" -> listOf("answer")
            "http" -> listOf("status", "body")
            "classify" -> listOf("label")
            else -> emptyList()
        }

    private fun jsNode(n: JSONObject, id: String, kind: String, refs: Map<String, RoutinePipeline.Type>): JSONObject {
        val out = JSONObject().put("kind", kind)
        for (key in JS_FIELDS.getValue(kind)) if (n.has(key)) out.put(key, n.get(key))
        fun ref(v: Any?, what: String) {
            if (v is JSONObject && v.has("ref") && v.getString("ref") !in refs) fail("A referência ${v.getString("ref")}, usada em $what, não existe.")
        }
        fun int(key: String, min: Int, max: Int, what: String): Int {
            val d = n.optDouble(key, Double.NaN)
            if (d.isNaN() || d % 1.0 != 0.0 || d < min || d > max) fail("$what precisa ser um inteiro de $min a $max.")
            return d.toInt()
        }
        fun strings(key: String, min: Int, max: Int, what: String): List<String> {
            val a = n.optJSONArray(key) ?: fail("$what precisam ser de $min a $max textos.")
            if (a.length() < min || a.length() > max) fail("$what precisam ser de $min a $max textos.")
            val list = (0 until a.length()).map { (a.opt(it) as? String)?.trim().orEmpty() }
            if (list.any { it.isEmpty() || it.length > 40 }) fail("$what precisam ter textos curtos.")
            if (list.toSet().size != list.size) fail("$what não podem se repetir.")
            return list
        }
        when (kind) {
            "condition" -> {
                if (n.optString("mode", "all") !in setOf("all", "any")) fail("A condição $id combina com all ou any.")
                val rows = n.optJSONArray("rows") ?: fail("A condição $id precisa de linhas.")
                if (rows.length() == 0 || rows.length() > RoutinePipeline.MAX_CONDITIONS) fail("A condição $id precisa de 1 a ${RoutinePipeline.MAX_CONDITIONS} linhas.")
                for (i in 0 until rows.length()) {
                    val r = rows.optJSONObject(i) ?: fail("Não entendi a linha ${i + 1} da condição $id.")
                    val type = r.optString("type")
                    val op = r.optString("op")
                    if (OPERATORS[type]?.contains(op) != true) fail("Na linha ${i + 1} da condição $id, o operador $op não existe para $type.")
                    ref(r.opt("field"), "a condição $id")
                    if (op !in NO_VALUE && !r.has("value")) fail("Falta o valor da linha ${i + 1} da condição $id.")
                    ref(r.opt("value"), "a condição $id")
                    ref(r.opt("value2"), "a condição $id")
                }
            }
            "switch" -> { ref(n.opt("value"), "o nó $id"); strings("cases", 1, 6, "Os casos do nó $id") }
            "foreach" -> { ref(n.opt("items"), "o laço $id"); if (n.has("max")) int("max", 1, MAX_LOOP, "O máximo do laço $id") }
            "limit" -> { ref(n.opt("items"), "o nó $id"); int("count", 1, MAX_LOOP, "O limite do nó $id") }
            "count" -> ref(n.opt("items"), "o nó $id")
            "join" -> { ref(n.opt("items"), "o nó $id"); if (n.optString("separator", ", ").length > 10) fail("O separador do nó $id tem até 10 letras.") }
            "replace" -> {
                ref(n.optJSONObject("input")?.opt("text") ?: fail("Falta o texto de entrada do nó $id."), "o nó $id")
                val find = n.optString("find")
                if (find.isEmpty() || find.length > 100 || n.optString("with").length > 100) fail("O nó $id troca um trecho de 1 a 100 letras por outro de até 100.")
            }
            "math" -> {
                if (n.optString("op") !in setOf("add", "sub", "mul", "div")) fail("O nó $id faz add, sub, mul ou div.")
                for (side in listOf("a", "b")) {
                    val v = n.opt(side)
                    if (v !is Number && v !is JSONObject) fail("Falta o valor $side do nó $id.")
                    ref(v, "o nó $id")
                }
            }
            "split", "json", "classify" -> {
                val text = n.optJSONObject("input")?.opt("text") ?: fail("Falta o texto de entrada do nó $id.")
                ref(text, "o nó $id")
                if (kind == "classify") {
                    val labels = strings("labels", 2, 8, "As categorias do nó $id")
                    if ("default" in labels) fail("\"default\" é reservado no nó $id.")
                }
                if (kind == "json" && !Regex("^[A-Za-z0-9_.\\[\\]-]{0,100}$").matches(n.optString("path"))) fail("O caminho do nó $id é inválido.")
            }
            "format" -> RoutinePipeline.template(n.optString("template"), refs, "o texto do nó $id")
            "set_var", "get_var" -> if (!ID.matches(n.optString("name"))) fail("A variável do nó $id precisa de um nome em snake_case.")
            "wait" -> {
                val hasSeconds = n.has("seconds")
                val hasUntil = n.has("until")
                if (hasSeconds == hasUntil) fail("O nó $id espera por seconds ou until, só um dos dois.")
                if (hasSeconds) int("seconds", 1, 86_400, "A espera do nó $id") else if (!TIME.matches(n.optString("until"))) fail("Horário inválido no nó $id.")
            }
            "ask_user" -> {
                RoutinePipeline.template(n.optString("question"), refs, "a pergunta do nó $id")
                strings("options", 2, 4, "As opções do nó $id")
                int("timeoutMin", 1, 1440, "O prazo do nó $id")
            }
            "http" -> {
                val url = RoutinePipeline.template(n.optString("url"), refs, "o endereço do nó $id")
                if (!Regex("^https://[^/?#\\s]+", RegexOption.IGNORE_CASE).containsMatchIn(url)) fail("O endereço do nó $id precisa começar com https://.")
                if (blockedHost(url)) fail("O nó $id não pode chamar a rede do próprio aparelho ou da casa.")
                if (n.optString("method", "GET") !in setOf("GET", "POST")) fail("O nó $id usa GET ou POST.")
            }
            "once" -> { RoutinePipeline.template(n.optString("key"), refs, "a chave do nó $id"); int("withinMin", 1, 10_080, "A janela do nó $id") }
        }
        return out
    }

    /** Hosts an HTTP node never calls: this phone, the home network and link-local addresses. */
    fun blockedHost(url: String): Boolean {
        val host = Regex("^https://([^/?#:]+)", RegexOption.IGNORE_CASE).find(url)?.groupValues?.get(1)?.lowercase().orEmpty()
        if (host.isEmpty() || host == "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return true
        if (Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(host)) {
            val p = host.split('.').map { it.toInt() }
            return p[0] == 10 || p[0] == 127 || p[0] == 0 || (p[0] == 169 && p[1] == 254) || (p[0] == 172 && p[1] in 16..31) || (p[0] == 192 && p[1] == 168) || p[0] >= 224
        }
        return host.startsWith("[") || host.contains(':')
    }

    private fun fail(reason: String): Nothing = throw IllegalArgumentException(reason)
}
