package dev.edji.assistant

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The `speak` action (ADR 0021): the system text-to-speech in Portuguese,
 * on the device, without network. It plays as navigation guidance, so the car
 * plays it and music ducks instead of stopping. Notices queue; the focus is
 * given back when the last one ends. Runs on the engine thread, never main.
 *
 * Not verified on a device: routing to the car and speaking with the app closed.
 */
object Speaker {

    private const val INIT_TIMEOUT_MS = 3_000L
    private val LOCALE = Locale("pt", "BR")

    private var tts: TextToSpeech? = null
    private var ready = false
    private val pending = AtomicInteger(0)
    private var focus: AudioFocusRequest? = null

    private val attributes: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    /** Speaks [text] if [route] allows it now. */
    @Synchronized
    fun speak(context: Context, text: String, route: String): ActionOutcome {
        val app = context.applicationContext
        val audio = app.getSystemService(AudioManager::class.java)
        val device = SpeakRules.Device(
            inCall = audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION,
            privateOutput = privateOutput(audio),
            ringerNormal = audio.ringerMode == AudioManager.RINGER_MODE_NORMAL,
        )
        SpeakRules.quietReason(route, device)?.let { return ActionOutcome("done", it) }
        val clipped = SpeakRules.clip(text)
        if (clipped.isEmpty()) return ActionOutcome("failed", "Nada para falar")
        val engine = engine(app) ?: return ActionOutcome("failed", "Sem voz em português no aparelho")
        if (pending.getAndIncrement() == 0) requestFocus(audio)
        val result = engine.speak(clipped, TextToSpeech.QUEUE_ADD, null, UUID.randomUUID().toString())
        if (result != TextToSpeech.SUCCESS) {
            finished(audio)
            return ActionOutcome("failed", "A voz do aparelho falhou")
        }
        return ActionOutcome("done", "Falou")
    }

    /** The engine, started once and kept; null when there is no Portuguese voice. */
    private fun engine(context: Context): TextToSpeech? {
        tts?.let { if (ready) return it }
        val latch = CountDownLatch(1)
        var status = TextToSpeech.ERROR
        val created = TextToSpeech(context) { s ->
            status = s
            latch.countDown()
        }
        if (!latch.await(INIT_TIMEOUT_MS, TimeUnit.MILLISECONDS) || status != TextToSpeech.SUCCESS) {
            created.shutdown()
            AssistantLog.log("voz: TTS não iniciou")
            return null
        }
        val lang = created.setLanguage(LOCALE)
        if (lang == TextToSpeech.LANG_MISSING_DATA || lang == TextToSpeech.LANG_NOT_SUPPORTED) {
            created.shutdown()
            AssistantLog.log("voz: sem pt-BR no TTS")
            return null
        }
        created.setAudioAttributes(attributes)
        val audio = context.getSystemService(AudioManager::class.java)
        created.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = finished(audio)
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = finished(audio)
        })
        tts = created
        ready = true
        return created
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
