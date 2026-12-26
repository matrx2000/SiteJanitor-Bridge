# Integration notes (Phase 0)

Read-only survey for the plan "let OpenCode control the browser through the existing add-in".
Nothing was changed in either project.

- Add-in: the folder `addon` of the SiteJanitor project (built with WXT 0.21.5).
- This folder: the OpenCode plugin. It was empty and is not a Git repository yet.
- Read on 2026-12-26, about 22:10. Another session was changing the add-in at that time, so line
  numbers in the add-in are those of its working tree then, not of its last commit (`4a49a94`).

## 1. Decisions (settled on 2026-12-26)

1. **The tool namespace is `web`, not `browser`.** OpenCode Desktop registers its own namespace
   `browser` ("Browse the web ... in the browser of their OpenCode desktop app", tools such as
   `browser.tabs.open`). The plan's names (`browser_status`, `browser_open`, ...) would land in the
   same namespace as the built-in pane, and a later registration overrides an equal tool name.
   The tools are therefore `web_status`, `web_search`, `web_open`, `web_read`, `web_elements`,
   `web_act`, `web_extract`, `web_run_js`, `web_snapshot`. Where the plan says `browser_x`, read `web_x`.
2. **The plugin is called SiteJanitor Bridge**: plugin id `sitejanitor-bridge`, folder
   `.opencode/plugins/sitejanitor-bridge/`, log prefix `[sitejanitor-bridge]`.
3. **Git.** This folder is its own repository, with a commit after each approved phase.
4. **The wire protocol is not final.** The add-in session has a draft that goes beyond the plan
   (section 6). The plan stays the reference until the add-in side is announced as done. Until
   then this side is checked against a small stand-in for the add-in (`tools/standin-addon.ts`).

## 2. OpenCode

| Item | Finding |
|---|---|
| Version | `opencode v2.6.7` (v2, as required) |
| Where | `%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-cli.exe`, part of the desktop app. `opencode` is not on PATH. The file's version resource says 1.4.4: that is the Bun version, not OpenCode's. |
| Runtime of plugins | Bun 1.4.4, compiled into the CLI. The plugin loader uses `Bun.plugin`, `Bun.resolveSync` and `import.meta.dir`. `Bun.serve` (HTTP and WebSocket) is present, so the listener needs no dependency. To be confirmed at the start of Phase 1 with `typeof Bun`. |
| Global config | `~/.config/opencode/opencode.json`. The model used for the checks is a small local one served by Ollama, with a context of 32,768 tokens and image input declared. Plugins can be loaded from absolute folder paths listed under `plugins`. |
| `@opencode/plugin` | Not on disk: OpenCode supplies it at run time. Version 2.6.7 on npm matches; its types were read from a copy unpacked outside this project. |

### Plugin API, from the 2.6.7 types and the v2 docs

- Entry: `export default Plugin.define({ id, setup(ctx) })`. `setup` may return a cleanup function
  (`() => Promise<void> | void`).
- Loading: `.opencode/plugins/<name>/index.ts` loads by itself. A folder can also be listed under
  `plugins` in the config; a path there must name a folder, not a file. The root file is `server`,
  else `index`, with `.ts`, `.tsx` or `.js`.
- Reload: the docs only describe `POST /api/location/reload`. Other plugins in use here show that
  OpenCode reloads a plugin when a file in its folder changes (seen with 2.4.5), and that a plugin
  may have to close a server left by an earlier load. So the listener must survive, or be replaced on, a
  second `setup` in the same process.
- Tools: `await ctx.tool.transform((editor) => { editor.namespace({ name, description });
  editor.add({ name, description, input, options: { namespace, codemode }, execute }) })`.
  The callback must be synchronous and free of one-time side effects.
- Tool name the model sees: namespace and name joined with `_`.
- `execute(input, context)`: `context` has `sessionID`, `agent`, `messageID`, `id`, `signal`,
  `progress`. Reading `context.signal` opts the tool into a cooperative stop.
- Result: `{ content?: string | Content[], output?, metadata? }`.
  `Content` is `{ type: "text", text }` or `{ type: "file", uri, mime, name? }`.
  The `file` form is what Phase 4 has to try for screenshots. Which `uri` forms work (`data:`,
  `file:`) is not documented.
- Permission: `await ctx.permission.assert({ sessionID, agent?, action, resources, save?,
  metadata?, source?: { type: "tool", messageID, id } })`. Resolves when allowed. A deny rule or a
  refusal with feedback rejects with `Tool.Error`; a plain refusal rejects with an error that ends
  the step. Both must be rethrown, not returned as tool output.
- Commands: `ctx.command.transform((editor) => editor.add({ name, description,
  execute({ sessionID, prompt, delivery }) }))`, usually ending in `ctx.session.prompt(...)`.
  Agents: `ctx.agent.transform`. Per-session instructions: `ctx.session.instructions.entry.put`.
- `ctx.storage` (`get`, `set`, `remove`, `scan`): JSON kept per plugin id, outside the project.
  A candidate place for the token, since it cannot end up in Git.
- Not documented: limits on tool output size, tool timeouts.

## 3. Add-in manifest

One code base; `addon/wxt.config.ts` produces both manifests.

| | Firefox | Chrome |
|---|---|---|
| Manifest version | 3 (`wxt build -b firefox --mv3`) | 3 |
| Background | event page, can be suspended | service worker |
| Panel | `sidebar_action` | `side_panel` |
| Permissions | `activeTab`, `scripting`, `storage`, `downloads`, `declarativeNetRequestWithHostAccess` | the same |
| Optional host permissions | `<all_urls>` | `<all_urls>` |
| Other | gecko id `sitejanitor@sitejanitor.local`, `strict_min_version` 140.0, `content_security_policy.extension_pages = "script-src 'self'; object-src 'self'"` | `minimum_chrome_version` 116 (already set) |

- There is no `tabs` and no `tabGroups` permission.
- Firefox's content security policy is already overridden, to stop `http://` being turned into
  `https://`. That same override should keep `ws://127.0.0.1` from becoming `wss://`; the add-in
  side has to confirm it.
- Without `<all_urls>` granted, the add-in cannot reach a page it opened itself: `activeTab` only
  counts after a click on the toolbar button.

## 4. How the parts of the add-in talk

| From | To | How | What |
|---|---|---|---|
| Background | Side panel | `runtime.sendMessage` | `Activated { type: 'activated', tabId }` on a toolbar click (`entrypoints/background/index.ts:27`) |
| Side panel | Background | `runtime.sendMessage` | `DownloadCommand`; the job is kept in `storage.session` |
| Side panel | Content script | `tabs.sendMessage(tabId, ToPage)` | Every page request. `ToPage` is in `lib/types.ts:131`; answered in `entrypoints/content.ts:582` (`handle`) through `sendResponse` (`:718`) |
| Content script | Side panel | `runtime.sendMessage` | `FromPage` (`lib/types.ts:197`): picked, recorded, erased, edited |
| Side panel | Content script | `tabs.connect(tabId, { name: 'sitejanitor' })` | A held line; when it drops the page tidies up (`content.ts:735`) |
| Side panel | Page's own world | `scripting.executeScript({ world: 'MAIN', func })` | Running and stopping the page's JavaScript (`browser/tab.ts:55`) |

- The content script is not installed ahead of time (`registration: 'runtime'`). It is injected
  on demand by `attach(tabId)` (`browser/tab.ts:31`).
- The background script does two things today: it opens the panel and runs the download queue.
  All browser work for the assistant runs in the side panel.

## 5. The LLM loop and the browser functions

### Where the loop is

| Step | Code |
|---|---|
| The loop | `lib/agent.ts:282` `runTurn(memory, text, deps, options)` |
| Call to the model | `agent.ts:342` `deps.chat(...)`, wired in `sidepanel/chat.ts:529` to `lib/llm.ts:602` `chat(...)` |
| Call to a tool | `agent.ts:438` `deps.run(name, args, budget)`, wired in `chat.ts:551` to `lib/tools.ts:359` `runTool(panel, name, args, budget)` |
| Dispatch to the three tool sets | `tools.ts:581`: `runPageTool` (`page-tools.ts:149`), `runPointerTool` (`pointer-tools.ts:267`), `runWebTool` (`web-tools.ts:62`) |
| The tools' hands | `chat.ts:198` `panelFor(session, model)` builds the `Panel` object (`chat.ts:235`) |
| Start of a turn | `chat.ts:779` |
| Other model calls | summarising (`agent.ts:219` `compactMemory`), research (`research.ts:228`), table editing (`edit.ts:324` `editTable`), model discovery (`llm.ts:253`, `:271`, `:304`, `:403`) |

### Existing functions

`ToPage` messages are sent with `send(tabId, message)` (`browser/tab.ts:12`).

| Function | File and name | Inputs | Outputs |
|---|---|---|---|
| Open | `sidepanel/bridge.ts:26` `openTab(url)`; wrapped by `sidepanel/session.ts:483` `openTab(url)`; address check `lib/web.ts:19` `webAddress(text)` | `url` | `openTab`: tab id or `null`. Session wrapper: `Opened { url, title, reachable }`. `webAddress`: an `http`/`https` address or `null` |
| Search | `lib/web.ts:182` `searchResults(doc, limit = 8)`; engines `web.ts:49` `ENGINES`, `:109` `engineOf(choice)`; without a tab `chat.ts:147` `searchFor(engine, query, signal)`; in a tab the message `searchResults`; robot check `web.ts:217` `turnedAway(doc)` | a `Document` and a limit; or engine and query | `SearchResult[]` of `{ title, url, text }` |
| Read | `lib/reading.ts:45` `fetchPage(url, signal, fetcher)`, `:107` `parseHtml(html, url)`, `:140` `readableText(doc)`, `:205` `pickPassages(text, words, budget)`; together in `chat.ts:159` `readPage(url, signal)`. In a tab: messages `outline`, `html`, `findText` (`lib/inspect.ts:298`, `:166`, `:412`). New and unfinished: `lib/page-markdown.ts:246` `pageMarkdown(doc)` | `url`; or a `Document`; or text, key words and a character budget | `Fetched { url, html }`; `PageText { title, text }` with `# ` headings and `- ` list lines; a cut-down text |
| Click | messages `aim` then `press`; `lib/pointer.ts:274` `aim(doc, eyes, at)`, `:412` `press(aimed, double)`; wrapper `chat.ts:292` `panel.click` | `Target`: `{ selector, number? }` or `{ x, y, seen? }`; `double` | `AimReport` or `{ error: AimProblem }`; `Pressed`; then `PageNow { moved, changed, reachable, url, title }` from `session.ts:454` `settle()` |
| Type | message `typeText`; `pointer.ts:496` `typeInto(doc, start, text, append)`; wrapper `chat.ts:305`. Key press: message `pressKey`; `pointer.ts:617` `pressKey(doc, eyes, name)` | `text`, `append`, `aimed`; a key from `KEY_NAMES` | `Typed` or `{ error: TypeProblem }` (`password` among them); `KeyPressed` or `{ error: 'unknown-key' }` |
| Scroll | message `scrollPage`; `pointer.ts:737` `scrollPage(doc, eyes, direction, pages = 1, under)` | `direction` (`down`, `up`, `left`, `right`, `top`, `bottom`), `pages` | `Scrolled` (how far it moved, the window, an inner scrolled part) |
| Move cursor | message `aim { at, ring }`; `content.ts:560` `aimAt(at, withRing)`, which uses `pointer.ts:274` `aim` and `:378` `hover` | `Target`, `ring` | `AimReport` or `{ error }` |
| Run JavaScript | `browser/tab.ts:65` `runScript(tabId, code, limit)`, which carries `lib/page-script.ts:32` `runInPage(code, limit, patience)` into the page | `tabId`, `code`, a character limit | `RunResult { ok, value, logs, error?, blocked?, pending? }` or `null` |
| Extract data | message `scan { selector, fields? }`; `content.ts:129` `scan`, `lib/extract.ts:68` `elementToRow(el, id, fields)`, `:40` `fieldValue(item, field)`; also `lib/inspect.ts:157` `probe(doc, selector, limit)` | a CSS selector and `Field[]` of `{ name, selector, take, attr, pattern }` | `ScanResult`: `{ rows: Row[], total }` or `{ error: 'bad-selector' \| 'bad-field' }` |
| Snapshot | `browser/tab.ts:83` `captureTab(tabId)`; message `look { limit }` (`pointer.ts:343` `clickables`); scaling `sidepanel/attach.ts:99` `readShot(dataUrl, max)`; wrapper `chat.ts:264` | `tabId`; a longest side in pixels | a JPEG `data:` address, `'not-front'` or `null`; `Look { view, cursor, clickables, more }`; `{ file, width, height }` |
| Deep research | `lib/research.ts:228` `research(question, depth, deps, onEvent, signal)`; started from `chat.ts:794` | a question, a `Depth`, and `ResearchDeps { ask, search, read, window, ... }` | `Report { question, markdown, sources, searches, pages }` |

### What depends on the loop

- **Only research needs a model.** Planning, choosing, note-taking, checking and writing all go
  through `deps.ask`. Its `search` and `read` parts (`searchFor`, `readPage`) do not. The plan
  already says not to call it; Phase 5 replaces it with instructions for OpenCode's model.
- **No browser function calls a model**, but four things tie them to the add-in's own assistant:
  1. They live in the side panel and act on "the tab in front" (`useSession`, a React hook in
     `sidepanel/session.ts`). OpenCode mode needs them per tab, from the background script.
     The other session has started this: `addon/src/browser/tab.ts` now holds the per-tab
     functions that were in `bridge.ts`.
  2. The add-in asks the user itself before acting: `askToRun`, `askToAct`, `askToOpen`
     (`sidepanel/consent.tsx:83`, `:96`, `:123`), called inside the `Panel` object. In OpenCode
     mode that question moves to `ctx.permission.assert` on this side.
  3. The screenshot path asks what the add-in's model can do (`model.sees()`, `model.window()`,
     `chat.ts:265` and `:272`).
  4. `runPageTool`, `runPointerTool` and `runWebTool` return English sentences written for the
     add-in's model (`Outcome.text`), not data. The layer underneath (the `ToPage` messages and
     the functions in `lib/pointer.ts`, `lib/web.ts`, `lib/reading.ts`, `lib/extract.ts`) returns
     data and is what the bridge should use.
- Passwords: typing into a password field is refused in two places (`chat.ts:310` and the
  `password` case of `typeInto`). Nothing reads cookies or stored passwords.

## 6. What the add-in session has drafted (not final)

Files that appeared while this survey ran, none committed: `addon/src/lib/opencode.ts`,
`addon/src/lib/opencode-link.ts`, `addon/src/browser/tab.ts`, `addon/src/lib/page-markdown.ts`.
`opencode-actions.ts` and `docs/opencode-bridge.md` are referred to but do not exist yet, so the
names and arguments of the actions are not known.

The draft agrees with the plan on host `127.0.0.1`, port 8765, the `hello`, `request` and
`response` messages, the 30 s default timeout, and the retry timing (1 s, doubling, 30 s at most).
It adds things this side would have to serve:

| Addition | Meaning |
|---|---|
| `{ type: "welcome" }` | Answer to a good `hello`. The add-in waits 10 s for it (or for a first request) before it reports "connected". |
| `{ type: "rejected", code: "BAD_TOKEN", message }` or close code 4401 | Answer to a wrong token |
| `{ type: "cancel", id }` | Stop one request; it is answered with `CANCELLED` |
| `ping` / `pong` | The add-in sends `ping` every 20 s and expects no answer; it answers a `ping` with `pong` |
| `timeoutMs` on a request | 1 s to 120 s |
| Error codes | `BAD_REQUEST`, `BAD_URL`, `NO_TAB`, `NO_ACCESS`, `UNREACHABLE`, `NEEDS_USER`, `STALE_ELEMENT`, `BAD_SELECTOR`, `NO_MATCH`, `FORBIDDEN`, `JS_ERROR`, `BLOCKED`, `NO_PICTURE`, `TIMEOUT`, `CANCELLED`, `FAILED` |

## 7. Plan for Phase 1 on this side

- `.opencode/plugins/<name>/index.ts` with one tool, `status`.
- Listener: `Bun.serve` on `127.0.0.1` only, port 8765 unless configured. One listener per
  process, kept on `globalThis` so that a second `setup` (another project, a reload) reuses it.
  A port held by another process gives a clear message in `status` and does not throw out of `setup`.
- Token: made once, kept outside the project, never written to a log or an address.
- A connection is refused when its `Origin` is not `moz-extension://` or `chrome-extension://`,
  or when its token is wrong.
- Requests: default timeout 30 s; `context.signal` stops the work; every waiting request fails at
  once when the line drops.
- The messages are kept in one small module, so the final protocol can be put in without touching
  the tools.
- No dependencies.
- Check: a stand-in client that connects with a good token, a wrong token and a wrong origin,
  and disconnects and comes back. The check against the real add-in follows when its side is done.
