package dev.edji.assistant

import android.content.Context
import android.content.Intent
import android.speech.RecognitionService

/**
 * Which recognizer listens in the voice session (ADR 0026): "" is the
 * automatic choice of before (on-device, then another app's service), a
 * flattened component is one service picked by the person, and [CLOUD] is a
 * transcription model on OpenRouter, with the on-device recognizer as fallback.
 */
object SttSettings {

    const val CLOUD = "cloud"
    private const val PREFS = "edji-stt"

    data class Config(val engine: String, val cloudModel: String) {
        val cloud: Boolean get() = engine == CLOUD && cloudModel.isNotEmpty()
    }

    fun config(context: Context): Config {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return Config(p.getString("engine", "").orEmpty(), p.getString("cloud_model", "").orEmpty())
    }

    fun setConfig(context: Context, engine: String, cloudModel: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("engine", engine).putString("cloud_model", cloudModel).apply()
        AssistantLog.log("stt: motor ${engine.ifEmpty { "automático" }}")
    }

    /** Recognition services of other apps: flattened component and the name people see. Never Edji's stub. */
    fun recognizers(context: Context): List<Map<String, String>> {
        val pm = context.packageManager
        @Suppress("DEPRECATION")
        return pm.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
            .filter { it.serviceInfo.packageName != context.packageName }
            .map {
                val component = android.content.ComponentName(it.serviceInfo.packageName, it.serviceInfo.name)
                mapOf("name" to component.flattenToShortString(), "label" to it.loadLabel(pm).toString())
            }
            .distinctBy { it["name"] }
            .sortedBy { it["label"] }
    }
}
