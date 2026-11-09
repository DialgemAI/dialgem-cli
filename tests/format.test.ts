import { describe, expect, it } from "vitest"
import { compact, parseData, table } from "../src/format.js"

describe("format", () => {
  it("renders a table and drops absent columns", () => {
    const out = table([{ id: "a", name: "Front desk" }], ["id", "name", "missing"])
    expect(out.split("\n")[0]).toBe("id  name")
    expect(out).toContain("Front desk")
    expect(out).not.toContain("missing")
  })
  it("table says (none) for no rows", () => expect(table([], ["id"])).toBe("(none)"))
  it("parseData accepts inline JSON and @file, rejects non-objects", () => {
    expect(parseData('{"a":1}', () => "")).toEqual({ a: 1 })
    expect(parseData("@x.json", (p) => (p === "x.json" ? '{"b":2}' : ""))).toEqual({ b: 2 })
    expect(() => parseData("[1]", () => "")).toThrow(/object/)
    expect(() => parseData("{", () => "")).toThrow(/valid JSON/)
  })
  it("compact removes undefined only", () => expect(compact({ a: undefined, b: 0, c: "" })).toEqual({ b: 0, c: "" }))
})
