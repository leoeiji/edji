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
}
