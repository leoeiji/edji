package dev.edji.assistant

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import org.json.JSONObject
import kotlin.random.Random

/** How one action ended: `done`, `failed` or `blocked` (a permission or the opt-in is missing). */
data class ActionOutcome(val outcome: String, val detail: String)

/**
 * Runs the actions of a routine (ADR 0005), in order, off the main thread.
 * The catalog is closed: no arbitrary intents. `ask_agent` and `run_tool`
 * only queue work for JS.
 */
object ActionRunner {

    private const val CHANNEL_ID = "routines"
    /** A "tap to open" notification disappears if left alone. */
    private const val TAP_TIMEOUT_MS = 2 * 60_000L
    /** Triggers that fire at a time someone chose: the quiet hours don't hold them back (ADR 0019). */
    private val SCHEDULED_TRIGGERS = setOf("time", "calendar")

    /**
     * Runs action [index] of [routine]. [values] holds the trigger input and
     * the step outputs, by reference; [input] is the raw trigger output,
     * queued with JS actions so a failure can be retried.
     */
    fun run(
        context: Context,
        routine: Routine,
        action: JSONObject,
        index: Int,
        values: Map<String, Any>,
        input: Map<String, String>,
        dedupeKey: String?,
        trace: TraceBranch? = null,
    ): ActionOutcome =
        try {
            val kind = action.getString("kind")
            if (kind != "ask_agent" && kind != "run_tool") trace?.add("acoes")
            when (kind) {
                "open_app" -> openApp(context, routine, action.getString("packageName"), action.getString("label"))
                "open_url" -> openUrl(context, routine, action.getString("url"))
                "notify" -> notifyText(context, routine.name, RoutinePipeline.fill(action.getString("text"), values))
                "speak" -> speak(context, routine, action, index, values, input, dedupeKey, trace)
                "sound_mode" -> soundMode(context, action.getString("mode"))
                "ask_agent" -> askAgent(context, routine, action, index, values, input, dedupeKey, trace)
                "run_tool" -> runTool(context, routine, action, index, values, input, dedupeKey, trace)
                else -> ActionOutcome("failed", "Ação desconhecida")
            }
        } catch (e: SecurityException) {
            ActionOutcome("blocked", "Falta permissão")
        } catch (e: Exception) {
            AssistantLog.log("rotina ${routine.id}: ação falhou: ${e.javaClass.simpleName} ${e.message}")
            ActionOutcome("failed", "Algo falhou")
        }

    private fun openApp(context: Context, routine: Routine, packageName: String, label: String): ActionOutcome {
        val launch = context.packageManager.getLaunchIntentForPackage(packageName)
            ?: return ActionOutcome("failed", "$label não está instalado")
        return start(context, routine, launch, "Pediu para abrir $label", "Toque para abrir $label")
    }

    private fun openUrl(context: Context, routine: Routine, url: String): ActionOutcome {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        if (intent.resolveActivity(context.packageManager) == null) return ActionOutcome("failed", "Nenhum app abre esse link")
        return start(context, routine, intent, "Pediu para abrir o link", "Toque para abrir o link")
    }

    /**
     * Starts [intent] directly when Android should allow it from the
     * background; otherwise posts a notification the user taps (ADR 0005, to
     * validate). Android blocks background starts silently, so the log says
     * "Pediu para abrir", never that it opened.
     */
    private fun start(context: Context, routine: Routine, intent: Intent, opened: String, tapText: String): ActionOutcome {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        if (DevicePermissions.canStartActivitiesInBackground(context)) {
            context.startActivity(intent)
            return ActionOutcome("done", opened)
        }
        if (!canNotify(context)) return ActionOutcome("blocked", "Falta permissão para abrir apps em segundo plano")
        val pending = PendingIntent.getActivity(
            context,
            Random.nextInt(),
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT,
        )
        post(context, routine.name, tapText, pending, TAP_TIMEOUT_MS)
        return ActionOutcome("done", "Avisou: ${tapText.lowercase()}")
    }

    private fun notifyText(context: Context, title: String, text: String): ActionOutcome {
        if (!canNotify(context)) return ActionOutcome("blocked", "Falta permissão de notificações")
        post(context, title, text, null, null)
        return ActionOutcome("done", "Avisou")
    }

    private fun soundMode(context: Context, mode: String): ActionOutcome {
        val audio = context.getSystemService(AudioManager::class.java)
        val nm = context.getSystemService(NotificationManager::class.java)
        val policy = nm.isNotificationPolicyAccessGranted
        when (mode) {
            "normal" -> {
                if (policy && nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL) {
                    nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL)
                }
                audio.ringerMode = AudioManager.RINGER_MODE_NORMAL
                return ActionOutcome("done", "Som normal")
            }
            "vibrate" -> {
                audio.ringerMode = AudioManager.RINGER_MODE_VIBRATE
                return ActionOutcome("done", "Vibrar")
            }
            "silent" -> {
                if (!policy) return ActionOutcome("blocked", "Falta acesso ao Não perturbe")
                audio.ringerMode = AudioManager.RINGER_MODE_SILENT
                return ActionOutcome("done", "Silencioso")
            }
            "dnd" -> {
                if (!policy) return ActionOutcome("blocked", "Falta acesso ao Não perturbe")
                nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
                return ActionOutcome("done", "Não perturbe")
            }
        }
        return ActionOutcome("failed", "Modo de som desconhecido")
    }

    /**
     * Queues the prompt for the JS agent and wakes it, if the gate lets it
     * through (ADR 0019): the routines opt-in for the person's routines,
     * "O Edji pode falar sozinho" and its limits for the Edji's moments. The
     * result is logged when JS reports back.
     */
    private fun askAgent(
        context: Context,
        routine: Routine,
        action: JSONObject,
        index: Int,
        values: Map<String, Any>,
        input: Map<String, String>,
        dedupeKey: String?,
        trace: TraceBranch?,
    ): ActionOutcome {
        val proactive = routine.createdBy == RoutineJson.EDJI
        trace?.add("porteiro")
        val decision = RoutineEngine.gate(context, proactive, scheduled = routine.trigger.optString("kind") in SCHEDULED_TRIGGERS)
        if (!decision.ok) {
            trace?.end("denied", decision.reason)
            return ActionOutcome("blocked", if (proactive) decision.reason else "Rotinas não podem enviar texto ao agente (Configurações)")
        }
        if (proactive) RoutineEngine.admitSpoken(context)
        val prompt = RoutinePipeline.fill(action.getString("prompt"), values)
        val payload = JSONObject().put("proactive", proactive)
        return enqueue(context, routine, "ask_agent", index, prompt, action.getString("reply"), payload, input, dedupeKey, "Na fila do agente", trace)
    }

    /**
     * Queues a plugin tool call with its arguments resolved and wakes JS,
     * which runs the tool's handler: no model, no network, no opt-in.
     */
    /**
     * The `speak` action (ADR 0021, 0024). With a cloud voice chosen, the text
     * goes to the JS queue, which fetches the audio from OpenRouter; the
     * device engine speaks if that takes too long. Otherwise the device speaks.
     */
    private fun speak(
        context: Context,
        routine: Routine,
        action: JSONObject,
        index: Int,
        values: Map<String, Any>,
        input: Map<String, String>,
        dedupeKey: String?,
        trace: TraceBranch?,
    ): ActionOutcome {
        val text = RoutinePipeline.fill(action.getString("text"), values)
        val route = action.optString("route", "headset")
        val config = Speaker.config(context)
        if (config.engine != SpeakRules.CLOUD || config.cloudModel.isEmpty()) return Speaker.speak(context, text, route)
        // Checked before the network: a notice that won't play is never sent.
        Speaker.quiet(context, route)?.let { return ActionOutcome("done", it) }
        val id = java.util.UUID.randomUUID().toString()
        val payload = JSONObject().put("speech_id", id).put("text", SpeakRules.clip(text)).put("route", route)
        Speaker.awaitCloud(context, id, text, route)
        return enqueue(context, routine, "speak", index, "", "silent", payload, input, dedupeKey, "Na fila: voz da nuvem", trace)
    }

    private fun runTool(
        context: Context,
        routine: Routine,
        action: JSONObject,
        index: Int,
        values: Map<String, Any>,
        input: Map<String, String>,
        dedupeKey: String?,
        trace: TraceBranch?,
    ): ActionOutcome {
        val tool = action.getString("tool")
        trace?.add("porteiro")
        val payload = JSONObject().put("tool", tool).put("args", RoutineJson.toolArgs(action, values))
        return enqueue(context, routine, "run_tool", index, "", "silent", payload, input, dedupeKey, "Na fila: $tool", trace)
    }

    /** Queues a graph routine's run for the JS interpreter (ADR 0044); the native steps and actions are called back one by one. */
    fun queueGraph(context: Context, routine: Routine, input: Map<String, String>, dedupeKey: String?, trace: TraceBranch?): ActionOutcome =
        enqueue(context, routine, "graph", 0, "", "silent", JSONObject(), input, dedupeKey, "Na fila: grafo", trace)

    /**
     * The question of an `ask_user` node: a notification with one button per option. A button reaches
     * [RoutineInternalReceiver] with the run id and the option, which stores the answer and wakes the run.
     */
    fun askQuestion(context: Context, routineName: String, runId: Long, question: String, options: List<String>) {
        if (!canNotify(context)) return
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Rotinas", NotificationManager.IMPORTANCE_HIGH))
        }
        val builder = Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_edji_status)
            .setColor(EdjiColors.PINE)
            .setContentTitle(routineName)
            .setContentText(question)
            .setStyle(Notification.BigTextStyle().bigText(question))
            .setAutoCancel(true)
        for ((i, option) in options.take(4).withIndex()) {
            val intent = Intent(context, RoutineInternalReceiver::class.java).apply {
                action = RoutineInternalReceiver.ACTION_ANSWER
                data = Uri.parse("edji-answer://$runId/$i")
                putExtra(RoutineInternalReceiver.EXTRA_RUN, runId)
                putExtra(RoutineInternalReceiver.EXTRA_ANSWER, option)
            }
            val pi = PendingIntent.getBroadcast(context, (runId.toString() + i).hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.addAction(Notification.Action.Builder(null, option, pi).build())
        }
        nm.notify(("question|$runId").hashCode(), builder.build())
    }

    /** Drops the question's notification once it was answered or timed out. */
    fun clearQuestion(context: Context, runId: Long) {
        context.getSystemService(NotificationManager::class.java).cancel(("question|$runId").hashCode())
    }

    /** The dedupe key includes the action index, so two actions of one routine don't cancel each other. */
    private fun enqueue(
        context: Context,
        routine: Routine,
        kind: String,
        index: Int,
        prompt: String,
        reply: String,
        payload: JSONObject,
        input: Map<String, String>,
        dedupeKey: String?,
        queuedDetail: String,
        trace: TraceBranch?,
    ): ActionOutcome {
        val key = dedupeKey?.let { "${routine.id}|$index|$it" }
        if (trace != null) {
            payload.put("trace_id", trace.traceId).put("branch", trace.index)
            trace.add("tarefa")
            trace.end("queued", queuedDetail)
            trace.flush()
        }
        val queued = RoutineStore.get(context).enqueue(routine.id, kind, index, prompt, reply, payload, input, key)
        if (!queued) {
            trace?.end("skipped", "Já estava na fila")
            return ActionOutcome("done", "Já estava na fila")
        }
        if (!EdjiCommandTaskService.start(context, "routine", long = TaskRules.isLong(kind, reply))) RoutineEngine.scheduleQueueWakeup(context)
        return ActionOutcome("done", queuedDetail)
    }

    /** Shows the agent's reply of an `ask_agent` routine; [link] (an `edji://` link) opens on tap. */
    fun notifyReply(context: Context, routineName: String, text: String, link: String? = null) {
        if (!canNotify(context)) return
        val tap = link?.takeIf { it.startsWith("edji://") }?.let {
            PendingIntent.getActivity(
                context,
                it.hashCode(),
                AppLink.intent(context, it),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        }
        post(context, routineName, text, tap, null)
    }

    /**
     * Tells the user a routine failed. One notification per routine, replaced
     * on each failure, so a broken pattern doesn't flood the shade. Tapping
     * opens the Rotinas screen.
     */
    fun notifyFailure(context: Context, routine: Routine, reason: String, openFailures: Int) {
        if (!canNotify(context)) return
        val title = if (openFailures > 1) "Rotina ${routine.name} falhou $openFailures vezes" else "Rotina ${routine.name} falhou"
        val tap = PendingIntent.getActivity(
            context,
            routine.id.hashCode(),
            AppLink.intent(context, "edji://routines"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        post(context, title, "$reason Peça ao Edji para corrigir.", tap, null, id = "failure|${routine.id}".hashCode())
    }

    private fun canNotify(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= 33) DevicePermissions.has(context, Manifest.permission.POST_NOTIFICATIONS)
        else context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()

    private fun post(context: Context, title: String, text: String, tap: PendingIntent?, timeoutMs: Long?, id: Int = Random.nextInt(1, Int.MAX_VALUE)) {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Rotinas", NotificationManager.IMPORTANCE_HIGH))
        }
        val builder = Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_edji_status)
            .setColor(EdjiColors.PINE)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true)
        if (tap != null) builder.setContentIntent(tap)
        if (timeoutMs != null) builder.setTimeoutAfter(timeoutMs)
        nm.notify(id, builder.build())
    }
}
