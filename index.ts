import { appendFileSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { Plugin } from "@opencode/plugin"
import { LOG_PREFIX, createEvaluator, resolveOptions } from "./lib.ts"

/**
 * Server plugins have no logger, and their console output is not captured by opencode,
 * so decisions are appended to a file. Override with `options.logFile`.
 */
const DEFAULT_LOG_FILE = join(homedir(), ".local", "share", "opencode", "log", "opencode-auto-judge.log")

function makeFileLogger(file: string): (line: string) => void {
  try {
    mkdirSync(dirname(file), { recursive: true })
  } catch {
    // Logging must never break the hook.
  }
  return (line) => {
    try {
      appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
    } catch {
      // Logging must never break the hook.
    }
  }
}

/**
 * opencode-auto-judge: a permission "evaluate" hook that asks a separate judge model whether a
 * pending tool call may run, and rewrites `effect` / `message` accordingly.
 *
 * Options come from `plugins[].options` in opencode.jsonc and are read through `ctx.options`.
 */
const plugin = {
  id: "opencode-auto-judge",
  async setup(ctx) {
    const options = resolveOptions(ctx.options)
    const rawLogFile = (ctx.options as Record<string, unknown> | undefined)?.logFile
    const log = makeFileLogger(typeof rawLogFile === "string" && rawLogFile !== "" ? rawLogFile : DEFAULT_LOG_FILE)
    for (const warning of options.warnings) log(`${LOG_PREFIX} warning: ${warning}`)

    const judge = options.judge
    const evaluator = createEvaluator({
      options,
      getMessages: async (sessionID) => (await ctx.session.context({ sessionID })) as unknown as readonly unknown[],
      judge: judge
        ? async (prompt, signal) => {
            const result = await ctx.experimental.generate.text({ model: judge, prompt }, signal ? { signal } : undefined)
            return result.text
          }
        : undefined,
      log,
    })

    const registration = await ctx.permission.hook("evaluate", async (event) => {
      const result = await evaluator.evaluate(event)
      event.effect = result.effect
      if (result.message !== undefined) event.message = result.message
    })

    log(`${LOG_PREFIX} loaded (judge=${judge ? `${judge.providerID}/${judge.id}` : "none"})`)
    return () => {
      void registration.dispose()
    }
  },
} satisfies Plugin.Plugin

// Plugin.define is an identity function; exporting the object directly keeps
// @opencode/plugin a type-only dependency, so no node_modules are needed at runtime.
export default plugin
