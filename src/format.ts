/** Output helpers shared by the CLI. Free of side effects so they are testable. */

export type Row = Record<string, unknown>

function cell(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

/** A fixed-width text table. Columns that no row has are dropped. */
export function table(rows: Row[], columns: string[], maxWidth = 48): string {
  const cols = columns.filter((c) => rows.some((r) => r[c] !== undefined))
  if (rows.length === 0 || cols.length === 0) return "(none)"
  const clip = (s: string) => (s.length > maxWidth ? s.slice(0, maxWidth - 1) + "…" : s)
  const body = rows.map((r) => cols.map((c) => clip(cell(r[c]))))
  const widths = cols.map((c, i) => Math.max(c.length, ...body.map((b) => b[i]!.length)))
  const line = (cells: string[]) =>
    cells
      .map((s, i) => s.padEnd(widths[i]!))
      .join("  ")
      .trimEnd()
  return [line(cols), line(widths.map((w) => "-".repeat(w))), ...body.map(line)].join("\n")
}

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

/** Parse `--data`: inline JSON, or `@path` to read a file. */
export function parseData(raw: string | undefined, readFile: (p: string) => string): Row {
  if (raw === undefined) return {}
  const text = raw.startsWith("@") ? readFile(raw.slice(1)) : raw
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    throw new Error(`--data is not valid JSON: ${(e as Error).message}`)
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("--data must be a JSON object.")
  }
  return parsed as Row
}

/** Drop keys whose value is undefined so they are not sent. */
export function compact<T extends Row>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T
}
