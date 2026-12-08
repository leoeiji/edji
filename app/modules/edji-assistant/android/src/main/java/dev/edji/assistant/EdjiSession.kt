package dev.edji.assistant

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.ColorDrawable
import android.graphics.Color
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
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.util.UUID

/**
 * The quick access shown when the side button is held: a bottom sheet (ADR 0034)
 * over the dimmed app, for a short chat by voice or text.
 *
 * Each turn: open the mic natively (no JS), show the transcript as it comes (or take
 * what was typed), write it to [CommandInbox] and wait while the JS agent streams the
 * model's reply, with a chip per tool call. The header's [BalloonView] eyes follow the
 * voice; a chip says what was read from the screen (ADR 0025). Tapping the eyes or the
 * mic starts the next voice turn; the mic never reopens on its own. Media pauses for as
 * long as the session is shown ([VoiceAudioFocus]). Closing the session (the button,
 * the dim area or going back) cancels whatever is pending; the conversation stays in the
 * app's history when the JS side saved it ("Abrir no Edji"), and is gone otherwise.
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
    private var inputView: EditText? = null
    private var actionView: ImageView? = null
    private var expandView: ImageView? = null
    private var screenChip: View? = null
    private var screenSource: TextView? = null
    private var screenSee: TextView? = null
    private var screenPreview: TextView? = null
    /** Whether the sheet is expanded (taller reply area). */
    private var expanded = false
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
    /** What was on screen when the button was held (ADR 0025), only with the `screen` plugin on. */
    private var screen: ScreenContext.Snapshot? = null
    /** Bumped when a session ends, so a screen read late never lands in the next one. */
    private var showing = 0

    private val density get() = context.resources.displayMetrics.density
    private fun px(dp: Int) = (dp * density).toInt()

    // --- Layout ---

    /** A scroll area whose height is capped: ~30% of the screen, or ~62% when the sheet is expanded. */
    private inner class CappedScroll(ctx: Context) : ScrollView(ctx) {
        override fun onMeasure(widthSpec: Int, heightSpec: Int) {
            val cap = (resources.displayMetrics.heightPixels * (if (expanded) 0.62f else 0.30f)).toInt()
            super.onMeasure(widthSpec, MeasureSpec.makeMeasureSpec(cap, MeasureSpec.AT_MOST))
        }
        override fun getTopFadingEdgeStrength() = if (canScrollVertically(-1)) 1f else 0f
        override fun getBottomFadingEdgeStrength() = 0f
    }

    private fun round(color: Int, dp: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = px(dp).toFloat()
    }

    private fun iconButton(kind: Glyph.Kind, fillColor: Int, glyph: Int, sizeDp: Int, description: String, onClick: () -> Unit) =
        ImageView(context).apply {
            setImageDrawable(Glyph(kind, glyph))
            this.background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(fillColor) }
            val pad = px(sizeDp / 4 + 1)
            setPadding(pad, pad, pad, pad)
            contentDescription = description
            setOnClickListener { onClick() }
        }

    /**
     * The quick access as a bottom sheet (ADR 0034): the window covers the screen but
     * is transparent above the sheet, so the app stays in sight (dimmed) and the
     * "Lendo a tela" chip can say what was captured. Tapping the dim area closes it.
     */
    override fun onCreateContentView(): View {
        val ctx = context
        // Any touch counts as reading: the screen stays on a while longer (keepAwake).
        val root = object : FrameLayout(ctx) {
            override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
                if (ev.actionMasked == MotionEvent.ACTION_DOWN && state == State.IDLE) keepAwake(State.IDLE)
                return super.dispatchTouchEvent(ev)
            }
        }.apply {
            setOnApplyWindowInsetsListener { v, insets ->
                // With adjustResize the bottom inset already includes the keyboard.
                @Suppress("DEPRECATION")
                v.setPadding(0, insets.systemWindowInsetTop, 0, insets.systemWindowInsetBottom)
                insets
            }
        }
        root.addView(View(ctx).apply {
            setBackgroundColor(SCRIM)
            contentDescription = "Fechar"
            setOnClickListener { cancel("fora da gaveta") }
        }, FrameLayout.LayoutParams(MATCH, MATCH))

        val sheet = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            isClickable = true // nothing behind gets the touches
            setPadding(px(20), px(12), px(20), px(16))
            background = GradientDrawable().apply {
                setColor(EdjiColors.WHITE)
                cornerRadii = floatArrayOf(px(36).toFloat(), px(36).toFloat(), px(36).toFloat(), px(36).toFloat(), 0f, 0f, 0f, 0f)
            }
        }
        root.addView(sheet, FrameLayout.LayoutParams(MATCH, WRAP, Gravity.BOTTOM))

        // Handle: tapping it expands or collapses, like the chevron.
        sheet.addView(View(ctx).apply {
            background = round(EdjiColors.PINE and 0x00FFFFFF or 0x33000000, 2)
            setOnClickListener { toggleExpanded() }
        }, LinearLayout.LayoutParams(px(40), px(4)).apply { gravity = Gravity.CENTER_HORIZONTAL; bottomMargin = px(12) })

        // Header: the Edji's eyes (follow the voice), name, expand, "Abrir no Edji", close.
        val header = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val balloonView = BalloonView(ctx).apply {
            contentDescription = "Falar de novo"
            setOnClickListener { talkAgain() }
        }
        header.addView(balloonView, LinearLayout.LayoutParams(px(44), px(44)))
        header.addView(TextView(ctx).apply {
            text = "Edji"
            textSize = 16f
            typeface = EdjiFont.BOLD.get(ctx)
            includeFontPadding = false
            setTextColor(EdjiColors.PINE)
        }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = px(10) })
        header.addView(View(ctx), LinearLayout.LayoutParams(0, 1, 1f))
        val openView = textButton("Abrir no Edji") { openConversation() }.apply { visibility = View.GONE }
        header.addView(openView, LinearLayout.LayoutParams(WRAP, px(36)))
        val expand = iconButton(Glyph.Kind.CHEVRON, EdjiColors.MIST, EdjiColors.PINE, 36, "Expandir") { toggleExpanded() }
        header.addView(expand, LinearLayout.LayoutParams(px(36), px(36)).apply { marginStart = px(8) })
        header.addView(iconButton(Glyph.Kind.CLOSE, EdjiColors.MIST, EdjiColors.PINE, 36, "Fechar") { cancel("botão") },
            LinearLayout.LayoutParams(px(36), px(36)).apply { marginStart = px(8) })
        sheet.addView(header, LinearLayout.LayoutParams(MATCH, WRAP))

        // "Lendo a tela" chip, only with a capture (ADR 0025); "Ver" opens the preview of the captured text.
        val chip = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = round(EdjiColors.MIST, 20)
            setPadding(px(14), px(8), px(14), px(8))
            visibility = View.GONE
            setOnClickListener { togglePreview() }
        }
        chip.addView(ImageView(ctx).apply { setImageDrawable(Glyph(Glyph.Kind.EYE, EdjiColors.PINE)) }, LinearLayout.LayoutParams(px(20), px(20)))
        val chipText = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        chipText.addView(TextView(ctx).apply {
            text = "Lendo a tela"
            textSize = 15f
            typeface = EdjiFont.BOLD.get(ctx)
            includeFontPadding = false
            setTextColor(EdjiColors.PINE)
        })
        val sourceText = TextView(ctx).apply {
            textSize = 13f
            includeFontPadding = false
            setTextColor(EdjiColors.PINE and 0x00FFFFFF or 0xB3000000.toInt())
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        chipText.addView(sourceText, LinearLayout.LayoutParams(WRAP, WRAP).apply { topMargin = px(2) })
        chip.addView(chipText, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = px(10) })
        val seeText = TextView(ctx).apply {
            text = "Ver"
            textSize = 15f
            typeface = EdjiFont.BOLD.get(ctx)
            includeFontPadding = false
            setTextColor(EdjiColors.PINE)
        }
        chip.addView(seeText, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = px(8) })
        sheet.addView(chip, LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = px(12) })
        val preview = TextView(ctx).apply {
            textSize = 13f
            setLineSpacing(0f, 1.15f)
            setTextColor(EdjiColors.PINE)
            background = round(EdjiColors.MIST, 16)
            setPadding(px(14), px(10), px(14), px(10))
            maxLines = 8
            ellipsize = android.text.TextUtils.TruncateAt.END
            visibility = View.GONE
        }
        sheet.addView(preview, LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = px(8) })

        val list = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, px(8), 0, px(4))
        }
        val scrollView = CappedScroll(ctx).apply {
            isVerticalFadingEdgeEnabled = true
            setFadingEdgeLength(px(32))
            overScrollMode = View.OVER_SCROLL_NEVER
            addView(list, ViewGroup.LayoutParams(MATCH, WRAP))
        }
        sheet.addView(scrollView, LinearLayout.LayoutParams(MATCH, WRAP))

        val statusView = TextView(ctx).apply {
            textSize = 15f
            includeFontPadding = false
            setTextColor(EdjiColors.PINE)
            minHeight = px(32)
            gravity = Gravity.CENTER_VERTICAL
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            setOnClickListener { talkAgain() }
        }
        sheet.addView(statusView, LinearLayout.LayoutParams(MATCH, WRAP))

        // Composer: write or talk. The round button is the mic, or "send" once there is text.
        val composer = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = round(EdjiColors.MIST, 28)
            setPadding(px(18), px(6), px(6), px(6))
        }
        val input = EditText(ctx).apply {
            background = null
            hint = "Ou escreva aqui"
            setHintTextColor(EdjiColors.PINE and 0x00FFFFFF or 0x99000000.toInt())
            setTextColor(EdjiColors.PINE)
            textSize = 16f
            typeface = EdjiFont.REGULAR.get(ctx)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            setHorizontallyScrolling(false)
            maxLines = 4
            imeOptions = EditorInfo.IME_ACTION_SEND
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_SEND) { sendTyped(); true } else false
            }
            setOnFocusChangeListener { _, focused -> if (focused) onTypingStart() }
            setOnClickListener { onTypingStart() }
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, st: Int, c: Int, a: Int) {}
                override fun onTextChanged(s: CharSequence?, st: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) = updateComposer()
            })
        }
        composer.addView(input, LinearLayout.LayoutParams(0, px(44), 1f))
        val action = ImageView(ctx).apply {
            val pad = px(11)
            setPadding(pad, pad, pad, pad)
            setOnClickListener { onActionTap() }
        }
        composer.addView(action, LinearLayout.LayoutParams(px(44), px(44)).apply { marginStart = px(8) })
        sheet.addView(composer, LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = px(4) })

        scroll = scrollView
        messages = list
        balloon = balloonView
        status = statusView
        openInApp = openView
        expandView = expand
        screenChip = chip
        screenSource = sourceText
        screenSee = seeText
        screenPreview = preview
        inputView = input
        actionView = action
        updateComposer()
        return root
    }

    private fun textButton(title: String, onClick: () -> Unit) = TextView(context).apply {
        text = title
        textSize = 15f
        typeface = EdjiFont.BOLD.get(context)
        includeFontPadding = false
        setTextColor(EdjiColors.PINE)
        gravity = Gravity.CENTER
        minHeight = px(36)
        setPadding(px(10), 0, px(10), 0)
        setOnClickListener { onClick() }
    }

    private fun talkAgain() {
        if (state == State.IDLE) startListening()
    }

    // --- Writing (ADR 0034) ---

    private fun hasTyped() = !inputView?.text.isNullOrBlank()

    /** The round button: send with text, stop-and-write while listening, mic otherwise. */
    private fun updateComposer() {
        val button = actionView ?: return
        val kind = SheetRules.action(state == State.LISTENING, hasTyped())
        val (glyph, bg, fg, label) = when (kind) {
            SheetRules.Action.SEND -> Quad(Glyph.Kind.UP, EdjiColors.PINE, EdjiColors.MINT, "Enviar")
            SheetRules.Action.MIC_ACTIVE -> Quad(Glyph.Kind.MIC, EdjiColors.MINT, EdjiColors.PINE, "Ouvindo")
            SheetRules.Action.MIC -> Quad(Glyph.Kind.MIC, EdjiColors.PINE, EdjiColors.MINT, "Falar")
        }
        button.setImageDrawable(Glyph(glyph, fg))
        button.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(bg)
            if (kind == SheetRules.Action.MIC_ACTIVE) setStroke(px(2), EdjiColors.PINE)
        }
        button.contentDescription = label
    }

    private data class Quad(val glyph: Glyph.Kind, val bg: Int, val fg: Int, val label: String)

    private fun onActionTap() {
        when {
            hasTyped() -> sendTyped()
            state == State.LISTENING -> { stopListening(); setIdle("Escreva ou toque no microfone") }
            state == State.IDLE -> { hideKeyboard(); startListening() }
        }
    }

    /** Focusing the field means the person will write: the mic stops. */
    private fun onTypingStart() {
        if (state == State.LISTENING) {
            stopListening()
            setIdle("Escreva ou toque no microfone")
        }
    }

    /** Sends what was typed as the next turn; only while the session is idle (one turn at a time). */
    private fun sendTyped() {
        val text = SheetRules.typed(inputView?.text?.toString().orEmpty()) ?: return
        if (state == State.LISTENING) stopListening()
        else if (state != State.IDLE) return
        undoChip?.let(::dropUndo)
        undoChip = null
        closeTurn()
        addQuestion().text = text
        inputView?.setText("")
        send(text)
    }

    /** Stops the mic (either recognizer) and drops the question that was filling in. */
    private fun stopListening() {
        capture?.destroy()
        capture = null
        cloudCapture?.destroy()
        cloudCapture = null
        dropRecording()
        dropQuestion()
        balloon?.setLevel(0f)
    }

    private fun hideKeyboard() {
        val view = inputView ?: return
        view.clearFocus()
        context.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(view.windowToken, 0)
    }

    private fun toggleExpanded() {
        expanded = !expanded
        expandView?.rotation = if (expanded) 180f else 0f
        expandView?.contentDescription = if (expanded) "Recolher" else "Expandir"
        scroll?.requestLayout()
    }

    private fun togglePreview() {
        val view = screenPreview ?: return
        val show = view.visibility != View.VISIBLE
        view.visibility = if (show) View.VISIBLE else View.GONE
        screenSee?.text = if (show) "Ocultar" else "Ver"
    }

    /** Shows or hides the "Lendo a tela" chip from the capture of this session (ADR 0025). */
    private fun updateScreenChip() {
        val snap = screen
        val chip = screenChip ?: return
        if (snap == null || snap.text.isBlank()) {
            chip.visibility = View.GONE
            screenPreview?.visibility = View.GONE
            return
        }
        screenSource?.text = SheetRules.source(snap.app, snap.url) + " · " + SheetRules.count(snap.text.length)
        screenPreview?.text = SheetRules.preview(snap.text)
        screenSee?.text = if (screenPreview?.visibility == View.VISIBLE) "Ocultar" else "Ver"
        chip.visibility = View.VISIBLE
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
        prepareWindow()
        updateScreenChip()
        audioFocus.acquire() // before the mic, so the media is not picked up
        startListening()
        // Boot JS while the user speaks; the mic is already opening.
        EdjiCommandTaskService.start(context, "warmup")
    }

    /**
     * A transparent, focusable window that resizes for the keyboard (ADR 0034): the
     * sheet rides above it. Dark icons in the navigation bar, which sits on the white sheet.
     */
    private fun prepareWindow() {
        val w = window?.window ?: return
        w.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        w.setLayout(MATCH, MATCH)
        w.clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            w.insetsController?.setSystemBarsAppearance(
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
            )
        }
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
                updateScreenChip()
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
        updateScreenChip()
        ScreenContext.clear()
        capture?.destroy()
        capture = null
        cloudCapture?.destroy()
        cloudCapture = null
        dropRecording()
        Speaker.stop()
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
        chips.clear()
        saved = false
        asked = false
        openInApp?.visibility = View.GONE
        inputView?.setText("")
        screenPreview?.visibility = View.GONE
        expanded = false
        expandView?.rotation = 0f
        state = State.IDLE
    }

    // --- Turn: listening ---

    private fun startListening() {
        Speaker.stop()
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
        Speaker.stop()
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
                RoutineEngine.post { Speaker.speakReply(context, reply) }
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
        val at = reply?.let { list.indexOfChild(it) }?.takeIf { it >= 0 } ?: list.childCount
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
        if (next == State.LISTENING) openInApp?.visibility = View.GONE
        updateComposer()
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

    /** The question of the current turn: a pine bubble on the right; it fills in as the person speaks. */
    private fun addQuestion(): TextView {
        val view = TextView(context).apply {
            textSize = 16f
            typeface = EdjiFont.REGULAR.get(context)
            includeFontPadding = false
            setLineSpacing(0f, 1.2f)
            setTextColor(EdjiColors.WHITE)
            setPadding(px(16), px(10), px(16), px(10))
            maxWidth = (context.resources.displayMetrics.widthPixels * 0.78f).toInt()
            background = GradientDrawable().apply {
                setColor(EdjiColors.PINE)
                cornerRadii = SpeechCard.corners(20 * density, br = 6 * density)
            }
        }
        messages?.addView(view, LinearLayout.LayoutParams(WRAP, WRAP).apply {
            gravity = Gravity.END
            topMargin = px(if ((messages?.childCount ?: 0) > 0) 16 else 4)
        })
        question = view
        return view
    }

    private fun dropQuestion() {
        question?.let { messages?.removeView(it) }
        question = null
    }

    /** The Edji's reply: plain text under the question, and the eyes in the header show its mood. */
    private fun addReply(mood: Mood): SpeechCard {
        val card = SpeechCard(context).apply {
            this.mood = mood
            asSheet()
        }
        messages?.addView(card, LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = px(8) })
        reply = card
        return card
    }

    /** Closes the last turn: its reply stops being the current one, so the next turn starts below it. */
    private fun closeTurn() {
        reply?.compact(0)
        question = null
        reply = null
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
        try {
            startAssistantActivity(AppLink.intent(context, link))
        } catch (e: Exception) {
            AssistantLog.log("não consegui abrir $link: ${e.javaClass.simpleName}")
        }
        hide()
    }

    /**
     * Opens an app outside Edji for the `open.*` tools (ADR 0035). The session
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
        /** The open voice session, if any; the `open.*` tools hand it the intent so the app opens over the session (ADR 0035). */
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

        /** Dims the app behind the sheet. */
        private const val SCRIM = 0x47000000

        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
    }
}
