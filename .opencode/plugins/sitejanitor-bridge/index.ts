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
 * Tools are in the namespace "web" (web_status, ...), not "browser": that one belongs to the browser
 * pane built into OpenCode Desktop.
 *
 * This folder loads by itself when OpenCode is opened in this project. To have it in every project, add
 * the folder to "plugins" in ~/.config/opencode/opencode.json.
 *
 * Settings: ~/.config/opencode/sitejanitor-bridge.json (port and token; made on first start).
 * Env: SITEJANITOR_BRIDGE_PORT overrides the port.
 */
import { Plugin } from "@opencode/plugin"
import * as bridge from "./bridge.ts"

const NAMESPACE = "web"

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
            "The user's own web browser (Firefox or Chrome), reached through the SiteJanitor add-in that runs in it. This is the real browser on the user's screen, not the browser pane built into OpenCode. For now there is one tool, web_status: it says whether that browser is connected to OpenCode.",
        })
        editor.add({
          name: "status",
          description:
            "Check whether the user's browser (the SiteJanitor add-in in Firefox or Chrome) is connected to OpenCode. The first word of the answer is the state: connected, disconnected, wrong token, or not listening. The rest says what the user has to do when it is not connected.",
          input: { type: "object", properties: {}, additionalProperties: false },
          options: { namespace: NAMESPACE, codemode: false },
          async execute(_input: unknown, _context: unknown) {
            return { content: bridge.describeStatus(bridge.status()) }
          },
        })
      })
    } catch (error) {
      bridge.release(holder)
      throw error
    }

    // Closes the connection and releases the port when this was the last setup that used them.
    return () => bridge.release(holder)
  },
})
