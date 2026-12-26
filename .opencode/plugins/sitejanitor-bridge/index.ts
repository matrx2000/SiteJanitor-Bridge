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
 * Tools are in the namespace "web" (web_status, web_search, ...), not "browser": that one belongs to the
 * browser pane built into OpenCode Desktop. What each tool does is in tools.ts.
 *
 * This folder loads by itself when OpenCode is opened in this project. To have it in every project, add
 * the folder to "plugins" in ~/.config/opencode/opencode.json.
 *
 * Settings: ~/.config/opencode/sitejanitor-bridge.json (port and token; made on first start).
 * Env: SITEJANITOR_BRIDGE_PORT overrides the port.
 */
import { Plugin } from "@opencode/plugin"
import * as bridge from "./bridge.ts"
import { createTools } from "./tools.ts"

const NAMESPACE = "web"

const tools = createTools(bridge.request, () => {
  const status = bridge.status()
  return { connected: status.state === "connected", text: bridge.describeStatus(status) }
})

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
            "The user's own web browser (Firefox or Chrome), reached through the SiteJanitor add-in that runs in it. This is the real browser on the user's screen, not the browser pane built into OpenCode: the user watches what happens in a browser window of OpenCode's own. Use these tools to search the web and to read web pages: web_search finds pages, web_read reads one (by url or by tab), web_open opens one without reading it, web_status says whether the browser is connected.",
        })
        for (const tool of tools) {
          editor.add({
            name: tool.name,
            description: tool.description,
            input: tool.input,
            options: { namespace: NAMESPACE, codemode: false },
            // Reading context.signal lets OpenCode stop the call: the add-in is then told to stop too.
            async execute(input: unknown, context: any) {
              const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
              return { content: await tool.run(args, context?.signal) }
            },
          })
        }
      })
    } catch (error) {
      bridge.release(holder)
      throw error
    }

    // Closes the connection and releases the port when this was the last setup that used them.
    return () => bridge.release(holder)
  },
})
