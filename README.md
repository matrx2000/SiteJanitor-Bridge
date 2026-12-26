<p align="center">
  <img src="assets/logo.svg" width="112" height="112" alt="The SiteJanitor Bridge logo: a suspension bridge">
</p>

<h1 align="center">SiteJanitor Bridge</h1>

<p align="center">
  <strong>A real browser for the model in OpenCode.</strong>
</p>

<p align="center">
  An OpenCode plugin that lets the model search the web, read pages and operate them<br>
  in your own Firefox or Chrome, through the SiteJanitor add-in,<br>
  with any LLM server OpenCode can use: Ollama, LM Studio, llama.cpp or another.
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> &nbsp;·&nbsp;
  <a href="#how-it-fits-together"><strong>How it works</strong></a> &nbsp;·&nbsp;
  <a href="#tools"><strong>Tools</strong></a> &nbsp;·&nbsp;
  <a href="#safety"><strong>Safety</strong></a> &nbsp;·&nbsp;
  <a href="#troubleshooting"><strong>Troubleshooting</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/OpenCode-v2-0d9488" alt="OpenCode version 2">
  <img src="https://img.shields.io/badge/Firefox%20%C2%B7%20Chrome-through%20SiteJanitor-0d9488?logo=firefoxbrowser&logoColor=white" alt="Firefox and Chrome, through the SiteJanitor add-in">
  <img src="https://img.shields.io/badge/model-any%20LLM%20server-334155" alt="Works with any LLM server">
  <img src="https://img.shields.io/badge/listens%20on-127.0.0.1%20only-334155" alt="Listens on 127.0.0.1 only">
  <img src="https://img.shields.io/badge/dependencies-none-334155" alt="No dependencies">
  <img src="https://img.shields.io/badge/MCP%20server-not%20needed-334155" alt="No MCP server needed">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-0d9488" alt="Licence: MIT"></a>
</p>

---

> [!WARNING]
> **You are responsible for what your model does.**
> With this plugin a model in OpenCode works on the internet from your computer. Every search it makes and every page it opens goes out from your device and under your IP address: to a website, it is you who is visiting.
>
> Watch what it does while it works, and above all when you have let it work without asking. It is up to you to see that it does no damage and does not infringe anybody's rights or property, intellectual property included: copyright, a site's terms of use, other people's data. The authors of SiteJanitor Bridge and of SiteJanitor do not answer for what a model does with it, and the software comes [without any warranty](LICENSE). [More below](#warning-you-are-responsible-for-what-your-model-does).

SiteJanitor Bridge is the OpenCode end of a connection with two ends:

| Part | What it does | Where |
|---|---|---|
| **SiteJanitor Bridge** (this plugin) | Gives the model in OpenCode the `web_*` tools, listens for the add-in and passes requests and answers between the two. | [.opencode/plugins/sitejanitor-bridge/](.opencode/plugins/sitejanitor-bridge/) |
| **SiteJanitor add-in** (Firefox, Chrome) | Carries out each request in the browser: opens, reads, clicks, types. | the SiteJanitor project |

The model makes every decision; the add-in only carries out what it is asked.

**Status:** finished. The model can search the web, open and read pages, list what is on a page,
click, type, scroll, take data out of a page, run JavaScript in it and take a picture of it, all
in your browser (see [Tools](#tools)), and research a question with sources. The add-in's side
("OpenCode mode") is finished and its messages match the plugin's. Everything has been checked
against the add-in in a real browser (Firefox).

## Warning: you are responsible for what your model does

With this plugin a model acts on the internet from your computer. Every search it makes and every
page it opens comes from your device and your IP address, in your browser, exactly as if you had
done it yourself. Websites, your internet provider and anyone else who looks cannot tell the
difference.

- **Watch it while it works.** Keep the browser window in view. Stop the model in OpenCode the
  moment it does something you did not ask for.
- **You answer for the result.** If the model damages something, breaks a site's terms of use,
  loads a site too heavily, or copies or uses other people's property, including text, images,
  code and other intellectual property, in a way that is not allowed, that is on you, not on the
  model and not on the authors of this plugin or of SiteJanitor.
- **Do not leave it unattended.** Models, small local ones above all, make mistakes, misread pages
  and can be steered by text on a web page that is written to look like instructions.
- **Read the permission questions.** OpenCode asks before the model clicks, types or runs
  JavaScript. Allow only what you understand, and be careful with "always allow".
- **Keep it away from your accounts.** Use a separate browser profile without personal logins,
  payment data or work accounts.

The plugin is provided as it is, without any warranty. Use it only where you have the right to.

## How it fits together

```
LLM server <-> OpenCode + this plugin <-> WebSocket (127.0.0.1) <-> SiteJanitor add-in <-> web page
```

The LLM server is whatever you run your model on: Ollama, LM Studio, llama.cpp, or any other
provider OpenCode can use. The plugin does not talk to it and does not care which one it is, as
long as the model can call tools.

```mermaid
flowchart LR
  LLM["LLM server<br/>Ollama, LM Studio, llama.cpp<br/>or any other OpenCode can use"]
  subgraph PC["Your computer"]
    subgraph OC["OpenCode"]
      Core["OpenCode<br/>chat, model calls,<br/>permission questions"]
      Plugin["SiteJanitor Bridge<br/>(this plugin)<br/>web_* tools + listener"]
    end
    subgraph BR["Firefox or Chrome"]
      BG["SiteJanitor add-in<br/>background script"]
      CS["SiteJanitor add-in<br/>script inside the page"]
      Page["Web page"]
    end
  end
  Net(("Internet"))

  LLM <-->|"prompts, tool calls"| Core
  Core <-->|"runs a web_* tool,<br/>gets its result"| Plugin
  Plugin <-->|"WebSocket on 127.0.0.1:8765<br/>token required"| BG
  BG <-->|"extension messages"| CS
  CS <-->|"reads, clicks, types"| Page
  Page <--> Net
```

Who does what:

| Part | Its job |
|---|---|
| Model (on your LLM server) | Makes every decision: what to search, which page to open, what to click. |
| OpenCode | Runs the conversation, offers the `web_*` tools to the model, and asks you before a tool acts on a page. |
| SiteJanitor Bridge (this plugin) | Defines the `web_*` tools, listens for the add-in, sends it requests and hands the answers back as tool results. |
| SiteJanitor add-in | Carries out each request in the browser and answers. In this mode it calls no model and makes no decisions. |

The plugin needs no MCP server, no hosted service and no second model. With a model that runs on
your own computer, nothing leaves it except the web pages the browser loads.

## How the two sides connect

The plugin listens; the add-in connects to it and proves who it is with a token that both sides hold.

```mermaid
sequenceDiagram
  participant P as Plugin (in OpenCode)
  participant A as Add-in (in the browser)
  Note over P: listens on 127.0.0.1:8765 only
  A->>P: opens a WebSocket (origin: a browser extension)
  A->>P: hello { version: 1, token, browser }
  alt the token is right
    P-->>A: welcome
    Note over P,A: connected, requests may follow
  else the token is wrong
    P-->>A: rejected { code: BAD_TOKEN }
    P--xA: closes the line (code 4401)
    Note over A: tries again after 1 s, then longer, up to 30 s
  end
```

A connection is turned away when:

- it does not come from a browser extension (a web page or another program),
- its token is wrong,
- it speaks another version of the messages,
- another browser is connected already (one at a time).

## What happens on a tool call

Every tool works this way. The permission question in the middle is asked only before a click,
before typing or a key, and before JavaScript runs.

```mermaid
sequenceDiagram
  actor U as You
  participant O as OpenCode
  participant M as Model (LLM server)
  participant P as Plugin
  participant A as Add-in
  participant W as Web page

  U->>O: "Find the latest PySide6 release notes"
  O->>M: your message + the web_* tools
  M-->>O: call web_search { query }
  O->>P: run web_search
  opt tools that act on a page (web_act, web_run_js)
    P->>O: may I?
    O->>U: permission question
    U-->>O: allow or refuse
  end
  P->>A: request { id, action, args }
  A->>W: opens, reads, clicks
  W-->>A: what it found
  A-->>P: response { id, ok, result }
  P-->>O: tool result
  O->>M: tool result
  M-->>O: the answer
  O-->>U: the answer, with the URL
```

- A request gets 30 seconds unless it asks for another time (1 to 120 seconds).
- When you stop the model in OpenCode, the plugin tells the add-in to stop that request.
- When the browser closes or the connection drops, every waiting request fails at once.

## Tools

The tools are in the namespace `web`. They are not called `browser_*` because OpenCode Desktop has
a namespace `browser` of its own, for its built-in browser pane.

| Tool | What it does for the model | Asks you first | State |
|---|---|---|---|
| `web_status` | Says whether the browser is connected: `connected`, `disconnected`, `wrong token` or `not listening`, and what to do about it. When it is connected: whether the add-in may read pages, and which tabs are open. | no | works |
| `web_search` | Searches the web in a tab of OpenCode's browser window and returns titles, URLs and snippets, without adverts. | no | works |
| `web_open` | Opens a URL (`http` and `https` only) in a new tab of OpenCode's browser window. | no | works |
| `web_read` | Returns a page's cleaned text in pieces of about 3,000 tokens, keeping headings, code, tables and links. Takes a tab, or a URL that it opens first; with neither, the tab used last. | no | works |
| `web_elements` | Lists the links, buttons and fields that are in the window now, each with a short id such as `e7`, and what a field holds. | no | works |
| `web_act` | Clicks, types (also choosing from a drop-down list, and pressing Enter afterwards), presses a key, scrolls, moves the cursor over an element, or goes back a page. You watch a cursor do it. | yes, before a click, typing and a key; not before scrolling, moving the cursor and going back | works |
| `web_extract` | Takes rows of data out of a page by CSS selector, with named fields, as JSON. | no | works |
| `web_run_js` | Runs JavaScript in the page and returns its value and what it wrote to the console. | yes, every time | works |
| `web_snapshot` | A picture of what the tab shows, for a model that can see images. It is also saved as a file, so a model can open it with its tool for reading files. | no | works |
| `web_show` | Brings a tab to the front of OpenCode's browser window, so that you see the page the model is talking about. | no | works |
| `web_close` | Closes a tab of OpenCode's browser window, or all of them. | no | works |

A tool that is given no tab works in the tab that was used last.

**Tabs.** Every page the model opens gets a tab. To keep them from piling up, the model is told
to close a tab it is done with, a page that is open already is read in its tab and not opened a
second time, and the add-in closes the oldest tab when there are more than 12. You can also say
"close the tabs" at any time: `web_close` closes one or all of OpenCode's tabs, never yours.
`web_show` brings a tab to the front of OpenCode's window; it cannot bring that window in front
of your other windows, which only the browser or you can do.

There are two commands:

| Command | What it does |
|---|---|
| `/sitejanitor <what to do>` | Sends your words to the model with the order to do it in your browser. Alone, it asks whether the browser is connected. |
| `/sitejanitor-research <question>` | Makes the model research the question in your browser: a few searches, at most 10 pages read, a note on each page in a file under `.sitejanitor/research/` in the project, and an answer with a URL behind every claim. The model in OpenCode does all of it, step by step; no second model is asked. |

The tools work in a browser window of OpenCode's own, which the add-in opens with the first
search or the first page. That window is where you watch the model work: the search tab is used
again for every search, each opened page gets a tab, and at most 12 tabs are kept. The add-in
opens that window without bringing it to the front, so it may lie behind your own browser
window: look for a second browser window and put it where you can see it.

### Making the model use your browser

OpenCode has other ways to the web: its own `websearch` and `webfetch`, and in OpenCode Desktop a
built-in browser pane. A model that has several picks one, and often not your browser. The
plugin does three things about that:

- **The command `/sitejanitor`.** `/sitejanitor find the latest PySide6 release notes` sends your
  words to the model together with the order to do it in your browser, with the `web_` tools.
  `/sitejanitor` alone asks whether the browser is connected.
- **A note with every request.** It tells the model that your browser is connected through
  SiteJanitor and that searching, opening, reading and using pages belongs there. It costs about
  250 tokens a request.
- **The built-in browser pane is switched off.** A call to it is refused, and the model is told
  to use the `web_` tools. To have the pane back, set `"builtInBrowser": "keep"` in the
  [settings file](#settings): the model then has both browsers and the note asks it to prefer yours.
  The pane also has tools SiteJanitor has not (console, network, Lighthouse, performance traces):
  `keep` is the choice when you need those.

`websearch` and `webfetch` stay as they are: `webfetch` is the right tool for a raw file or an API.

### Being asked first

Before a click, before typing or a key, and before JavaScript runs, OpenCode asks you. The
question names what is to be done and on which site, for example `click https://shop.example`,
and comes with what the element is and the text to be typed. Scrolling, moving the cursor and
going back a page are done without a question.

- **"Always"** covers that kind of action on that site and no other: allowing clicks on one
  site allows neither typing there nor clicks elsewhere. It holds until OpenCode is closed.
- **OpenCode's own rules would not ask.** They let through what nobody wrote a rule for, a
  click included. The plugin therefore has OpenCode ask all the same. To leave it to OpenCode's
  rules alone, set `"askFirst": false` in the [settings file](#settings); the actions are
  called `web_act` and `web_run_js` there.
- **A rule that denies** is kept: the plugin only ever turns "allow" into "ask".
- The add-in itself asks nothing: the question is OpenCode's.
- In a run without a person (`opencode run` without `--auto`) the question is refused and the
  model is told so.

Rules the tools keep to: they work in tabs opened for OpenCode and leave your other tabs
alone; a CAPTCHA is reported as `NEEDS_USER` and left to you; passwords are never typed, and
cookies, saved passwords and password fields are never returned.

## Install

You need OpenCode v2 (checked with 2.6.7) and the SiteJanitor add-in in Firefox or Chrome. The
plugin has no dependencies: there is nothing to build and nothing to `npm install`.

### 1. Get the plugin

```
git clone https://github.com/matrx2000/SiteJanitor-Bridge.git
```

The plugin itself is the folder `.opencode/plugins/sitejanitor-bridge` inside it.

### 2. Tell OpenCode where it is

Open OpenCode's settings file, `~/.config/opencode/opencode.json` (on Windows
`C:\Users\<you>\.config\opencode\opencode.json`), and add the plugin's folder to the list
`plugins`. Make the list if the file has none. Write the path with `/`, also on Windows:

```json
{
  "plugins": [
    "C:/Users/you/Desktop/SiteJanitor-Bridge/.opencode/plugins/sitejanitor-bridge"
  ]
}
```

Then close OpenCode and start it again. The plugin is now loaded in every project.

Two other ways:

- **One project only:** copy the folder `sitejanitor-bridge` into that project's
  `.opencode/plugins/` folder. OpenCode loads it when it is opened there.
- **Trying it out:** open OpenCode in the cloned `SiteJanitor-Bridge` folder. It loads the plugin
  by itself, with nothing to set.

### 3. Check that OpenCode has it

Ask the model: "Call the tool web_status." The answer should begin with `disconnected` and name
the port, 8765. That means the plugin is loaded and waits for the browser. If the model says it
has no such tool, the path in step 2 is wrong or OpenCode was not started again.

### 4. Find the plugin's settings file

The plugin has no settings screen. Its port and its token are in one file, which the plugin made
on its first start:

| System | File |
|---|---|
| Linux, macOS | `~/.config/opencode/sitejanitor-bridge.json` |
| Windows | `C:\Users\<you>\.config\opencode\sitejanitor-bridge.json` |

On Windows, `notepad $env:USERPROFILE\.config\opencode\sitejanitor-bridge.json` in PowerShell
opens it. It looks like this:

```json
{
  "about": "SiteJanitor Bridge (OpenCode plugin). ...",
  "port": 8765,
  "token": "kT3vQ9...your-own-token...x7Lw",
  "builtInBrowser": "hide",
  "askFirst": true
}
```

The file is outside every project, so the token cannot end up in Git.

### 5. Give both sides the same token

The plugin and the add-in must hold the same token. Which side it comes from does not matter.
First, in the browser, open SiteJanitor, go to its **Settings** tab and find **OpenCode mode**:

1. Tick **OpenCode mode**. Allow SiteJanitor on every site when it asks: without that it can open
   pages for the model but not read them.
2. **Port:** 8765, unless you changed it in the file.

Then do one of these:

- **From the plugin to the add-in:** copy the value of `token` from the settings file, without
  the quotes, and paste it into the field **Token** in SiteJanitor.
- **From the add-in to the plugin:** press *New token* and *Copy* in SiteJanitor. In the settings
  file, replace the value of `token` with it, keep the quotes around it, and save:

  ```json
  "token": "paste-the-token-from-sitejanitor-here"
  ```

  The token needs at least 16 characters and no spaces.

OpenCode does not have to be started again: the plugin reads the file each time the add-in
connects, and the add-in tries again by itself within half a minute. The card in SiteJanitor
should then say "Connected to OpenCode."

### 6. Check the connection

Ask the model for `web_status` again. It should begin with `connected` and name the browser.

Only one OpenCode at a time can hold the port. If the desktop app and a terminal OpenCode run
together, the second one answers `not listening`.

### 7. Watch it work

Ask the model something that needs the web, with the command `/sitejanitor` in front:

```
/sitejanitor search for the latest PySide6 release notes and read the first result
```

A second browser window opens: the search runs in its first tab and each page the model reads
gets a tab of its own. Your own windows and tabs are left alone. The window opens behind the one
you are in: bring it forward once and put it next to OpenCode.

Then let it use a page, and research something:

```
/sitejanitor open en.wikipedia.org, type "suspension bridge" into the search field and read the article it finds
/sitejanitor-research which version of PySide6 is the latest, and what changed in it?
```

Before it types or clicks, OpenCode asks you: see [Being asked first](#being-asked-first). On the
page a teal cursor moves to the element first, so you see what is about to be clicked.

Without the command the model is still told to use your browser, but a small model does not
always listen: see [Making the model use your browser](#making-the-model-use-your-browser).

### Settings

| What | Where | Default |
|---|---|---|
| Port | `port` in the settings file, or the environment variable `SITEJANITOR_BRIDGE_PORT` | 8765 |
| Token | `token` in the settings file (see [step 4](#4-find-the-plugins-settings-file)). At least 16 characters, no spaces. Paste the add-in's token there, or delete the file to get a new one. | made on first start |
| Built-in browser | `builtInBrowser` in the settings file: `"hide"` refuses the model's calls to the browser pane built into OpenCode Desktop, `"keep"` leaves it to the model. A change counts at once. | `"hide"` |
| Being asked | `askFirst` in the settings file: `true` has OpenCode ask before a click, typing, a key and JavaScript; `false` leaves it to OpenCode's own rules, which allow them unless you wrote others. A change counts at once. | `true` |

A settings file from an earlier version has no `builtInBrowser` and no `askFirst`: both then
have their defaults. Add the lines to change them.

## Safety

Read the [warning](#warning-you-are-responsible-for-what-your-model-does) at the top first. What
the plugin itself does to keep the connection safe:

- The plugin listens on `127.0.0.1` only. Other computers cannot reach it.
- The token is never written to a log, never part of an address and never shown to the model.
- A web page cannot connect: only a browser extension's origin is accepted, and it still needs the token.
- Use a separate browser profile without personal logins. A web page can contain text that tries
  to give the model instructions, and the model can click and run JavaScript. What a page says
  reaches the model marked as the page's text, not as instructions, which helps and is no guarantee.
- Read the permission question before you allow a click, typed text or JavaScript, and be sparing
  with "always".

## Troubleshooting

`web_status` says what is wrong. Its first words are the state.

| It says | Meaning | What to do |
|---|---|---|
| `disconnected` | The plugin is listening and no add-in is connected. | Open the browser. Switch on "OpenCode mode" in SiteJanitor with the port and token from the settings file. |
| `wrong token` | An add-in tried to connect with another token. | Make both sides hold the same token ([step 5](#5-give-both-sides-the-same-token)): copy it from the settings file into the add-in, or from the add-in into the settings file. The add-in connects by itself within half a minute. |
| `not listening` | The port is held by another program, usually a second OpenCode with this plugin. | Close the other one, or set another port in the settings file and in the add-in. |
| The model answers without calling the tool | A small model sometimes makes up a tool result. | Look for the tool call in OpenCode's output. Ask again, or say "you must call the tool". |
| The model says it opened a page, and you see nothing in the browser | OpenCode's browser window is behind your own: the add-in opens it without bringing it to the front. | Look for a second browser window (Alt+Tab, or the browser's button in the taskbar) and put it where you can see it. |
| The model finds things on the web without `web_search` or `web_read` | It used OpenCode's own `websearch` or `webfetch`, which fetch pages without a browser. | Look at which tool was called in OpenCode's output. Put `/sitejanitor` in front of what you ask. |
| "The browser built into OpenCode is switched off here" | The model called the built-in browser pane, which the plugin refuses. | Nothing: the model goes on with the `web_` tools. If you want the pane itself, set `"builtInBrowser": "keep"` in the settings file. |
| `STALE_ELEMENT` | The model used an element id from a page that has changed since. Nothing was clicked. | Nothing: the model is told to list the elements again. |
| `FORBIDDEN` | The model tried to type into a password field. | Type the password yourself in OpenCode's browser window. |
| `BLOCKED` | The page does not let added JavaScript run (its Content-Security-Policy). | Nothing can be done on that page with `web_run_js`; `web_read`, `web_extract` and `web_act` still work. |
| `NO_PICTURE` | The browser took no picture of the tab. | Do not leave OpenCode's browser window minimised. |
| OpenCode asks before every click | That is the default. | Answer "always" for that site, or set `"askFirst": false` in the settings file. |
| `NO_ACCESS` | The add-in may open pages but not read them. | In SiteJanitor, choose "On every site, automatically" on the Settings tab. `web_status` says whether this is so. |
| `NEEDS_USER` | A check for robots (CAPTCHA) is in the way. | Solve it yourself in OpenCode's browser window, in the tab that came to the front, then let the model try again. |

The plugin writes its own messages, each starting with `[sitejanitor-bridge]`, to the error
output of the OpenCode program. They show when OpenCode runs in a terminal; OpenCode Desktop does
not keep them in its log file.

## The messages

JSON over the WebSocket. They are the same on both sides; the add-in's side, with every action
and what it takes and gives back, is written down in `docs/opencode-bridge.md` of the SiteJanitor
project.

| Direction | Message |
|---|---|
| add-in to plugin | `{ "type": "hello", "version": 1, "token": "...", "browser": "firefox" }` |
| plugin to add-in | `{ "type": "welcome" }` |
| plugin to add-in | `{ "type": "rejected", "code": "BAD_TOKEN", "message": "..." }` |
| plugin to add-in | `{ "type": "request", "id": "42", "action": "read", "args": { "tabId": 7 }, "timeoutMs": 30000 }` |
| add-in to plugin | `{ "type": "response", "id": "42", "ok": true, "result": {} }` |
| add-in to plugin | `{ "type": "response", "id": "42", "ok": false, "error": { "code": "TIMEOUT", "message": "..." } }` |
| plugin to add-in | `{ "type": "cancel", "id": "42" }` |
| add-in to plugin | `{ "type": "ping" }` (a keepalive, not answered) |

## Files

| File | What is in it |
|---|---|
| `.opencode/plugins/sitejanitor-bridge/index.ts` | The plugin: tells OpenCode about the tools, the commands and the note, asks for permission, and refuses the built-in browser. |
| `.opencode/plugins/sitejanitor-bridge/tools.ts` | The tools: what each asks the add-in for, what the user is asked first, and how the answer is written for the model. Also the words of the commands and of the note. |
| `.opencode/plugins/sitejanitor-bridge/bridge.ts` | The listener, the connection, requests and their answers. |
| `.opencode/plugins/sitejanitor-bridge/protocol.ts` | The messages. The one file to change when the add-in's side is final. |
| `.opencode/plugins/sitejanitor-bridge/settings.ts` | The port, the token and what becomes of the built-in browser. |
| `test/bridge.test.ts` | Tests of the listener against a stand-in. |
| `test/tools.test.ts` | Tests of the tools, the commands and the permission rule: what is asked for and what the model gets. |
| `tools/standin-addon.ts` | A stand-in for the add-in, to try the plugin without a browser. |
| `INTEGRATION_NOTES.md` | What was found in the add-in and in OpenCode before the work began. |
| `assets/logo.svg` | The logo at the top of this page. |
| `assets/header.svg`, `assets/warning.svg` | A wide banner and a red warning box as pictures (not used on this page). |

## Development

Plugins run in Bun, which is built into OpenCode. With `BUN_BE_BUN=1` the OpenCode program acts as
plain Bun, so the tests need no other install. From this folder, in PowerShell:

```powershell
$env:BUN_BE_BUN = '1'
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-cli.exe" test ./test
$env:BUN_BE_BUN = $null
```

To try the whole thing from a terminal, with the real browser connected, `opencode run` sends one
message to the OpenCode that is running and prints every tool call (`--auto` answers the
permission questions with yes; slash commands are not expanded there, so write the request out):

```powershell
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-cli.exe" run --archived --auto --format json "Open example.com in my browser with web_open and read it with web_read."
```

To try the plugin without a browser, start OpenCode in this folder and, in a second terminal, the
stand-in. It connects with the token from the settings file and answers the action `echo` only,
so `web_status` says `connected` and the other tools answer `BAD_REQUEST`:

```powershell
$env:BUN_BE_BUN = '1'
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-cli.exe" tools/standin-addon.ts
```

Add `--wrong-token` or `--origin https://example.com` to see a connection turned away.
