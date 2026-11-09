import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { Dialgem } from "@dialgem/sdk"

export interface StoredConfig {
  apiKey?: string
}

export function configPath(): string {
  const dir = process.env.DIALGEM_CONFIG_DIR?.trim() || join(homedir(), ".dialgem")
  return join(dir, "config.json")
}

export function readConfig(): StoredConfig {
  try {
    const parsed: unknown = JSON.parse(readFileSync(configPath(), "utf8"))
    return parsed && typeof parsed === "object" ? (parsed as StoredConfig) : {}
  } catch {
    return {}
  }
}

export function saveApiKey(apiKey: string): string {
  const file = configPath()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ apiKey }, null, 2) + "\n", { mode: 0o600 })
  // mode is ignored when the file already existed.
  try {
    chmodSync(file, 0o600)
  } catch {
    /* best effort (Windows) */
  }
  return file
}

export function clearApiKey(): boolean {
  try {
    rmSync(configPath())
    return true
  } catch {
    return false
  }
}

/** `DIALGEM_API_KEY` wins over the stored key, so CI can inject one. */
export function resolveApiKey(): string | undefined {
  const fromEnv = process.env.DIALGEM_API_KEY?.trim()
  return fromEnv || readConfig().apiKey
}

export function makeClient(): Dialgem {
  const apiKey = resolveApiKey()
  if (!apiKey) {
    throw new Error("Not signed in. Run `dialgem login`, or set DIALGEM_API_KEY.")
  }
  return new Dialgem({ apiKey })
}
