import { describe, expect, it } from "vitest";

import { diffLines, toolKind } from "@/lib/tools";
import { makerOf, serviceAt } from "@/models/makers";
import { PRESETS } from "@/models/presets";
import { SERVICE_MARKS } from "@/ui/service-data";

const lines = (before: string, after: string) => diffLines(before, after).map(({ kind, text }) => `${kind === "removed" ? "-" : kind === "added" ? "+" : " "}${text}`);

describe("an edit as lines", () => {
  it("frames what changes with what both sides share", () => {
    expect(lines("a\nb\nc\nold\nd\ne\nf", "a\nb\nc\nnew\nmore\nd\ne\nf")).toEqual([" b", " c", "-old", "+new", "+more", " d", " e"]);
  });
  it("shows pure additions, pure removals and a single changed line", () => {
    expect(lines("a\nb", "a\nx\nb")).toEqual([" a", "+x", " b"]);
    expect(lines("a\nx\nb", "a\nb")).toEqual([" a", "-x", " b"]);
    expect(lines("<View>", "<Pressable>")).toEqual(["-<View>", "+<Pressable>"]);
  });
  it("treats an empty side as nothing, not as an empty line", () => {
    expect(lines("", "one\ntwo")).toEqual(["+one", "+two"]);
    expect(lines("one\ntwo", "")).toEqual(["-one", "-two"]);
  });
  it("does not count a repeated line on both ends twice", () => {
    expect(lines("a\na", "a\na\na")).toEqual([" a", " a", "+a"]);
  });
});

describe("tools", () => {
  it("knows the built-in ones and leaves the rest their name", () => {
    expect(toolKind("Bash")).toBe("run");
    expect(toolKind("asktool")).toBe("ask");
    expect(toolKind("browser_click")).toBeNull();
    expect(toolKind("constructor")).toBeNull();
  });
});

describe("who makes a model", () => {
  it("reads the family from the id, also behind a reseller's prefix", () => {
    expect(["gpt-5.6", "o5-mini", "claude-opus-5", "anthropic/claude-opus-5", "deepseek-ai/DeepSeek-V4", "qwen3-max", "kimi-k3", "glm-5", "grok-5"].map(makerOf))
      .toEqual(["openai", "openai", "anthropic", "anthropic", "deepseek", "alibaba", "moonshot", "zhipu", "xai"]);
    expect(makerOf("steady")).toBeNull();
    expect(makerOf("")).toBeNull();
  });
  it("has a mark for every preset", () => {
    for (const { id, baseUrl } of PRESETS) {
      expect(SERVICE_MARKS).toHaveProperty(id);
      expect(serviceAt(baseUrl)).toBe(id);
    }
    expect(serviceAt("http://192.168.1.2:8080/v1")).toBeNull();
  });
});
