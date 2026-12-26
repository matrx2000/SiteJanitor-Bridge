/**
 * The line to the browser: a WebSocket listener on 127.0.0.1 that the SiteJanitor add-in connects to,
 * and the requests that go over it.
 *
 * One listener per OpenCode process, however often the plugin is set up (several projects, a reload):
 * everything lives in one object on globalThis, and each setup only holds on to it. The listener is
 * closed when the last one lets go. The code that answers a connection is looked up at every event, so
 * after a reload the newest code serves the connection that is already open.
 *
 * A port held by another program is not an error that is thrown: it is reported by status().
 */
import { createHash, timingSafeEqual } from "node:crypto"
import {
  BridgeError,
  cancel,
  CLOSE,
  HELLO_TIMEOUT_MS,
  HOST,
  isExtensionOrigin,
  parseIncoming,
  PROTOCOL_VERSION,
  rejected,
  request as requestMessage,
  TIMEOUT_GRACE_MS,
  timeoutOf,
  welcome,
} from "./protocol.ts"
import { loadSettings } from "./settings.ts"

// Plugins run in Bun, inside OpenCode. No types for it here: the plugin has no dependencies.
declare const Bun: any

type Socket = any

/** Why a connection was turned away. */
export type TurnedAway = "wrong-token" | "no-token" | "bad-origin" | "bad-version" | "busy" | "no-hello"

interface Pending {
  action: string
  settle(result: unknown): void
  fail(error: BridgeError): void
}

interface Handlers {
  fetch(req: Request, server: any): Response | undefined
  open(ws: Socket): void
  message(ws: Socket, raw: unknown): void
  close(ws: Socket): void
}

interface State {
  server: any | null
  port: number | null
  listenError: string | null
  /** The plugin setups that use the listener. */
  holders: Set<symbol>
  /** The newest code that answers connections. */
  handlers: Handlers | null
  addon: { ws: Socket; browser: string; since: number; heard: number } | null
  /** Requests that wait for their answer, by id. */
  pending: Map<string, Pending>
  nextId: number
  turnedAway: { at: number; why: TurnedAway; detail?: string } | null
  dropped: { at: number; browser: string } | null
}

const KEY = Symbol.for("sitejanitor-bridge.state.1")
const scope = globalThis as unknown as Record<symbol, State | undefined>
const g: State = (scope[KEY] ??= {
  server: null,
  port: null,
  listenError: null,
  holders: new Set(),
  handlers: null,
  addon: null,
  pending: new Map(),
  nextId: 1,
  turnedAway: null,
  dropped: null,
})

const log = (text: string) => console.error(`[sitejanitor-bridge] ${text}`)
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** Compared without telling, by the time it takes, how much of the token was right. */
function sameText(a: string, b: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest()
  return timingSafeEqual(digest(a), digest(b))
}

const browserName = (given: string) => (given === "firefox" ? "Firefox" : given === "chrome" ? "Chrome" : "a browser")

function noteTurnedAway(why: TurnedAway, detail?: string) {
  const before = g.turnedAway
  g.turnedAway = { at: Date.now(), why, ...(detail ? { detail } : {}) }
  // An add-in with a wrong token tries again every 30 seconds: say it once, not every time.
  if (!before || before.why !== why || before.detail !== detail || Date.now() - before.at > 5 * 60_000) {
    log(`turned a connection away: ${why}${detail ? ` (${detail})` : ""}`)
  }
}

function failAll(error: BridgeError) {
  for (const waiting of [...g.pending.values()]) waiting.fail(error)
}

function refuse(ws: Socket, why: TurnedAway, code: string, message: string, closeCode: number, detail?: string) {
  clearTimeout(ws.data.timer)
  noteTurnedAway(why, detail)
  try {
    ws.send(rejected(code, message))
  } catch {
    // Gone already.
  }
  try {
    ws.close(closeCode, why)
  } catch {
    // Gone already.
  }
}

const handlers: Handlers = {
  fetch(req, server) {
    if ((req.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
      return new Response("SiteJanitor Bridge: WebSocket only.\n", { status: 426, headers: { upgrade: "websocket" } })
    }
    // A web page can open a WebSocket to this computer too. Its origin gives it away.
    const origin = req.headers.get("origin") ?? ""
    if (!isExtensionOrigin(origin)) {
      noteTurnedAway("bad-origin", origin ? clip(origin, 80) : "no origin given")
      return new Response("Forbidden.\n", { status: 403 })
    }
    if (server.upgrade(req, { data: { welcomed: false, timer: undefined } })) return undefined
    return new Response("Bad request.\n", { status: 400 })
  },

  open(ws) {
    ws.data.timer = setTimeout(() => {
      if (ws.data.welcomed) return
      noteTurnedAway("no-hello")
      try {
        ws.close(CLOSE.noHello, "no hello")
      } catch {
        // Gone already.
      }
    }, HELLO_TIMEOUT_MS)
  },

  message(ws, raw) {
    const message = parseIncoming(raw)
    if (!message) return

    if (!ws.data.welcomed) {
      if (message.type !== "hello") return
      if (message.version !== PROTOCOL_VERSION) {
        return refuse(
          ws,
          "bad-version",
          "BAD_VERSION",
          `OpenCode's plugin speaks version ${PROTOCOL_VERSION} of the messages, the add-in version ${message.version}. Update the older of the two.`,
          CLOSE.badHello,
          `add-in version ${message.version}`,
        )
      }
      const settings = loadSettings()
      if (!settings.token) {
        return refuse(ws, "no-token", "NO_TOKEN", settings.problem ?? "OpenCode's plugin has no token yet.", CLOSE.badHello)
      }
      if (!sameText(message.token, settings.token)) {
        return refuse(ws, "wrong-token", "BAD_TOKEN", "The token is not the one OpenCode's plugin holds. Both sides must hold the same one.", CLOSE.wrongToken)
      }
      if (g.addon && g.addon.ws !== ws) {
        return refuse(ws, "busy", "BUSY", `Another browser (${g.addon.browser}) is connected to OpenCode already. Only one at a time.`, CLOSE.busy, browserName(message.browser))
      }
      clearTimeout(ws.data.timer)
      ws.data.welcomed = true
      const browser = browserName(message.browser)
      g.addon = { ws, browser, since: Date.now(), heard: Date.now() }
      g.turnedAway = null
      ws.send(welcome())
      log(`the add-in in ${browser} is connected`)
      return
    }

    if (g.addon?.ws !== ws) return
    g.addon.heard = Date.now()
    if (message.type !== "response") return
    const waiting = g.pending.get(message.id)
    if (!waiting) return // Answered too late: the request was given up on.
    if (message.ok) waiting.settle(message.result)
    else waiting.fail(new BridgeError(message.error.code, message.error.message))
  },

  close(ws) {
    clearTimeout(ws.data?.timer)
    if (g.addon?.ws !== ws) return
    g.dropped = { at: Date.now(), browser: g.addon.browser }
    log(`the add-in in ${g.addon.browser} is gone`)
    g.addon = null
    // Nobody is left to answer: every waiting request fails now, not when its time is up.
    failAll(new BridgeError("DISCONNECTED", "The connection to the browser add-in dropped before it answered."))
  },
}

function stopListening() {
  const server = g.server
  g.server = null
  g.port = null
  if (g.addon) g.dropped = { at: Date.now(), browser: g.addon.browser }
  g.addon = null
  failAll(new BridgeError("DISCONNECTED", "The plugin stopped listening for the browser add-in."))
  try {
    server?.stop(true)
  } catch {
    // Stopped already.
  }
}

/** Listen on the port the settings name. Does nothing when it does already; never throws. */
function listen() {
  const { port } = loadSettings()
  if (g.server && g.port === port) return
  if (g.server) stopListening()
  try {
    g.server = Bun.serve({
      hostname: HOST,
      port,
      fetch: (req: Request, server: any) => (g.handlers ? g.handlers.fetch(req, server) : new Response("", { status: 503 })),
      websocket: {
        open: (ws: Socket) => g.handlers?.open(ws),
        message: (ws: Socket, raw: unknown) => g.handlers?.message(ws, raw),
        close: (ws: Socket) => g.handlers?.close(ws),
        // A line nothing has come over for this long (seconds) is taken to be dead. Bun pings it before that.
        idleTimeout: 120,
        // Room for a screenshot.
        maxPayloadLength: 32 * 1024 * 1024,
      },
    })
    g.port = port
    g.listenError = null
    log(`listening on ${HOST}:${port}`)
  } catch (error) {
    g.server = null
    g.port = null
    const inUse = (error as { code?: string })?.code === "EADDRINUSE" || /in use/i.test(String((error as Error)?.message))
    g.listenError = inUse
      ? `Port ${port} on ${HOST} is in use by another program: another OpenCode process with this plugin, or something else. Only one OpenCode at a time can hold the browser. Close the other one, or set another port in the settings file and in the add-in.`
      : `Could not listen on ${HOST}:${port}: ${(error as Error)?.message ?? "unknown error"}.`
    log(g.listenError)
  }
}

/** A plugin setup starts to use the listener. Starts it when it is the first. */
export function acquire(holder: symbol) {
  g.handlers = handlers
  g.holders.add(holder)
  listen()
}

/** A plugin setup is done with the listener. Closes it, and releases the port, when it was the last. */
export function release(holder: symbol) {
  g.holders.delete(holder)
  if (g.holders.size) return
  stopListening()
  g.handlers = null
  log("stopped listening")
}

export const NOT_CONNECTED =
  "The browser is not connected to OpenCode. Call web_status for what is missing, and tell the user: you cannot use the browser until it is connected."

/**
 * Ask the add-in to do something and wait for its answer. Rejects with a BridgeError:
 * NOT_CONNECTED, DISCONNECTED, TIMEOUT, CANCELLED, or what the add-in answered.
 * `signal`: OpenCode's signal for the tool call; when it aborts, the add-in is told to stop.
 */
export function request(action: string, args: Record<string, unknown> = {}, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<unknown> {
  const addon = g.addon
  if (!addon) return Promise.reject(new BridgeError("NOT_CONNECTED", NOT_CONNECTED))
  const { signal } = options
  if (signal?.aborted) return Promise.reject(new BridgeError("CANCELLED", "Cancelled before it was sent."))

  const id = String(g.nextId++)
  const timeoutMs = timeoutOf(options.timeoutMs)
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      g.pending.delete(id)
    }
    const tellAddon = () => {
      try {
        if (g.addon?.ws === addon.ws) addon.ws.send(cancel(id))
      } catch {
        // Gone already.
      }
    }
    const onAbort = () => {
      done()
      tellAddon()
      reject(new BridgeError("CANCELLED", "Cancelled."))
    }
    const timer = setTimeout(() => {
      done()
      tellAddon()
      reject(new BridgeError("TIMEOUT", `The browser add-in did not answer "${action}" within ${Math.round(timeoutMs / 1000)} seconds.`))
    }, timeoutMs + TIMEOUT_GRACE_MS)

    g.pending.set(id, {
      action,
      settle: (result) => {
        done()
        resolve(result)
      },
      fail: (error) => {
        done()
        reject(error)
      },
    })
    signal?.addEventListener("abort", onAbort, { once: true })

    let sent = 0
    try {
      sent = addon.ws.send(requestMessage(id, action, args, timeoutMs))
    } catch {
      sent = 0
    }
    // 0: the line dropped the message. (A negative number means it is queued, which is fine.)
    if (sent === 0) {
      done()
      reject(new BridgeError("DISCONNECTED", "The request could not be sent: the connection to the browser add-in is gone."))
    }
  })
}

// ── What the line is doing ─────────────────────────────────────────────────

export interface BridgeStatus {
  state: "connected" | "disconnected" | "wrong-token" | "not-listening"
  listening: boolean
  /** The port that is listened on, or that would be. */
  port: number
  listenError: string | null
  settingsFile: string
  settingsProblem: string | null
  addon: { browser: string; since: number; heard: number } | null
  turnedAway: State["turnedAway"]
  dropped: State["dropped"]
  /** Requests that wait for their answer. */
  waiting: number
  now: number
}

/** An add-in with a wrong token tries again every 30 seconds at most: older than this, it has given up or been fixed. */
const WRONG_TOKEN_FRESH_MS = 90_000

export function status(): BridgeStatus {
  // Try again when the port was taken before, and follow a port that was changed in the file.
  if (g.holders.size) listen()
  const settings = loadSettings()
  const now = Date.now()
  const listening = g.server !== null
  const state: BridgeStatus["state"] = !listening
    ? "not-listening"
    : g.addon
      ? "connected"
      : g.turnedAway?.why === "wrong-token" && now - g.turnedAway.at < WRONG_TOKEN_FRESH_MS
        ? "wrong-token"
        : "disconnected"
  return {
    state,
    listening,
    port: g.port ?? settings.port,
    listenError: g.listenError,
    settingsFile: settings.file,
    settingsProblem: settings.problem ?? null,
    addon: g.addon ? { browser: g.addon.browser, since: g.addon.since, heard: g.addon.heard } : null,
    turnedAway: g.turnedAway,
    dropped: g.dropped,
    waiting: g.pending.size,
    now,
  }
}

const clock = (at: number) => new Date(at).toTimeString().slice(0, 8)
const ago = (ms: number) => (ms < 1500 ? "just now" : ms < 90_000 ? `${Math.round(ms / 1000)} seconds ago` : `${Math.round(ms / 60_000)} minutes ago`)

/** The status in words, for the model and the user. The token is never in it. */
export function describeStatus(s: BridgeStatus): string {
  const where = `${HOST}:${s.port}`
  const howTo = `The user has to open Firefox or Chrome with the SiteJanitor add-in and, in its Settings, switch on "OpenCode mode" with port ${s.port} and the token from the file ${s.settingsFile}.`
  const lines: string[] = []

  switch (s.state) {
    case "connected":
      lines.push(`connected: the SiteJanitor add-in in ${s.addon!.browser} is connected to OpenCode (since ${clock(s.addon!.since)}, last heard from ${ago(s.now - s.addon!.heard)}).`)
      if (s.waiting) lines.push(`${s.waiting} ${s.waiting === 1 ? "request is" : "requests are"} waiting for the browser's answer.`)
      break
    case "wrong-token":
      lines.push(
        `wrong token: a browser add-in tried to connect ${ago(s.now - s.turnedAway!.at)} with a token that is not OpenCode's, and was turned away. No browser is connected.`,
        `The user has to copy the token from the file ${s.settingsFile} into the add-in (SiteJanitor: Settings, OpenCode mode). The add-in then connects by itself within half a minute.`,
      )
      break
    case "disconnected":
      lines.push(`disconnected: no browser add-in is connected. OpenCode is listening on ${where}.`, howTo)
      break
    case "not-listening":
      lines.push(`not listening: ${s.listenError ?? `OpenCode is not listening on ${where}.`} No browser can connect until this is solved.`)
      break
  }

  if (s.state === "disconnected" || s.state === "not-listening") {
    if (s.dropped) lines.push(`The add-in in ${s.dropped.browser} was connected until ${clock(s.dropped.at)}.`)
    const turned = s.turnedAway
    if (turned) {
      const when = ago(s.now - turned.at)
      const why: Record<TurnedAway, string> = {
        "wrong-token": `A browser add-in was turned away ${when} for a wrong token, and has not tried since.`,
        "no-token": `A browser add-in was turned away ${when} because OpenCode has no usable token.`,
        "bad-origin": `A connection that did not come from a browser add-in was refused ${when} (${turned.detail ?? "unknown origin"}).`,
        "bad-version": `A browser add-in was turned away ${when}: it speaks another version of the messages (${turned.detail ?? "unknown"}). The add-in or this plugin needs an update.`,
        busy: `A second browser (${turned.detail ?? "unknown"}) was turned away ${when}: only one at a time.`,
        "no-hello": `Something connected ${when} and did not say what it is; it was let go.`,
      }
      lines.push(why[turned.why])
    }
  }
  if (s.state === "connected" && s.turnedAway?.why === "busy" && s.now - s.turnedAway.at < WRONG_TOKEN_FRESH_MS) {
    lines.push(`A second browser (${s.turnedAway.detail ?? "unknown"}) tried to connect ${ago(s.now - s.turnedAway.at)} and was turned away: only one at a time.`)
  }
  if (s.settingsProblem) lines.push(s.settingsProblem)
  return lines.join("\n")
}
