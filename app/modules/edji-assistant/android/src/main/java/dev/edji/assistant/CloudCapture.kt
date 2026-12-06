package dev.edji.assistant

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Records one turn for the cloud recognizer (ADR 0026): 16 kHz mono 16-bit
 * PCM to a file in the cache, until [SilenceDetector] says the person
 * stopped. No text while speaking: the transcription comes at the end. The
 * file is the session's: it deletes it after the transcription or the fallback.
 *
 * Callbacks arrive on the main thread. Call [stop] to end early, [destroy] to drop it.
 */
class CloudCapture(private val context: Context, private val listener: Listener) {

    interface Listener {
        fun onReady() {}
        fun onRms(rmsDb: Float) {}
        /** The recording, or null when nobody spoke. */
        fun onRecorded(file: File?)
        fun onError(code: Int, name: String)
    }

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var running = false
    @Volatile private var dropped = false
    private var thread: Thread? = null

    @SuppressLint("MissingPermission") // The session checks RECORD_AUDIO before listening.
    fun start() {
        val minBuffer = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val record = try {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuffer, FRAME_SAMPLES * 4))
        } catch (e: Exception) {
            listener.onError(3, "AUDIO")
            return
        }
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            listener.onError(3, "AUDIO")
            return
        }
        val file = File(context.cacheDir, "stt-${System.currentTimeMillis()}.pcm")
        running = true
        thread = Thread({ loop(record, file) }, "edji-cloud-capture").also { it.start() }
    }

    /** Ends now and hands over what was recorded. */
    fun stop() {
        running = false
    }

    /** Ends without any callback and deletes the recording. */
    fun destroy() {
        dropped = true
        running = false
    }

    private fun loop(record: AudioRecord, file: File) {
        val detector = SilenceDetector()
        val frame = ShortArray(FRAME_SAMPLES)
        val bytes = ByteBuffer.allocate(FRAME_SAMPLES * 2).order(ByteOrder.LITTLE_ENDIAN)
        var failed = false
        try {
            record.startRecording()
            main.post { if (!dropped) listener.onReady() }
            FileOutputStream(file).use { out ->
                while (running) {
                    val n = record.read(frame, 0, frame.size)
                    if (n < 0) {
                        failed = true
                        break
                    }
                    bytes.clear()
                    for (i in 0 until n) bytes.putShort(frame[i])
                    out.write(bytes.array(), 0, n * 2)
                    val level = SilenceDetector.levelDb(frame, n)
                    // Same scale the balloon reads from the system recognizer (about -2 to 10 dB).
                    main.post { if (!dropped) listener.onRms(((level + 60) / 5).toFloat()) }
                    if (detector.feed(frame, n, n * 1000L / SAMPLE_RATE) != SilenceDetector.Result.LISTENING) break
                }
            }
        } catch (e: Exception) {
            AssistantLog.log("stt nuvem: gravação falhou: ${e.javaClass.simpleName}")
            failed = true
        } finally {
            running = false
            try {
                record.stop()
            } catch (_: Exception) {
            }
            record.release()
        }
        val heard = detector.heardSpeech
        main.post {
            when {
                dropped -> file.delete()
                failed -> {
                    file.delete()
                    listener.onError(3, "AUDIO")
                }
                !heard -> {
                    file.delete()
                    listener.onRecorded(null)
                }
                else -> listener.onRecorded(file)
            }
        }
    }

    companion object {
        const val SAMPLE_RATE = 16_000
        /** 20 ms. */
        const val FRAME_SAMPLES = 320
    }
}
