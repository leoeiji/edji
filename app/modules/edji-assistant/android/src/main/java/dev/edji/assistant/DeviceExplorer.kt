package dev.edji.assistant

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.SystemClock
import expo.modules.kotlin.Promise
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Bluetooth discovery and exploration (ADR 0042). Everything here is on
 * demand, read-only and bounded by a timeout: no writes, no descriptor writes
 * (so no notification is ever enabled), no reads outside [READ_ALLOWLIST].
 * Results are raw observations; `interpret.ts` decides what they mean.
 *
 * Android limits this respects: SDP exposes only UUIDs (`fetchUuidsWithSdp`);
 * GATT needs a connection and a device already connected to another host may
 * refuse a second one; BLE scans are throttled (5 starts per 30 s); BLE
 * addresses are often random, so only the bonded address is stable.
 */
object DeviceExplorer {

    private val work = Executors.newCachedThreadPool()
    private val main = Handler(Looper.getMainLooper())
    internal val cancelers = ConcurrentLinkedQueue<() -> Unit>()

    /** Mirror of `READ_ALLOWLIST` in `plugins/devices/knowledge.ts`: identity and battery only; no serial number. */
    private val READ_ALLOWLIST = listOf(
        "180a" to "2a29", "180a" to "2a24", "180a" to "2a26", "180a" to "2a27", "180a" to "2a28",
        "180f" to "2a19",
    )

    private val DESC_USER_DESCRIPTION: UUID = UUID.fromString("00002901-0000-1000-8000-00805f9b34fb")
    private val DESC_PRESENTATION: UUID = UUID.fromString("00002904-0000-1000-8000-00805f9b34fb")
    private val DESC_CCC: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    private const val SCAN_CAP = 40
    private const val BASE_SUFFIX = "-0000-1000-8000-00805f9b34fb"

    fun cancelAll() {
        while (true) (cancelers.poll() ?: break).invoke()
    }

    // ---- permissions and adapter

    private fun adapter(context: Context): BluetoothAdapter? = context.getSystemService(BluetoothManager::class.java)?.adapter

    private fun hasConnect(context: Context) =
        Build.VERSION.SDK_INT < 31 || DevicePermissions.has(context, Manifest.permission.BLUETOOTH_CONNECT)

    private fun hasScan(context: Context) =
        if (Build.VERSION.SDK_INT >= 31) DevicePermissions.has(context, Manifest.permission.BLUETOOTH_SCAN)
        else DevicePermissions.has(context, Manifest.permission.ACCESS_FINE_LOCATION)

    private fun shortUuid(uuid: UUID): String {
        val s = uuid.toString().lowercase()
        return if (s.startsWith("0000") && s.endsWith(BASE_SUFFIX)) s.substring(4, 8) else s
    }

    /** Runs [block] off the main thread and resolves its map; any failure becomes `failed`, never a rejected promise. */
    private fun async(promise: Promise, fallback: Map<String, Any?>, block: () -> Map<String, Any?>) {
        work.execute {
            val result = try {
                block()
            } catch (e: SecurityException) {
                fallback + ("status" to "denied")
            } catch (e: Exception) {
                AssistantLog.log("devices: ${e.javaClass.simpleName}: ${e.message}")
                fallback + ("status" to "failed")
            }
            promise.resolve(result)
        }
    }

    // ---- raw device

    @SuppressLint("MissingPermission")
    private fun raw(d: BluetoothDevice, connected: Boolean, profiles: List<String>, rssi: Int?, result: ScanResult?): MutableMap<String, Any?> {
        val link = when (d.type) {
            BluetoothDevice.DEVICE_TYPE_CLASSIC -> "classic"
            BluetoothDevice.DEVICE_TYPE_LE -> "le"
            BluetoothDevice.DEVICE_TYPE_DUAL -> "dual"
            else -> "unknown"
        }
        val m = mutableMapOf<String, Any?>(
            "address" to d.address,
            "name" to (d.name ?: result?.scanRecord?.deviceName),
            "link" to link,
            "bonded" to (d.bondState == BluetoothDevice.BOND_BONDED),
            "connected" to connected,
            "profiles" to profiles,
        )
        if (rssi != null) m["rssi"] = rssi
        d.bluetoothClass?.deviceClass?.let { if (it != 0) m["deviceClass"] = it }
        val rec = result?.scanRecord
        if (rec != null) {
            val ids = mutableListOf<Int>()
            val sparse = rec.manufacturerSpecificData
            if (sparse != null) for (i in 0 until sparse.size()) ids.add(sparse.keyAt(i))
            if (ids.isNotEmpty()) m["manufacturerIds"] = ids
            val uuids = rec.serviceUuids?.map { shortUuid(it.uuid) }.orEmpty()
            if (uuids.isNotEmpty()) m["serviceUuids"] = uuids
        }
        return m
    }

    // ---- connected devices, by profile

    /** Profile name → connected devices. Blocks up to ~3 s: call off the main thread. */
    @SuppressLint("MissingPermission")
    private fun connectedProfiles(context: Context): Map<String, List<BluetoothDevice>> {
        val bt = adapter(context) ?: return emptyMap()
        val out = java.util.concurrent.ConcurrentHashMap<String, List<BluetoothDevice>>()
        val specs = mutableListOf("a2dp" to BluetoothProfile.A2DP, "headset" to BluetoothProfile.HEADSET)
        if (Build.VERSION.SDK_INT >= 29) specs.add("hearing_aid" to 21)
        if (Build.VERSION.SDK_INT >= 33) specs.add("le_audio" to 22)
        val latch = CountDownLatch(specs.size)
        for ((name, id) in specs) {
            val asked = try {
                bt.getProfileProxy(context, object : BluetoothProfile.ServiceListener {
                    override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
                        try {
                            out[name] = proxy.connectedDevices
                        } catch (_: SecurityException) {
                        } finally {
                            bt.closeProfileProxy(profile, proxy)
                            latch.countDown()
                        }
                    }

                    override fun onServiceDisconnected(profile: Int) {}
                }, id)
            } catch (_: Exception) {
                false
            }
            if (!asked) latch.countDown()
        }
        latch.await(3, TimeUnit.SECONDS)
        val gatt = try {
            context.getSystemService(BluetoothManager::class.java)?.getConnectedDevices(BluetoothProfile.GATT).orEmpty()
        } catch (_: SecurityException) {
            emptyList()
        }
        if (gatt.isNotEmpty()) out["gatt"] = gatt
        return out
    }

    private fun profilesOf(address: String, by: Map<String, List<BluetoothDevice>>) =
        by.filterValues { list -> list.any { it.address == address } }.keys.toList()

    fun connected(context: Context, promise: Promise) {
        async(promise, mapOf("devices" to emptyList<Any>())) {
            if (adapter(context)?.isEnabled != true) return@async mapOf("status" to "unavailable", "devices" to emptyList<Any>())
            if (!hasConnect(context)) return@async mapOf("status" to "denied", "devices" to emptyList<Any>())
            val by = connectedProfiles(context)
            val devices = by.values.flatten().distinctBy { it.address }.map { raw(it, true, profilesOf(it.address, by), null, null) }
            mapOf("status" to "ok", "devices" to devices)
        }
    }

    // ---- discover

    @Suppress("UNCHECKED_CAST")
    fun discover(context: Context, options: Map<String, Any?>, promise: Promise) {
        val empty = mapOf("devices" to emptyList<Any>())
        async(promise, empty) {
            val bt = adapter(context)
            if (bt == null || !bt.isEnabled) return@async mapOf("status" to "unavailable", "devices" to emptyList<Any>())
            val include = (options["include"] as? List<String>).orEmpty()
            val transports = (options["transports"] as? List<String>).orEmpty()
            val seconds = ((options["seconds"] as? Number)?.toInt() ?: 8).coerceIn(3, 15)
            var status = "ok"
            val found = LinkedHashMap<String, MutableMap<String, Any?>>()

            val wantsKnown = include.contains("bonded") || include.contains("connected")
            if (wantsKnown) {
                if (!hasConnect(context)) {
                    status = "denied"
                } else {
                    val by = connectedProfiles(context)
                    if (include.contains("connected")) {
                        for (d in by.values.flatten().distinctBy { it.address }) found[d.address] = raw(d, true, profilesOf(d.address, by), null, null)
                    }
                    if (include.contains("bonded")) {
                        for (d in bt.bondedDevices.orEmpty()) {
                            val profiles = profilesOf(d.address, by)
                            found.getOrPut(d.address) { raw(d, profiles.isNotEmpty(), profiles, null, null) }
                        }
                    }
                }
            }

            if (include.contains("nearby")) {
                if (!hasScan(context) || !hasConnect(context)) {
                    if (found.isEmpty()) status = "denied"
                } else {
                    val nearby = LinkedHashMap<String, MutableMap<String, Any?>>()
                    var scanStatus = "ok"
                    if (transports.contains("ble")) scanStatus = scanBle(context, bt, seconds, nearby)
                    if (transports.contains("classic")) {
                        val s = scanClassic(context, bt, nearby)
                        if (scanStatus == "ok") scanStatus = s
                    }
                    for ((addr, m) in nearby.entries.sortedByDescending { (it.value["rssi"] as? Int) ?: -200 }.take(SCAN_CAP)) {
                        val cur = found[addr]
                        if (cur == null) found[addr] = m
                        else {
                            // Keep what the system said (bonded, profiles), add what the air said.
                            for (k in listOf("rssi", "manufacturerIds", "serviceUuids", "deviceClass")) m[k]?.let { cur[k] = it }
                            if (cur["name"] == null) cur["name"] = m["name"]
                        }
                    }
                    if (nearby.isEmpty() && scanStatus != "ok") status = scanStatus
                }
            }
            mapOf("status" to status, "devices" to found.values.toList())
        }
    }

    /** BLE scan for [seconds], balanced mode (no low-latency burn). Android refuses a 6th start in 30 s: that is `busy`. */
    @SuppressLint("MissingPermission")
    private fun scanBle(context: Context, bt: BluetoothAdapter, seconds: Int, into: MutableMap<String, MutableMap<String, Any?>>): String {
        val scanner = bt.bluetoothLeScanner ?: return "unavailable"
        val stop = CountDownLatch(1)
        var failure: String? = null
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val d = result.device
                synchronized(into) {
                    val m = raw(d, false, emptyList(), result.rssi, result)
                    val prev = into[d.address]
                    if (prev == null) into[d.address] = m
                    else {
                        prev["rssi"] = result.rssi
                        for (k in listOf("manufacturerIds", "serviceUuids")) {
                            val merged = ((prev[k] as? List<*>).orEmpty() + (m[k] as? List<*>).orEmpty()).distinct()
                            if (merged.isNotEmpty()) prev[k] = merged
                        }
                        if (prev["name"] == null) prev["name"] = m["name"]
                    }
                }
            }

            override fun onScanFailed(errorCode: Int) {
                failure = if (errorCode == SCAN_FAILED_SCANNING_TOO_FREQUENTLY) "busy" else "failed"
                stop.countDown()
            }
        }
        val cancel = { stop.countDown() }
        cancelers.add(cancel)
        try {
            scanner.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build(), callback)
            stop.await(seconds.toLong(), TimeUnit.SECONDS)
        } finally {
            cancelers.remove(cancel)
            try {
                scanner.stopScan(callback)
            } catch (_: Exception) {
            }
        }
        return failure ?: "ok"
    }

    /** Classic discovery: ~12 s and heavy on the radio, so only when asked. It also disturbs audio streaming. */
    @SuppressLint("MissingPermission")
    private fun scanClassic(context: Context, bt: BluetoothAdapter, into: MutableMap<String, MutableMap<String, Any?>>): String {
        val finished = CountDownLatch(1)
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) {
                when (intent.action) {
                    BluetoothDevice.ACTION_FOUND -> {
                        @Suppress("DEPRECATION")
                        val d = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE) ?: return
                        val rssi = intent.getShortExtra(BluetoothDevice.EXTRA_RSSI, Short.MIN_VALUE).toInt().takeIf { it != Short.MIN_VALUE.toInt() }
                        synchronized(into) {
                            val m = raw(d, false, emptyList(), rssi, null)
                            val prev = into[d.address]
                            if (prev == null) into[d.address] = m else if (prev["deviceClass"] == null) m["deviceClass"]?.let { prev["deviceClass"] = it }
                        }
                    }
                    BluetoothAdapter.ACTION_DISCOVERY_FINISHED -> finished.countDown()
                }
            }
        }
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_FOUND)
            addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED)
        }
        registerSystem(context, receiver, filter)
        val cancel = { finished.countDown() }
        cancelers.add(cancel)
        try {
            if (!bt.startDiscovery()) return "failed"
            if (!finished.await(15, TimeUnit.SECONDS)) return "timeout"
        } finally {
            cancelers.remove(cancel)
            try {
                bt.cancelDiscovery()
            } catch (_: Exception) {
            }
            try {
                context.unregisterReceiver(receiver)
            } catch (_: Exception) {
            }
        }
        return "ok"
    }

    private fun registerSystem(context: Context, receiver: BroadcastReceiver, filter: IntentFilter) {
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
        else context.registerReceiver(receiver, filter)
    }

    // ---- SDP

    /** `fetchUuidsWithSdp`: the UUIDs the device lists, nothing more (Android does not expose the SDP records). */
    @SuppressLint("MissingPermission")
    fun probeSdp(context: Context, address: String, timeoutMs: Long, promise: Promise) {
        val fallback: Map<String, Any?> = mapOf("uuids" to emptyList<String>())
        async(promise, fallback) {
            val bt = adapter(context)
            if (bt == null || !bt.isEnabled) return@async mapOf("status" to "unavailable", "uuids" to emptyList<String>())
            if (!hasConnect(context)) return@async mapOf("status" to "denied", "uuids" to emptyList<String>())
            val dev = bt.getRemoteDevice(address)
            val got = CountDownLatch(1)
            var fresh: List<String>? = null
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(c: Context, intent: Intent) {
                    @Suppress("DEPRECATION")
                    val d = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE)
                    if (d?.address != address) return
                    @Suppress("DEPRECATION")
                    val arr = intent.getParcelableArrayExtra(BluetoothDevice.EXTRA_UUID)
                    fresh = arr?.mapNotNull { (it as? ParcelUuid)?.uuid?.let(::shortUuid) }.orEmpty()
                    got.countDown()
                }
            }
            registerSystem(context, receiver, IntentFilter(BluetoothDevice.ACTION_UUID))
            val cancel = { got.countDown() }
            cancelers.add(cancel)
            try {
                if (!dev.fetchUuidsWithSdp()) {
                    return@async mapOf("status" to "failed", "uuids" to cachedUuids(dev))
                }
                val ok = got.await(timeoutMs, TimeUnit.MILLISECONDS) && fresh != null
                if (ok) mapOf("status" to "ok", "uuids" to fresh!!.distinct())
                else mapOf("status" to "timeout", "uuids" to cachedUuids(dev))
            } finally {
                cancelers.remove(cancel)
                try {
                    context.unregisterReceiver(receiver)
                } catch (_: Exception) {
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun cachedUuids(dev: BluetoothDevice): List<String> = dev.uuids?.map { shortUuid(it.uuid) }.orEmpty().distinct()

    // ---- GATT

    private fun propertyNames(p: Int): List<String> = buildList {
        if (p and BluetoothGattCharacteristic.PROPERTY_BROADCAST != 0) add("broadcast")
        if (p and BluetoothGattCharacteristic.PROPERTY_READ != 0) add("read")
        if (p and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) add("write_no_response")
        if (p and BluetoothGattCharacteristic.PROPERTY_WRITE != 0) add("write")
        if (p and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0) add("notify")
        if (p and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0) add("indicate")
        if (p and BluetoothGattCharacteristic.PROPERTY_SIGNED_WRITE != 0) add("signed_write")
        if (p and BluetoothGattCharacteristic.PROPERTY_EXTENDED_PROPS != 0) add("extended")
    }

    /**
     * Connects, lists services/characteristics/descriptors (properties only)
     * and reads the few allowlisted characteristics one by one. It never
     * writes, never enables notifications and always closes the connection.
     */
    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION")
    fun probeGatt(context: Context, address: String, timeoutMs: Long, promise: Promise) {
        val fallback: Map<String, Any?> = mapOf("services" to emptyList<Any>(), "reads" to emptyList<Any>())
        val bt = adapter(context)
        if (bt == null || !bt.isEnabled) return promise.resolve(fallback + ("status" to "unavailable"))
        if (!hasConnect(context)) return promise.resolve(fallback + ("status" to "denied"))

        val done = AtomicBoolean(false)
        val services = mutableListOf<Map<String, Any?>>()
        val reads = mutableListOf<Map<String, Any?>>()
        val instances = HashMap<BluetoothGattCharacteristic, Int>()
        val descPending = ArrayDeque<Pair<BluetoothGattDescriptor, MutableMap<String, Any?>>>()
        var currentDesc: MutableMap<String, Any?>? = null
        var gattRef: BluetoothGatt? = null
        var gattStatus: Int? = null
        val pending = ArrayDeque<BluetoothGattCharacteristic>()
        lateinit var cancel: () -> Unit

        fun finish(status: String) {
            if (!done.compareAndSet(false, true)) return
            cancelers.remove(cancel)
            try {
                gattRef?.disconnect()
                gattRef?.close()
            } catch (_: Exception) {
            }
            val out = mutableMapOf<String, Any?>("status" to status, "services" to services.toList(), "reads" to reads.toList())
            gattStatus?.let { out["gattStatus"] = it }
            promise.resolve(out)
        }
        cancel = { finish("failed") }
        cancelers.add(cancel)
        main.postDelayed({ finish("timeout") }, timeoutMs)

        fun readNext(gatt: BluetoothGatt) {
            val desc = descPending.removeFirstOrNull()
            if (desc != null) {
                currentDesc = desc.second
                val ok = try { gatt.readDescriptor(desc.first) } catch (_: SecurityException) { false }
                if (ok) return
                currentDesc = null
                return readNext(gatt)
            }
            val next = pending.removeFirstOrNull()
            if (next == null) return finish("ok")
            val started = try {
                gatt.readCharacteristic(next)
            } catch (_: SecurityException) {
                false
            }
            if (!started) {
                reads.add(mapOf("service" to shortUuid(next.service.uuid), "uuid" to shortUuid(next.uuid), "instance" to (instances[next] ?: 0), "status" to "failed"))
                readNext(gatt)
            }
        }

        val callback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    if (!gatt.discoverServices()) finish("failed")
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    gattStatus = status
                    finish(if (services.isEmpty()) "failed" else "ok")
                } else if (status != BluetoothGatt.GATT_SUCCESS) {
                    gattStatus = status
                    finish("failed")
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    gattStatus = status
                    return finish("failed")
                }
                for (s in gatt.services) {
                    services.add(
                        mapOf(
                            "uuid" to shortUuid(s.uuid),
                            "characteristics" to s.characteristics.map { c ->
                                mapOf(
                                    "uuid" to shortUuid(c.uuid),
                                    "properties" to propertyNames(c.properties),
                                    "descriptors" to c.descriptors.map { shortUuid(it.uuid) },
                                )
                            },
                        ),
                    )
                    val seen = HashMap<String, Int>()
                    for (c in s.characteristics) {
                        val key = shortUuid(s.uuid) to shortUuid(c.uuid)
                        val n = seen.merge("${key.first}/${key.second}", 1, Int::plus)!! - 1
                        if (key in READ_ALLOWLIST && c.properties and BluetoothGattCharacteristic.PROPERTY_READ != 0) {
                            instances[c] = n
                            pending.add(c)
                        }
                    }
                }
                readNext(gatt)
            }

            override fun onCharacteristicRead(gatt: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
                val svc = shortUuid(c.service.uuid)
                val id = shortUuid(c.uuid)
                val entry = mutableMapOf<String, Any?>("service" to svc, "uuid" to id, "instance" to (instances[c] ?: 0))
                when (status) {
                    BluetoothGatt.GATT_SUCCESS -> {
                        entry["status"] = "ok"
                        val v = c.value ?: ByteArray(0)
                        if (id == "2a19") entry["percent"] = if (v.isNotEmpty()) v[0].toInt() and 0xFF else null
                        else entry["text"] = String(v, Charsets.UTF_8).take(64)
                    }
                    BluetoothGatt.GATT_INSUFFICIENT_AUTHENTICATION -> entry["status"] = "auth"
                    BluetoothGatt.GATT_INSUFFICIENT_ENCRYPTION -> entry["status"] = "encryption"
                    BluetoothGatt.GATT_READ_NOT_PERMITTED -> entry["status"] = "not_permitted"
                    else -> {
                        entry["status"] = "failed"
                        gattStatus = status
                    }
                }
                reads.add(entry)
                // Descriptors that label a read-allowed characteristic (User Description, Presentation Format): read-only too.
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    for (u in listOf(DESC_USER_DESCRIPTION, DESC_PRESENTATION)) c.getDescriptor(u)?.let { descPending.add(it to entry) }
                }
                readNext(gatt)
            }

            override fun onDescriptorRead(gatt: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
                val entry = currentDesc
                currentDesc = null
                if (entry != null && status == BluetoothGatt.GATT_SUCCESS) {
                    val v = d.value ?: ByteArray(0)
                    if (d.uuid == DESC_USER_DESCRIPTION) DeviceRules.cleanText(String(v, Charsets.UTF_8), 40).ifEmpty { null }?.let { entry["label"] = it }
                    else DeviceRules.presentation(v)?.let { entry["presentation"] = it }
                }
                readNext(gatt)
            }
        }
        try {
            val dev = bt.getRemoteDevice(address)
            gattRef = dev.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
            if (gattRef == null) finish("failed")
        } catch (e: SecurityException) {
            finish("denied")
        } catch (e: Exception) {
            finish("failed")
        }
    }

    // ---- audio

    private fun typeName(t: Int): String = when (t) {
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "bluetooth_a2dp"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "bluetooth_sco"
        AudioDeviceInfo.TYPE_HEARING_AID -> "hearing_aid"
        26 -> "ble_headset"
        27 -> "ble_speaker"
        30 -> "ble_broadcast"
        else -> "type_$t"
    }

    private fun encodingName(e: Int): String = when (e) {
        2 -> "pcm_16"
        3 -> "pcm_8"
        4 -> "pcm_float"
        5 -> "ac3"
        6 -> "e_ac3"
        7 -> "dts"
        9 -> "mp3"
        10 -> "aac_lc"
        21 -> "pcm_24"
        22 -> "pcm_32"
        else -> "enc_$e"
    }

    /** What the Android audio stack lists for [address]; it does not expose the negotiated codec. */
    fun probeAudio(context: Context, address: String): Map<String, Any?> {
        val audio = context.getSystemService(AudioManager::class.java)
            ?: return mapOf("status" to "unavailable", "endpoints" to emptyList<Any>(), "profiles" to emptyList<String>())
        val endpoints = if (Build.VERSION.SDK_INT >= 28) {
            audio.getDevices(AudioManager.GET_DEVICES_ALL).filter { it.address.equals(address, ignoreCase = true) }.map {
                mapOf(
                    "type" to typeName(it.type),
                    "source" to it.isSource,
                    "sink" to it.isSink,
                    "sampleRates" to it.sampleRates.toList(),
                    "channelCounts" to it.channelCounts.toList(),
                    "encodings" to it.encodings.map(::encodingName),
                )
            }
        } else emptyList()
        // Profiles need the proxies, which block briefly; probeAudio itself is called off the main thread by Expo's async.
        val profiles = if (hasConnect(context)) profilesOf(address, connectedProfiles(context)) else emptyList()
        return mapOf("status" to "ok", "endpoints" to endpoints, "profiles" to profiles)
    }

    // ---- control primitives (ADR 0043)
    // The JS layer already checked approval, the grant, the observed properties and the rate. These only
    // refuse what must never run (firmware update), bound everything with a timeout and always close.

    /** Firmware-update services: never written, whatever the caller says. Mirror of `WRITE_DENYLIST` in `knowledge.ts`. */
    private val WRITE_DENYLIST = setOf(
        "0000fe59-0000-1000-8000-00805f9b34fb",
        "8ec90001-f315-4f60-9fb8-838830daea50",
        "00001530-1212-efde-1523-785feabcd123",
        "1d14d6ee-fd63-4fa1-bfa4-8f47b42119f0",
    )

    private val MAX_WRITE_BYTES = 128

    private fun uuidOrNull(text: String): UUID? = try { UUID.fromString(text) } catch (_: IllegalArgumentException) { null }

    fun gattWrite(context: Context, address: String, service: String, characteristic: String, hex: String, withResponse: Boolean, timeoutMs: Long, promise: Promise) {
        val payload = DeviceRules.hexToBytes(hex)
        val svc = uuidOrNull(service)
        val chr = uuidOrNull(characteristic)
        if (payload == null || payload.size > MAX_WRITE_BYTES || svc == null || chr == null || svc.toString() in WRITE_DENYLIST) {
            return promise.resolve(mapOf("status" to "rejected", "bytes" to 0))
        }
        gattControl(context, address, svc, chr, payload, withResponse, 0, timeoutMs, promise)
    }

    fun gattSubscribe(context: Context, address: String, service: String, characteristic: String, seconds: Int, timeoutMs: Long, promise: Promise) {
        val svc = uuidOrNull(service)
        val chr = uuidOrNull(characteristic)
        if (svc == null || chr == null || svc.toString() in WRITE_DENYLIST) return promise.resolve(mapOf("status" to "rejected", "events" to emptyList<Any>()))
        gattControl(context, address, svc, chr, null, false, seconds.coerceIn(1, 30), timeoutMs, promise)
    }

    /** One connection for a write ([payload]) or a subscription ([seconds] > 0): connect, find the characteristic, act, undo, close. */
    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION")
    private fun gattControl(context: Context, address: String, svc: UUID, chr: UUID, payload: ByteArray?, withResponse: Boolean, seconds: Int, timeoutMs: Long, promise: Promise) {
        val subscribe = payload == null
        val base: Map<String, Any?> = mapOf("bytes" to 0, "events" to emptyList<Any>())
        val bt = adapter(context)
        if (bt == null || !bt.isEnabled) return promise.resolve(base + ("status" to "unavailable"))
        if (!hasConnect(context)) return promise.resolve(base + ("status" to "denied"))

        val done = AtomicBoolean(false)
        val events = CopyOnWriteArrayList<Map<String, Any?>>()
        val started = SystemClock.elapsedRealtime()
        var gattRef: BluetoothGatt? = null
        var gattStatus: Int? = null
        var stopping = false
        lateinit var cancel: () -> Unit

        fun finish(status: String) {
            if (!done.compareAndSet(false, true)) return
            cancelers.remove(cancel)
            try {
                gattRef?.disconnect()
                gattRef?.close()
            } catch (_: Exception) {
            }
            val out = mutableMapOf<String, Any?>("status" to status, "bytes" to (payload?.size ?: 0), "events" to events.toList())
            gattStatus?.let { out["gattStatus"] = it }
            promise.resolve(out)
        }
        cancel = { finish("failed") }
        cancelers.add(cancel)
        main.postDelayed({ finish("timeout") }, timeoutMs)

        val callback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    if (!gatt.discoverServices()) finish("failed")
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                    gattStatus = status
                    finish("failed")
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                val c = gatt.getService(svc)?.getCharacteristic(chr)
                if (status != BluetoothGatt.GATT_SUCCESS || c == null) {
                    gattStatus = status
                    return finish("failed")
                }
                if (!subscribe) {
                    c.writeType = if (withResponse) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                    c.value = payload
                    if (!gatt.writeCharacteristic(c)) finish("failed")
                } else {
                    val ccc = c.getDescriptor(DESC_CCC)
                    val indicate = c.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY == 0
                    if (ccc == null || !gatt.setCharacteristicNotification(c, true)) return finish("failed")
                    ccc.value = if (indicate) BluetoothGattDescriptor.ENABLE_INDICATION_VALUE else BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    if (!gatt.writeDescriptor(ccc)) finish("failed")
                }
            }

            override fun onCharacteristicWrite(gatt: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
                if (subscribe) return
                if (status != BluetoothGatt.GATT_SUCCESS) gattStatus = status
                finish(if (status == BluetoothGatt.GATT_SUCCESS) "ok" else "failed")
            }

            override fun onDescriptorWrite(gatt: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
                if (!subscribe) return
                if (stopping) return finish("ok")
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    gattStatus = status
                    return finish("failed")
                }
                // Listen for [seconds], then turn the notification off again (a bonded peripheral keeps the setting).
                main.postDelayed({
                    if (done.get()) return@postDelayed
                    stopping = true
                    val c = d.characteristic
                    try {
                        gatt.setCharacteristicNotification(c, false)
                        d.value = BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
                        if (!gatt.writeDescriptor(d)) finish("ok")
                    } catch (_: Exception) {
                        finish("ok")
                    }
                    main.postDelayed({ finish("ok") }, 1500)
                }, seconds * 1000L)
            }

            override fun onCharacteristicChanged(gatt: BluetoothGatt, c: BluetoothGattCharacteristic) {
                if (!subscribe || events.size >= 50 || stopping) return
                events.add(mapOf("afterMs" to (SystemClock.elapsedRealtime() - started), "hex" to DeviceRules.bytesToHex(c.value ?: ByteArray(0), MAX_WRITE_BYTES)))
            }
        }
        try {
            gattRef = bt.getRemoteDevice(address).connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
            if (gattRef == null) finish("failed")
        } catch (e: SecurityException) {
            finish("denied")
        } catch (e: Exception) {
            finish("failed")
        }
    }

    /** RFCOMM on a bonded device: connect, optionally send, then read for [readSeconds] up to [readBytes]. */
    @SuppressLint("MissingPermission")
    fun rfcomm(context: Context, address: String, uuid: String, sendHex: String?, readBytes: Int, readSeconds: Int, timeoutMs: Long, promise: Promise) {
        val base: Map<String, Any?> = mapOf("sent" to 0, "receivedHex" to "", "receivedBytes" to 0)
        val id = uuidOrNull(uuid)
        val send = if (sendHex == null) null else DeviceRules.hexToBytes(sendHex)
        if (id == null || (sendHex != null && (send == null || send.size > MAX_WRITE_BYTES))) return promise.resolve(base + ("status" to "rejected"))
        async(promise, base) {
            val bt = adapter(context)
            if (bt == null || !bt.isEnabled) return@async base + ("status" to "unavailable")
            if (!hasConnect(context)) return@async base + ("status" to "denied")
            val dev = bt.getRemoteDevice(address)
            if (dev.bondState != BluetoothDevice.BOND_BONDED) return@async base + ("status" to "rejected")
            try {
                bt.cancelDiscovery()
            } catch (_: Exception) {
            }
            val socket = dev.createRfcommSocketToServiceRecord(id)
            val timedOut = AtomicBoolean(false)
            val close = { try { socket.close() } catch (_: Exception) {} }
            val watchdog = Runnable { timedOut.set(true); close() }
            val cancel = { close() }
            cancelers.add(cancel)
            main.postDelayed(watchdog, timeoutMs)
            try {
                socket.connect()
                if (send != null) socket.outputStream.apply { write(send); flush() }
                val received = java.io.ByteArrayOutputStream()
                val input = socket.inputStream
                val end = SystemClock.elapsedRealtime() + readSeconds * 1000L
                val buf = ByteArray(256)
                while (SystemClock.elapsedRealtime() < end && received.size() < readBytes) {
                    val n = input.available()
                    if (n > 0) received.write(buf, 0, input.read(buf, 0, minOf(n, buf.size, readBytes - received.size()))) else Thread.sleep(50)
                }
                val bytes = received.toByteArray()
                mapOf("status" to "ok", "sent" to (send?.size ?: 0), "receivedHex" to DeviceRules.bytesToHex(bytes), "receivedBytes" to bytes.size)
            } catch (e: java.io.IOException) {
                base + ("status" to if (timedOut.get()) "timeout" else "failed")
            } finally {
                main.removeCallbacks(watchdog)
                cancelers.remove(cancel)
                close()
            }
        }
    }
}
