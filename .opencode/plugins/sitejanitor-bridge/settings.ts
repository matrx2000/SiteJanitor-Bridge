/**
 * The port and the token, kept in one file outside every project, so the token cannot end up in Git:
 *   ~/.config/opencode/sitejanitor-bridge.json      { "port": 8765, "token": "..." }
 *
 * The token is made once, the first time the plugin loads. The user copies it from this file into the
 * add-in's "OpenCode mode" settings (or puts the add-in's token here). It is never logged, never part of
 * an address, and never given to the model.
 *
 * Env: SITEJANITOR_BRIDGE_PORT overrides the port; SITEJANITOR_BRIDGE_CONFIG names another file (for tests).
 */
import { randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { DEFAULT_PORT } from "./protocol.ts"

export interface Settings {
  port: number
  /** Empty when there is none that can be used: then nobody is let in. */
  token: string
  /** Where they are kept. */
  file: string
  /** What is wrong with them, in words for the user. */
  problem?: string
}

/** A token somebody could not guess, without spaces. */
const MIN_TOKEN = 16
const usableToken = (value: unknown): value is string => typeof value === "string" && value.length >= MIN_TOKEN && !/\s/.test(value)

/** Ports a program may listen on without special rights. */
const validPort = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1024 && value <= 65535

export const settingsFile = () => process.env.SITEJANITOR_BRIDGE_CONFIG || join(homedir(), ".config", "opencode", "sitejanitor-bridge.json")

/** 32 random bytes, written with letters, digits, - and _. */
const newToken = () => randomBytes(32).toString("base64url")

function write(file: string, port: number, token: string) {
  mkdirSync(dirname(file), { recursive: true })
  const body = {
    about: "SiteJanitor Bridge (OpenCode plugin). Put this port and token into the SiteJanitor add-in: Settings, OpenCode mode. Keep the token to yourself.",
    port,
    token,
  }
  writeFileSync(file, JSON.stringify(body, null, 2) + "\n", { mode: 0o600 })
}

/** The settings as they are now. Read afresh every time: the user may have changed the file. */
export function loadSettings(): Settings {
  const file = settingsFile()
  let stored: Record<string, unknown> | null = null
  let unreadable = false
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) stored = parsed as Record<string, unknown>
    else unreadable = true
  } catch (error) {
    // No file yet is the usual first start; anything else is a file that is there and cannot be read.
    unreadable = (error as { code?: string })?.code !== "ENOENT"
  }

  const fromEnv = Number(process.env.SITEJANITOR_BRIDGE_PORT)
  const filePort = validPort(stored?.port) ? stored.port : DEFAULT_PORT
  const port = validPort(fromEnv) ? fromEnv : filePort

  if (unreadable) return { port, token: "", file, problem: `The settings file ${file} is not valid JSON. Fix it, or delete it and a new one with a new token is made.` }

  const given = stored?.token
  if (usableToken(given)) return { port, token: given, file }
  if (typeof given === "string" && given.trim() !== "") {
    // Somebody wrote this token: it is not replaced behind their back.
    return { port, token: "", file, problem: `The token in ${file} is too short or has spaces in it: it needs at least ${MIN_TOKEN} characters. Nobody is let in until it is fixed.` }
  }

  const token = newToken()
  try {
    write(file, filePort, token)
  } catch (error) {
    return { port, token: "", file, problem: `The settings file ${file} could not be written (${(error as Error)?.message ?? "unknown error"}), so there is no token.` }
  }
  return { port, token, file }
}
