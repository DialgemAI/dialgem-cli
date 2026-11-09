import { readFileSync } from "node:fs"
import { createInterface } from "node:readline/promises"
import { Command } from "commander"
import { Dialgem, VERSION } from "@dialgem/sdk"
import { clearApiKey, configPath, makeClient, resolveApiKey, saveApiKey } from "../config.js"
import { compact, json, parseData, table, type Row } from "../format.js"

const program = new Command()
program
  .name("dialgem")
  .description("Manage Dialgem voice agents, calls and phone numbers.")
  .version(`cli 0.1.0 (sdk ${VERSION})`)
  .option("--json", "print raw JSON (the default when stdout is not a terminal)")

const wantJson = () => Boolean(program.opts().json) || !process.stdout.isTTY
function out(value: unknown, columns?: string[]): void {
  if (!wantJson() && columns && Array.isArray(value)) console.log(table(value as Row[], columns))
  else console.log(json(value))
}
const readFile = (p: string) => readFileSync(p, "utf8")
const data = (raw?: string) => parseData(raw, readFile)

/** Wrap an action so errors print as one line instead of a stack trace. */
function run<A extends unknown[]>(fn: (c: Dialgem, ...args: A) => Promise<void>) {
  return async (...args: A): Promise<void> => {
    try {
      await fn(makeClient(), ...args)
    } catch (e) {
      const msg = (e as Error).message
      console.error(`error: ${msg}`)
      process.exitCode = 1
    }
  }
}

// Option bags arrive from commander untyped.
type Opts = Record<string, string | undefined>

// ── auth ────────────────────────────────────────────────────────────────
program
  .command("login")
  .description("Save an API key (from the Dialgem dashboard) for later commands")
  .option("--key <key>", "the API key; prompted for if omitted")
  .action(async (opts: Opts) => {
    let key = opts.key?.trim()
    if (!key) {
      const rl = createInterface({ input: process.stdin, output: process.stderr })
      key = (await rl.question("API key: ")).trim()
      rl.close()
    }
    if (!key) {
      console.error("error: no key given")
      process.exitCode = 1
      return
    }
    try {
      const info = await new Dialgem({ apiKey: key }).apiKey.retrieve()
      console.log(`Signed in to ${info.organization}. Key saved to ${saveApiKey(key)}`)
    } catch (e) {
      console.error(`error: key rejected: ${(e as Error).message}`)
      process.exitCode = 1
    }
  })

program
  .command("logout")
  .description("Forget the saved API key")
  .action(() => console.log(clearApiKey() ? "Signed out." : "No saved key."))

program
  .command("whoami")
  .description("Show which organization and key are in use")
  .action(
    run(async (c) => {
      const info = await c.apiKey.retrieve()
      const source = process.env.DIALGEM_API_KEY ? "DIALGEM_API_KEY" : configPath()
      out({ ...info, source, configured: Boolean(resolveApiKey()) })
    }),
  )

// ── agents ──────────────────────────────────────────────────────────────
const agentFlags = (cmd: Command) =>
  cmd
    .option("--prompt <text>", "system prompt")
    .option("--voice <id>", "voice_id (see `dialgem voices`)")
    .option("--first-message <text>")
    .option("--llm-model <model>")
    .option("--language <code>")
    .option("--data <json|@file>", "any other fields, as JSON or @file.json")
const agentBody = (o: Opts): Row => ({
  ...data(o.data),
  ...compact({
    name: o.name,
    system_prompt: o.prompt,
    voice_id: o.voice,
    first_message: o.firstMessage,
    llm_model: o.llmModel,
    language: o.language,
  }),
})

const agents = program.command("agents").description("Voice agents")
agents.command("list").action(run(async (c) => out(await c.agents.list(), ["id", "name", "agent_type", "voice_id", "llm_model"])))
agents.command("get <id>").action(run(async (c, id: string) => out(await c.agents.retrieve(id))))
agentFlags(agents.command("create").description("Create an agent").requiredOption("--name <name>")).action(
  run(async (c, o: Opts) => out(await c.agents.create(agentBody(o) as never))),
)
agentFlags(agents.command("update <id>").option("--name <name>")).action(
  run(async (c, id: string, o: Opts) => out(await c.agents.update(id, agentBody(o) as never))),
)
agents.command("delete <id>").action(run(async (c, id: string) => out(await c.agents.delete(id))))
agents
  .command("publish <id>")
  .description("Freeze the agent's current draft as a numbered version")
  .action(run(async (c, id: string) => out(await c.agents.versions.publish(id))))
agents
  .command("versions <id>")
  .action(run(async (c, id: string) => out(await c.agents.versions.list(id), ["version", "created_at"])))

// ── calls ───────────────────────────────────────────────────────────────
const calls = program.command("calls").description("Calls")
calls
  .command("list")
  .option("--agent <id>")
  .option("--status <status>")
  .option("--direction <inbound|outbound>")
  .option("--limit <n>", "how many calls", "20")
  .action(
    run(async (c, o: Opts) => {
      const page = await c.calls.list(
        compact({ agent_id: o.agent, status: o.status, direction: o.direction, limit: Number(o.limit) }) as never,
      )
      const rows = page.data.map((x) => ({
        id: x.id,
        agent_name: x.agent_name,
        status: x.status,
        direction: x.direction,
        from_number: x.from_number,
        to_number: x.to_number,
        duration_s: x.duration_s,
        started_at: x.started_at,
      }))
      out(rows, Object.keys(rows[0] ?? {}))
    }),
  )
calls
  .command("get <id>")
  .option("--text", "print only the transcript")
  .action(
    run(async (c, id: string, o: { text?: boolean }) => {
      const call = await c.calls.retrieve(id)
      if (o.text) console.log(call.transcript_text || "(no transcript)")
      else out(call)
    }),
  )
calls
  .command("start")
  .description("Place an outbound phone call. Dials a real number and uses credit")
  .requiredOption("--from <e164>", "one of your numbers")
  .requiredOption("--to <e164>")
  .requiredOption("--agent <id>")
  .option("--vars <json|@file>", "dynamic variables")
  .action(
    run(async (c, o: Opts) => {
      const vars = o.vars ? data(o.vars) : undefined
      out(
        await c.calls.createPhoneCall(
          compact({ from_: o.from, to: o.to, agent_id: o.agent, dialgem_llm_dynamic_variables: vars }) as never,
        ),
      )
    }),
  )
calls.command("stop <id>").description("Hang up a call in progress").action(run(async (c, id: string) => out(await c.calls.stop(id))))
calls.command("delete <id>").action(run(async (c, id: string) => out(await c.calls.delete(id))))

// ── phone numbers ───────────────────────────────────────────────────────
const numbers = program.command("numbers").description("Phone numbers")
numbers
  .command("list")
  .action(run(async (c) => out(await c.phoneNumbers.list(), ["id", "phone_number", "nickname", "inbound_agent_id", "outbound_agent_id"])))
numbers
  .command("search")
  .description("Find numbers available to buy")
  .option("--country <cc>", "ISO country code", "US")
  .option("--area-code <code>")
  .option("--contains <digits>")
  .option("--limit <n>", "how many", "10")
  .action(
    run(async (c, o: Opts) =>
      out(await c.phoneNumbers.search(compact({ country: o.country, area_code: o.areaCode, contains: o.contains, limit: Number(o.limit) }))),
    ),
  )
numbers
  .command("buy <e164>")
  .description("Buy a number from the search results. Charges your account")
  .option("--nickname <name>")
  .action(run(async (c, e164: string, o: Opts) => out(await c.phoneNumbers.buy(compact({ phone_number: e164, nickname: o.nickname }) as never))))
numbers
  .command("assign <id>")
  .description("Point a number at an agent")
  .requiredOption("--agent <id>")
  .option("--version <n>", "pin a published agent version")
  .action(
    run(async (c, id: string, o: Opts) =>
      out(await c.phoneNumbers.assign(id, compact({ agent_id: o.agent, agent_version: o.version === undefined ? undefined : Number(o.version) }) as never)),
    ),
  )
numbers.command("delete <id>").action(run(async (c, id: string) => (await c.phoneNumbers.delete(id), console.log("Deleted."))))

// ── voices, chat ────────────────────────────────────────────────────────
program
  .command("voices")
  .description("List voices")
  .action(run(async (c) => out(await c.voices.list(), ["provider_voice_id", "name", "provider", "gender", "accent"])))

program
  .command("chat <agent_id> <message>")
  .description("Send one text message to an agent and print its reply: tests a prompt without a phone call")
  .action(
    run(async (c, agentId: string, message: string) => {
      const chat = await c.chats.create({ agent_id: agentId } as never)
      try {
        out(await c.chats.sendMessage(chat.id, message))
      } finally {
        await c.chats.end(chat.id).catch(() => undefined)
      }
    }),
  )

await program.parseAsync(process.argv)
