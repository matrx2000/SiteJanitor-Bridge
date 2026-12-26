/**
 * SiteJanitor Bridge – OpenCode plugin (OpenCode v2 plugin API).
 *
 * Lets the model that runs in OpenCode use the user's real browser through the SiteJanitor add-in:
 *
 *   LLM server (Ollama or any other) <-> OpenCode + this plugin <-> WebSocket (127.0.0.1) <-> add-in <-> web page
 *
 * OpenCode's model makes every decision. The add-in only carries out what it is sent and answers.
 * There is no MCP server, no hosted service and no second model.
 *
 * What the plugin gives OpenCode:
 *   - the tools web_status, web_search, web_open, web_read, web_elements, web_act, web_extract, web_run_js,
 *     web_snapshot, web_show and web_close (tools.ts). They are in the namespace "web", not "browser": that one belongs
 *     to the browser pane built into OpenCode Desktop. Before a click, typing, a key or JavaScript, OpenCode
 *     asks the user (ctx.permission.assert): the add-in asks nobody.
 *   - the command /sitejanitor <what to do>, for saying "do this in my browser" in one word, and
 *     /sitejanitor-research <question>, which has the model search, read, take notes and answer with sources.
 *   - a short note with every request, so that the model takes the user's browser for the web.
 *   - unless the settings say "keep": a call to the built-in browser pane is refused, with a pointer to web_*.
 *     With two browsers a model chooses, and often not the one the user watches.
 *
 * This folder loads by itself when OpenCode is opened in this project. To have it in every project, add
 * the folder to "plugins" in ~/.config/opencode/opencode.json.
 *
 * Settings: ~/.config/opencode/sitejanitor-bridge.json (port, token, builtInBrowser; made on first start).
 * Env: SITEJANITOR_BRIDGE_PORT overrides the port.
 */
import { Plugin } from "@opencode/plugin"
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as bridge from "./bridge.ts"
import { loadSettings } from "./settings.ts"
import {
  BUILT_IN_BROWSER_OFF,
  COMMAND,
  commandPrompt,
  createApprovals,
  createTools,
  isBuiltInBrowserTool,
  type Pictured,
  RESEARCH_COMMAND,
  researchNotesFile,
  researchPrompt,
  standingNote,
} from "./tools.ts"

const NAMESPACE = "web"

const log = (text: string) => console.error(`[sitejanitor-bridge] ${text}`)

const tools = createTools(bridge.request, () => {
  const status = bridge.status()
  return { connected: status.state === "connected", text: bridge.describeStatus(status) }
})

/**
 * A picture of a tab, as a tool result: the words, and the picture as a file for a model that sees images.
 * The picture is also kept as a file (one for each tab, written over by the next), so that a model whose
 * tool results carry no pictures can still open it with its tool for reading files.
 */
function pictured(answer: Pictured) {
  const { tabId, mime, data } = answer.picture
  const name = `tab-${tabId ?? "x"}.jpg`
  let saved = ""
  try {
    const folder = join(tmpdir(), "sitejanitor-bridge")
    mkdirSync(folder, { recursive: true })
    saved = join(folder, name)
    writeFileSync(saved, Buffer.from(data, "base64"))
  } catch {
    saved = ""
  }
  const words = saved ? `${answer.text}\nThe picture is also in the file ${saved}: if you do not see it here, open that file with your tool for reading files.` : answer.text
  return { content: [{ type: "text", text: words }, { type: "file", uri: `data:${mime};base64,${data}`, mime, name }] }
}

export default Plugin.define({
  id: "sitejanitor-bridge",
  async setup(ctx: any) {
    // The listener is started (or the one this process has already is reused) here, not in the transform
    // below: OpenCode may run that again at any time.
    const holder = Symbol("sitejanitor-bridge.setup")
    bridge.acquire(holder)

    try {
      await ctx.tool.transform((editor: any) => {
        editor.namespace({
          name: NAMESPACE,
          description:
            "The user's own web browser (Firefox or Chrome), reached through the SiteJanitor add-in that runs in it. This is the real browser on the user's screen, not the browser pane built into OpenCode: the user watches what happens in a browser window of OpenCode's own. Use these tools to search the web and to read and use web pages: web_search finds pages, web_read reads one (by url or by tab), web_open opens one without reading it, web_elements lists what can be clicked, web_act clicks, types and scrolls, web_extract takes rows of data, web_run_js runs JavaScript, web_snapshot takes a picture, web_show brings a tab to the front, web_close closes tabs, web_status says whether the browser is connected.",
        })
        for (const tool of tools) {
          editor.add({
            name: tool.name,
            description: tool.description,
            input: tool.input,
            options: { namespace: NAMESPACE, codemode: false },
            async execute(input: unknown, context: any) {
              const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
              // A click, typing, a key, JavaScript: the user is asked first. A refusal is thrown on as it is, not
              // turned into an answer: OpenCode ends the step with it, or tells the model what the user said.
              const asked = tool.permission?.(args)
              if (asked) {
                await ctx.permission.assert({
                  sessionID: context.sessionID,
                  agent: context.agent,
                  ...asked,
                  source: { type: "tool", messageID: context.messageID, id: context.id },
                })
              }
              // Reading context.signal lets OpenCode stop the call: the add-in is then told to stop too.
              const answer = await tool.run(args, context?.signal)
              return typeof answer === "string" ? { content: answer } : pictured(answer)
            },
          })
        }
      })
    } catch (error) {
      bridge.release(holder)
      throw error
    }

    // OpenCode's rules let through what nobody wrote a rule for, a click included. Unless the settings say
    // otherwise, the user is asked all the same, until they answer "always" for that kind of action on that site.
    const approvals = createApprovals()
    let events: AsyncIterator<any> | undefined
    try {
      await ctx.permission.hook("evaluate", (event: any) => {
        if (event.effect === "allow" && loadSettings().askFirst && approvals.mustAsk(String(event.action), event.resources ?? [])) event.effect = "ask"
      })
      events = ctx.event.subscribe()[Symbol.asyncIterator]()
      void (async () => {
        try {
          for (let next = await events!.next(); !next.done; next = await events!.next()) {
            const event = next.value
            if (event?.type === "permission.asked") approvals.asked(String(event.data?.id), String(event.data?.action), event.data?.save ?? [])
            else if (event?.type === "permission.replied") approvals.replied(String(event.data?.requestID), String(event.data?.reply))
          }
        } catch {
          // The plugin is being unloaded, or OpenCode closed the stream: "always" is then asked for again.
        }
      })()
    } catch (error) {
      log(`could not make OpenCode ask before a click: ${(error as Error)?.message ?? error}`)
    }

    // What follows makes the model take the user's browser. The tools work without it.

    // A short note with every request: which browser is meant when the user says "the web".
    try {
      await ctx.session.hook("context", (event: any) => {
        event.system.push({ type: "text", text: standingNote(loadSettings().builtInBrowser) })
      })
    } catch (error) {
      log(`could not add the note for the model: ${(error as Error)?.message ?? error}`)
    }

    // The browser pane built into OpenCode Desktop is reached from code the model writes (Code Mode), and its tools
    // are added after this plugin's: they cannot be taken out of what the model is offered. A call to one is
    // refused instead, with what to use. The setting is read at every call, so a change counts at once.
    try {
      await ctx.tool.hook("execute.before", (event: any) => {
        const settings = loadSettings()
        if (settings.builtInBrowser !== "hide") return
        const builtIn = event.info ? isBuiltInBrowserTool(event.info) : /^browser[._]/.test(String(event.tool))
        if (builtIn) throw new Error(BUILT_IN_BROWSER_OFF(settings.file))
      })
    } catch (error) {
      log(`could not keep the built-in browser from the model: ${(error as Error)?.message ?? error}`)
    }

    try {
      await ctx.command.transform((editor: any) => {
        editor.add({
          name: COMMAND,
          description: `Do it in my own browser, through SiteJanitor: /${COMMAND} <what to search for, open or read>`,
          execute: async ({ sessionID, prompt, delivery }: any) => {
            await ctx.session.prompt({ ...prompt, sessionID, delivery, text: commandPrompt(prompt?.text ?? "") })
          },
        })
        editor.add({
          name: RESEARCH_COMMAND,
          description: `Research a question in my own browser, with notes in a file and a source for every claim: /${RESEARCH_COMMAND} <question>`,
          execute: async ({ sessionID, prompt, delivery }: any) => {
            const question = String(prompt?.text ?? "")
            await ctx.session.prompt({ ...prompt, sessionID, delivery, text: researchPrompt(question, researchNotesFile(question, new Date())) })
          },
        })
      })
    } catch (error) {
      log(`could not add the commands /${COMMAND} and /${RESEARCH_COMMAND}: ${(error as Error)?.message ?? error}`)
    }

    // Closes the connection and releases the port when this was the last setup that used them.
    return () => {
      void events?.return?.()
      bridge.release(holder)
    }
  },
})
