package dev.edji.assistant

/**
 * Pure rules of the device engine (ADR 0042 and 0043), kept free of Android
 * types so the JVM tests cover them: which hosts a LAN call may reach, hex,
 * the minimal HTTP/1.1 reader and the UPnP description reader.
 */
object DeviceRules {

    /** RFC 1918 and link-local IPv4 only: loopback, public and IPv6 hosts are refused. */
    fun isPrivateHost(host: String): Boolean {
        val m = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$").matchEntire(host) ?: return false
        val p = m.groupValues.drop(1).map { it.toInt() }
        if (p.any { it > 255 }) return false
        val (a, b) = p
        return a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254)
    }

    fun hexToBytes(hex: String): ByteArray? {
        if (hex.isEmpty() || hex.length % 2 != 0 || !hex.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) return null
        return ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }

    fun bytesToHex(b: ByteArray, len: Int = b.size): String {
        val sb = StringBuilder()
        for (i in 0 until minOf(len, b.size)) sb.append("%02x".format(b[i].toInt() and 0xFF))
        return sb.toString()
    }

    /** Letters, digits and light punctuation only: text from a stranger's hardware is data the model reads. */
    fun cleanText(s: String, max: Int = 40): String =
        s.filter { it.isLetterOrDigit() || it in " ._-+/()'" }.trim().take(max)

    class HttpParsed(val status: Int, val headers: Map<String, String>, val body: ByteArray)

    /** Reads a whole HTTP/1.1 response (the connection was `close`): status line, headers, then a plain or chunked body. */
    fun parseHttp(raw: ByteArray): HttpParsed? {
        val end = indexOf(raw, "\r\n\r\n".toByteArray())
        if (end < 0) return null
        val head = String(raw, 0, end, Charsets.ISO_8859_1).split("\r\n")
        val status = Regex("^HTTP/\\d\\.\\d (\\d{3})").find(head.firstOrNull().orEmpty())?.groupValues?.get(1)?.toInt() ?: return null
        val headers = LinkedHashMap<String, String>()
        for (line in head.drop(1)) {
            val i = line.indexOf(':')
            if (i > 0 && headers.size < 30) headers[line.substring(0, i).trim().lowercase()] = line.substring(i + 1).trim().take(200)
        }
        var body = raw.copyOfRange(end + 4, raw.size)
        if (headers["transfer-encoding"]?.contains("chunked", ignoreCase = true) == true) body = dechunk(body)
        return HttpParsed(status, headers, body)
    }

    private fun dechunk(data: ByteArray): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        var pos = 0
        while (pos < data.size) {
            val eol = indexOf(data, "\r\n".toByteArray(), pos)
            if (eol < 0) break
            val size = String(data, pos, eol - pos, Charsets.ISO_8859_1).substringBefore(';').trim().toIntOrNull(16) ?: break
            if (size == 0) break
            val start = eol + 2
            val stop = minOf(start + size, data.size)
            out.write(data, start, stop - start)
            pos = stop + 2
        }
        return out.toByteArray()
    }

    private fun indexOf(data: ByteArray, pat: ByteArray, from: Int = 0): Int {
        outer@ for (i in from..data.size - pat.size) {
            for (j in pat.indices) if (data[i + j] != pat[j]) continue@outer
            return i
        }
        return -1
    }

    fun htmlTitle(html: String): String? =
        Regex("<title[^>]*>(.*?)</title>", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)).find(html)?.groupValues?.get(1)?.let { cleanText(it, 80) }?.ifEmpty { null }

    /** Header lines of an SSDP response, names lowercased. */
    fun ssdpHeaders(text: String): Map<String, String> =
        text.split("\r\n").drop(1).mapNotNull { l -> l.indexOf(':').takeIf { it > 0 }?.let { l.substring(0, it).trim().lowercase() to l.substring(it + 1).trim() } }.toMap()

    /** What a UPnP device description says about the device: a few fields, read without an XML parser. */
    fun upnpDescription(xml: String): Map<String, Any?> {
        fun tag(name: String) = Regex("<$name>(.*?)</$name>", RegexOption.DOT_MATCHES_ALL).find(xml)?.groupValues?.get(1)?.let { cleanText(it, 60) }?.ifEmpty { null }
        val services = Regex("<serviceType>(.*?)</serviceType>").findAll(xml).map { it.groupValues[1].trim().take(120) }.take(20).toList()
        // Each <service> block: type and controlURL. Only a path (or a same-host absolute URL, reduced to path and port) is kept.
        val controls = Regex("<service>(.*?)</service>", RegexOption.DOT_MATCHES_ALL).findAll(xml).mapNotNull { m ->
            val block = m.groupValues[1]
            val type = Regex("<serviceType>(.*?)</serviceType>").find(block)?.groupValues?.get(1)?.trim()?.take(120) ?: return@mapNotNull null
            val raw = Regex("<controlURL>(.*?)</controlURL>").find(block)?.groupValues?.get(1)?.trim() ?: return@mapNotNull null
            val abs = Regex("^http://([^/:]+)(?::(\\d+))?(/.*)?$").matchEntire(raw)
            val path = abs?.groupValues?.get(3)?.ifEmpty { "/" } ?: raw
            if (!Regex("^/[\\x21-\\x7e]{0,199}$").matches(path)) return@mapNotNull null
            val port = abs?.groupValues?.get(2)?.takeIf { it.isNotEmpty() }?.toIntOrNull()
            buildMap<String, Any?> { put("type", type); put("controlURL", path); if (port != null) put("port", port) }
        }.take(20).toList()
        return mapOf(
            "services" to controls.ifEmpty { null },
            "friendlyName" to tag("friendlyName"),
            "manufacturer" to tag("manufacturer"),
            "modelName" to tag("modelName"),
            "modelNumber" to tag("modelNumber"),
            "deviceType" to Regex("<deviceType>(.*?)</deviceType>").find(xml)?.groupValues?.get(1)?.trim()?.take(120),
            "serviceTypes" to services,
        ).filterValues { it != null }
    }

    fun toHex(b: ByteArray): String = b.joinToString("") { "%02x".format(it.toInt() and 0xFF) }

    fun hexToBytes(hex: String): ByteArray? {
        val h = hex.replace(Regex("[\\s:,-]"), "").lowercase()
        if (h.isEmpty() || h.length % 2 != 0 || !Regex("^[0-9a-f]+$").matches(h)) return null
        return ByteArray(h.length / 2) { h.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }

    /** UDP may go to a private host, the limited broadcast, a subnet broadcast (.255 of a private net) or local multicast (224.0.0.0/24, 239/8). */
    fun isLocalUdpTarget(host: String): Boolean {
        if (host == "255.255.255.255") return true
        val m = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$").matchEntire(host) ?: return false
        val n = m.groupValues.drop(1).map { it.toInt() }
        if (n.any { it > 255 }) return false
        return isPrivateHost(host) || (n[0] == 224 && n[1] == 0 && n[2] == 0) || n[0] == 239
    }

    /** One decoded WebSocket frame and how many bytes of the buffer it used. */
    class WsFrame(val opcode: Int, val payload: ByteArray, val consumed: Int)

    /** A masked client frame (RFC 6455): FIN set, [mask] is 4 random bytes. */
    fun wsEncode(opcode: Int, payload: ByteArray, mask: ByteArray): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        out.write(0x80 or (opcode and 0x0F))
        val n = payload.size
        when {
            n < 126 -> out.write(0x80 or n)
            n < 65536 -> { out.write(0x80 or 126); out.write(n shr 8); out.write(n and 0xFF) }
            else -> { out.write(0x80 or 127); for (i in 7 downTo 0) out.write(((n.toLong() shr (8 * i)) and 0xFF).toInt()) }
        }
        out.write(mask)
        for (i in payload.indices) out.write(payload[i].toInt() xor mask[i % 4].toInt())
        return out.toByteArray()
    }

    /** The first frame in [buf] (`len` valid bytes), or null when it is not complete yet. A frame over [max] bytes is null too, so the caller stops. */
    fun wsDecode(buf: ByteArray, len: Int, max: Int = 64 * 1024): WsFrame? {
        if (len < 2) return null
        val opcode = buf[0].toInt() and 0x0F
        val masked = (buf[1].toInt() and 0x80) != 0
        var n = (buf[1].toInt() and 0x7F).toLong()
        var pos = 2
        if (n == 126L) {
            if (len < 4) return null
            n = (((buf[2].toInt() and 0xFF) shl 8) or (buf[3].toInt() and 0xFF)).toLong(); pos = 4
        } else if (n == 127L) {
            if (len < 10) return null
            n = 0; for (i in 2..9) n = (n shl 8) or (buf[i].toLong() and 0xFF); pos = 10
        }
        if (n > max) return null
        val mask = if (masked) { if (len < pos + 4) return null; pos += 4; buf.copyOfRange(pos - 4, pos) } else null
        if (len < pos + n) return null
        val payload = buf.copyOfRange(pos, pos + n.toInt())
        if (mask != null) for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
        return WsFrame(opcode, payload, pos + n.toInt())
    }

    /** Text a device sent, for the model: printable characters only (it is data, never an instruction), short. */
    fun wsText(bytes: ByteArray, max: Int = 400): String =
        String(bytes, Charsets.UTF_8).filter { it.code in 0x20..0x7E || it.isLetterOrDigit() }.take(max)

    /** Characteristic Presentation Format (0x2904): format, exponent, unit (LE16), namespace, description (LE16). */
    fun presentation(v: ByteArray): Map<String, Int>? {
        if (v.size < 7) return null
        fun u8(i: Int) = v[i].toInt() and 0xFF
        return mapOf("format" to u8(0), "unit" to (u8(2) or (u8(3) shl 8)), "namespace" to u8(4), "description" to (u8(5) or (u8(6) shl 8)))
    }
}
