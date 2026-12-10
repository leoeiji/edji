import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';
import type { PermissionId, PermissionStatus } from '../../src/core/permissions';
import type { DeviceContext, DeviceSignal, SignalKind } from '../../src/plugins/context/types';
import type {
  BluetoothDevice,
  Graph,
  Place,
  RetryResult,
  Routine,
  RoutineDraft,
  RoutineFailure,
  RoutineRun,
  RunOutcome,
  TestCaseResult,
} from '../../src/plugins/routines/types';
import type { RunState } from '../../src/plugins/routines/graph/run';

/** PKCE pair and per-attempt values for Sign in with ChatGPT. */
export type ChatGptPkce = { verifier: string; challenge: string; state: string; nonce: string; hostId: string };

/** A finished turn of the current voice session. */
export type Turn = { role: 'user' | 'assistant'; content: string };

/**
 * A voice command stored by the native session, waiting for the agent.
 * `history` holds the earlier turns of the same session, oldest first;
 * `sessionId` ties the session to its saved conversation (ADR 0006).
 */
/** [audioPath]: a recording for the cloud recognizer (ADR 0027); [text] is empty until it's transcribed. */
export type PendingCommand = { id: number; text: string; createdAt: number; sessionId: string | null; audioPath: string | null; history: Turn[] };

/** Progress of a tool call, as the session's chip shows it. */
/** `approval`: the call waits for the person, who answers in the chat (ADR 0013). */
export type ToolChipState = 'running' | 'done' | 'failed' | 'approval';

/**
 * `skill` draws the chip with a book mark: the agent read a skill (ADR 0010).
 * `undo`: the change can be taken back; the chip adds "Desfazer", and a tap
 * says "Desfaz" as the next turn (ADR 0020).
 */
export type ToolChipKind = 'tool' | 'skill' | 'undo';

/** How the agent finished a command, as the session shows it. */
export type CommandStatus = 'done' | 'setup' | 'failed' | 'cancelled';

type EdjiAssistantNative = {
  pendingCommands(): Promise<PendingCommand[]>;
  /** Shows the reply so far in the session. Returns false once nobody is waiting (session closed). */
  pushReply(id: number, textSoFar: string): boolean;
  /** Shows a tool call as a chip in the session, with a ready-made Portuguese label. False once nobody is waiting. */
  pushTool(id: number, toolCallId: string, label: string, state: ToolChipState, kind?: ToolChipKind): boolean;
  /** Tells the session its turn was saved as a conversation, so it offers "Abrir no Edji". */
  markSaved(id: number): boolean;
  /** Whether the session still waits for this command. Doesn't extend its deadline. */
  isWaiting(id: number): boolean;
  /** Tells the session the model is still working (e.g. reasoning). Returns false once nobody is waiting. */
  heartbeat(id: number): boolean;
  /** Reports the final result. Returns false if the command was no longer pending. */
  completeCommand(id: number, status: CommandStatus, reply: string): Promise<boolean>;
  /** Sign in with ChatGPT (spike): PKCE verifier and S256 challenge, state, nonce and a new host id. */
  chatgptPkce(): ChatGptPkce;
  /** Binds the loopback listener on 127.0.0.1 (1455 if free) before the browser opens. */
  chatgptListen(): Promise<number>;
  /** The callback's query parameters; rejects on timeout or when cancelled. */
  chatgptAwaitCallback(timeoutMs: number): Promise<Record<string, string>>;
  chatgptCancel(): void;
  log(message: string): void;
  isAssistant(): boolean;
  openAssistantSettings(): void;
  addListener(event: 'onUpdate', listener: (e: UpdateEvent) => void): EventSubscription;
  /** A signal's trace, new or extended (ADR 0019). Sent only while some screen listens. */
  addListener(event: 'onTrace', listener: (e: EngineTrace) => void): EventSubscription;
  /** Another app shared something while the Edji was open (ADR 0025); read it with `takeShared`. */
  addListener(event: 'onShare', listener: () => void): EventSubscription;
  /** What another app shared, once, or null (ADR 0025). Files are copies in the cache; `uri` null means not copied. */
  takeShared(): Promise<SharedContent | null>;
  /** Mirrors the `screen` plugin's switch for the voice session (ADR 0025). */
  /** Shows the launcher icon of a theme (an activity-alias, ADR 0033). Idempotent. */
  setLauncherIcon(icon: 'default' | 'christmas'): void;
  setScreenReading(on: boolean): void;
  isScreenReading(): boolean;
  /** What was on screen under voice session [sessionId], held in memory while it is open; null otherwise. */
  screenSnapshot(sessionId: string): ScreenSnapshot | null;
  /**
   * Opens [uri] (`https:`, `http:`, `geo:` or `google.navigation:`) in another app (ADR 0035), preferring
   * the app [pkg]. "opened" (started; a voice session gives way to it), "no_app" (nothing handles it)
   * or "blocked" (Android refuses a start from the background without the "abrir apps" permission).
   */
  openExternal(uri: string, pkg: string | null): 'opened' | 'no_app' | 'blocked';
} & RoutinesNative &
  SignalsNative &
  DevicesNative &
  EngineNative &
  CalendarNative &
  UpdateNative;

/** A file another app shared: a cache copy, or `uri` null when it was too big or could not be read (ADR 0025). */
export type SharedFile = { uri: string | null; name: string; mime: string | null; size: number };

/** What the share sheet sent: a link or text, its subject, and up to four files. */
export type SharedContent = { text: string | null; subject: string | null; items: SharedFile[] };

/** The screen under a voice session (ADR 0025): the app, the page's address when a browser says it, and the visible text. */
export type ScreenSnapshot = { app: string | null; packageName: string | null; url: string | null; text: string; at: number };

/** A node of the engine a signal passes through, as "Ao vivo" draws it (ADR 0019). */
export type EngineNode =
  | 'fontes'
  | 'despertador'
  | 'despachante'
  | 'rotinas'
  | 'momentos'
  | 'acoes'
  | 'porteiro'
  | 'tarefa'
  | 'agente'
  | 'rede'
  | 'entrega';

/**
 * One consumer's way through the engine for a signal. `queued`: waiting for
 * JS; `denied`: the gate said no; `skipped`: a step stopped it on purpose.
 */
export type TraceBranch = {
  who: string;
  consumer: 'rotinas' | 'momentos';
  path: EngineNode[];
  outcome: 'done' | 'queued' | 'denied' | 'skipped' | 'failed' | 'blocked';
  reason: string;
};

/**
 * What happened to one signal, kept 24 h on the device (ADR 0019). [label]
 * names the device, network, place, app or routine; never notification text.
 * [recorded]: it also went to the Contexto log.
 */
export type EngineTrace = { id: number; at: number; kind: string; label: string; recorded: boolean; branches: TraceBranch[] };

/** A timer of the engine: a time routine, an event of the calendar, a wake-up the agent asked for, or the calendar refresh. */
export type EngineTimer = { id: number; kind: 'routine' | 'calendar' | 'wake' | 'refresh'; label: string; at: number };

/** What "Ao vivo" reads (ADR 0019). `facts` keys: `place:<id>`, `bluetooth:<address>`, `wifi`. */
export type EngineSnapshot = {
  facts: { key: string; label: string; since: number }[];
  wifi: string | null;
  charging: boolean | null;
  timers: EngineTimer[];
  traces: EngineTrace[];
  gate: { spokenToday: number; limit: number; proactiveAllowed: boolean; agentAllowed: boolean };
  recording: boolean;
};

/**
 * An event instance of the phone's calendar, read on the device. `organizer`:
 * the person organizes it; `guests`: how many others are invited (never who);
 * `writable`: its calendar takes changes (ADR 0020).
 */
export type CalendarEvent = {
  id: number;
  title: string;
  begin: number;
  end: number;
  allDay: boolean;
  location: string | null;
  calendarId: number;
  calendarName: string;
  recurring: boolean;
  organizer: boolean;
  guests: number;
  writable: boolean;
};

/** A visible calendar. `account` is a label ("Conta Google"), never an address. */
export type DeviceCalendar = { id: number; name: string; account: string; writable: boolean; primary: boolean };

/**
 * The calendar tools (ADR 0020): reads, and writes through the Android
 * provider. Writes reject with a short Portuguese message.
 */
type CalendarNative = {
  /** The instance of [eventId] that begins at [begin], or null when it is gone. */
  calendarInstance(eventId: number, begin: number): Promise<CalendarEvent | null>;
  calendarList(): Promise<DeviceCalendar[]>;
  /** A new event; null [calendarId] is the default calendar. All-day events at UTC midnight. Resolves its id. */
  calendarInsert(calendarId: number | null, title: string, begin: number, end: number, allDay: boolean, location: string | null, rrule: string | null): Promise<number>;
  /** The whole event as JSON, for the undo. */
  calendarSnapshot(eventId: number): Promise<string>;
  /** Puts a deleted event back from its snapshot; resolves the new id. */
  calendarRestore(snapshot: string): Promise<number>;
  /** Resolves the exception's id when [onlyThis] changed one instance of a series, else null. */
  calendarMove(eventId: number, instanceBegin: number, newBegin: number, newEnd: number, onlyThis: boolean): Promise<number | null>;
  calendarCancel(eventId: number, instanceBegin: number, onlyThis: boolean): Promise<number | null>;
  calendarDelete(eventId: number): Promise<void>;
  /** The event's times and repetition back as in [snapshot]. */
  calendarRevert(eventId: number, snapshot: string): Promise<void>;
  /** An "only this" exception back to [begin]–[end], confirmed. */
  calendarRevertException(exceptionId: number, begin: number, end: number): Promise<void>;
};

/** The event engine (ADR 0019): the Edji's moments, wake-ups, the calendar and what "Ao vivo" shows. */
type EngineNative = {
  /** "O Edji pode falar sozinho". Off by default. */
  isProactiveAllowed(): boolean;
  setProactiveAllowed(allowed: boolean): void;
  /** Stores one of the Edji's own routines (a moment), with the same checks as [saveRoutine]. */
  saveEdjiRoutine(draft: RoutineDraft): Promise<Routine>;
  /** At [at] (epoch ms) [prompt] goes to the agent, the answer to [conversationId]. Null, or a short reason it wasn't stored. */
  scheduleWake(at: number, prompt: string, conversationId: number | null): Promise<string | null>;
  engineSnapshot(): Promise<EngineSnapshot>;
  /** Events between [from] and [to] (epoch ms), at most [max] (default 100, up to 500). Empty without the "Agenda" permission. */
  calendarEvents(from: number, to: number, max?: number): Promise<CalendarEvent[]>;
};

/**
 * Bluetooth discovery and exploration (ADR 0042). Every call has its own
 * timeout; none writes to a device. Statuses: `ok`, `timeout`, `denied`
 * (missing Android permission), `busy`, `failed`, `unavailable`.
 */
type DevicesNative = {
  discoverDevices(options: import('../../src/plugins/devices/types').DiscoverOptions): Promise<{ status: import('../../src/plugins/devices/types').ProbeStatus; devices: import('../../src/plugins/devices/types').RawDevice[] }>;
  connectedDevices(): Promise<{ status: import('../../src/plugins/devices/types').ProbeStatus; devices: import('../../src/plugins/devices/types').RawDevice[] }>;
  probeSdp(address: string, timeoutMs: number): Promise<import('../../src/plugins/devices/types').SdpResult>;
  probeGatt(address: string, timeoutMs: number): Promise<import('../../src/plugins/devices/types').GattResult>;
  probeAudio(address: string): Promise<import('../../src/plugins/devices/types').AudioResult>;
  /** mDNS and SSDP on the Wi-Fi network (ADR 0043); devices come with `link: 'lan'`. */
  discoverLan(options: { mdns: boolean; ssdp: boolean; seconds: number }): Promise<{ status: import('../../src/plugins/devices/types').ProbeStatus; devices: import('../../src/plugins/devices/types').RawDevice[] }>;
  gattWrite(address: string, service: string, characteristic: string, hex: string, withResponse: boolean, timeoutMs: number): Promise<import('../../src/plugins/devices/types').WriteResult>;
  gattSubscribe(address: string, service: string, characteristic: string, seconds: number, timeoutMs: number): Promise<import('../../src/plugins/devices/types').NotifyResult>;
  rfcomm(address: string, uuid: string, sendHex: string | null, readBytes: number, readSeconds: number, timeoutMs: number): Promise<import('../../src/plugins/devices/types').RfcommResult>;
  /** Plain HTTP/1.1 over a socket to a private address; anything else comes back `rejected`. */
  httpRequest(request: import('../../src/plugins/devices/types').HttpRequest): Promise<import('../../src/plugins/devices/types').HttpResult>;
  /** WebSocket to a private address; anything else comes back `rejected`. */
  wsRequest(request: import('../../src/plugins/devices/types').WsRequest): Promise<import('../../src/plugins/devices/types').WsResult>;
  tcpProbe(request: { host: string; ports: number[]; timeoutMs: number }): Promise<import('../../src/plugins/devices/types').TcpProbeResult>;
  udpRequest(request: import('../../src/plugins/devices/types').UdpRequest): Promise<import('../../src/plugins/devices/types').UdpResult>;
  cancelDeviceProbes(): Promise<void>;
};

/**
 * The signal log (ADR 0018), in `edji-signals.db`, which only the native side
 * opens. Recording follows the Contexto plugin's switch.
 */
type SignalsNative = {
  /** Starts or stops recording; Wi-Fi and every saved place are watched while it is on. */
  setSignalsRecording(recording: boolean): Promise<void>;
  isSignalsRecording(): boolean;
  /** Signals since [since] (epoch ms), newest first; only [kinds] when not empty. */
  recentSignals(since: number, limit: number, kinds: SignalKind[]): Promise<DeviceSignal[]>;
  currentContext(): Promise<DeviceContext>;
  /** Deletes every signal; resolves how many. */
  clearSignals(): Promise<number>;
};

/** Progress and outcome of an in-app update (ADR 0007). `message` is short Portuguese, on `failed`. */
export type UpdateEvent = {
  state: 'downloading' | 'waiting_user' | 'installed' | 'cancelled' | 'failed';
  downloaded: number;
  total: number;
  message: string | null;
};

/** In-app update from GitHub Releases (ADR 0007). JS finds the release; native downloads, checks and installs. */
type UpdateNative = {
  installedVersion(): { versionName: string; versionCode: number };
  /** Whether the user let Edji install apps ("Instalar apps desconhecidos"). */
  canInstallUpdates(): boolean;
  /**
   * Downloads the APK, checks it against [sha256] and [size] and against the
   * installed app (package, newer version, same key), and opens the system
   * installer. Resolves null once the installer has it, else a short Portuguese
   * reason. Progress and outcome arrive as `onUpdate` events.
   */
  installUpdate(url: string, sha256: string, size: number): Promise<string | null>;
};

/**
 * Routines and permissions bridge (ADR 0005). Routines live in
 * `edji-routines.db`, which only the native side opens; it validates every
 * routine again and registers the triggers. Errors reject with a short
 * Portuguese message.
 */
type RoutinesNative = {
  listRoutines(): Promise<Routine[]>;
  /** Validates again, runs the examples, stores (enabled) and registers the trigger. Rejects with a short Portuguese reason. */
  saveRoutine(draft: RoutineDraft): Promise<Routine>;
  /** Same checks as [saveRoutine]; keeps id and `enabled`. Null when the id is unknown. */
  updateRoutine(id: string, draft: RoutineDraft): Promise<Routine | null>;
  /**
   * Dry run on the native engine (the same RE2 regex as real firings): the
   * draft's examples, then [samples] (trigger outputs), then the stored input
   * of [failureIds]. Rejects with a short reason when the draft is invalid.
   */
  testRoutine(draft: RoutineDraft, samples: Record<string, string>[], failureIds: number[]): Promise<TestCaseResult[]>;
  /** Notifications of an app showing now, newest first, as trigger outputs. Read live, never stored. */
  activeNotifications(packageName: string): Promise<Record<string, string>[]>;
  /** Open failures, newest first; only one routine's when given. */
  listFailures(routineId: string | null): Promise<RoutineFailure[]>;
  /** Runs a failure's input again with the routine as it is now. Null when the failure is gone. */
  retryFailure(id: number): Promise<RetryResult | null>;
  discardFailure(id: number): Promise<boolean>;
  deleteRoutine(id: string): Promise<boolean>;
  setRoutineEnabled(id: string, enabled: boolean): Promise<boolean>;
  recentRuns(limit: number): Promise<RoutineRun[]>;
  listPlaces(): Promise<Place[]>;
  /** Saves the current location as a place. */
  savePlaceHere(name: string): Promise<Place>;
  /** Paired devices only. */
  listBluetoothDevices(): Promise<BluetoothDevice[]>;
  currentWifi(): Promise<{ ssid: string } | null>;
  listLaunchableApps(): Promise<{ packageName: string; label: string }[]>;
  /** Firings waiting for the JS runtime. Their text leaves the queue once completed or expired. */
  pendingRoutineRuns(): Promise<PendingRoutineRun[]>;
  /**
   * Reports a queued firing. `retry` keeps it queued (no network) until it
   * expires; `failed` also lands in the failure queue; [notifyText] is shown
   * as a notification when the routine asked for it, opening [link] (`edji://...`) on tap.
   */
  completeRoutineRun(id: number, outcome: RunOutcome | 'retry', detail: string, notifyText: string | null, link: string | null): Promise<boolean>;
  /** One native step of a graph routine, so RE2J runs the regex and conditions read the live state (ADR 0044). */
  runGraphStep(step: object, values: Record<string, unknown>, dry: boolean): Promise<{ outcome: 'pass'; outputs: Record<string, string | number>; unchecked: boolean } | { outcome: 'skip' | 'fail'; reason: string }>;
  /** A native action (open_app, open_url, notify, speak, sound_mode) of a graph routine. */
  runNativeAction(routineId: string, action: object, values: Record<string, unknown>, dedupeKey: string | null): Promise<{ outcome: 'done' | 'failed' | 'blocked'; detail: string }>;
  /** Keeps a graph run waiting (a `wait` or a question); it comes back in [pendingRoutineRuns] at [until] (epoch ms). */
  suspendRoutineRun(id: number, until: number, state: object): Promise<boolean>;
  /** Shows an `ask_user` question as a notification with a button per option. */
  askRoutineQuestion(id: number, routineName: string, question: string, options: string[]): Promise<boolean>;
  clearRoutineQuestion(id: number): Promise<boolean>;
  /** The answer to a waiting graph run (from the app). False when it isn't asking. */
  answerRoutineRun(id: number, answer: string): Promise<boolean>;
  /** Recognizer of the voice session (ADR 0027). `engine`: "" automatic, a recognition service, or `cloud`. */
  getSttConfig(): SttConfig;
  setSttConfig(engine: string, cloudModel: string): void;
  /** Recognition services of other apps installed on the device. */
  speechRecognizers(): Promise<{ name: string; label: string }[]>;
  /** The cloud transcription of a recorded command. False when the session already fell back: stop then. */
  setCommandTranscript(id: number, text: string): Promise<boolean>;
  /** The cloud transcription failed: the session transcribes the same audio on the device. */
  failCommandTranscript(id: number, reason: string): Promise<void>;
  /** Voice of the `speak` action (ADR 0024). `engine`: a device engine's package, "" for the system default, or `cloud`. */
  getSpeechConfig(): SpeechConfig;
  setSpeechConfig(engine: string, fallback: string, cloudModel: string, cloudVoice: string): void;
  /** Spoken replies of the voice session: `devices` are Bluetooth addresses, empty = any. */
  getReplySpeech(): ReplySpeech;
  setReplySpeech(enabled: boolean, speaker: boolean, devices: string[]): void;
  /** Cloud voice for a reply: why it stays quiet now (off, route, call), or null. */
  replySpeechQuiet(): string | null;
  /** The reply as it should be spoken: no markdown, links or code, cut short. */
  replySpeechText(reply: string): string;
  /** Plays (then deletes) the cloud audio of a reply: `played`, `failed` or why it stayed quiet. */
  playReplySpeech(path: string): Promise<string>;
  /** The cloud voice failed: the device voice reads the reply. */
  speakReplyFallback(reply: string): Promise<string>;
  /** Speech engines installed on the device. */
  speechEngines(): Promise<{ name: string; label: string }[]>;
  /** "Ouvir exemplo" with a device engine, ignoring headset rules. Resolves with a short detail. */
  previewSpeech(engine: string, text: string): Promise<string>;
  /** Plays (then deletes) an audio file fetched for "Ouvir exemplo". */
  previewSpeechFile(path: string): Promise<boolean>;
  /** Plays (then deletes) the cloud audio of a queued notice: `played`, `late`, `failed` or why it stayed quiet. */
  playSpeech(speechId: string, path: string, route: string): Promise<string>;
  /** The cloud voice failed: the device speaks the notice, unless it already did (`late`). */
  speakFallback(speechId: string, text: string, route: string): Promise<string>;
  /** Whether routines may send text to the agent with nobody present. Off by default. */
  isRoutinesAgentAllowed(): boolean;
  setRoutinesAgentAllowed(allowed: boolean): void;
  /** Pauses every routine (the Rotinas plugin is off) or resumes them. */
  setRoutinesPaused(paused: boolean): Promise<void>;
  permissionStatus(ids: PermissionId[]): Record<PermissionId, PermissionStatus>;
  /** Opens the Android screen where the user grants a special permission. */
  openPermissionSettings(id: PermissionId): void;
  /** Registers the routine triggers again (after a permission changed). */
  syncRoutines(): void;
};

/**
 * An `ask_agent` firing: the prompt with its references already filled in.
 * [proactive]: the Edji speaks on its own, a moment or a wake-up (ADR 0019);
 * [conversationId]: where a wake-up's answer goes.
 */
export type AgentRoutineRun = {
  id: number;
  routineId: string;
  kind: 'ask_agent';
  prompt: string;
  reply: 'silent' | 'notify' | 'conversation' | 'feed';
  firedAt: number;
  proactive: boolean;
  conversationId: number | null;
};

/** A `run_tool` firing: the tool name and its arguments with references resolved. */
export type RoutineToolRun = { id: number; routineId: string; kind: 'run_tool'; tool: string; args: Record<string, unknown>; firedAt: number };

/** A `speak` firing with a cloud voice chosen (ADR 0024): JS fetches the audio and hands it to `playSpeech`. */
export type RoutineSpeechRun = { id: number; routineId: string; kind: 'speak'; speechId: string; text: string; route: string; firedAt: number };

/** A graph routine's firing (ADR 0044): the JS interpreter runs [graph] from [state] (null on the first go). */
export type RoutineGraphRun = {
  id: number;
  routineId: string;
  kind: 'graph';
  name: string | null;
  graph: Graph | null;
  input: Record<string, string>;
  state: RunState | null;
  proactive: boolean;
  firedAt: number;
};

export type PendingRoutineRun = AgentRoutineRun | RoutineToolRun | RoutineSpeechRun | RoutineGraphRun;

export type SttConfig = { engine: string; cloudModel: string };

export type ReplySpeech = { enabled: boolean; speaker: boolean; devices: string[] };
export type SpeechConfig = { engine: string; fallback: string; cloudModel: string; cloudVoice: string };

/**
 * Native voice module (Android only). `null` where it isn't available
 * (iOS for now, web, tests): callers must degrade gracefully.
 */
export const EdjiAssistant = requireOptionalNativeModule<EdjiAssistantNative>('EdjiAssistant');

/** Logs to the native diagnostic log when available, else to the console. */
export function assistantLog(message: string): void {
  if (EdjiAssistant) EdjiAssistant.log(message);
  else console.log(`[Edji] ${message}`);
}
