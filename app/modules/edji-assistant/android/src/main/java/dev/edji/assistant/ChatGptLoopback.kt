package dev.edji.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import kotlin.concurrent.thread

/**
 * Sign in with ChatGPT (spike): the OAuth callback on a loopback listener.
 * OpenAI documents only `http://127.0.0.1:<port>/auth/callback` as the
 * redirect for plan usage, so the app listens on the phone's own loopback
 * while the browser shows the sign-in, takes the one callback, answers with a
 * short page and brings the Edji back to the front. Nothing but 127.0.0.1 is
 * bound; one listener at a time.
 */
object ChatGptLoopback {

    const val PATH = "/auth/callback"
    private const val PREFERRED_PORT = 1455

    private val random = SecureRandom()
    private var server: ServerSocket? = null

    /** PKCE verifier and S256 challenge, plus fresh state and nonce. */
    fun pkce(): Map<String, String> {
        val verifier = token(64)
        val digest = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
        return mapOf(
            "verifier" to verifier,
            "challenge" to b64(digest),
            "state" to token(32),
            "nonce" to token(32),
            "hostId" to "urn:uuid:${UUID.randomUUID()}",
        )
    }

    /** Binds the listener before the browser opens; returns the port (1455, or any free one). */
    @Synchronized
    fun listen(): Int {
        close()
        val loopback = InetAddress.getByName("127.0.0.1")
        val socket = try {
            ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(loopback, PREFERRED_PORT)) }
        } catch (e: Exception) {
            ServerSocket(0, 1, loopback)
        }
        server = socket
        return socket.localPort
    }

    /**
     * Waits for the callback on the bound listener and hands back its query
     * parameters. Requests to other paths (a favicon) get a 404 and the wait
     * goes on. Times out after [timeoutMs].
     */
    fun await(context: Context, timeoutMs: Long, onResult: (Result<Map<String, String>>) -> Unit) {
        val socket = server ?: return onResult(Result.failure(IllegalStateException("listener not started")))
        thread(name = "edji-chatgpt-callback", isDaemon = true) {
            val deadline = System.currentTimeMillis() + timeoutMs
            val result = runCatching {
                while (true) {
                    val left = deadline - System.currentTimeMillis()
                    if (left <= 0) throw SocketTimeoutException("sign-in timed out")
                    socket.soTimeout = left.toInt()
                    socket.accept().use { client ->
                        client.soTimeout = 5_000
                        val line = client.getInputStream().bufferedReader().readLine().orEmpty()
                        val target = line.split(' ').getOrNull(1).orEmpty()
                        val uri = Uri.parse("http://127.0.0.1$target")
                        val out = client.getOutputStream()
                        if (uri.path != PATH) {
                            out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                            return@use
                        }
                        val body = PAGE.toByteArray(Charsets.UTF_8)
                        out.write(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
                                .toByteArray(),
                        )
                        out.write(body)
                        out.flush()
                        val params = uri.queryParameterNames.associateWith { uri.getQueryParameter(it).orEmpty() }
                        bringToFront(context)
                        return@runCatching params
                    }
                }
                @Suppress("UNREACHABLE_CODE")
                emptyMap<String, String>()
            }
            close()
            onResult(result)
        }
    }

    @Synchronized
    fun close() {
        runCatching { server?.close() }
        server = null
    }

    private fun bringToFront(context: Context) {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        runCatching { context.startActivity(launch) }
    }

    private fun token(bytes: Int): String = ByteArray(bytes).also(random::nextBytes).let(::b64)

    private fun b64(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    private const val PAGE =
        "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\">" +
            "<title>Edji</title><body style=\"font-family:sans-serif;padding:32px;color:#073E2B\">" +
            "<h1>Pronto.</h1><p>Pode voltar ao Edji.</p></body></html>"
}
