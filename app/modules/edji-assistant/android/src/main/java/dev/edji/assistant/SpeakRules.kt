package dev.edji.assistant

/**
 * When the `speak` action may talk (ADR 0021). Plain Kotlin, tested on the
 * JVM; [Speaker] reads the device and asks here.
 *
 * - Never during a call.
 * - `headset`: only through a headset, earbuds or the car; never the phone's speaker.
 * - `any`: the speaker too, but not with the phone on silent or vibrate.
 */
object SpeakRules {

    data class Device(val inCall: Boolean, val privateOutput: Boolean, val ringerNormal: Boolean)

    /** Why it stays quiet, in Portuguese for the run log, or null when it may talk. */
    fun quietReason(route: String, device: Device): String? =
        when {
            device.inCall -> "Em ligação: não falou"
            route == "headset" && !device.privateOutput -> "Sem fone ou carro conectado: não falou"
            route == "any" && !device.privateOutput && !device.ringerNormal -> "Celular no silencioso: não falou"
            else -> null
        }

    /** [text] cut to what one spoken notice should take. */
    fun clip(text: String, max: Int = RoutineJson.MAX_SPEAK_LENGTH): String {
        val t = text.trim().replace(Regex("\\s+"), " ")
        return if (t.length <= max) t else t.take(max - 1).trimEnd() + "…"
    }

    /** One voice of a speech engine, as [pickVoice] needs it. */
    data class VoiceInfo(
        val name: String,
        val language: String,
        val country: String,
        val quality: Int,
        val latency: Int,
        val network: Boolean,
        val installed: Boolean,
    )

    /**
     * The best Brazilian Portuguese voice that works offline (ADR 0024):
     * installed, no network, highest quality, then lowest latency. Null when
     * the engine has none; the engine's default for pt-BR is used then.
     * Engines leave the voice unchosen otherwise, which is much of why the
     * default sounded robotic.
     */
    fun pickVoice(voices: List<VoiceInfo>): VoiceInfo? =
        voices
            .filter { it.language.lowercase() in PT && it.country.uppercase() in BR && it.installed && !it.network }
            .sortedWith(compareByDescending<VoiceInfo> { it.quality }.thenBy { it.latency }.thenBy { it.name })
            .firstOrNull()

    private val PT = setOf("pt", "por")
    private val BR = setOf("BR", "BRA")

    /** Where the voice comes from: a device engine's package ("" = the system default) or [CLOUD]. */
    const val CLOUD = "cloud"

    /**
     * How long a cloud voice may take, from the firing to the audio playing,
     * before the device engine speaks instead. A notice late by more than
     * this is worse than a plainer voice.
     */
    const val CLOUD_DEADLINE_MS = 8_000L

    /**
     * Claims of cloud notices (ADR 0024): whoever claims [id] first speaks it,
     * the cloud audio or the device fallback; the other does nothing. Plain
     * Kotlin, so the race is tested on the JVM.
     */
    class Claims {
        private val open = mutableSetOf<String>()

        @Synchronized fun open(id: String) { open.add(id) }

        /** True only for the first caller, and only for an [open] id. */
        @Synchronized fun claim(id: String): Boolean = open.remove(id)
    }
}
