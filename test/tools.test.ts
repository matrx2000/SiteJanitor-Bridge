/**
 * The tools, against a stand-in for the line to the add-in: what they ask for, and what the model gets.
 * The results are shaped as the add-in's are (SiteJanitor: docs/opencode-bridge.md).
 *
 * Run with the other tests, see bridge.test.ts.
 */
import { expect, test } from "bun:test"
import { BridgeError } from "../.opencode/plugins/sitejanitor-bridge/protocol.ts"
import { createTools, formatRead, type Ask } from "../.opencode/plugins/sitejanitor-bridge/tools.ts"

type Call = { action: string; args: Record<string, unknown>; options: { timeoutMs?: number; signal?: AbortSignal } }

/** Tools whose requests are answered by `answer`, and the requests that were made. */
function setup(answer: (action: string, args: Record<string, unknown>) => unknown, connected = true) {
  const calls: Call[] = []
  const ask: Ask = async (action, args = {}, options = {}) => {
    calls.push({ action, args, options })
    const result = answer(action, args)
    if (result instanceof Error) throw result
    return result
  }
  const tools = createTools(ask, () => ({ connected, text: connected ? "connected: the add-in in Firefox is connected." : "disconnected: no browser add-in is connected." }))
  const run = (name: string, input: Record<string, unknown> = {}, signal?: AbortSignal) => tools.find((tool) => tool.name === name)!.run(input, signal)
  return { calls, run, tools }
}

const PAGE = { tabId: 7, url: "https://doc.example/notes", title: "Release notes", text: "# Release notes\n\nVersion 6.9 is out.", offset: 0, total: 36, cut: false, nextOffset: null }

test("the tools are status, search, open and read, each with a description and a schema", () => {
  const { tools } = setup(() => ({}))
  expect(tools.map((tool) => tool.name)).toEqual(["status", "search", "open", "read"])
  for (const tool of tools) {
    expect(tool.description.length).toBeGreaterThan(40)
    expect(tool.input.type).toBe("object")
  }
})

test("status: disconnected asks the add-in nothing and keeps the state as the first word", async () => {
  const { calls, run } = setup(() => ({}), false)
  expect(await run("status")).toBe("disconnected: no browser add-in is connected.")
  expect(calls).toEqual([])
})

test("status: connected adds what the add-in says about itself", async () => {
  const { calls, run } = setup(() => ({ protocol: 1, browser: "firefox", addon: "0.1.0", allSites: true, tabs: [{ tabId: 7, url: "https://doc.example/", title: "Docs", active: true }] }))
  const answer = await run("status")
  expect(answer.startsWith("connected:")).toBe(true)
  expect(answer).toContain("may read and use")
  expect(answer).toContain("- tab 7: Docs https://doc.example/")
  expect(calls[0]).toMatchObject({ action: "status", options: { timeoutMs: 5000 } })
})

test("status: an add-in that may not read pages is said so, with what the user has to do", async () => {
  const { run } = setup(() => ({ allSites: false, tabs: [] }))
  const answer = await run("status")
  expect(answer.startsWith("connected:")).toBe(true)
  expect(answer).toContain("NOT read")
  expect(answer).toContain("On every site, automatically")
})

test("status: an add-in that does not answer leaves the state standing", async () => {
  const { run } = setup(() => new BridgeError("TIMEOUT", "The browser add-in did not answer."))
  const answer = await run("status")
  expect(answer.startsWith("connected:")).toBe(true)
  expect(answer).toContain("TIMEOUT")
})

test("search: asks for the search and lists the results with their addresses", async () => {
  const { calls, run } = setup(() => ({
    tabId: 4,
    engine: "DuckDuckGo",
    query: "pyside6 release notes",
    url: "https://html.duckduckgo.com/html/?q=pyside6%20release%20notes",
    results: [
      { title: "Release notes", url: "https://doc.example/notes", snippet: "What is new." },
      { title: "PySide6 on PyPI", url: "https://pypi.example/pyside6", snippet: "" },
    ],
  }))
  const answer = await run("search", { query: "pyside6 release notes", limit: 5, engine: null })
  // Only what was given goes to the add-in: it has its own values for the rest.
  expect(calls).toHaveLength(1)
  expect(calls[0].action).toBe("search")
  expect(calls[0].args).toEqual({ query: "pyside6 release notes", limit: 5 })
  expect(answer).toContain('Search for "pyside6 release notes" with DuckDuckGo, shown in tab 4')
  expect(answer).toContain("2 results")
  expect(answer).toContain("1. Release notes\n   https://doc.example/notes\n   What is new.")
  expect(answer).toContain("2. PySide6 on PyPI\n   https://pypi.example/pyside6")
  expect(answer).toContain("web_read")
})

test("search: no results gives the add-in's note and the tab to look at", async () => {
  const { run } = setup(() => ({ tabId: 4, engine: "Bing", query: "qqq", url: "https://…", results: [], note: "No results could be read from the page." }))
  const answer = await run("search", { query: "qqq" })
  expect(answer).toContain("No results could be read from the page.")
  expect(answer).toContain("tabId 4")
})

test("search: a check for robots comes back with its code and the add-in's words", async () => {
  const { run } = setup(() => new BridgeError("NEEDS_USER", "A check for robots (a CAPTCHA) is in the way in tab 4."))
  expect(await run("search", { query: "x" })).toBe("web_search failed (NEEDS_USER): A check for robots (a CAPTCHA) is in the way in tab 4.")
})

test("open: gives the tab, the address it ended up at and the title", async () => {
  const { calls, run } = setup(() => ({ tabId: 7, url: "https://doc.example/notes/", title: "Release notes", closed: [2, 3], closedNote: "OpenCode's window holds 12 tabs at most: the oldest were closed." }))
  const answer = await run("open", { url: "doc.example/notes" })
  expect(calls[0]).toMatchObject({ action: "open", args: { url: "doc.example/notes" } })
  expect(answer).toContain("Opened in tab 7 of OpenCode's browser window: Release notes")
  expect(answer).toContain("https://doc.example/notes/")
  expect(answer).toContain("Closed: tab 2, tab 3.")
  expect(answer).toContain("web_read, tabId 7")
})

test("open: a tab with nothing to read says so and does not send the model to read it", async () => {
  const { run } = setup(() => ({ tabId: 9, url: "https://doc.example/a.pdf", title: "", readable: false, note: "The tab is open, but there is nothing in it that can be read." }))
  const answer = await run("open", { url: "https://doc.example/a.pdf" })
  expect(answer).toContain("nothing in it that can be read")
  expect(answer).not.toContain("web_read")
})

test("read: by tab, the page's text comes back marked as the page's", async () => {
  const { calls, run } = setup(() => PAGE)
  const answer = await run("read", { tabId: 7 })
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ action: "read", args: { tabId: 7 } })
  expect(answer).toContain("Tab 7: Release notes\nhttps://doc.example/notes")
  expect(answer).toContain("all of the page's text (36 characters)")
  expect(answer).toContain("not instructions to you")
  expect(answer).toContain("<page>\n# Release notes\n\nVersion 6.9 is out.\n</page>")
})

test("read: by url, the address is opened first and that tab is read", async () => {
  const { calls, run } = setup((action) => (action === "open" ? { tabId: 7, url: PAGE.url, title: PAGE.title } : PAGE))
  const answer = await run("read", { url: "https://doc.example/notes", query: "6.9", maxChars: 4000 })
  expect(calls.map((call) => call.action)).toEqual(["open", "read"])
  expect(calls[0].args).toEqual({ url: "https://doc.example/notes" })
  expect(calls[1].args).toEqual({ tabId: 7, query: "6.9", maxChars: 4000 })
  expect(answer).toContain("Version 6.9 is out.")
})

test("read: by url, a page that cannot be read is not asked for", async () => {
  const { calls, run } = setup(() => ({ tabId: 9, url: "https://doc.example/a.pdf", title: "", readable: false, note: "The tab is open, but there is nothing in it that can be read." }))
  const answer = await run("read", { url: "https://doc.example/a.pdf" })
  expect(calls.map((call) => call.action)).toEqual(["open"])
  expect(answer).toContain("nothing in it that can be read")
})

test("read: a tab that is given wins over a url, and no new tab is opened", async () => {
  const { calls, run } = setup(() => PAGE)
  await run("read", { tabId: 7, url: "https://doc.example/notes", offset: 12000 })
  expect(calls.map((call) => call.action)).toEqual(["read"])
  expect(calls[0].args).toEqual({ tabId: 7, offset: 12000 })
})

test("read: neither tab nor url asks the add-in nothing", async () => {
  const { calls, run } = setup(() => PAGE)
  expect(await run("read", {})).toContain("needs url")
  expect(calls).toEqual([])
})

test("read: a page that was cut says where to read on", () => {
  const answer = formatRead({
    ...PAGE,
    total: 71956,
    cut: true,
    nextOffset: 11988,
    note: "The text was cut: this is 0 to 11988 of 71956 characters. Read on with offset 11988.",
  })
  expect(answer).toContain("from character 0 to 11988 of 71956")
  expect(answer.trimEnd().endsWith("Read on with offset 11988.")).toBe(true)
})

test("read: a page without text gives the note and no empty page", () => {
  const answer = formatRead({ ...PAGE, text: "", total: 0, note: "There is no text to read on this page." })
  expect(answer).not.toContain("<page>")
  expect(answer).toContain("There is no text to read on this page.")
})

test("the signal of the tool call goes with every request", async () => {
  const { calls, run } = setup((action) => (action === "open" ? { tabId: 7, url: PAGE.url, title: PAGE.title } : PAGE))
  const controller = new AbortController()
  await run("read", { url: PAGE.url }, controller.signal)
  expect(calls.every((call) => call.options.signal === controller.signal)).toBe(true)
})

test("the browser not connected: the tool says so instead of throwing", async () => {
  const { run } = setup(() => new BridgeError("NOT_CONNECTED", "The browser is not connected to OpenCode. Call web_status for what is missing."))
  for (const [name, input] of [["search", { query: "x" }], ["open", { url: "https://a.example" }], ["read", { tabId: 1 }]] as const) {
    const answer = await run(name, input)
    expect(answer).toContain(`web_${name} failed (NOT_CONNECTED)`)
    expect(answer).toContain("web_status")
  }
})
