/**
 * The messages between this plugin and the SiteJanitor add-in, and nothing else.
 *
 * The plugin listens; the add-in connects and says hello with the token. From then on the plugin
 * sends requests and the add-in answers them.
 *
 *   add-in -> plugin   { "type": "hello", "version": 1, "token": "...", "browser": "firefox" }
 *   plugin -> add-in   { "type": "welcome" }
 *                      { "type": "rejected", "code": "BAD_TOKEN", "message": "..." }   then the line is closed
 *   plugin -> add-in   { "type": "request", "id": "42", "action": "read", "args": { "tabId": 7 }, "timeoutMs": 30000 }
 *   add-in -> plugin   { "type": "response", "id": "42", "ok": true, "result": {} }
 *                      { "type": "response", "id": "42", "ok": false, "error": { "code": "TIMEOUT", "message": "..." } }
 *   plugin -> add-in   { "type": "cancel", "id": "42" }
 *   add-in -> plugin   { "type": "ping" }      a keepalive, not answered
 *
 * These are the same messages as on the add-in's side (SiteJanitor: addon/src/lib/opencode.ts, and
 * docs/opencode-bridge.md, which also lists every action). Compared with it on 2026-12-26: no difference.
 * When the add-in's messages change, this is the file to bring in line with them.
 */

export const PROTOCOL_VERSION = 1

/** Only this computer, never the network. Not configurable on purpose. */
export const HOST = "127.0.0.1"
export const DEFAULT_PORT = 8765

/** How long a request may take unless it says otherwise, and the least and most it may ask for. */
export const DEFAULT_TIMEOUT_MS = 30_000
export const MIN_TIMEOUT_MS = 1_000
export const MAX_TIMEOUT_MS = 120_000
/** How much longer than the request's own time the plugin waits, so the add-in's own TIMEOUT answer can arrive first. */
export const TIMEOUT_GRACE_MS = 1_000
/** How long a new connection has to say hello. */
export const HELLO_TIMEOUT_MS = 10_000

/** Codes the line is closed with. */
export const CLOSE = { badHello: 4400, wrongToken: 4401, noHello: 4408, busy: 4409 } as const

/**
 * Something that went wrong with a request. `code` is one of the add-in's codes (TIMEOUT, NEEDS_USER,
 * STALE_ELEMENT, ...) or one of the plugin's own: NOT_CONNECTED, DISCONNECTED, TIMEOUT, CANCELLED.
 */
export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "BridgeError"
  }
}

export type Incoming =
  | { type: "hello"; version: number; token: string; browser: string }
  | { type: "response"; id: string; ok: true; result: unknown }
  | { type: "response"; id: string; ok: false; error: { code: string; message: string } }
  | { type: "ping" }
  | { type: "pong" }

const isId = (value: unknown): value is string | number =>
  (typeof value === "string" && value !== "") || (typeof value === "number" && Number.isFinite(value))

/** A message as it came over the line. Null for anything that is none of the above. */
export function parseIncoming(raw: unknown): Incoming | null {
  if (typeof raw !== "string") return null
  let given: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    given = parsed as Record<string, unknown>
  } catch {
    return null
  }
  switch (given.type) {
    case "hello":
      return {
        type: "hello",
        version: typeof given.version === "number" ? given.version : Number.NaN,
        token: typeof given.token === "string" ? given.token : "",
        browser: typeof given.browser === "string" ? given.browser : "",
      }
    case "response": {
      if (!isId(given.id)) return null
      const id = String(given.id)
      if (given.ok === true) return { type: "response", id, ok: true, result: given.result ?? null }
      const error = (given.error && typeof given.error === "object" ? given.error : {}) as Record<string, unknown>
      return {
        type: "response",
        id,
        ok: false,
        error: {
          code: typeof error.code === "string" && error.code ? error.code : "FAILED",
          message: typeof error.message === "string" && error.message ? error.message : "The add-in could not do it.",
        },
      }
    }
    case "ping":
    case "pong":
      return { type: given.type }
    default:
      return null
  }
}

export const welcome = () => JSON.stringify({ type: "welcome" })
export const rejected = (code: string, message: string) => JSON.stringify({ type: "rejected", code, message })
export const request = (id: string, action: string, args: Record<string, unknown>, timeoutMs: number) =>
  JSON.stringify({ type: "request", id, action, args, timeoutMs })
export const cancel = (id: string) => JSON.stringify({ type: "cancel", id })

/** A browser extension's own pages and background script, and nothing else: no web page, no other program. */
export const isExtensionOrigin = (origin: string) => /^(moz-extension|chrome-extension):\/\/[a-z0-9-]+$/i.test(origin)

/** The time a request gets: what it asks for, within the limits. */
export const timeoutOf = (asked: unknown) =>
  Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, typeof asked === "number" && Number.isFinite(asked) ? Math.round(asked) : DEFAULT_TIMEOUT_MS))
