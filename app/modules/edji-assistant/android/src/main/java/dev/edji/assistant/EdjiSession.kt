package dev.edji.assistant

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.voice.VoiceInteractionSession
import android.view.Gravity
import android.view.View
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.view.WindowInsetsController
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.util.UUID

/**
 * The voice session shown when the side button is held: a short chat.
 *
 * Each turn: open the mic natively (no JS), show the transcript as it comes,
 * write it to [CommandInbox] and wait while the JS agent streams the model's
 * reply, with a chip per tool call. Full screen: the question on top and the
 * Edji below ([BalloonView]), whose eyes follow the voice; when it answers, its
 * body grows into the [SpeechCard] that holds the reply. Tapping either starts
 * the next turn; the mic never reopens on its own. Media pauses for as long as
 * the session is shown ([VoiceAudioFocus]). Closing the session (the
 * button or going back) cancels whatever is pending; the conversation stays in the app's history
 * when the JS side saved it ("Abrir no Edji"), and is gone otherwise.
 */
class EdjiSession(context: Context) : VoiceInteractionSession(context), VoiceCapture.Listener, CloudCapture.Listener {

    private enum class State { LISTENING, THINKING, REPLYING, IDLE }

    private val main = Handler(Looper.getMainLooper())
    private var capture: VoiceCapture? = null
    /** The cloud recognizer's recording (ADR 0027), kept until transcribed, for the device fallback. */
    private var cloudCapture: CloudCapture? = null
    private var recording: File? = null
    private var transcribeTimeout = Runnable {}
    private val audioFocus by lazy { VoiceAudioFocus.hold(context) }
    private var shownAt = 0L
    private var sessionId: String? = null
    private var state = State.IDLE
    private var waitingId: Long? = null

    private var scroll: ScrollView? = null
    private var messages: LinearLayout? = null
    private var balloon: BalloonView? = null
    private var status: TextView? = null
    private var openInApp: TextView? = null
    /** Whether the JS side saved this session as a conversation (ADR 0006). */
    private var saved = false
    /** Whether a tool of the current turn waits for the person, who answers in the app (ADR 0013). */
    private var asked = false
    /** Tool chips of the current turn, by tool call id. */
    private val chips = mutableMapOf<String, TextView>()
    /** The one chip that offers "Desfazer": the newest change's (ADR 0020). */
    private var undoChip: TextView? = null
    /** The current turn: the question, the reply and the space that keeps the reply at the bottom. */
    private var question: TextView? = null
    private var reply: SpeechCard? = null
    private var spacer: View? = null
    /** What was on screen when the button was held (ADR 0025), only with the `screen` plugin on. */
    private var screen: ScreenContext.Snapshot? = null
    /** Bumped when a session ends, so a screen read late never lands in the next one. */
    private var showing = 0

    private val density get() = context.resources.displayMetrics.density
    private fun px(dp: Int) = (dp * density).toInt()

    // --- Layout ---

    override fun onCreateContentView(): View {
        val ctx = context
        // Any touch counts as reading: the screen stays on a while longer (keepAwake).
        val root = object : LinearLayout(ctx) {
            override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
                if (ev.actionMasked == MotionEvent.ACTION_DOWN && state == State.IDLE) keepAwake(State.IDLE)
                return super.dispatchTouchEvent(ev)
            }
        }.apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(EdjiColors.MINT)
            isClickable = true // nothing behind gets the touches
            setOnApplyWindowInsetsListener { v, insets ->
                @Suppress("DEPRECATION")
                v.setPadding(0, insets.systemWindowInsetTop, 0, insets.systemWindowInsetBottom)
                insets
            }
        }

        val close = textButton("Fechar") { cancel("botão") }
        root.addView(close, LinearLayout.LayoutParams(WRAP, WRAP).apply {
            gravity = Gravity.END
            marginEnd = px(12)
        })

        val list = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(24), px(4), px(24), px(8))
        }
        val scrollView = object : ScrollView(ctx) {
            override fun getTopFadingEdgeStrength() = if (canScrollVertically(-1)) 1f else 0f
            override fun getBottomFadingEdgeStrength() = 0f
        }.apply {
            isFillViewport = true
            isVerticalFadingEdgeEnabled = true
            setFadingEdgeLength(px(48))
            overScrollMode = View.OVER_SCROLL_NEVER
            addView(list, ViewGroup.LayoutParams(MATCH, WRAP))
        }
        root.addView(scrollView, LinearLayout.LayoutParams(MATCH, 0, 1f))

        val balloonView = BalloonView(ctx).apply {
            contentDescription = "Falar de novo"
            setOnClickListener { talkAgain() }
        }
        root.addView(balloonView, LinearLayout.LayoutParams(px(300), px(300)).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            bottomMargin = px(24)
        })

        val bar = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(px(24), 0, px(12), px(16))
        }
        val statusView = TextView(ctx).apply {
            textSize = 16f
            includeFontPadding = false
            setTextColor(EdjiColors.PINE)
            minHeight = px(48)
            gravity = Gravity.CENTER_VERTICAL
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            setOnClickListener { talkAgain() }
        }
        val openView = textButton("Abrir no Edji") { openConversation() }.apply { visibility = View.GONE }
        bar.addView(statusView, LinearLayout.LayoutParams(0, WRAP, 1f))
        bar.addView(openView, LinearLayout.LayoutParams(WRAP, WRAP))
        root.addView(bar, LinearLayout.LayoutParams(MATCH, WRAP))

        scroll = scrollView
        messages = list
        balloon = balloonView
        status = statusView
        openInApp = openView
        return root
    }

    private fun textButton(title: String, onClick: () -> Unit) = TextView(context).apply {
        text = title
        textSize = 16f
        typeface = EdjiFont.BOLD.get(context)
        includeFontPadding = false
        setTextColor(EdjiColors.PINE)
        gravity = Gravity.CENTER
        minHeight = px(48)
        setPadding(px(12), 0, px(12), 0)
        setOnClickListener { onClick() }
    }

    private fun talkAgain() {
        if (state == State.IDLE) startListening()
    }

    // --- Lifecycle ---

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        shownAt = SystemClock.elapsedRealtime()
        AssistantLog.log("sessão aberta: showFlags=0x${Integer.toHexString(showFlags)} invocation_type=${args?.getInt("invocation_type", -1)}")
        resetConversation()
        val leftovers = CommandInbox.get(context).cancelAllPending()
        if (leftovers > 0) AssistantLog.log("inbox: $leftovers comando(s) antigo(s) cancelado(s)")
        sessionId = UUID.randomUUID().toString().also { id -> screen?.let { ScreenContext.put(id, it) } }
        current = java.lang.ref.WeakReference(this)
        paintSystemBars()
        audioFocus.acquire() // before the mic, so the media is not picked up
        startListening()
        // Boot JS while the user speaks; the mic is already opening.
        EdjiCommandTaskService.start(context, "warmup")
    }

    /** The session is mint up to the edges, so the system bars need dark icons. */
    private fun paintSystemBars() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
        window?.window?.insetsController?.setSystemBarsAppearance(light, light)
    }

    /**
     * The screen under the session (ADR 0025). Android sends it only when its own
     * "use text on screen" switch is on, and never for a secure window; the Edji
     * keeps it only with the `screen` plugin on. Read off the main thread.
     */
    override fun onHandleAssist(state: VoiceInteractionSession.AssistState) {
        super.onHandleAssist(state)
        if (!ScreenContext.isReading(context)) return
        val generation = showing
        Thread {
            val snap = runCatching { ScreenContext.read(context, state) }.getOrNull() ?: return@Thread
            main.post {
                if (generation != showing) return@post
                screen = snap
                sessionId?.let { ScreenContext.put(it, snap) }
                AssistantLog.log("tela: ${snap.text.length} caracteres de ${snap.packageName ?: "app desconhecido"}")
            }
        }.start()
    }

    override fun onHide() {
        endSession()
        super.onHide()
    }

    override fun onDestroy() {
        endSession()
        super.onDestroy()
    }

    /** Stops the mic, lets the media resume, cancels a pending reply and forgets the conversation. */
    private fun endSession() {
        if (current?.get() === this) current = null
        showing++
        screen = null
        ScreenContext.clear()
        capture?.destroy()
        capture = null
        cloudCapture?.destroy()
        cloudCapture = null
        dropRecording()
        audioFocus.release()
        waitingId?.let { CommandInbox.get(context).cancel(it) }
        waitingId = null
        sessionId = null
        main.removeCallbacksAndMessages(null)
        letSleep.run()
        balloon?.stop()
        resetConversation()
    }

    private fun resetConversation() {
        messages?.removeAllViews()
        undoChip = null
        question = null
        reply = null
        spacer = null
        chips.clear()
        saved = false
        asked = false
        openInApp?.visibility = View.GONE
        state = State.IDLE
    }

    // --- Turn: listening ---

    private fun startListening() {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            AssistantLog.log("sem permissão de microfone na sessão")
            setIdle("Permita o microfone no app do Edji.")
            return
        }
        closeTurn()
        setState(State.LISTENING, "Ouvindo...")
        Haptics.listening(context)
        capture?.destroy()
        cloudCapture?.destroy()
        val stt = SttSettings.config(context)
        if (stt.cloud) {
            capture = null
            cloudCapture = CloudCapture(context, this).also { it.start() }
        } else {
            cloudCapture = null
            capture = VoiceCapture(context, this, preferred = stt.engine.takeIf { it != SttSettings.CLOUD }.orEmpty()).also { it.start() }
        }
    }

    // --- Turn: cloud recognizer (ADR 0027) ---

    override fun onRecorded(file: File?) {
        cloudCapture = null
        if (file == null) {
            dropQuestion()
            setIdle("Não ouvi nada. Toque para falar de novo.", Mood.FAILED)
            return
        }
        recording = file
        sendAudio(file)
    }

    /** Hands the recording to JS, which transcribes it on OpenRouter and goes on to the agent with the text. */
    private fun sendAudio(file: File) {
        val session = sessionId ?: return
        setState(State.THINKING, "Transcrevendo...")
        chips.clear()
        asked = false
        val inbox = CommandInbox.get(context)
        val id = try {
            inbox.addAudio(file.path, session)
        } catch (e: Exception) {
            AssistantLog.log("inbox: falha ao gravar o áudio: ${e.message}")
            transcribeOnDevice()
            return
        }
        waitingId = id
        inbox.await(
            id,
            waiter(
                id,
                onTranscript = { text ->
                    main.post {
                        if (waitingId != id) return@post
                        main.removeCallbacks(transcribeTimeout)
                        dropRecording()
                        (question ?: addQuestion()).text = text
                        scrollToEnd()
                        setState(State.THINKING, "Pensando...")
                        armTimeout(id, FIRST_TEXT_TIMEOUT_MS)
                    }
                },
                onTranscriptFailed = { reason ->
                    main.post {
                        AssistantLog.log("stt nuvem: $reason")
                        fallBack(id)
                    }
                },
            ),
        )
        if (!EdjiCommandTaskService.start(context, "command", id)) {
            fallBack(id)
            return
        }
        main.removeCallbacks(transcribeTimeout)
        transcribeTimeout = Runnable {
            AssistantLog.log("stt nuvem: sem texto em $TRANSCRIBE_TIMEOUT_MS ms")
            fallBack(id)
        }
        main.postDelayed(transcribeTimeout, TRANSCRIBE_TIMEOUT_MS)
    }

    /** Gives up on the cloud for [id] and transcribes the same recording on the device. */
    private fun fallBack(id: Long) {
        if (waitingId != id) return
        main.removeCallbacks(transcribeTimeout)
        CommandInbox.get(context).cancel(id)
        waitingId = null
        transcribeOnDevice()
    }

    private fun transcribeOnDevice() {
        val file = recording
        if (file == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            dropRecording()
            dropQuestion()
            setIdle("Não deu para transcrever. Toque para falar de novo.", Mood.FAILED)
            return
        }
        setState(State.THINKING, "Transcrevendo no celular...")
        capture?.destroy()
        capture = VoiceCapture(context, this, audio = file).also { it.start() }
    }

    private fun dropRecording() {
        recording?.delete()
        recording = null
    }

    override fun onReady() {
        AssistantLog.log("latência gesto → microfone: ${SystemClock.elapsedRealtime() - shownAt} ms")
    }

    override fun onRms(rmsDb: Float) {
        if (state != State.LISTENING) return
        balloon?.setLevel(BalloonShape.levelFromRms(rmsDb))
    }

    override fun onPartial(text: String) {
        if (state != State.LISTENING || text.isBlank()) return
        (question ?: addQuestion()).text = text
        scrollToEnd()
    }

    override fun onFinal(text: String) {
        capture?.destroy()
        capture = null
        dropRecording()
        val spoken = text.trim()
        if (spoken.isEmpty()) {
            dropQuestion()
            setIdle("Não ouvi direito. Toque para falar de novo.", Mood.FAILED)
            return
        }
        (question ?: addQuestion()).text = spoken
        send(spoken)
    }

    override fun onError(code: Int, name: String) {
        capture?.destroy()
        capture = null
        cloudCapture = null
        dropRecording()
        dropQuestion()
        val message = when (code) {
            6, 7 -> "Não ouvi nada. Toque para falar de novo."
            9 -> "Sem permissão de microfone."
            12, 13 -> "Reconhecimento em português indisponível neste aparelho."
            else -> "Algo falhou no microfone ($name). Toque para tentar de novo."
        }
        setIdle(message, Mood.FAILED)
    }

    // --- Turn: waiting for the agent ---

    private fun send(spoken: String) {
        val session = sessionId ?: return
        setState(State.THINKING, "Pensando...")
        chips.clear()
        asked = false

        val inbox = CommandInbox.get(context)
        val id = try {
            inbox.add(spoken, session)
        } catch (e: Exception) {
            AssistantLog.log("inbox: falha ao gravar: ${e.message}")
            showError("Não consegui guardar o que você disse.", setup = false)
            return
        }
        AssistantLog.log("inbox: comando $id gravado")
        waitingId = id
        inbox.await(id, waiter(id))
        if (!EdjiCommandTaskService.start(context, "command", id)) {
            inbox.cancel(id)
            waitingId = null
            showError("Não consegui iniciar o Edji. Tente de novo.", setup = false)
            return
        }
        armTimeout(id, FIRST_TEXT_TIMEOUT_MS)
    }

    private fun waiter(id: Long, onTranscript: (String) -> Unit = {}, onTranscriptFailed: (String) -> Unit = {}) =
        CommandInbox.Waiter(
            onProgress = { text -> main.post { onReplyText(id, text) } },
            onHeartbeat = { main.post { if (waitingId == id) armTimeout(id, STALL_TIMEOUT_MS) } },
            onDone = { st, reply -> main.post { onReplyDone(id, st, reply) } },
            onTool = { callId, label, toolState, kind -> main.post { onTool(id, callId, label, toolState, kind) } },
            onSaved = { main.post { if (waitingId == id) saved = true } },
            onTranscript = onTranscript,
            onTranscriptFailed = onTranscriptFailed,
        )

    private fun onReplyText(id: Long, text: String) {
        if (waitingId != id) return
        if (state == State.THINKING) {
            AssistantLog.log("gesto → primeiro texto: ${SystemClock.elapsedRealtime() - shownAt} ms")
            setState(State.REPLYING, "Respondendo...")
        }
        (reply ?: addReply(Mood.REPLYING)).text(text)
        scrollToEnd()
        armTimeout(id, STALL_TIMEOUT_MS)
    }

    private fun onReplyDone(id: Long, st: String, reply: String) {
        if (waitingId != id) return
        waitingId = null
        main.removeCallbacks(timeout)
        when (st) {
            "done" -> {
                val card = this.reply ?: addReply(Mood.IDLE)
                card.text(reply)
                card.mood = if (asked) Mood.ASKING else Mood.IDLE
                Haptics.replied(context)
                setIdle("Toque para falar de novo")
                if (saved) openInApp?.visibility = View.VISIBLE
            }
            "setup" -> showError(reply, setup = true)
            "cancelled" -> setIdle("Toque para falar de novo")
            else -> showError(reply, setup = false)
        }
        scrollToEnd()
    }

    /** Adds or updates the chip of a tool call, under the question. */
    private fun onTool(id: Long, toolCallId: String, label: String, toolState: String, kind: String) {
        if (waitingId != id) return
        val skill = kind == "skill"
        val chip = chips[toolCallId] ?: addChip().also { chips[toolCallId] = it }
        val failed = toolState == "failed"
        if (skill && !failed) {
            // A skill read is a quiet "book + name" chip with no state mark (ADR 0010).
            chip.text = label
            chip.compoundDrawablePadding = px(8)
            chip.setCompoundDrawablesRelativeWithIntrinsicBounds(BookDrawable(EdjiColors.PINE, density), null, null, null)
        } else {
            val mark = when (toolState) {
                "running" -> "…"
                "failed" -> "!"
                "approval" -> "?"
                else -> "✓"
            }
            val undo = kind == "undo" && toolState == "done"
            chip.text = if (undo) "$mark  $label  ·  $UNDO_LABEL" else "$mark  $label"
            chip.setTextColor(if (failed) EdjiColors.RED else EdjiColors.PINE)
            if (toolState == "approval") asked = true
            if (undo) {
                // The tap is the person's next turn, as if they said it: the agent calls calendar.undo (ADR 0020),
                // which takes back the newest change. So only the newest chip offers it.
                undoChip?.takeIf { it !== chip }?.let(::dropUndo)
                undoChip = chip
                chip.isClickable = true
                chip.setOnClickListener { sayUndo(chip) }
            }
        }
        chip.contentDescription = "$label, " + when (toolState) {
            "running" -> "rodando"
            "failed" -> "falhou"
            "approval" -> "precisa da sua aprovação"
            else -> if (kind == "undo") "concluída; toque para desfazer" else "concluída"
        }
        armTimeout(id, STALL_TIMEOUT_MS)
        scrollToEnd()
    }

    /** "Desfazer" on a chip: only while the session is idle, once; it becomes a turn that says "Desfaz". */
    private fun sayUndo(chip: TextView) {
        if (state != State.IDLE) return
        dropUndo(chip)
        undoChip = null
        closeTurn()
        (question ?: addQuestion()).text = UNDO_SPOKEN
        send(UNDO_SPOKEN)
    }

    private fun dropUndo(chip: TextView) {
        chip.isClickable = false
        chip.setOnClickListener(null)
        chip.text = chip.text.toString().removeSuffix("  ·  $UNDO_LABEL")
    }

    private fun addChip(): TextView {
        val chip = TextView(context).apply {
            textSize = 14f
            typeface = EdjiFont.BOLD.get(context)
            includeFontPadding = false
            setTextColor(EdjiColors.PINE)
            setPadding(px(12), px(7), px(14), px(7))
            background = GradientDrawable().apply {
                setColor(EdjiColors.MIST)
                cornerRadii = SpeechCard.corners(15 * density, bl = 4 * density)
            }
        }
        val list = messages ?: return chip
        // Above the space and the reply, when they are there.
        val at = (spacer ?: reply)?.let { list.indexOfChild(it) }?.takeIf { it >= 0 } ?: list.childCount
        list.addView(chip, at, LinearLayout.LayoutParams(WRAP, WRAP).apply { topMargin = px(8) })
        return chip
    }

    private var timeout = Runnable {}

    /** Gives up if no new text arrives in [ms]. Reset on every chunk. */
    private fun armTimeout(id: Long, ms: Long) {
        main.removeCallbacks(timeout)
        timeout = Runnable {
            if (waitingId != id) return@Runnable
            AssistantLog.log("agente: sem texto novo em $ms ms; comando $id cancelado")
            CommandInbox.get(context).cancel(id)
            waitingId = null
            showError("Demorou demais. Tente de novo.", setup = false)
        }
        main.postDelayed(timeout, ms)
    }

    // --- Views ---

    private fun setState(next: State, label: String, idle: Mood = Mood.IDLE) {
        state = next
        keepAwake(next)
        status?.text = label
        status?.typeface = (if (next == State.IDLE) EdjiFont.REGULAR else EdjiFont.BOLD).get(context)
        balloon?.mood = when (next) {
            State.LISTENING -> Mood.LISTENING
            State.THINKING -> Mood.THINKING
            State.REPLYING -> Mood.REPLYING
            State.IDLE -> idle
        }
        balloon?.visibility = if (reply == null) View.VISIBLE else View.GONE
        if (next == State.LISTENING) openInApp?.visibility = View.GONE
    }

    private fun setIdle(label: String, mood: Mood = Mood.IDLE) = setState(State.IDLE, label, mood)

    /**
     * Keeps the screen on while the session is busy, and for [IDLE_AWAKE_MS] after it
     * goes idle (or after the last touch), so the reply can be read. Over the lock
     * screen the phone sleeps after a few seconds without a touch, and speaking is
     * not a touch. Only the screen: the phone stays locked.
     */
    private fun keepAwake(next: State) {
        main.removeCallbacks(letSleep)
        window?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (next == State.IDLE) main.postDelayed(letSleep, IDLE_AWAKE_MS)
    }

    private val letSleep = Runnable {
        window?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** The question of the current turn, large; it fills in as the person speaks. */
    private fun addQuestion(): TextView {
        val view = TextView(context).apply {
            textSize = 32f
            typeface = EdjiFont.EXTRABOLD.get(context)
            includeFontPadding = false
            letterSpacing = -0.03f
            setLineSpacing(0f, 1.05f)
            setTextColor(EdjiColors.PINE)
        }
        messages?.addView(view, LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = px(if ((messages?.childCount ?: 0) > 0) 20 else 0) })
        question = view
        return view
    }

    private fun dropQuestion() {
        question?.let { messages?.removeView(it) }
        question = null
    }

    /** The Edji answering with its body, at the bottom of the screen. Takes the balloon's place. */
    private fun addReply(mood: Mood): SpeechCard {
        question?.textSize = 24f
        val space = View(context)
        messages?.addView(space, LinearLayout.LayoutParams(MATCH, px(20), 1f))
        spacer = space
        val card = SpeechCard(context).apply {
            this.mood = mood
            setOnClickListener { talkAgain() }
        }
        messages?.addView(card, LinearLayout.LayoutParams(MATCH, WRAP))
        reply = card
        balloon?.visibility = View.GONE
        return card
    }

    /** Turns the last turn into lines of the conversation, above the one that starts. */
    private fun closeTurn() {
        val maxWidth = (context.resources.displayMetrics.widthPixels * 0.72f).toInt()
        question?.apply {
            textSize = 16f
            letterSpacing = 0f
            typeface = EdjiFont.REGULAR.get(context)
            setLineSpacing(0f, 1.2f)
            setPadding(px(18), px(12), px(18), px(12))
            this.maxWidth = maxWidth
            background = GradientDrawable().apply {
                setColor(EdjiColors.MIST)
                cornerRadii = SpeechCard.corners(24 * density, br = 6 * density)
            }
            layoutParams = (layoutParams as LinearLayout.LayoutParams).apply {
                width = WRAP
                gravity = Gravity.END
            }
        }
        spacer?.let { messages?.removeView(it) }
        reply?.apply {
            compact(maxWidth)
            layoutParams = (layoutParams as LinearLayout.LayoutParams).apply { topMargin = px(8) }
        }
        question = null
        reply = null
        spacer = null
        chips.clear()
    }

    /** Shows our own message as the reply; [setup] puts the Edji to sleep and adds a button to the settings. */
    private fun showError(message: String, setup: Boolean) {
        val card = reply ?: addReply(Mood.FAILED)
        card.mood = if (setup) Mood.ASLEEP else Mood.FAILED
        card.text(message)
        if (setup) card.action("Abrir configurações") { openSettings() }
        setIdle(if (setup) "Sua fala não foi enviada." else "Toque para falar de novo")
        scrollToEnd()
    }

    private fun openSettings() = openLink("edji://settings")

    /** Continues the session in the app's chat, where it was saved. */
    private fun openConversation() {
        val id = sessionId ?: return
        openLink("edji://chat/voice/$id")
    }

    private fun openLink(link: String) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link))
            .setPackage(context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startAssistantActivity(intent)
        } catch (e: Exception) {
            AssistantLog.log("não consegui abrir $link: ${e.javaClass.simpleName}")
        }
        hide()
    }

    /**
     * Opens an app outside Edji for the `open.*` tools (ADR 0034). The session
     * may start it as the assistant (exempt from the background-start block)
     * and then gives the screen to that app. False when it could not start.
     */
    private fun openOutside(intent: Intent): Boolean =
        try {
            startAssistantActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            hide()
            true
        } catch (e: Exception) {
            AssistantLog.log("não consegui abrir app pela sessão: ${e.javaClass.simpleName}")
            false
        }

    private fun scrollToEnd() {
        scroll?.post { scroll?.fullScroll(View.FOCUS_DOWN) }
    }

    private fun cancel(reason: String) {
        AssistantLog.log("sessão fechada: $reason")
        hide()
    }

    companion object {
        /** The open voice session, if any; the `open.*` tools hand it the intent so the app opens over the session (ADR 0034). */
        @Volatile private var current: java.lang.ref.WeakReference<EdjiSession>? = null

        /** Starts [intent] through the open voice session and closes it; false with no session or if Android refused. */
        fun openThroughSession(intent: Intent): Boolean {
            val session = current?.get() ?: return false
            val result = java.util.concurrent.CompletableFuture<Boolean>()
            session.main.post { result.complete(session.openOutside(intent)) }
            return runCatching { result.get(2, java.util.concurrent.TimeUnit.SECONDS) }.getOrDefault(false)
        }

        /** What a chip that can be taken back adds, and what its tap says as the next turn (ADR 0020). */
        const val UNDO_LABEL = "Desfazer"
        const val UNDO_SPOKEN = "Desfaz"

        /** Waits this long for the model's first words after the transcript is stored. */
        const val FIRST_TEXT_TIMEOUT_MS = 20_000L

        /** Waits this long for the cloud transcription before transcribing on the device (ADR 0027). */
        const val TRANSCRIBE_TIMEOUT_MS = 8_000L

        /** Gives up if the reply stops for this long mid-stream. */
        const val STALL_TIMEOUT_MS = 15_000L

        /** How long the screen stays on after the session goes idle or after the last touch. */
        const val IDLE_AWAKE_MS = 60_000L

        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
    }
}
