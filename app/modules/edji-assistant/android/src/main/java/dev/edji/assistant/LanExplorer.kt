package dev.edji.assistant

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import expo.modules.kotlin.Promise
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Local-network discovery and read-mostly HTTP (ADR 0043): mDNS through
 * `NsdManager`, SSDP by multicast M-SEARCH, UPnP descriptions and plain
 * HTTP/1.1 over a socket (no cleartext policy to relax). Only private IPv4
 * hosts are ever contacted, and a UPnP description is fetched only from the
 * host that answered the search. Everything is on demand and time-boxed.
 */
object LanExplorer {

    private val work = Executors.newCachedThreadPool()

    /** Mirror of `MDNS_SERVICES` (the `_tcp` ones) in `plugins/devices/knowledge.ts`. */
    private val MDNS_TYPES = listOf(
        "_airplay._tcp", "_raop._tcp", "_googlecast._tcp", "_spotify-connect._tcp", "_hap._tcp", "_matter._tcp", "_ipp._tcp", "_printer._tcp",
        "_http._tcp", "_https._tcp", "_smb._tcp", "_ssh._tcp", "_companion-link._tcp", "_adb._tcp", "_androidtvremote2._tcp",
    )

    /** TXT keys that describe the product. Ids, MACs and account hints are never passed on. */
    private val TXT_KEYS = setOf("md", "model", "am", "ty", "product", "manufacturer", "ver", "vs", "srcvers")

    private const val MAX_DEVICES = 30
    private const val MAX_RESPONSE = 64 * 1024

    private class Lan(val host: String) {
        var name: String? = null
        val services = ArrayList<Map<String, Any?>>()
        val st = LinkedHashSet<String>()
        var server: String? = null
        var location: String? = null
        var description: Map<String, Any?>? = null
    }

    private fun onWifi(context: Context): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }

    fun discover(context: Context, options: Map<String, Any?>, promise: Promise) {
        val empty = mapOf("devices" to emptyList<Any>())
        work.execute {
            val result: Map<String, Any?> = try {
                if (!onWifi(context)) return@execute promise.resolve(empty + ("status" to "unavailable"))
                val mdns = options["mdns"] == true
                val ssdp = options["ssdp"] == true
                val seconds = ((options["seconds"] as? Number)?.toInt() ?: 8).coerceIn(3, 15)
                val found = ConcurrentHashMap<String, Lan>()
                val wifi = context.applicationContext.getSystemService(WifiManager::class.java)
                val lock = wifi?.createMulticastLock("edji-devices")?.apply { setReferenceCounted(false) }
                try {
                    lock?.acquire()
                    val stop = CountDownLatch(1)
                    val cancel = { stop.countDown() }
                    DeviceExplorer.cancelers.add(cancel)
                    val workers = mutableListOf<Thread>()
                    if (mdns) workers.add(Thread { discoverMdns(context, seconds, stop, found) }.also { it.start() })
                    if (ssdp) workers.add(Thread { discoverSsdp(seconds, stop, found) }.also { it.start() })
                    workers.forEach { it.join((seconds + 4) * 1000L) }
                    DeviceExplorer.cancelers.remove(cancel)
                } finally {
                    if (lock?.isHeld == true) lock.release()
                }
                // Descriptions only from the host that answered the search.
                for (d in found.values.filter { it.location != null }.take(12)) {
                    val loc = d.location ?: continue
                    val m = Regex("^http://([^/:]+)(?::(\\d+))?(/.*)?$").matchEntire(loc) ?: continue
                    if (m.groupValues[1] != d.host) continue
                    val r = request(d.host, m.groupValues[2].ifEmpty { "80" }.toInt(), "GET", m.groupValues[3].ifEmpty { "/" }, emptyMap(), null, 2500)
                    if (r["status"] == "ok" && r["httpStatus"] == 200) {
                        d.description = DeviceRules.upnpDescription((r["_body"] as? String).orEmpty())
                    }
                }
                val devices = found.values.take(MAX_DEVICES).map { toMap(it) }
                mapOf("status" to "ok", "devices" to devices)
            } catch (e: SecurityException) {
                empty + ("status" to "denied")
            } catch (e: Exception) {
                AssistantLog.log("lan: ${e.javaClass.simpleName}: ${e.message}")
                empty + ("status" to "failed")
            }
            promise.resolve(result)
        }
    }

    private fun toMap(d: Lan): Map<String, Any?> {
        val desc = d.description
        val ssdp = mutableMapOf<String, Any?>()
        if (d.st.isNotEmpty()) ssdp["st"] = d.st.toList()
        d.server?.let { ssdp["server"] = DeviceRules.cleanText(it, 80) }
        d.location?.let { ssdp["location"] = it }
        desc?.let { ssdp["description"] = it }
        val lan = mutableMapOf<String, Any?>("host" to d.host, "services" to d.services)
        if (ssdp.isNotEmpty()) lan["ssdp"] = ssdp
        return mapOf(
            "address" to "lan:${d.host}",
            "name" to (desc?.get("friendlyName") ?: d.name),
            "link" to "lan",
            "bonded" to false,
            "connected" to false,
            "lan" to lan,
        )
    }

    // ---- mDNS

    @Suppress("DEPRECATION")
    private fun discoverMdns(context: Context, seconds: Int, stop: CountDownLatch, found: ConcurrentHashMap<String, Lan>) {
        val nsd = context.getSystemService(NsdManager::class.java) ?: return
        // Resolving is one at a time before Android 14: a single worker takes the found services in turn.
        val resolver = Executors.newSingleThreadExecutor()
        val listeners = ArrayList<NsdManager.DiscoveryListener>()
        for (type in MDNS_TYPES) {
            val l = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(serviceType: String) {}
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
                override fun onDiscoveryStopped(serviceType: String) {}
                override fun onServiceLost(info: NsdServiceInfo) {}
                override fun onServiceFound(info: NsdServiceInfo) {
                    resolver.execute {
                        val done = CountDownLatch(1)
                        try {
                            nsd.resolveService(info, object : NsdManager.ResolveListener {
                                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = done.countDown()
                                override fun onServiceResolved(r: NsdServiceInfo) {
                                    try {
                                        val host = r.host?.hostAddress.orEmpty()
                                        if (!DeviceRules.isPrivateHost(host)) return
                                        val d = found.getOrPut(host) { Lan(host) }
                                        synchronized(d) {
                                            if (d.name == null) d.name = DeviceRules.cleanText(r.serviceName.orEmpty(), 40).ifEmpty { null }
                                            val txt = LinkedHashMap<String, String>()
                                            for ((k, v) in r.attributes.orEmpty()) if (k.lowercase() in TXT_KEYS && v != null) txt[k.lowercase()] = DeviceRules.cleanText(String(v, Charsets.UTF_8), 60)
                                            val t = type
                                            if (d.services.none { it["type"] == t && it["port"] == r.port }) d.services.add(buildMap {
                                                put("type", t)
                                                put("port", r.port)
                                                if (txt.isNotEmpty()) put("txt", txt)
                                            })
                                        }
                                    } finally {
                                        done.countDown()
                                    }
                                }
                            })
                            done.await(2, TimeUnit.SECONDS)
                        } catch (_: Exception) {
                        }
                    }
                }
            }
            try {
                nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, l)
                listeners.add(l)
            } catch (_: Exception) {
            }
        }
        stop.await(seconds.toLong(), TimeUnit.SECONDS)
        for (l in listeners) try { nsd.stopServiceDiscovery(l) } catch (_: Exception) {}
        resolver.shutdown()
        resolver.awaitTermination(3, TimeUnit.SECONDS)
    }

    // ---- SSDP

    private fun discoverSsdp(seconds: Int, stop: CountDownLatch, found: ConcurrentHashMap<String, Lan>) {
        val msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: ssdp:all\r\n\r\n").toByteArray()
        val group = InetAddress.getByName("239.255.255.250")
        DatagramSocket().use { socket ->
            socket.soTimeout = 400
            repeat(2) { socket.send(DatagramPacket(msg, msg.size, group, 1900)) }
            val end = System.currentTimeMillis() + seconds * 1000L
            val buf = ByteArray(2048)
            while (System.currentTimeMillis() < end && stop.count > 0) {
                val p = DatagramPacket(buf, buf.size)
                try {
                    socket.receive(p)
                } catch (_: SocketTimeoutException) {
                    continue
                }
                val host = p.address.hostAddress.orEmpty()
                if (!DeviceRules.isPrivateHost(host)) continue
                val h = DeviceRules.ssdpHeaders(String(p.data, 0, p.length, Charsets.UTF_8))
                val d = found.getOrPut(host) { Lan(host) }
                synchronized(d) {
                    h["st"]?.let { if (d.st.size < 12) d.st.add(it.take(120)) }
                    if (d.server == null) d.server = h["server"]
                    if (d.location == null) d.location = h["location"]?.take(200)
                }
            }
        }
    }

    // ---- HTTP

    private val METHODS = setOf("GET", "HEAD", "POST", "PUT", "DELETE", "PATCH")

    @Suppress("UNCHECKED_CAST")
    fun http(request: Map<String, Any?>, promise: Promise) {
        work.execute {
            val r = try {
                request(
                    (request["host"] as? String).orEmpty(),
                    (request["port"] as? Number)?.toInt() ?: 0,
                    ((request["method"] as? String).orEmpty()).uppercase(),
                    (request["path"] as? String).orEmpty(),
                    (request["headers"] as? Map<String, Any?>).orEmpty().mapValues { it.value.toString() },
                    request["body"] as? String,
                    ((request["timeoutMs"] as? Number)?.toInt() ?: 5000).coerceIn(500, 15000),
                )
            } catch (e: Exception) {
                mapOf("status" to "failed", "headers" to emptyMap<String, String>(), "bytes" to 0)
            }
            promise.resolve(r.filterKeys { !it.startsWith("_") })
        }
    }

    @Suppress("UNCHECKED_CAST")
    fun ws(request: Map<String, Any?>, promise: Promise) {
        work.execute {
            val r = try {
                wsRun(
                    (request["host"] as? String).orEmpty(),
                    (request["port"] as? Number)?.toInt() ?: 0,
                    request["secure"] == true,
                    (request["path"] as? String).orEmpty(),
                    (request["send"] as? List<Any?>).orEmpty().map { it.toString() },
                    ((request["readMessages"] as? Number)?.toInt() ?: 5).coerceIn(1, 20),
                    ((request["readMillis"] as? Number)?.toInt() ?: 5000).coerceIn(500, 15000),
                    ((request["timeoutMs"] as? Number)?.toInt() ?: 5000).coerceIn(500, 15000),
                )
            } catch (e: Exception) {
                mapOf("status" to "failed", "messages" to emptyList<String>(), "sent" to 0, "bytes" to 0)
            }
            promise.resolve(r)
        }
    }

    /**
     * One WebSocket session: handshake, the texts in order, then reading for [readMillis].
     * Home devices serve wss with self-signed certificates, so the certificate is not
     * checked; that is acceptable only because the host is a private IPv4 address.
     */
    fun wsRun(host: String, port: Int, secure: Boolean, path: String, send: List<String>, readMessages: Int, readMillis: Int, timeoutMs: Int): Map<String, Any?> {
        val none = mapOf<String, Any?>("messages" to emptyList<String>(), "sent" to 0, "bytes" to 0)
        if (!DeviceRules.isPrivateHost(host) || port !in 1..65535 || !Regex("^/[\\x21-\\x7e]{0,199}$").matches(path)) return none + ("status" to "rejected")
        if (send.size > 8 || send.sumOf { it.length } > 2048) return none + ("status" to "rejected")
        val messages = mutableListOf<String>()
        var sent = 0
        var bytes = 0
        var closeCode: Int? = null
        return try {
            val raw = Socket()
            raw.connect(InetSocketAddress(host, port), timeoutMs)
            val s: Socket = if (secure) {
                val trustAll = arrayOf<javax.net.ssl.TrustManager>(object : javax.net.ssl.X509TrustManager {
                    override fun checkClientTrusted(chain: Array<java.security.cert.X509Certificate>, authType: String) {}
                    override fun checkServerTrusted(chain: Array<java.security.cert.X509Certificate>, authType: String) {}
                    override fun getAcceptedIssuers(): Array<java.security.cert.X509Certificate> = emptyArray()
                })
                val ctx = javax.net.ssl.SSLContext.getInstance("TLS")
                ctx.init(null, trustAll, java.security.SecureRandom())
                (ctx.socketFactory.createSocket(raw, host, port, true) as javax.net.ssl.SSLSocket).also { it.startHandshake() }
            } else raw
            s.use { sock ->
                sock.soTimeout = 300
                val rnd = java.security.SecureRandom()
                val keyBytes = ByteArray(16).also { rnd.nextBytes(it) }
                val key = android.util.Base64.encodeToString(keyBytes, android.util.Base64.NO_WRAP)
                val head = "GET $path HTTP/1.1\r\nHost: $host:$port\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: $key\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Edji\r\n\r\n"
                val out = sock.getOutputStream()
                out.write(head.toByteArray(Charsets.ISO_8859_1)); out.flush()
                val input = sock.getInputStream()
                val buf = ByteArray(MAX_RESPONSE + 16)
                var len = 0
                val hsDeadline = System.currentTimeMillis() + timeoutMs
                var headerEnd = -1
                while (headerEnd < 0 && System.currentTimeMillis() < hsDeadline && len < 8192) {
                    val n = try { input.read(buf, len, 8192 - len) } catch (_: SocketTimeoutException) { 0 }
                    if (n < 0) break
                    len += n
                    headerEnd = String(buf, 0, len, Charsets.ISO_8859_1).indexOf("\r\n\r\n")
                }
                if (headerEnd < 0) return none + ("status" to "timeout")
                if (!String(buf, 0, len, Charsets.ISO_8859_1).startsWith("HTTP/1.1 101")) return none + ("status" to "failed")
                val rest = len - (headerEnd + 4)
                System.arraycopy(buf, headerEnd + 4, buf, 0, rest)
                len = rest
                for (text in send) {
                    val mask = ByteArray(4).also { rnd.nextBytes(it) }
                    out.write(DeviceRules.wsEncode(1, text.toByteArray(Charsets.UTF_8), mask)); out.flush()
                    sent++
                }
                val deadline = System.currentTimeMillis() + readMillis
                while (System.currentTimeMillis() < deadline && messages.size < readMessages) {
                    val f = DeviceRules.wsDecode(buf, len)
                    if (f == null) {
                        if (len >= MAX_RESPONSE) break
                        val n = try { input.read(buf, len, MAX_RESPONSE - len) } catch (_: SocketTimeoutException) { 0 }
                        if (n < 0) break
                        len += n
                        continue
                    }
                    System.arraycopy(buf, f.consumed, buf, 0, len - f.consumed)
                    len -= f.consumed
                    bytes += f.payload.size
                    when (f.opcode) {
                        1, 2 -> messages.add(DeviceRules.wsText(f.payload))
                        9 -> out.write(DeviceRules.wsEncode(10, f.payload, ByteArray(4).also { rnd.nextBytes(it) })).also { out.flush() }
                        8 -> { if (f.payload.size >= 2) closeCode = ((f.payload[0].toInt() and 0xFF) shl 8) or (f.payload[1].toInt() and 0xFF); break }
                    }
                }
                try { out.write(DeviceRules.wsEncode(8, byteArrayOf(0x03, 0xE8.toByte()), ByteArray(4).also { rnd.nextBytes(it) })); out.flush() } catch (_: java.io.IOException) {}
            }
            val r = mutableMapOf<String, Any?>("status" to "ok", "messages" to messages, "sent" to sent, "bytes" to bytes)
            if (closeCode != null) r["closeCode"] = closeCode
            r
        } catch (_: SocketTimeoutException) {
            none + ("status" to "timeout")
        } catch (_: java.io.IOException) {
            none + ("status" to "failed")
        }
    }

    /** One request, no redirects. The body is kept (as `_body`, for in-process readers) and previewed for the model. */
    fun request(host: String, port: Int, method: String, path: String, headers: Map<String, String>, body: String?, timeoutMs: Int): Map<String, Any?> {
        val none = mapOf<String, Any?>("headers" to emptyMap<String, String>(), "bytes" to 0)
        if (!DeviceRules.isPrivateHost(host) || port !in 1..65535 || method !in METHODS || !Regex("^/[\\x21-\\x7e]{0,199}$").matches(path)) return none + ("status" to "rejected")
        if (body != null && body.length > 2048) return none + ("status" to "rejected")
        return try {
            Socket().use { s ->
                s.connect(InetSocketAddress(host, port), timeoutMs)
                s.soTimeout = timeoutMs
                val payload = body?.toByteArray(Charsets.UTF_8)
                val head = StringBuilder("$method $path HTTP/1.1\r\nHost: $host:$port\r\nConnection: close\r\nUser-Agent: Edji\r\nAccept: */*\r\n")
                for ((k, v) in headers) if (!k.equals("host", true) && !k.equals("content-length", true) && !k.equals("connection", true) && !v.contains('\r') && !v.contains('\n')) head.append("$k: $v\r\n")
                if (payload != null) head.append("Content-Length: ${payload.size}\r\n")
                head.append("\r\n")
                s.getOutputStream().apply {
                    write(head.toString().toByteArray(Charsets.ISO_8859_1))
                    if (payload != null) write(payload)
                    flush()
                }
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(4096)
                val input = s.getInputStream()
                try {
                    while (out.size() < MAX_RESPONSE) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                    }
                } catch (_: SocketTimeoutException) {
                    if (out.size() == 0) return mapOf("status" to "timeout", "headers" to emptyMap<String, String>(), "bytes" to 0)
                }
                val parsed = DeviceRules.parseHttp(out.toByteArray()) ?: return none + ("status" to "failed")
                val text = String(parsed.body, Charsets.UTF_8)
                val type = parsed.headers["content-type"].orEmpty()
                val textual = type.startsWith("text/") || type.contains("json") || type.contains("xml")
                val keep = setOf("server", "content-type", "content-length", "location", "allow", "www-authenticate")
                buildMap<String, Any?> {
                    put("status", "ok")
                    put("httpStatus", parsed.status)
                    put("headers", parsed.headers.filterKeys { it in keep })
                    put("bytes", parsed.body.size)
                    if (type.contains("html")) DeviceRules.htmlTitle(text)?.let { put("title", it) }
                    if (textual) put("bodyPreview", DeviceRules.cleanText(text, 400))
                    put("_body", text)
                }
            }
        } catch (_: SocketTimeoutException) {
            none + ("status" to "timeout")
        } catch (_: java.io.IOException) {
            none + ("status" to "failed")
        }
    }
}
