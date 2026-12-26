/**
 * A stand-in for the SiteJanitor add-in, for checking the plugin while the add-in's side is not ready.
 * It connects to the plugin as the add-in would, says hello, and answers the action "echo" with its
 * arguments (anything else with BAD_REQUEST). It tries again every second when the line is down.
 *
 * Runs in the Bun that is built into OpenCode:
 *   $env:BUN_BE_BUN = '1'; & "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-cli.exe" tools/standin-addon.ts [options]
 *
 *   --config <file>    the plugin's settings file to take port and token from
 *                      (default: ~/.config/opencode/sitejanitor-bridge.json)
 *   --port <n>         another port than the file's
 *   --wrong-token      say hello with a token that is not the plugin's
 *   --origin <text>    another origin than a Firefox extension's
 *   --browser <name>   firefox (default) or chrome
 *
 * The token is never printed.
 */
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const value = (name: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}

const file = value("config") ?? join(homedir(), ".config", "opencode", "sitejanitor-bridge.json")
const browser = value("browser") ?? "firefox"
const origin = value("origin") ?? (browser === "chrome" ? "chrome-extension://abcdefghijklmnopabcdefghijklmnop" : "moz-extension://2f6c1a3e-7a55-4c0e-9d52-0c8f3f1b9a10")

const say = (text: string) => console.log(`[stand-in ${new Date().toTimeString().slice(0, 8)}] ${text}`)

/** Read at every try: the plugin makes the file on its first start. */
function settings(): { port: number; token: string } | null {
  try {
    const stored = JSON.parse(readFileSync(file, "utf8"))
    return { port: Number(value("port") ?? stored.port), token: String(stored.token ?? "") }
  } catch {
    return null
  }
}

let last = ""
const once = (text: string) => {
  if (text !== last) say(text)
  last = text
}

function connect() {
  const now = settings()
  if (!now) {
    once(`no settings file yet (${file})`)
    return void setTimeout(connect, 1000)
  }
  const ws = new WebSocket(`ws://127.0.0.1:${now.port}/`, { headers: { Origin: origin } } as never)
  let welcomed = false
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: "hello", version: 1, token: flag("wrong-token") ? "wrong-token-0123456789-wrong-token" : now.token, browser }))
  }
  ws.onmessage = (event) => {
    const message = JSON.parse(String(event.data))
    if (message.type === "welcome") {
      welcomed = true
      once(`connected on port ${now.port}`)
    } else if (message.type === "rejected") {
      once(`rejected: ${message.code}`)
    } else if (message.type === "request") {
      say(`request ${message.id}: ${message.action}`)
      const answer =
        message.action === "echo"
          ? { type: "response", id: message.id, ok: true, result: message.args }
          : { type: "response", id: message.id, ok: false, error: { code: "BAD_REQUEST", message: `The stand-in knows no action "${message.action}".` } }
      ws.send(JSON.stringify(answer))
    } else if (message.type === "cancel") {
      say(`cancel ${message.id}`)
    }
  }
  ws.onclose = (event) => {
    if (welcomed) once(`the line dropped (${event.code})`)
    else if (last.startsWith("rejected")) once(`${last} (closed with ${event.code})`)
    else once(`nothing answers on port ${now.port}`)
    setTimeout(connect, 1000)
  }
  ws.onerror = () => {}
}

say(`stand-in for the add-in (${browser}), origin ${origin}${flag("wrong-token") ? ", with a wrong token" : ""}`)
connect()
