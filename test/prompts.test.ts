import { describe, expect, it } from "vitest";

import { filterPromptTemplates, normalizePromptShortcut, type PromptTemplate } from "@/models/prompts";

describe("prompt templates helpers", () => {
  it("normalizes slash shortcuts cleanly", () => {
    expect(normalizePromptShortcut("/Summarize Notes!")).toBe("summarize-notes");
    expect(normalizePromptShortcut("   ", "Code Review")).toBe("code-review");
    expect(normalizePromptShortcut("///", "")).toBe("prompt");
  });

  it("filters templates by shortcut, title, or body", () => {
    const list: PromptTemplate[] = [
      { id: "1", title: "Summarize", shortcut: "summarize", body: "Key points in bullets", updatedAt: 1 },
      { id: "2", title: "Debug", shortcut: "debug", body: "Find root cause", updatedAt: 2 },
    ];
    expect(filterPromptTemplates(list, "")).toHaveLength(2);
    expect(filterPromptTemplates(list, "sum").map((x) => x.id)).toEqual(["1"]);
    expect(filterPromptTemplates(list, "root").map((x) => x.id)).toEqual(["2"]);
    expect(filterPromptTemplates(list, "nope")).toEqual([]);
  });
});
