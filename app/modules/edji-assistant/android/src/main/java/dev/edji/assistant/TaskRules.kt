package dev.edji.assistant

/** Pure rules of the JS task service (ADR 0031), tested on the JVM. */
object TaskRules {
    /** A plain task: long enough for a model reply; the voice session gives up earlier on its own. */
    const val TIMEOUT_MS = 60_000L

    /** A Feed firing in the foreground service: a deep search and the post, with room to finish. */
    const val LONG_TIMEOUT_MS = 330_000L

    fun timeoutMs(long: Boolean): Long = if (long) LONG_TIMEOUT_MS else TIMEOUT_MS

    /** An `ask_agent` firing that writes a Feed post, and a graph run (it may call the agent and the network), get the foreground service. */
    fun isLong(kind: String, reply: String): Boolean = kind == "graph" || (kind == "ask_agent" && reply == "feed")
}
