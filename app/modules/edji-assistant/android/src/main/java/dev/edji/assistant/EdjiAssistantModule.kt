package dev.edji.assistant

import android.app.role.RoleManager
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * JS bridge for the voice path (command inbox with streamed replies,
 * assistant role, diagnostic log) and for routines and permissions (ADR 0005).
 * The voice session itself never needs JS to open the mic.
 */
class EdjiAssistantModule : Module() {

    private val context
        get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

    private val updateListener: (AppUpdater.Event) -> Unit = { e ->
        sendEvent(
            "onUpdate",
            mapOf("state" to e.state, "downloaded" to e.downloaded.toDouble(), "total" to e.total.toDouble(), "message" to e.message),
        )
    }

    /** A share received by the open activity, waiting for `takeShared` (the activity's own intent is the launch one). */
    @Volatile private var pendingShare: Intent? = null

    private val traceListener: (StoredTrace) -> Unit = { t -> sendEvent("onTrace", traceToMap(t)) }

    override fun definition() = ModuleDefinition {
        Name("EdjiAssistant")

        Events("onUpdate", "onTrace", "onShare")

        // "Compartilhar com o Edji" (ADR 0025): a share while the app is open arrives here; JS then calls `takeShared`.
        OnNewIntent { intent ->
            if (SharedContent.isShare(intent)) {
                pendingShare = intent
                sendEvent("onShare", emptyMap<String, Any?>())
            }
        }

        /** The launcher icon of a theme (ADR 0033): enables one activity-alias and disables the other, without killing the app. */
        Function("setLauncherIcon") { icon: String -> LauncherIcon.set(context, icon) }

        /** "O que tem na tela" (ADR 0025): the `screen` plugin's switch, mirrored for the voice session. */
        Function("setScreenReading") { on: Boolean -> ScreenContext.setReading(context, on) }

        Function("isScreenReading") { ScreenContext.isReading(context) }

        /** The screen under voice session [sessionId], or null (plugin off, nothing sent by Android, or another session). */
        Function("screenSnapshot") { sessionId: String -> ScreenContext.get(sessionId)?.toMap() }

        /** Opens [uri] (http, https, geo, google.navigation) in another app for the `open.*` tools (ADR 0035): "opened", "no_app" or "blocked". */
        Function("openExternal") { uri: String, pkg: String? -> ExternalOpen.open(context, appContext.currentActivity, uri, pkg) }

        /** What another app shared with the Edji, once: the share that opened the app or the newest one since. */
        AsyncFunction("takeShared") {
            val intent = pendingShare ?: appContext.currentActivity?.intent
            pendingShare = null
            SharedContent.take(context, intent)
        }

        // Re-registers routine triggers on every app start, not only at boot, and drops the APK of a finished update.
        OnCreate {
            appContext.reactContext?.applicationContext?.let { ctx ->
                RoutineEngine.post { RoutineEngine.sync(ctx) }
                AppUpdater.cleanUp(ctx)
            }
        }

        OnStartObserving {
            AppUpdater.addListener(updateListener)
            // Traces reach JS only while a screen listens ("Ao vivo", ADR 0019).
            RoutineEngine.addTraceListener(traceListener)
        }
        OnStopObserving {
            AppUpdater.removeListener(updateListener)
            RoutineEngine.removeTraceListener(traceListener)
        }

        /** Pending voice commands, oldest first, each with the earlier turns of its session. */
        AsyncFunction("pendingCommands") {
            val inbox = CommandInbox.get(context)
            inbox.pending().map { c ->
                val history = c.sessionId?.let { inbox.history(it, c.id) }.orEmpty().flatMap { turn ->
                    listOf(
                        mapOf("role" to "user", "content" to turn.text),
                        mapOf("role" to "assistant", "content" to turn.reply),
                    )
                }
                mapOf(
                    "id" to c.id.toDouble(),
                    "text" to c.text,
                    "createdAt" to c.createdAt.toDouble(),
                    "sessionId" to c.sessionId,
                    "audioPath" to c.audioPath,
                    "history" to history,
                )
            }
        }

        /**
         * Shows the reply so far in the open session. Returns false when the
         * session no longer waits for it, so the agent can stop streaming.
         */
        Function("pushReply") { id: Double, textSoFar: String ->
            CommandInbox.get(context).progress(id.toLong(), textSoFar)
        }

        /**
         * Shows a tool call as a chip in the session: [label] is already in
         * Portuguese ("Finanças · Registrar gasto"), [state] is `running`,
         * `done` or `failed`. Returns false once nobody is waiting.
         */
        Function("pushTool") { id: Double, toolCallId: String, label: String, state: String, kind: String? ->
            CommandInbox.get(context).tool(id.toLong(), toolCallId, label, state, kind ?: "tool")
        }

        /** The command's turn was saved as a conversation: the session offers "Abrir no Edji". */
        Function("markSaved") { id: Double -> CommandInbox.get(context).saved(id.toLong()) }

        /** Whether the session still waits for the command. Doesn't extend its deadline. */
        Function("isWaiting") { id: Double -> CommandInbox.get(context).isWaiting(id.toLong()) }

        /** The model is still working without visible text (e.g. reasoning): extends the session's deadline. */
        Function("heartbeat") { id: Double -> CommandInbox.get(context).heartbeat(id.toLong()) }

        /**
         * Reports how the agent finished a command (`done`, `setup`, `failed`
         * or `cancelled`). Returns false if it was no longer pending. Logs the
         * time from end of STT to full reply.
         */
        AsyncFunction("completeCommand") { id: Double, status: String, reply: String ->
            require(status in CommandInbox.FINAL_STATUSES) { "Unknown status $status" }
            val inbox = CommandInbox.get(context)
            val createdAt = inbox.pending().firstOrNull { it.id == id.toLong() }?.createdAt
            val changed = inbox.complete(id.toLong(), status, reply)
            if (changed && createdAt != null) {
                AssistantLog.log("fim do STT → resposta completa: ${System.currentTimeMillis() - createdAt} ms (comando ${id.toLong()})")
            }
            changed
        }

        Function("log") { message: String -> AssistantLog.log(message) }

        Function("isAssistant") {
            context.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true
        }

        // In-app update (ADR 0007)

        Function("installedVersion") { AppUpdater.installedVersion(context) }

        Function("canInstallUpdates") { AppUpdater.canInstall(context) }

        /**
         * Downloads the release APK, checks digest, package, version and key,
         * and opens the system installer. Resolves null once the installer has
         * it, or with a short Portuguese reason; progress and outcome come as
         * `onUpdate` events.
         */
        AsyncFunction("installUpdate") { url: String, sha256: String, size: Double, promise: Promise ->
            AppUpdater.update(context, url, sha256, size.toLong()) { problem -> promise.resolve(problem) }
        }

        // Routines (ADR 0005)

        AsyncFunction("listRoutines") { RoutineStore.get(context).listRoutines().map(RoutineJson::routineToMap) }

        /** Validates again (examples included), stores the routine enabled and registers its trigger. */
        AsyncFunction("saveRoutine") { draft: Map<String, Any?> ->
            val store = RoutineStore.get(context)
            val routine = store.insertRoutine(validated(draft), "agent")
            RoutineEngine.sync(context)
            AssistantLog.log("rotinas: criada ${routine.name}")
            RoutineJson.routineToMap(routine)
        }

        /** Stores one of the Edji's own routines, a moment (ADR 0019), with the same checks. */
        AsyncFunction("saveEdjiRoutine") { draft: Map<String, Any?> ->
            val routine = RoutineStore.get(context).insertRoutine(validated(draft), RoutineJson.EDJI)
            RoutineEngine.sync(context)
            AssistantLog.log("rotinas: momento criado ${routine.name}")
            RoutineJson.routineToMap(routine)
        }

        /** Replaces a routine with a validated draft (examples included). Null if the id is unknown. */
        AsyncFunction("updateRoutine") { id: String, draft: Map<String, Any?> ->
            val store = RoutineStore.get(context)
            val routine = store.updateRoutine(id, validated(draft)) ?: return@AsyncFunction null
            RoutineEngine.sync(context)
            AssistantLog.log("rotinas: alterada ${routine.name}")
            RoutineJson.routineToMap(routine)
        }

        /**
         * Dry run of a draft on its examples, on [samples] (trigger outputs)
         * and on the stored input of [failureIds]. Nothing runs or is stored.
         */
        AsyncFunction("testRoutine") { draft: Map<String, Any?>, samples: List<Map<String, Any?>>, failureIds: List<Double> ->
            val store = RoutineStore.get(context)
            val clean = validated(draft, runExamples = false)
            val examples = clean.getJSONArray("examples")
            val cases = buildList {
                for (i in 0 until examples.length()) add("exemplo ${i + 1}" to RoutineJson.stringMap(examples.getJSONObject(i).getJSONObject("input")))
                samples.forEachIndexed { i, s -> add("amostra ${i + 1}" to s.mapValues { (_, v) -> v?.toString().orEmpty() }) }
                for (id in failureIds) store.getFailure(id.toLong())?.let { add("falha ${it.id}" to it.input) }
            }
            RoutineJson.test(clean, cases)
        }

        /** Notifications of [packageName] showing now, newest first. Read live, never stored. */
        AsyncFunction("activeNotifications") { packageName: String ->
            val listener = EdjiNotificationListener.instance
                ?: throw CodedException("ERR_NOTIFICATIONS", "Falta permitir acesso a notificações. Abra Permissões.", null)
            listener.active(packageName)
        }

        AsyncFunction("listFailures") { routineId: String? ->
            RoutineStore.get(context).listFailures(routineId).map {
                mapOf(
                    "id" to it.id.toDouble(),
                    "routineId" to it.routineId,
                    "failedAt" to it.failedAt.toDouble(),
                    "stage" to it.stage,
                    "where" to it.where,
                    "reason" to it.reason,
                    "input" to it.input,
                )
            }
        }

        /** Runs a failure's input again with the routine as it is now. Null if the failure is gone. */
        AsyncFunction("retryFailure") { id: Double ->
            RoutineEngine.retryFailure(context, id.toLong())?.let { mapOf("outcome" to it.outcome, "detail" to it.detail) }
        }

        AsyncFunction("discardFailure") { id: Double -> RoutineStore.get(context).deleteFailure(id.toLong()) }

        AsyncFunction("deleteRoutine") { id: String ->
            RoutineStore.get(context).deleteRoutine(id).also { RoutineEngine.sync(context) }
        }

        AsyncFunction("setRoutineEnabled") { id: String, enabled: Boolean ->
            RoutineStore.get(context).setEnabled(id, enabled).also { RoutineEngine.sync(context) }
        }

        AsyncFunction("recentRuns") { limit: Int ->
            RoutineStore.get(context).recentRuns(limit).map {
                mapOf("id" to it.id.toDouble(), "routineId" to it.routineId, "firedAt" to it.firedAt.toDouble(), "outcome" to it.outcome, "detail" to it.detail)
            }
        }

        AsyncFunction("listPlaces") { RoutineStore.get(context).listPlaces().map(::placeToMap) }

        /** Saves the current location as [name]; a place with the same name moves here. */
        AsyncFunction("savePlaceHere") { name: String, promise: Promise ->
            DeviceInfo.currentLocation(context) { fix ->
                if (fix == null) {
                    promise.reject(CodedException("ERR_LOCATION", "Não consegui achar sua localização agora.", null))
                } else {
                    val place = RoutineStore.get(context).savePlace(name.trim().take(60), fix.latitude, fix.longitude)
                    RoutineEngine.post { RoutineEngine.sync(context) }
                    promise.resolve(placeToMap(place))
                }
            }
        }

        AsyncFunction("listBluetoothDevices") { DeviceInfo.bondedDevices(context) }

        AsyncFunction("currentWifi") { RoutineEngine.currentSsid(context)?.let { mapOf("ssid" to it) } }

        AsyncFunction("listLaunchableApps") { DeviceInfo.launchableApps(context) }

        /** `ask_agent` and `run_tool` firings due now; expired ones are logged, dropped and kept as failures. */
        AsyncFunction("pendingRoutineRuns") {
            val store = RoutineStore.get(context)
            store.dueRuns(expired = { run -> keepFailure(run, RoutineStore.EXPIRED) }).map {
                val base = mapOf("id" to it.id.toDouble(), "routineId" to it.routineId, "kind" to it.kind, "firedAt" to it.firedAt.toDouble())
                if (it.kind == "run_tool") {
                    base + mapOf("tool" to it.payload.optString("tool"), "args" to RoutineJson.toValue(it.payload.optJSONObject("args") ?: JSONObject()))
                } else if (it.kind == "graph") {
                    val routine = store.getRoutine(it.routineId)
                    base + mapOf(
                        "name" to routine?.name,
                        "graph" to RoutineJson.toValue(routine?.graph),
                        "input" to it.input,
                        "state" to RoutineJson.toValue(it.payload.optJSONObject("state")),
                        "proactive" to (routine?.createdBy == RoutineJson.EDJI),
                    )
                } else if (it.kind == "speak") {
                    base + mapOf("speechId" to it.payload.optString("speech_id"), "text" to it.payload.optString("text"), "route" to it.payload.optString("route", "headset"))
                } else {
                    base + mapOf(
                        "prompt" to it.prompt,
                        "reply" to it.reply,
                        "proactive" to it.payload.optBoolean("proactive", false),
                        "conversationId" to it.payload.optLong("conversation_id", 0L).takeIf { id -> id > 0 }?.toDouble(),
                    )
                }
            }
        }

        /**
         * Reports a queued firing: `done`, `failed` (also kept in the failure
         * queue), `blocked` or `retry` (kept queued, retried later).
         */
        AsyncFunction("completeRoutineRun") { id: Double, outcome: String, detail: String, notifyText: String?, link: String? ->
            val store = RoutineStore.get(context)
            val run = store.queued(id.toLong()) ?: return@AsyncFunction false
            if (outcome == "retry") {
                store.postpone(run.id)?.let { RoutineEngine.scheduleQueueWakeup(context, it) }
                return@AsyncFunction true
            }
            require(outcome in setOf("done", "failed", "blocked")) { "Unknown outcome $outcome" }
            val traceId = run.payload.optLong("trace_id", 0L)
            store.finish(run.id)
            store.recordRun(run.routineId, outcome, detail, run.firedAt)
            if (outcome == "failed") keepFailure(run, detail)
            val delivered = notifyText != null
            if (notifyText != null) {
                val name = store.getRoutine(run.routineId)?.name ?: "Edji"
                ActionRunner.notifyReply(context, name, notifyText, link)
            }
            if (traceId > 0) {
                val nodes = when {
                    run.kind == "run_tool" -> listOf("agente")
                    run.kind == "speak" -> listOf("rede", "entrega")
                    outcome == "blocked" -> listOf("agente")
                    delivered -> listOf("agente", "rede", "entrega")
                    else -> listOf("agente", "rede")
                }
                store.extendBranch(traceId, run.payload.optInt("branch", 0), nodes, outcome, detail)?.let { store.getTrace(traceId)?.let(RoutineEngine::emitTrace) }
            }
            true
        }

        /**
         * One native step of a graph routine (ADR 0044), so RE2J still runs every regex and the conditions read the live
         * state. [values] is the run's references so far; resolves `{outcome: pass|skip|fail, outputs, reason, unchecked}`.
         */
        AsyncFunction("runGraphStep") { step: Map<String, Any?>, values: Map<String, Any?>, dry: Boolean ->
            val json = JSONObject(step)
            val current = linkedMapOf<String, Any>()
            for ((k, v) in values) if (v != null) current[k] = if (v is Number || v is String) v else v.toString()
            val before = HashMap(current)
            val unchecked = mutableListOf<String>()
            val env = if (dry) PipelineEnv.DRY else EngineEnv(context)
            when (val r = RoutinePipeline.runStep(json, current, env, unchecked)) {
                null -> mapOf(
                    "outcome" to "pass",
                    "outputs" to current.filter { (k, v) -> before[k] != v },
                    "unchecked" to unchecked.isNotEmpty(),
                )
                is PipelineResult.Skipped -> mapOf("outcome" to "skip", "reason" to r.reason)
                is PipelineResult.Failed -> mapOf("outcome" to "fail", "reason" to r.reason)
                else -> mapOf("outcome" to "fail", "reason" to "Etapa ${json.optString("id")}: algo falhou.")
            }
        }

        /**
         * A native action of a graph routine: open_app, open_url, notify, speak or sound_mode. [action] is already
         * validated; its text is filled from [values] here. Resolves `{outcome, detail}`.
         */
        AsyncFunction("runNativeAction") { routineId: String, action: Map<String, Any?>, values: Map<String, Any?>, dedupeKey: String? ->
            val routine = RoutineStore.get(context).getRoutine(routineId) ?: return@AsyncFunction mapOf("outcome" to "failed", "detail" to "A rotina não existe mais")
            val json = JSONObject(action)
            require(json.optString("kind") in setOf("open_app", "open_url", "notify", "speak", "sound_mode")) { "Not a native action" }
            val current = values.filterValues { it != null }.mapValues { (_, v) -> if (v is Number || v is String) v!! else v.toString() }
            val input = current.filterKeys { it.startsWith("input.") }.mapKeys { it.key.removePrefix("input.") }.mapValues { it.value.toString() }
            val out = ActionRunner.run(context, routine, json, 0, current, input, dedupeKey)
            mapOf("outcome" to out.outcome, "detail" to out.detail)
        }

        /** Keeps a graph run that waits (a `wait` or a question): back in [pendingRoutineRuns] at [until] (epoch ms). */
        AsyncFunction("suspendRoutineRun") { id: Double, until: Double, state: Map<String, Any?> ->
            val ok = RoutineStore.get(context).suspend(id.toLong(), until.toLong(), JSONObject(state))
            if (ok) RoutineEngine.scheduleQueueWakeup(context, until.toLong())
            ok
        }

        /** Shows an `ask_user` question as a notification with one button per option. */
        AsyncFunction("askRoutineQuestion") { id: Double, routineName: String, question: String, options: List<String> ->
            ActionRunner.askQuestion(context, routineName, id.toLong(), question, options)
            true
        }

        AsyncFunction("clearRoutineQuestion") { id: Double -> ActionRunner.clearQuestion(context, id.toLong()); true }

        /** The answer to a graph run's question (from the app; the notification buttons use the receiver). */
        AsyncFunction("answerRoutineRun") { id: Double, answer: String ->
            val ok = RoutineStore.get(context).answer(id.toLong(), answer)
            if (ok) {
                ActionRunner.clearQuestion(context, id.toLong())
                if (!EdjiCommandTaskService.start(context, "routine", long = true)) RoutineEngine.scheduleQueueWakeup(context)
            }
            ok
        }

        /** "O Edji pode falar sozinho" (ADR 0019). Off by default. */
        Function("isProactiveAllowed") { RoutineEngine.isProactiveAllowed(context) }

        Function("setProactiveAllowed") { allowed: Boolean -> RoutineEngine.setProactiveAllowed(context, allowed) }

        /**
         * Stores a wake-up the agent asked for (ADR 0019): at [at] (epoch ms) the
         * prompt goes to the agent and the answer to [conversationId]. Resolves
         * null, or a short Portuguese reason it wasn't stored.
         */
        AsyncFunction("scheduleWake") { at: Double, prompt: String, conversationId: Double? ->
            RoutineEngine.scheduleWake(context, at.toLong(), prompt.trim().take(300), conversationId?.toLong())
        }

        /** What "Ao vivo" shows (ADR 0019): the state, the next timers, the gate and the traces of the last 24 h. */
        AsyncFunction("engineSnapshot") {
            val store = RoutineStore.get(context)
            val now = System.currentTimeMillis()
            mapOf(
                "facts" to store.facts().values.map { mapOf("key" to it.key, "label" to it.label, "since" to it.since.toDouble()) },
                "wifi" to RoutineEngine.currentSsid(context),
                "charging" to SignalLog.charging(context),
                "timers" to store.upcomingTimers(now, 5).map { mapOf("id" to it.id.toDouble(), "kind" to it.kind, "label" to it.label, "at" to it.at.toDouble()) },
                "traces" to store.traces(now - EngineRules.TRACE_TTL_MS).map(::traceToMap),
                "gate" to mapOf(
                    "spokenToday" to RoutineEngine.spokenToday(context),
                    "limit" to EngineRules.DAILY_LIMIT,
                    "proactiveAllowed" to RoutineEngine.isProactiveAllowed(context),
                    "agentAllowed" to RoutineEngine.isAgentAllowed(context),
                ),
                "recording" to SignalLog.isRecording(context),
            )
        }

        /** Events of the phone's calendar between [from] and [to] (epoch ms), read on the device. Empty without the permission. */
        AsyncFunction("calendarEvents") { from: Double, to: Double, max: Int? ->
            val limit = (max ?: 100).coerceIn(1, CalendarSource.MAX_SEARCH_EVENTS)
            CalendarSource.read(context, from.toLong(), to.toLong(), limit).map(CalendarSource::toMap)
        }

        // Calendar tools (ADR 0020). Writes throw a short Portuguese message, which JS relays.

        /** One instance by event id and begin, or null when it is gone. */
        AsyncFunction("calendarInstance") { eventId: Double, begin: Double ->
            CalendarSource.instance(context, eventId.toLong(), begin.toLong())?.let(CalendarSource::toMap)
        }

        /** The visible calendars, with an account label and never its address. */
        AsyncFunction("calendarList") { CalendarSource.calendars(context).map(CalendarSource::toMap) }

        AsyncFunction("calendarInsert") { calendarId: Double?, title: String, begin: Double, end: Double, allDay: Boolean, location: String?, rrule: String? ->
            CalendarSource.insert(context, calendarId?.toLong(), title, begin.toLong(), end.toLong(), allDay, location, rrule).toDouble()
        }

        /** The whole event as JSON, for the undo; it stays on the device. */
        AsyncFunction("calendarSnapshot") { eventId: Double -> CalendarSource.snapshot(context, eventId.toLong()) }

        AsyncFunction("calendarRestore") { snapshot: String -> CalendarSource.restore(context, snapshot).toDouble() }

        /** Resolves the id of the exception it created ("only this" on a series), or null. */
        AsyncFunction("calendarMove") { eventId: Double, instanceBegin: Double, newBegin: Double, newEnd: Double, onlyThis: Boolean ->
            CalendarSource.move(context, eventId.toLong(), instanceBegin.toLong(), newBegin.toLong(), newEnd.toLong(), onlyThis)?.toDouble()
        }

        AsyncFunction("calendarCancel") { eventId: Double, instanceBegin: Double, onlyThis: Boolean ->
            CalendarSource.cancel(context, eventId.toLong(), instanceBegin.toLong(), onlyThis)?.toDouble()
        }

        AsyncFunction("calendarDelete") { eventId: Double -> CalendarSource.delete(context, eventId.toLong()) }

        AsyncFunction("calendarRevert") { eventId: Double, snapshot: String -> CalendarSource.revert(context, eventId.toLong(), snapshot) }

        AsyncFunction("calendarRevertException") { exceptionId: Double, begin: Double, end: Double ->
            CalendarSource.revertException(context, exceptionId.toLong(), begin.toLong(), end.toLong())
        }

        // Recognizer of the voice session (ADR 0027).

        Function("getSttConfig") {
            val c = SttSettings.config(context)
            mapOf("engine" to c.engine, "cloudModel" to c.cloudModel)
        }

        Function("setSttConfig") { engine: String, cloudModel: String -> SttSettings.setConfig(context, engine, cloudModel) }

        AsyncFunction("speechRecognizers") { SttSettings.recognizers(context) }

        /** Cloud transcription of a recorded command; false when the session already fell back (stop then). */
        AsyncFunction("setCommandTranscript") { id: Double, text: String -> CommandInbox.get(context).transcribed(id.toLong(), text) }

        /** The cloud transcription failed: the session transcribes the same audio on the device. */
        AsyncFunction("failCommandTranscript") { id: Double, reason: String -> CommandInbox.get(context).transcriptFailed(id.toLong(), reason) }

        // Voice of the `speak` action (ADR 0024).

        Function("getSpeechConfig") {
            val c = Speaker.config(context)
            mapOf("engine" to c.engine, "fallback" to c.fallback, "cloudModel" to c.cloudModel, "cloudVoice" to c.cloudVoice)
        }

        Function("setSpeechConfig") { engine: String, fallback: String, cloudModel: String, cloudVoice: String ->
            Speaker.setConfig(context, SpeechConfig(engine, fallback, cloudModel, cloudVoice))
        }

        // Spoken replies of the voice session: on/off, speaker allowed, Bluetooth addresses (empty = any).
        Function("getReplySpeech") {
            val c = Speaker.replyConfig(context)
            mapOf("enabled" to c.enabled, "speaker" to c.speaker, "devices" to c.devices.sorted())
        }

        Function("setReplySpeech") { enabled: Boolean, speaker: Boolean, devices: List<String> ->
            Speaker.setReplyConfig(context, SpeakRules.ReplyConfig(enabled, speaker, devices.toSet()))
        }

        /** For a cloud voice: why a reply stays unspoken now, or null; and the reply as it should be spoken. */
        Function("replySpeechQuiet") { Speaker.replyQuiet(context) }
        Function("replySpeechText") { reply: String -> SpeakRules.spoken(reply) }

        /** Plays the cloud audio of a reply: `played`, `failed` or why it stayed quiet. */
        AsyncFunction("playReplySpeech") { path: String -> Speaker.playReply(context, filePath(path)) }

        /** The cloud voice failed: the device fallback reads the reply. */
        AsyncFunction("speakReplyFallback") { reply: String -> Speaker.speakReplyOnDevice(context, reply) }

        AsyncFunction("speechEngines") { Speaker.engines(context) }

        /** "Ouvir exemplo" with a device engine; the detail says how it went. */
        AsyncFunction("previewSpeech") { engine: String, text: String -> Speaker.preview(context, engine, text) }

        /** "Ouvir exemplo" of a cloud voice: plays the file JS saved, then deletes it. */
        AsyncFunction("previewSpeechFile") { path: String -> Speaker.previewFile(context, filePath(path)) }

        /** Cloud audio for a queued notice: `played`, `late` (the device already spoke), `failed` or why it stayed quiet. */
        AsyncFunction("playSpeech") { speechId: String, path: String, route: String -> Speaker.playCloud(context, speechId, filePath(path), route) }

        /** The cloud voice failed: the device speaks the notice now, unless it already did. */
        AsyncFunction("speakFallback") { speechId: String, text: String, route: String -> Speaker.fallbackCloud(context, speechId, text, route) }

        Function("isRoutinesAgentAllowed") { RoutineEngine.isAgentAllowed(context) }

        Function("setRoutinesAgentAllowed") { allowed: Boolean -> RoutineEngine.setAgentAllowed(context, allowed) }

        /** Pauses every routine while the Rotinas plugin is off, and resumes them when it is back on. */
        AsyncFunction("setRoutinesPaused") { paused: Boolean ->
            RoutineEngine.setPaused(context, paused)
            RoutineEngine.sync(context)
        }

        // Bluetooth discovery and exploration (ADR 0042): on demand, read-only, with timeouts.

        AsyncFunction("discoverDevices") { options: Map<String, Any?>, promise: Promise ->
            DeviceExplorer.discover(context, options, promise)
        }

        AsyncFunction("connectedDevices") { promise: Promise -> DeviceExplorer.connected(context, promise) }

        AsyncFunction("probeSdp") { address: String, timeoutMs: Double, promise: Promise ->
            DeviceExplorer.probeSdp(context, address, timeoutMs.toLong(), promise)
        }

        AsyncFunction("probeGatt") { address: String, timeoutMs: Double, promise: Promise ->
            DeviceExplorer.probeGatt(context, address, timeoutMs.toLong(), promise)
        }

        AsyncFunction("probeAudio") { address: String -> DeviceExplorer.probeAudio(context, address) }

        AsyncFunction("discoverLan") { options: Map<String, Any?>, promise: Promise -> LanExplorer.discover(context, options, promise) }

        AsyncFunction("gattWrite") { address: String, service: String, characteristic: String, hex: String, withResponse: Boolean, timeoutMs: Double, promise: Promise ->
            DeviceExplorer.gattWrite(context, address, service, characteristic, hex, withResponse, timeoutMs.toLong(), promise)
        }

        AsyncFunction("gattSubscribe") { address: String, service: String, characteristic: String, seconds: Int, timeoutMs: Double, promise: Promise ->
            DeviceExplorer.gattSubscribe(context, address, service, characteristic, seconds, timeoutMs.toLong(), promise)
        }

        AsyncFunction("rfcomm") { address: String, uuid: String, sendHex: String?, readBytes: Int, readSeconds: Int, timeoutMs: Double, promise: Promise ->
            DeviceExplorer.rfcomm(context, address, uuid, sendHex, readBytes, readSeconds, timeoutMs.toLong(), promise)
        }

        AsyncFunction("tcpProbe") { request: Map<String, Any?>, promise: Promise -> LanExplorer.tcpProbe(request, promise) }
        AsyncFunction("udpRequest") { request: Map<String, Any?>, promise: Promise -> LanExplorer.udp(context, request, promise) }
        AsyncFunction("wsRequest") { request: Map<String, Any?>, promise: Promise -> LanExplorer.ws(request, promise) }
        AsyncFunction("httpRequest") { request: Map<String, Any?>, promise: Promise -> LanExplorer.http(request, promise) }

        AsyncFunction("cancelDeviceProbes") { DeviceExplorer.cancelAll() }

        // Signal log (ADR 0018)

        /** Records signals (the Contexto plugin is on) or stops; Wi-Fi and places are watched again to match. */
        AsyncFunction("setSignalsRecording") { recording: Boolean ->
            // Called on every app start with the plugin's state: sync only when it changed, on the engine thread.
            val app = context.applicationContext
            if (SignalLog.setRecording(app, recording)) RoutineEngine.post { RoutineEngine.sync(app) }
        }

        Function("isSignalsRecording") { SignalLog.isRecording(context) }

        /** Signals since [since] (epoch ms), newest first; only [kinds] when not empty. */
        AsyncFunction("recentSignals") { since: Double, limit: Int, kinds: List<String> ->
            SignalLog.recent(context, since.toLong(), limit.coerceIn(1, 500), kinds)
        }

        AsyncFunction("currentContext") { SignalLog.currentContext(context) }

        AsyncFunction("clearSignals") { SignalLog.clear(context) }

        // Sign in with ChatGPT (spike): PKCE and the loopback callback; JS does the OAuth requests.

        Function("chatgptPkce") { ChatGptLoopback.pkce() }

        /** Binds 127.0.0.1 before the browser opens; resolves with the port. */
        AsyncFunction("chatgptListen") { ChatGptLoopback.listen() }

        /** Resolves with the callback's query parameters, or rejects on timeout or cancel. */
        AsyncFunction("chatgptAwaitCallback") { timeoutMs: Double, promise: Promise ->
            ChatGptLoopback.await(context.applicationContext, timeoutMs.toLong()) { result ->
                result.fold(
                    { promise.resolve(it) },
                    { promise.reject(CodedException("ERR_CHATGPT_CALLBACK", it.message ?: "sign-in failed", it)) },
                )
            }
        }

        Function("chatgptCancel") { ChatGptLoopback.close() }

        // Permissions (ADR 0005)

        Function("permissionStatus") { ids: List<String> -> ids.associateWith { DevicePermissions.status(context, it) } }

        Function("openPermissionSettings") { id: String -> DevicePermissions.openSettings(context, id) }

        /** Registers the triggers again, e.g. after the user granted location or exact alarms. */
        Function("syncRoutines") {
            val app = context.applicationContext
            RoutineEngine.post { RoutineEngine.sync(app) }
        }

        Function("openAssistantSettings") {
            val intent = Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(intent)
            } catch (e: Exception) {
                context.startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    /** Validates a draft from JS; a bad one rejects with the short Portuguese reason. */
    private fun validated(draft: Map<String, Any?>, runExamples: Boolean = true): JSONObject =
        try {
            RoutineJson.validate(JSONObject(draft), RoutineStore.get(context).listPlaces().map { it.id }.toSet(), runExamples)
        } catch (e: IllegalArgumentException) {
            throw CodedException("ERR_ROUTINE", e.message ?: "Não entendi a rotina.", null)
        }

    /** A queued firing that failed in JS (or expired) goes to the failure queue with its trigger input. */
    /** A `file://` URI from expo-file-system, or a plain path, as a path. */
    private fun filePath(uri: String): String = if (uri.startsWith("file:")) android.net.Uri.parse(uri).path.orEmpty() else uri

    private fun keepFailure(run: QueuedRun, reason: String) {
        val routine = RoutineStore.get(context).getRoutine(run.routineId) ?: return
        RoutineEngine.reportFailure(context, routine, "action", "ação ${run.actionIndex + 1}", reason, run.input)
    }

    private fun traceToMap(t: StoredTrace): Map<String, Any?> =
        mapOf("id" to t.id.toDouble(), "at" to t.at.toDouble(), "kind" to t.kind, "label" to t.label, "recorded" to t.recorded, "branches" to RoutineJson.toValue(t.branches))

    private fun placeToMap(p: Place): Map<String, Any> =
        mapOf("id" to p.id, "name" to p.name, "latitude" to p.latitude, "longitude" to p.longitude, "radiusM" to p.radiusM)
}
