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
                    request["secure"] == true,
                )
            } catch (e: Exception) {
                mapOf("status" to "failed", "headers" to emptyMap<String, String>(), "bytes" to 0)
            }
            val out = r.filterKeys { !it.startsWith("_") }.toMutableMap<String, Any?>()
            if (request["raw"] == true) (r["_body"] as? String)?.let { out["rawBody"] = it.take(MAX_RESPONSE) }
            promise.resolve(out)
        }
    }

    // ---- Sockets shared by HTTPS and WebSocket

    /**
     * Connects to a private host; with [secure], over TLS without checking the certificate:
     * home devices serve self-signed ones, and the host is a private IPv4 address.
     */
    private fun openSocket(host: String, port: Int, secure: Boolean, timeoutMs: Int): Socket {
        val raw = Socket()
        raw.connect(InetSocketAddress(host, port), timeoutMs)
        if (!secure) return raw
        val trustAll = arrayOf<javax.net.ssl.TrustManager>(object : javax.net.ssl.X509TrustManager {
            override fun checkClientTrusted(chain: Array<java.security.cert.X509Certificate>, authType: String) {}
            override fun checkServerTrusted(chain: Array<java.security.cert.X509Certificate>, authType: String) {}
            override fun getAcceptedIssuers(): Array<java.security.cert.X509Certificate> = emptyArray()
        })
        val ctx = javax.net.ssl.SSLContext.getInstance("TLS")
        ctx.init(null, trustAll, java.security.SecureRandom())
        raw.soTimeout = timeoutMs
        return (ctx.socketFactory.createSocket(raw, host, port, true) as javax.net.ssl.SSLSocket).also { it.startHandshake() }
    }

    // ---- TCP probe

    /** TCP connect and a short passive banner for each port (at most 20), on a private host. */
    @Suppress("UNCHECKED_CAST")
    fun tcpProbe(request: Map<String, Any?>, promise: Promise) {
        work.execute {
            val host = (request["host"] as? String).orEmpty()
            val ports = (request["ports"] as? List<Any?>).orEmpty().mapNotNull { (it as? Number)?.toInt() }.filter { it in 1..65535 }.distinct().take(20)
            val timeoutMs = ((request["timeoutMs"] as? Number)?.toInt() ?: 800).coerceIn(200, 3000)
            if (!DeviceRules.isPrivateHost(host) || ports.isEmpty()) {
                promise.resolve(mapOf("status" to "rejected", "ports" to emptyList<Any>()))
                return@execute
            }
            val results = ports.map { port ->
                try {
                    Socket().use { s ->
                        s.connect(InetSocketAddress(host, port), timeoutMs)
                        s.soTimeout = 300
                        val buf = ByteArray(128)
                        val n = try { s.getInputStream().read(buf) } catch (_: SocketTimeoutException) { 0 }
                        val banner = if (n > 0) DeviceRules.wsText(buf.copyOf(n), 100) else ""
                        mapOf<String, Any?>("port" to port, "open" to true, "banner" to banner)
                    }
                } catch (_: Exception) {
                    mapOf<String, Any?>("port" to port, "open" to false, "banner" to "")
                }
            }
            promise.resolve(mapOf("status" to "ok", "ports" to results))
        }
    }

    // ---- UDP

    /** Send one datagram (and listen for replies for [listenMillis]); or only listen when there is no payload. */
    fun udp(context: Context, request: Map<String, Any?>, promise: Promise) {
        work.execute {
            val lock = context.applicationContext.getSystemService(WifiManager::class.java)?.createMulticastLock("edji-udp")?.apply { setReferenceCounted(false) }
            val empty = mapOf<String, Any?>("datagrams" to emptyList<Any>(), "sent" to 0)
            val r = try {
                val host = (request["host"] as? String).orEmpty()
                val port = (request["port"] as? Number)?.toInt() ?: 0
                val hex = request["hex"] as? String
                val listenPort = (request["listenPort"] as? Number)?.toInt()
                val listenMillis = ((request["listenMillis"] as? Number)?.toInt() ?: 0).coerceIn(0, 10000)
                val group = request["group"] as? String
                val payload = hex?.let { DeviceRules.hexToBytes(it) }
                if (payload != null && (payload.size > 512 || !DeviceRules.isLocalUdpTarget(host) || port !in 1..65535)) return@execute promise.resolve(empty + ("status" to "rejected"))
                if (group != null && !DeviceRules.isLocalUdpTarget(group)) return@execute promise.resolve(empty + ("status" to "rejected"))
                val found = mutableListOf<Map<String, Any?>>()
                lock?.acquire()
                val sock = if (listenPort != null) java.net.MulticastSocket(listenPort) else java.net.MulticastSocket()
                sock.use { s ->
                    s.broadcast = true
                    if (group != null) s.joinGroup(InetAddress.getByName(group))
                    var sent = 0
                    if (payload != null) {
                        s.send(DatagramPacket(payload, payload.size, InetAddress.getByName(host), port))
                        sent = payload.size
                    }
                    val deadline = System.currentTimeMillis() + listenMillis
                    val buf = ByteArray(1500)
                    while (listenMillis > 0 && System.currentTimeMillis() < deadline && found.size < 20) {
                        s.soTimeout = (deadline - System.currentTimeMillis()).toInt().coerceAtLeast(50)
                        val pkt = DatagramPacket(buf, buf.size)
                        try { s.receive(pkt) } catch (_: SocketTimeoutException) { break }
                        val from = pkt.address.hostAddress.orEmpty()
                        if (!DeviceRules.isPrivateHost(from)) continue
                        val data = buf.copyOf(pkt.length)
                        found.add(mapOf("from" to from, "hex" to DeviceRules.toHex(data.copyOf(minOf(data.size, 128))), "text" to DeviceRules.wsText(data, 200)))
                    }
                    mapOf<String, Any?>("status" to "ok", "datagrams" to found, "sent" to sent)
                }
            } catch (e: Exception) {
                empty + ("status" to "failed")
            } finally {
                if (lock?.isHeld == true) lock.release()
            }
            promise.resolve(r)
        }
    }

    // ---- WebSocket (one-shot and kept sessions)

    private class WsSession(val sock: Socket, val rnd: java.security.SecureRandom) {
        val input = sock.getInputStream()
        val out = sock.getOutputStream()
        val buf = ByteArray(MAX_RESPONSE + 16)
        var len = 0
        @Volatile var last = System.currentTimeMillis()
    }

    private val wsSessions = ConcurrentHashMap<String, WsSession>()
    private const val WS_IDLE_MS = 60_000L

    private fun wsReap() {
        val now = System.currentTimeMillis()
        for ((id, s) in wsSessions) if (now - s.last > WS_IDLE_MS) { wsSessions.remove(id); try { s.sock.close() } catch (_: Exception) {} }
    }

    /** Handshake; null when the host did not answer 101. [status] says why. */
    private fun wsConnect(host: String, port: Int, secure: Boolean, path: String, headers: Map<String, String>, timeoutMs: Int, status: Array<String>): WsSession? {
        val sock = openSocket(host, port, secure, timeoutMs)
        sock.soTimeout = 300
        val rnd = java.security.SecureRandom()
        val s = WsSession(sock, rnd)
        val key = android.util.Base64.encodeToString(ByteArray(16).also { rnd.nextBytes(it) }, android.util.Base64.NO_WRAP)
        val extra = StringBuilder()
        for ((k, v) in headers) if (Regex("^[A-Za-z0-9-]{1,40}$").matches(k) && !k.equals("host", true) && !k.startsWith("sec-websocket", true) && !k.equals("upgrade", true) && !k.equals("connection", true) && !k.equals("transfer-encoding", true) && Regex("^[A-Za-z0-9-]{1,40}$").matches(k) && !v.contains('\r') && !v.contains('\n')) extra.append("$k: $v\r\n")
        val head = "GET $path HTTP/1.1\r\nHost: $host:$port\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: $key\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Edji\r\n$extra\r\n"
        s.out.write(head.toByteArray(Charsets.ISO_8859_1)); s.out.flush()
        val deadline = System.currentTimeMillis() + timeoutMs
        var headerEnd = -1
        while (headerEnd < 0 && System.currentTimeMillis() < deadline && s.len < 8192) {
            val n = try { s.input.read(s.buf, s.len, 8192 - s.len) } catch (_: SocketTimeoutException) { 0 }
            if (n < 0) break
            s.len += n
            headerEnd = String(s.buf, 0, s.len, Charsets.ISO_8859_1).indexOf("\r\n\r\n")
        }
        if (headerEnd < 0) { status[0] = "timeout"; sock.close(); return null }
        if (!String(s.buf, 0, s.len, Charsets.ISO_8859_1).startsWith("HTTP/1.1 101")) { status[0] = "failed"; sock.close(); return null }
        val rest = s.len - (headerEnd + 4)
        System.arraycopy(s.buf, headerEnd + 4, s.buf, 0, rest)
        s.len = rest
        return s
    }

    /** Sends the texts, then reads up to [readMessages] messages for [readMillis]. Returns sent, messages, bytes and the close code, if the host closed. */
    private fun wsExchange(s: WsSession, send: List<String>, readMessages: Int, readMillis: Int): Map<String, Any?> {
        val messages = mutableListOf<String>()
        var sent = 0
        var bytes = 0
        var closeCode: Int? = null
        var closed = false
        for (text in send) {
            s.out.write(DeviceRules.wsEncode(1, text.toByteArray(Charsets.UTF_8), ByteArray(4).also { s.rnd.nextBytes(it) })); s.out.flush()
            sent++
        }
        val deadline = System.currentTimeMillis() + readMillis
        while (System.currentTimeMillis() < deadline && messages.size < readMessages) {
            val f = DeviceRules.wsDecode(s.buf, s.len)
            if (f == null) {
                if (s.len >= MAX_RESPONSE) break
                val n = try { s.input.read(s.buf, s.len, MAX_RESPONSE - s.len) } catch (_: SocketTimeoutException) { 0 }
                if (n < 0) { closed = true; break }
                s.len += n
                continue
            }
            System.arraycopy(s.buf, f.consumed, s.buf, 0, s.len - f.consumed)
            s.len -= f.consumed
            bytes += f.payload.size
            when (f.opcode) {
                1, 2 -> messages.add(DeviceRules.wsText(f.payload, 2000))
                9 -> { s.out.write(DeviceRules.wsEncode(10, f.payload, ByteArray(4).also { s.rnd.nextBytes(it) })); s.out.flush() }
                8 -> {
                    if (f.payload.size >= 2) closeCode = ((f.payload[0].toInt() and 0xFF) shl 8) or (f.payload[1].toInt() and 0xFF)
                    closed = true
                    break
                }
            }
        }
        s.last = System.currentTimeMillis()
        val r = mutableMapOf<String, Any?>("status" to "ok", "messages" to messages, "sent" to sent, "bytes" to bytes, "closed" to closed)
        if (closeCode != null) r["closeCode"] = closeCode
        return r
    }

    private fun wsClose(s: WsSession) {
        try { s.out.write(DeviceRules.wsEncode(8, byteArrayOf(0x03, 0xE8.toByte()), ByteArray(4).also { s.rnd.nextBytes(it) })); s.out.flush() } catch (_: Exception) {}
        try { s.sock.close() } catch (_: Exception) {}
    }

    @Suppress("UNCHECKED_CAST")
    fun ws(request: Map<String, Any?>, promise: Promise) {
        work.execute {
            val none = mapOf<String, Any?>("messages" to emptyList<String>(), "sent" to 0, "bytes" to 0)
            val r = try {
                wsReap()
                val action = (request["action"] as? String) ?: "once"
                val host = (request["host"] as? String).orEmpty()
                val port = (request["port"] as? Number)?.toInt() ?: 0
                val path = (request["path"] as? String).orEmpty()
                val send = (request["send"] as? List<Any?>).orEmpty().map { it.toString() }
                val readMessages = ((request["readMessages"] as? Number)?.toInt() ?: 5).coerceIn(1, 20)
                val readMillis = ((request["readMillis"] as? Number)?.toInt() ?: 5000).coerceIn(300, 15000)
                val timeoutMs = ((request["timeoutMs"] as? Number)?.toInt() ?: 5000).coerceIn(500, 15000)
                val headers = (request["headers"] as? Map<String, Any?>).orEmpty().mapValues { it.value.toString() }
                val id = request["sessionId"] as? String
                if (send.size > 8 || send.sumOf { it.length } > 2048) none + ("status" to "rejected")
                else if (action == "close" || action == "send") {
                    val sid = id ?: return@execute promise.resolve(none + ("status" to "failed"))
                    val s = wsSessions[sid] ?: return@execute promise.resolve(none + ("status" to "failed"))
                    if (action == "close") { wsSessions.remove(sid); wsClose(s); none + ("status" to "ok") }
                    else {
                        val res = wsExchange(s, send, readMessages, readMillis)
                        if (res["closed"] == true) { wsSessions.remove(sid); wsClose(s) }
                        res + ("sessionId" to sid)
                    }
                } else {
                    if (!DeviceRules.isPrivateHost(host) || port !in 1..65535 || !Regex("^/[\\x21-\\x7e]{0,199}$").matches(path)) return@execute promise.resolve(none + ("status" to "rejected"))
                    if (action == "open" && wsSessions.size >= 3) return@execute promise.resolve(none + ("status" to "busy"))
                    val why = arrayOf("failed")
                    val s = wsConnect(host, port, request["secure"] == true, path, headers, timeoutMs, why) ?: return@execute promise.resolve(none + ("status" to why[0]))
                    val res = wsExchange(s, send, readMessages, readMillis)
                    if (action == "open" && res["closed"] != true) {
                        val newId = java.util.UUID.randomUUID().toString().take(8)
                        wsSessions[newId] = s
                        res + ("sessionId" to newId)
                    } else { wsClose(s); res }
                }
            } catch (_: SocketTimeoutException) {
                none + ("status" to "timeout")
            } catch (_: java.io.IOException) {
                none + ("status" to "failed")
            } catch (_: Exception) {
                none + ("status" to "failed")
            }
            promise.resolve(r)
        }
    }

    /** One request, no redirects. The body is kept (as `_body`, for in-process readers) and previewed for the model. */
    fun request(host: String, port: Int, method: String, path: String, headers: Map<String, String>, body: String?, timeoutMs: Int, secure: Boolean = false): Map<String, Any?> {
        val none = mapOf<String, Any?>("headers" to emptyMap<String, String>(), "bytes" to 0)
        if (!DeviceRules.isPrivateHost(host) || port !in 1..65535 || !Regex("^[A-Z]{3,10}$").matches(method) || !Regex("^/[\\x21-\\x7e]{0,199}$").matches(path)) return none + ("status" to "rejected")
        if (body != null && body.length > 8192) return none + ("status" to "rejected")
        return try {
            openSocket(host, port, secure, timeoutMs).use { s ->
                s.soTimeout = timeoutMs
                val payload = body?.toByteArray(Charsets.UTF_8)
                val head = StringBuilder("$method $path HTTP/1.1\r\nHost: $host:$port\r\nConnection: close\r\nUser-Agent: Edji\r\nAccept: */*\r\n")
                for ((k, v) in headers) if (!k.equals("host", true) && !k.equals("content-length", true) && !k.equals("connection", true) && !k.equals("transfer-encoding", true) && Regex("^[A-Za-z0-9-]{1,40}$").matches(k) && !v.contains('\r') && !v.contains('\n')) head.append("$k: $v\r\n")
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
