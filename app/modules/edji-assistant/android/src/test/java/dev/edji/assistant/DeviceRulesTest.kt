package dev.edji.assistant

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceRulesTest {

    @Test fun onlyPrivateIpv4HostsAreReachable() {
        for (ok in listOf("10.0.0.5", "172.16.1.1", "172.31.255.1", "192.168.0.10", "169.254.3.4")) assertTrue(ok, DeviceRules.isPrivateHost(ok))
        for (bad in listOf("127.0.0.1", "8.8.8.8", "172.32.0.1", "192.169.0.1", "300.1.1.1", "localhost", "::1", "example.com", "10.0.0")) assertFalse(bad, DeviceRules.isPrivateHost(bad))
    }

    @Test fun hexRoundTripsAndRejectsOddInput() {
        assertArrayEquals(byteArrayOf(0x01, 0xFF.toByte()), DeviceRules.hexToBytes("01ff"))
        assertNull(DeviceRules.hexToBytes("0"))
        assertNull(DeviceRules.hexToBytes("zz"))
        assertNull(DeviceRules.hexToBytes(""))
        assertEquals("01ff", DeviceRules.bytesToHex(byteArrayOf(1, 0xFF.toByte())))
    }

    @Test fun cleansTextFromHardware() {
        assertEquals("Fone Xscript", DeviceRules.cleanText("Fone X\n<script>"))
        assertFalse(DeviceRules.cleanText("a\nb<>").any { it == '\n' || it == '<' })
        assertEquals(10, DeviceRules.cleanText("x".repeat(100), 10).length)
    }

    @Test fun parsesAPlainHttpResponse() {
        val raw = "HTTP/1.1 200 OK\r\nServer: Test/1.0\r\nContent-Type: text/html\r\n\r\n<html><title>Painel</title></html>".toByteArray()
        val p = DeviceRules.parseHttp(raw)!!
        assertEquals(200, p.status)
        assertEquals("Test/1.0", p.headers["server"])
        assertEquals("Painel", DeviceRules.htmlTitle(String(p.body)))
    }

    @Test fun parsesAChunkedBodyAndRefusesGarbage() {
        val raw = "HTTP/1.1 404 Not Found\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n3\r\n!!!\r\n0\r\n\r\n".toByteArray()
        val p = DeviceRules.parseHttp(raw)!!
        assertEquals(404, p.status)
        assertEquals("hello!!!", String(p.body))
        assertNull(DeviceRules.parseHttp("not http".toByteArray()))
    }

    @Test fun keepsControlUrlsFromAUpnpDescription() {
        val xml = "<root><device><serviceList><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/upnp/control/RenderingControl1</controlURL></service>" +
            "<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>http://192.168.0.2:9197/upnp/control/AVTransport1</controlURL></service>" +
            "<service><serviceType>x</serviceType><controlURL>javascript:evil</controlURL></service></serviceList></device></root>"
        @Suppress("UNCHECKED_CAST") val s = DeviceRules.upnpDescription(xml)["services"] as List<Map<String, Any?>>
        assertEquals(2, s.size)
        assertEquals("/upnp/control/RenderingControl1", s[0]["controlURL"])
        assertEquals(9197, s[1]["port"])
    }

    @Test fun webSocketFramesRoundTrip() {
        val mask = byteArrayOf(1, 2, 3, 4)
        val text = "{\"event\":\"ms.channel.connect\"}".toByteArray()
        val enc = DeviceRules.wsEncode(1, text, mask)
        val dec = DeviceRules.wsDecode(enc, enc.size)!!
        assertEquals(1, dec.opcode)
        assertArrayEquals(text, dec.payload)
        assertEquals(enc.size, dec.consumed)
        assertNull(DeviceRules.wsDecode(enc, enc.size - 1))
        val big = ByteArray(300) { 7 }
        val encBig = DeviceRules.wsEncode(2, big, mask)
        assertEquals(300, DeviceRules.wsDecode(encBig, encBig.size)!!.payload.size)
        // an unmasked server frame with a 3-byte text
        val server = byteArrayOf(0x81.toByte(), 3, 'a'.code.toByte(), 'b'.code.toByte(), 'c'.code.toByte())
        assertEquals("abc", DeviceRules.wsText(DeviceRules.wsDecode(server, server.size)!!.payload))
    }

    @Test fun udpTargetsAreLocalOnly() {
        assertTrue(DeviceRules.isLocalUdpTarget("192.168.1.20"))
        assertTrue(DeviceRules.isLocalUdpTarget("255.255.255.255"))
        assertTrue(DeviceRules.isLocalUdpTarget("239.255.255.250"))
        assertTrue(DeviceRules.isLocalUdpTarget("224.0.0.251"))
        assertFalse(DeviceRules.isLocalUdpTarget("8.8.8.8"))
        assertFalse(DeviceRules.isLocalUdpTarget("224.1.0.1"))
        assertFalse(DeviceRules.isLocalUdpTarget("example.com"))
    }

    @Test fun hexRoundTrips() {
        assertArrayEquals(byteArrayOf(0x0a, 0xff.toByte()), DeviceRules.hexToBytes("0A:ff"))
        assertNull(DeviceRules.hexToBytes("abc"))
        assertEquals("0aff", DeviceRules.toHex(byteArrayOf(0x0a, 0xff.toByte())))
    }

    @Test fun readsAUpnpDescription() {
        val xml = "<root><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>Sala</friendlyName>" +
            "<manufacturer>ACME</manufacturer><modelName>TV 5</modelName><serviceList><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType></service></serviceList></device></root>"
        val d = DeviceRules.upnpDescription(xml)
        assertEquals("Sala", d["friendlyName"])
        assertEquals("ACME", d["manufacturer"])
        assertEquals(listOf("urn:schemas-upnp-org:service:AVTransport:1"), d["serviceTypes"])
        assertFalse(d.containsKey("modelNumber"))
    }

    @Test fun readsSsdpHeaders() {
        val h = DeviceRules.ssdpHeaders("HTTP/1.1 200 OK\r\nST: upnp:rootdevice\r\nLOCATION: http://192.168.0.2:80/d.xml\r\n\r\n")
        assertEquals("upnp:rootdevice", h["st"])
        assertEquals("http://192.168.0.2:80/d.xml", h["location"])
    }

    @Test fun readsThePresentationFormat() {
        // format uint8 (4), exponent 0, unit 0x27AD (percentage), namespace 1, description 0x0104
        val p = DeviceRules.presentation(byteArrayOf(4, 0, 0xAD.toByte(), 0x27, 1, 0x04, 0x01))!!
        assertEquals(4, p["format"])
        assertEquals(0x27AD, p["unit"])
        assertEquals(0x0104, p["description"])
        assertNull(DeviceRules.presentation(byteArrayOf(1, 2)))
    }
}
