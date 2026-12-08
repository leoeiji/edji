package dev.edji.assistant

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** The voice chosen in Configurações → Voz (ADR 0024). */
data class SpeechConfig(
    /** A device engine's package, "" for the system default, or [SpeakRules.CLOUD]. */
    val engine: String,
    /** Device engine used when the cloud voice can't play in time. */
    val fallback: String,
    /** OpenRouter speech model and voice, for [SpeakRules.CLOUD]. */
    val cloudModel: String,
    val cloudVoice: String,
)

/**
 * The `speak` action (ADR 0021, 0024). On the device: the chosen engine
 * (Samsung, Google...) with its best offline pt-BR voice. In the cloud: JS
 * fetches the audio from OpenRouter and hands a file to [playCloud]; if it
 * isn't playing within [SpeakRules.CLOUD_DEADLINE_MS], the fallback engine
 * speaks instead. Both play as navigation guidance, so the car plays them and
 * music ducks instead of stopping. Notices queue; the focus is given back when
 * the last one ends. Never on the main thread.
 *
 * Not verified on a device: routing to the car, speaking with the app closed,
 * and the cloud path's timing.
 */
object Speaker {

    private const val INIT_TIMEOUT_MS = 3_000L
    private const val PREFS = "edji-speech"
    private val LOCALE = Locale("pt", "BR")

    private var tts: TextToSpeech? = null
    private var ttsEngine: String? = null
    private val pending = AtomicInteger(0)
    private var focus: AudioFocusRequest? = null
    private val claims = SpeakRules.Claims()
    private val main = Handler(Looper.getMainLooper())

    private val attributes: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    // Settings

    fun config(context: Context): SpeechConfig {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return SpeechConfig(
            engine = p.getString("engine", "").orEmpty(),
            fallback = p.getString("fallback", "").orEmpty(),
            cloudModel = p.getString("cloud_model", "").orEmpty(),
            cloudVoice = p.getString("cloud_voice", "").orEmpty(),
        )
    }

    fun setConfig(context: Context, c: SpeechConfig) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("engine", c.engine)
            // The fallback is always a device engine.
            .putString("fallback", c.fallback.takeIf { it != SpeakRules.CLOUD }.orEmpty())
            .putString("cloud_model", c.cloudModel)
            .putString("cloud_voice", c.cloudVoice)
            .apply()
        AssistantLog.log("voz: motor ${c.engine.ifEmpty { "padrão" }}")
    }

    /** Speech engines installed on the device: package and the name people see. */
    fun engines(context: Context): List<Map<String, String>> {
        val pm = context.packageManager
        return pm.queryIntentServices(Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), 0)
            .map { mapOf("name" to it.serviceInfo.packageName, "label" to it.loadLabel(pm).toString()) }
            .distinctBy { it["name"] }
            .sortedBy { it["label"] }
    }

    // Speaking

    /** The routine action on a device engine: the chosen one, or the fallback when the cloud is chosen. */
    @Synchronized
    fun speak(context: Context, text: String, route: String): ActionOutcome {
        val c = config(context)
        return speakOnDevice(context, text, route, if (c.engine == SpeakRules.CLOUD) c.fallback else c.engine)
    }

    /**
     * A cloud notice was queued for JS as [id]: if it isn't claimed within
     * the deadline (JS slow, offline, dead), the fallback engine speaks it.
     */
    fun awaitCloud(context: Context, id: String, text: String, route: String) {
        val app = context.applicationContext
        claims.open(id)
        main.postDelayed({
            if (claims.claim(id)) {
                AssistantLog.log("voz: nuvem atrasou; falou no aparelho")
                RoutineEngine.post { speakOnDevice(app, text, route, config(app).fallback) }
            }
        }, SpeakRules.CLOUD_DEADLINE_MS)
    }

    /** JS has the cloud audio of [id] in [path]. Plays it unless the deadline already passed. */
    fun playCloud(context: Context, id: String, path: String, route: String): String {
        val file = File(path)
        if (!claims.claim(id)) {
            file.delete()
            return "late"
        }
        quiet(context, route)?.let {
            file.delete()
            return it
        }
        return if (play(context.applicationContext, file)) "played" else "failed"
    }

    /** JS couldn't get the cloud audio of [id]: the fallback speaks now, if the deadline hasn't already. */
    fun fallbackCloud(context: Context, id: String, text: String, route: String): String {
        if (!claims.claim(id)) return "late"
        return speakOnDevice(context, text, route, config(context).fallback).detail
    }

    // Spoken replies of the voice session

    fun replyConfig(context: Context): SpeakRules.ReplyConfig {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return SpeakRules.ReplyConfig(
            enabled = p.getBoolean("reply_enabled", false),
            speaker = p.getBoolean("reply_speaker", false),
            devices = p.getStringSet("reply_devices", emptySet()).orEmpty().toSet(),
        )
    }

    fun setReplyConfig(context: Context, c: SpeakRules.ReplyConfig) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean("reply_enabled", c.enabled)
            .putBoolean("reply_speaker", c.speaker)
            .putStringSet("reply_devices", c.devices)
            .apply()
    }

    /**
     * Reads the voice session's final reply aloud when the person chose so and
     * the sound is leaving through an allowed route ([SpeakRules.replyReason]).
     * Uses the device engine (the fallback when the cloud voice is chosen).
     * Call off the main thread.
     */
    fun speakReply(context: Context, reply: String) {
        val app = context.applicationContext
        // A cloud voice is fetched by JS, which plays it or hands the text back to [speakReplyOnDevice].
        if (cloudReply(app)) return
        replyQuiet(app)?.let { return AssistantLog.log("voz: resposta: $it") }
        val c = config(app)
        val out = speakOnDevice(app, SpeakRules.spoken(reply), "preview", if (c.engine == SpeakRules.CLOUD) c.fallback else c.engine)
        AssistantLog.log("voz: resposta: ${out.detail}")
    }

    /** Whether replies are read by the cloud voice (JS fetches it) rather than a device engine. */
    fun cloudReply(context: Context): Boolean {
        val c = config(context)
        return replyConfig(context).enabled && c.engine == SpeakRules.CLOUD && c.cloudModel.isNotEmpty()
    }

    /** Why a reply stays unspoken now (off, route, call), or null. */
    fun replyQuiet(context: Context): String? {
        val audio = context.getSystemService(AudioManager::class.java)
        return SpeakRules.replyReason(
            replyConfig(context),
            output(audio),
            inCall = audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION,
            ringerNormal = audio.ringerMode == AudioManager.RINGER_MODE_NORMAL,
        )
    }

    /** Plays the cloud audio of a reply that JS fetched, if the route still allows it: `played`, `failed` or why it stayed quiet. */
    fun playReply(context: Context, path: String): String {
        val file = File(path)
        val app = context.applicationContext
        replyQuiet(app)?.let {
            file.delete()
            return it
        }
        return if (play(app, file)) "played" else "failed"
    }

    /** The cloud voice failed: the device fallback reads [reply]. Call off the main thread. */
    fun speakReplyOnDevice(context: Context, reply: String): String {
        val app = context.applicationContext
        replyQuiet(app)?.let { return it }
        return speakOnDevice(app, SpeakRules.spoken(reply), "preview", config(app).fallback).detail
    }

    /** Cuts the speech now (a new turn, the session closing). */
    @Synchronized
    fun stop() {
        tts?.stop()
    }

    /** "Ouvir exemplo" with a device engine: ignores the route, the person is holding the phone. */
    @Synchronized
    fun preview(context: Context, engine: String, text: String): String =
        speakOnDevice(context, text, "preview", engine).detail

    /** "Ouvir exemplo" of a cloud voice already fetched by JS. */
    fun previewFile(context: Context, path: String): Boolean = play(context.applicationContext, File(path))

    @Synchronized
    private fun speakOnDevice(context: Context, text: String, route: String, engine: String): ActionOutcome {
        val app = context.applicationContext
        val audio = app.getSystemService(AudioManager::class.java)
        if (route != "preview") quiet(app, route)?.let { return ActionOutcome("done", it) }
        val clipped = SpeakRules.clip(text)
        if (clipped.isEmpty()) return ActionOutcome("failed", "Nada para falar")
        val tts = engine(app, engine) ?: return ActionOutcome("failed", "Sem voz em português no aparelho")
        if (pending.getAndIncrement() == 0) requestFocus(audio)
        val result = tts.speak(clipped, TextToSpeech.QUEUE_ADD, null, UUID.randomUUID().toString())
        if (result != TextToSpeech.SUCCESS) {
            finished(audio)
            return ActionOutcome("failed", "A voz do aparelho falhou")
        }
        return ActionOutcome("done", "Falou")
    }

    /** Why a notice stays quiet now ([SpeakRules]), or null. */
    fun quiet(context: Context, route: String): String? {
        val audio = context.getSystemService(AudioManager::class.java)
        val device = SpeakRules.Device(
            inCall = audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION,
            privateOutput = privateOutput(audio),
            ringerNormal = audio.ringerMode == AudioManager.RINGER_MODE_NORMAL,
        )
        return SpeakRules.quietReason(route, device)
    }

    /** Plays an audio file with the notice's attributes and focus; deletes it when done. */
    private fun play(context: Context, file: File): Boolean {
        val audio = context.getSystemService(AudioManager::class.java)
        return try {
            val player = MediaPlayer()
            player.setAudioAttributes(attributes)
            player.setDataSource(file.path)
            player.prepare()
            if (pending.getAndIncrement() == 0) requestFocus(audio)
            val done = {
                player.release()
                file.delete()
                finished(audio)
            }
            player.setOnCompletionListener { done() }
            player.setOnErrorListener { _, _, _ -> done(); true }
            player.start()
            true
        } catch (e: Exception) {
            AssistantLog.log("voz: áudio da nuvem não tocou: ${e.javaClass.simpleName}")
            file.delete()
            false
        }
    }

    /**
     * The engine [pkg] ("" = system default), started once and kept until
     * another is chosen, with its best offline pt-BR voice. Null when it
     * can't speak Portuguese.
     */
    private fun engine(context: Context, pkg: String): TextToSpeech? {
        tts?.let { if (ttsEngine == pkg) return it }
        tts?.shutdown()
        tts = null
        val latch = CountDownLatch(1)
        var status = TextToSpeech.ERROR
        val listener = TextToSpeech.OnInitListener { s ->
            status = s
            latch.countDown()
        }
        val created = if (pkg.isEmpty()) TextToSpeech(context, listener) else TextToSpeech(context, listener, pkg)
        if (!latch.await(INIT_TIMEOUT_MS, TimeUnit.MILLISECONDS) || status != TextToSpeech.SUCCESS) {
            created.shutdown()
            AssistantLog.log("voz: TTS ${pkg.ifEmpty { "padrão" }} não iniciou")
            return null
        }
        val lang = created.setLanguage(LOCALE)
        if (lang == TextToSpeech.LANG_MISSING_DATA || lang == TextToSpeech.LANG_NOT_SUPPORTED) {
            created.shutdown()
            AssistantLog.log("voz: sem pt-BR em ${pkg.ifEmpty { "padrão" }}")
            return null
        }
        bestVoice(created)
        created.setAudioAttributes(attributes)
        val audio = context.getSystemService(AudioManager::class.java)
        created.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = finished(audio)
            override fun onStop(utteranceId: String?, interrupted: Boolean) = finished(audio)
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = finished(audio)
        })
        tts = created
        ttsEngine = pkg
        return created
    }

    private fun bestVoice(tts: TextToSpeech) {
        val voices = try {
            tts.voices.orEmpty().toList()
        } catch (e: Exception) {
            emptyList()
        }
        val infos = voices.map { v ->
            SpeakRules.VoiceInfo(
                name = v.name,
                language = v.locale.language,
                country = v.locale.country,
                quality = v.quality,
                latency = v.latency,
                network = v.isNetworkConnectionRequired,
                installed = TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in v.features.orEmpty(),
            )
        }
        val pick = SpeakRules.pickVoice(infos) ?: return
        voices.firstOrNull { it.name == pick.name }?.let {
            tts.voice = it
            AssistantLog.log("voz: ${pick.name} (qualidade ${pick.quality})")
        }
    }

    private fun requestFocus(audio: AudioManager) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(attributes)
            .setOnAudioFocusChangeListener {}
            .build()
        focus = request
        audio.requestAudioFocus(request)
    }

    private fun finished(audio: AudioManager) {
        if (pending.decrementAndGet() > 0) return
        pending.set(0)
        focus?.let { audio.abandonAudioFocusRequest(it) }
        focus = null
    }

    private fun output(audio: AudioManager): SpeakRules.Output {
        val bt = mutableSetOf(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) bt += AudioDeviceInfo.TYPE_BLE_HEADSET
        val outs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        val addresses = outs.filter { it.type in bt }.mapNotNull { it.address.takeIf { a -> a.isNotEmpty() } }.toSet()
        val anyBt = outs.any { it.type in bt }
        // A Bluetooth output without a readable address counts as unknown: matches only "any device".
        val set = if (anyBt && addresses.isEmpty()) setOf("?") else addresses
        return SpeakRules.Output(set, privateOutput(audio) && !anyBt)
    }

    /** Whether sound leaves through a headset, earbuds, a hearing aid or the car, not the phone's speaker. */
    private fun privateOutput(audio: AudioManager): Boolean {
        val types = mutableSetOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_HEARING_AID,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            types += AudioDeviceInfo.TYPE_BLE_HEADSET
            types += AudioDeviceInfo.TYPE_BLE_SPEAKER
        }
        return audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in types }
    }
}
