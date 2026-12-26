/**
 * The listener and its requests, against a stand-in for the add-in.
 *
 * Runs in the Bun that is built into OpenCode (no other install needed), from the project folder:
 *   PowerShell:  $env:BUN_BE_BUN = '1'; & "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-cli.exe" test ./test
 */
import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as bridge from "../.opencode/plugins/sitejanitor-bridge/bridge.ts"
import { BridgeError } from "../.opencode/plugins/sitejanitor-bridge/protocol.ts"
import { loadSettings } from "../.opencode/plugins/sitejanitor-bridge/settings.ts"

declare const Bun: any

// Its own settings file and a port nobody holds: the real ones are not touched.
const PORT: number = (() => {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") })
  const free = probe.port
  probe.stop(true)
  return free
})()
const dir = mkdtempSync(join(tmpdir(), "sitejanitor-bridge-test-"))
const FILE = join(dir, "settings.json")
process.env.SITEJANITOR_BRIDGE_CONFIG = FILE
process.env.SITEJANITOR_BRIDGE_PORT = String(PORT)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const FIREFOX = "moz-extension://2f6c1a3e-7a55-4c0e-9d52-0c8f3f1b9a10"
const CHROME = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"

/** A stand-in for the add-in's end of the line. `origin` null: none is sent. */
function client(origin: string | null = FIREFOX) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`, { headers: origin === null ? {} : { Origin: origin } } as never)
  const got: any[] = []
  const waiters: ((message: any) => void)[] = []
  ws.onmessage = (event) => {
    const message = JSON.parse(String(event.data))
    const waiter = waiters.shift()
    if (waiter) waiter(message)
    else got.push(message)
  }
  const opened = new Promise<boolean>((resolve) => {
    ws.onopen = () => resolve(true)
    ws.onerror = () => resolve(false)
  })
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.onclose = (event) => resolve({ code: event.code, reason: event.reason })
  })
  const next = (ms = 4000) =>
    got.length
      ? Promise.resolve(got.shift())
      : new Promise<any>((resolve, reject) => {
          const waiter = (message: any) => {
            clearTimeout(timer)
            resolve(message)
          }
          const timer = setTimeout(() => {
            // Given up on: the next message is not this wait's any more.
            waiters.splice(waiters.indexOf(waiter), 1)
            reject(new Error("no message came"))
          }, ms)
          waiters.push(waiter)
        })
  const say = (message: unknown) => ws.send(JSON.stringify(message))
  const hello = (token: string, more: Record<string, unknown> = {}) => say({ type: "hello", version: 1, token, browser: "firefox", ...more })
  return { ws, opened, closed, next, say, hello }
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
    return "no error"
  } catch (error) {
    return error instanceof BridgeError ? error.code : `not a BridgeError: ${error}`
  }
}

const first = Symbol("first setup")
let token = ""
let addon: ReturnType<typeof client>

test("the token is made once, kept in the file, and long enough", () => {
  expect(existsSync(FILE)).toBe(false)
  const a = loadSettings()
  const b = loadSettings()
  expect(a.token).toBe(b.token)
  expect(a.token.length).toBeGreaterThanOrEqual(40)
  expect(a.problem).toBeUndefined()
  expect(JSON.parse(readFileSync(FILE, "utf8")).token).toBe(a.token)
  // The port in the environment wins over the file's.
  expect(a.port).toBe(PORT)
  expect(JSON.parse(readFileSync(FILE, "utf8")).port).toBe(8765)
  // A new file shows the choice, so it can be found.
  expect(JSON.parse(readFileSync(FILE, "utf8")).builtInBrowser).toBe("hide")
  expect(JSON.parse(readFileSync(FILE, "utf8")).askFirst).toBe(true)
  token = a.token
})

test("listening, and disconnected while no add-in is there", () => {
  bridge.acquire(first)
  const status = bridge.status()
  expect(status.listening).toBe(true)
  expect(status.port).toBe(PORT)
  expect(status.state).toBe("disconnected")
  const text = bridge.describeStatus(status)
  expect(text.startsWith("disconnected:")).toBe(true)
  expect(text).toContain(`127.0.0.1:${PORT}`)
  expect(text).toContain(FILE)
})

test("a request while nothing is connected fails at once", async () => {
  expect(await codeOf(bridge.request("echo"))).toBe("NOT_CONNECTED")
})

test("a plain web request is not served", async () => {
  const response = await fetch(`http://127.0.0.1:${PORT}/`)
  expect(response.status).toBe(426)
})

test("a connection that is not a browser extension is refused", async () => {
  for (const origin of ["https://evil.example", "http://127.0.0.1:8765", null]) {
    const stranger = client(origin)
    expect(await stranger.opened).toBe(false)
    expect(bridge.status().turnedAway?.why).toBe("bad-origin")
  }
  expect(bridge.status().state).toBe("disconnected")
})

test("the right token is welcomed: connected", async () => {
  addon = client()
  expect(await addon.opened).toBe(true)
  addon.hello(token)
  expect(await addon.next()).toEqual({ type: "welcome" })
  const status = bridge.status()
  expect(status.state).toBe("connected")
  expect(status.addon?.browser).toBe("Firefox")
  const text = bridge.describeStatus(status)
  expect(text.startsWith("connected:")).toBe(true)
  expect(text).not.toContain(token)
})

test("a request is sent and its answer comes back", async () => {
  const asked = bridge.request("echo", { tabId: 7 })
  const request = await addon.next()
  expect(request).toMatchObject({ type: "request", action: "echo", args: { tabId: 7 }, timeoutMs: 30_000 })
  expect(typeof request.id).toBe("string")
  expect(bridge.status().waiting).toBe(1)
  addon.say({ type: "response", id: request.id, ok: true, result: { tabId: 7, title: "A page" } })
  expect(await asked).toEqual({ tabId: 7, title: "A page" })
  expect(bridge.status().waiting).toBe(0)
})

test("an error from the add-in comes back with its code", async () => {
  const asked = bridge.request("read", { tabId: 1 })
  const request = await addon.next()
  addon.say({ type: "response", id: request.id, ok: false, error: { code: "NEEDS_USER", message: "A check for robots is in the way." } })
  try {
    await asked
    throw new Error("should have failed")
  } catch (error) {
    expect(error).toBeInstanceOf(BridgeError)
    expect((error as BridgeError).code).toBe("NEEDS_USER")
    expect((error as BridgeError).message).toBe("A check for robots is in the way.")
  }
})

test("a keepalive from the add-in is taken without an answer", async () => {
  addon.say({ type: "ping" })
  await Bun.sleep(100)
  expect(bridge.status().state).toBe("connected")
  await expect(addon.next(300)).rejects.toThrow()
})

test("cancelling the tool call tells the add-in to stop", async () => {
  const controller = new AbortController()
  const asked = bridge.request("slow", {}, { signal: controller.signal })
  const request = await addon.next()
  controller.abort()
  expect(await codeOf(asked)).toBe("CANCELLED")
  expect(await addon.next()).toEqual({ type: "cancel", id: request.id })
  expect(bridge.status().waiting).toBe(0)
  // An answer that still comes is dropped.
  addon.say({ type: "response", id: request.id, ok: true, result: 1 })
})

test("a request that is not answered in time fails with TIMEOUT", async () => {
  const began = Date.now()
  const asked = bridge.request("slow", {}, { timeoutMs: 1000 })
  const request = await addon.next()
  expect(request.timeoutMs).toBe(1000)
  expect(await codeOf(asked)).toBe("TIMEOUT")
  expect(Date.now() - began).toBeLessThan(4000)
  expect(await addon.next()).toEqual({ type: "cancel", id: request.id })
})

test("a second browser is turned away while one is connected", async () => {
  const second = client(CHROME)
  await second.opened
  second.hello(token, { browser: "chrome" })
  expect(await second.next()).toMatchObject({ type: "rejected", code: "BUSY" })
  expect((await second.closed).code).toBe(4409)
  expect(bridge.status().state).toBe("connected")
  expect(bridge.status().addon?.browser).toBe("Firefox")
})

test("when the browser closes, waiting requests fail at once", async () => {
  const asked = bridge.request("slow")
  await addon.next()
  const began = Date.now()
  addon.ws.close()
  expect(await codeOf(asked)).toBe("DISCONNECTED")
  expect(Date.now() - began).toBeLessThan(1500)
  const status = bridge.status()
  expect(status.state).toBe("disconnected")
  expect(status.waiting).toBe(0)
  expect(bridge.describeStatus(status)).toContain("was connected until")
})

test("the browser is opened again: connected again", async () => {
  addon = client(CHROME)
  await addon.opened
  addon.hello(token, { browser: "chrome" })
  expect(await addon.next()).toEqual({ type: "welcome" })
  expect(bridge.status().state).toBe("connected")
  expect(bridge.status().addon?.browser).toBe("Chrome")
  addon.ws.close()
  await addon.closed
  await Bun.sleep(50)
  expect(bridge.status().state).toBe("disconnected")
})

test("a wrong token is turned away: wrong token", async () => {
  const wrong = client()
  await wrong.opened
  wrong.hello("not-the-token-at-all-0123456789")
  expect(await wrong.next()).toMatchObject({ type: "rejected", code: "BAD_TOKEN" })
  expect((await wrong.closed).code).toBe(4401)
  const status = bridge.status()
  expect(status.state).toBe("wrong-token")
  const text = bridge.describeStatus(status)
  expect(text.startsWith("wrong token:")).toBe(true)
  expect(text).toContain(FILE)
  expect(text).not.toContain(token)
  expect(await codeOf(bridge.request("echo"))).toBe("NOT_CONNECTED")
})

test("another version of the messages is turned away", async () => {
  const old = client()
  await old.opened
  old.hello(token, { version: 2 })
  expect(await old.next()).toMatchObject({ type: "rejected", code: "BAD_VERSION" })
  await old.closed
  expect(bridge.status().state).toBe("disconnected")
})

test("a token changed in the file counts from the next connection on", async () => {
  const other = "a-token-the-user-wrote-into-the-file-01"
  writeFileSync(FILE, JSON.stringify({ port: 8765, token: other }))
  const stale = client()
  await stale.opened
  stale.hello(token)
  expect(await stale.next()).toMatchObject({ type: "rejected", code: "BAD_TOKEN" })
  const fresh = client()
  await fresh.opened
  fresh.hello(other)
  expect(await fresh.next()).toEqual({ type: "welcome" })
  fresh.ws.close()
  await fresh.closed
  token = other
})

test("a token that is too short lets nobody in, and is not replaced", async () => {
  writeFileSync(FILE, JSON.stringify({ port: 8765, token: "short" }))
  const status = bridge.status()
  expect(status.settingsProblem).toContain("too short")
  const anyone = client()
  await anyone.opened
  anyone.hello("short")
  expect(await anyone.next()).toMatchObject({ type: "rejected", code: "NO_TOKEN" })
  await anyone.closed
  expect(JSON.parse(readFileSync(FILE, "utf8")).token).toBe("short")
  writeFileSync(FILE, JSON.stringify({ port: 8765, token }))
})

test("the built-in browser is hidden unless the file says keep", () => {
  expect(loadSettings().builtInBrowser).toBe("hide")
  writeFileSync(FILE, JSON.stringify({ port: 8765, token, builtInBrowser: "keep" }))
  expect(loadSettings().builtInBrowser).toBe("keep")
  writeFileSync(FILE, JSON.stringify({ port: 8765, token, builtInBrowser: "something else" }))
  expect(loadSettings().builtInBrowser).toBe("hide")
  writeFileSync(FILE, JSON.stringify({ port: 8765, token }))
})

test("the user is asked before a click unless the file says false", () => {
  expect(loadSettings().askFirst).toBe(true)
  writeFileSync(FILE, JSON.stringify({ port: 8765, token, askFirst: false }))
  expect(loadSettings().askFirst).toBe(false)
  // Nothing but false switches it off.
  writeFileSync(FILE, JSON.stringify({ port: 8765, token, askFirst: "no" }))
  expect(loadSettings().askFirst).toBe(true)
  writeFileSync(FILE, JSON.stringify({ port: 8765, token }))
})

test("two setups share one listener, and the last one to go releases the port", async () => {
  const second = Symbol("second setup")
  bridge.acquire(second)
  bridge.release(first)
  expect(bridge.status().listening).toBe(true)
  bridge.release(second)
  expect(bridge.status().listening).toBe(false)
  // The port is free again: something else can take it.
  const other = Bun.serve({ hostname: "127.0.0.1", port: PORT, fetch: () => new Response("other") })
  other.stop(true)
})

test("a port held by another program is reported, not thrown, and taken once it is free", async () => {
  const other = Bun.serve({ hostname: "127.0.0.1", port: PORT, fetch: () => new Response("other") })
  const setup = Symbol("setup")
  bridge.acquire(setup)
  const taken = bridge.status()
  expect(taken.state).toBe("not-listening")
  expect(taken.listenError).toContain(String(PORT))
  expect(bridge.describeStatus(taken).startsWith("not listening:")).toBe(true)
  other.stop(true)
  await Bun.sleep(100)
  expect(bridge.status().state).toBe("disconnected")
  bridge.release(setup)
})
