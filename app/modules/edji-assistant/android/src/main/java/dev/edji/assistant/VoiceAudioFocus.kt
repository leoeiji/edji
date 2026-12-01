package dev.edji.assistant

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager

/**
 * The audio focus of a voice session: whatever is playing pauses, and resumes
 * when the focus is given back. Transient and exclusive, as the mic needs: no
 * ducking, and other apps are told not to make noise meanwhile. Apps that
 * ignore audio focus keep playing.
 */
object VoiceAudioFocus {
    fun hold(context: Context): AudioFocusHold {
        val audio = context.getSystemService(AudioManager::class.java)
        val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            // Nothing to stop if the focus is taken from us: the session plays no sound.
            .setOnAudioFocusChangeListener {}
            .build()
        return AudioFocusHold(
            request = {
                val granted = audio?.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
                if (!granted) AssistantLog.log("áudio: foco negado; a mídia continua tocando")
                granted
            },
            abandon = { audio?.abandonAudioFocusRequest(focus) },
        )
    }
}
