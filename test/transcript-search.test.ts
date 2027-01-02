import { describe, expect, it, vi } from "vitest";

import { translate } from "@/i18n/format";

vi.mock("@/i18n", () => ({
  t: (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate("en", key, params),
}));

import { findMatchingEntryIds } from "@/ui/transcript-search";
import { groupTranscriptEntries, type TranscriptEntry } from "@/ui/turn-activity";

describe("in-conversation transcript search", () => {
  it("finds matches across user messages, assistant replies, and collapsed activity steps newest-first", () => {
    const entries: TranscriptEntry[] = [
      { kind: "user", id: "u1", message: { id: "u1", role: "user", text: "Check package.json dependencies" } },
      {
        kind: "steps",
        id: "s1",
        tools: 1,
        failed: 0,
        names: ["Read"],
        durationMs: 42,
        childrenByToolCallId: {},
        steps: [
          {
            id: "t1",
            role: "tool",
            text: "",
            toolName: "Read",
            toolArgs: { path: "package.json" },
            toolResult: { text: '"expo": "~58.1.5"' },
          },
        ],
      },
      { kind: "text", id: "a1", message: { id: "a1", role: "assistant", text: "Expo SDK 58 is installed." } },
      { kind: "user", id: "u2", message: { id: "u2", role: "user", text: "Thanks!" } },
      { kind: "text", id: "a2", message: { id: "a2", role: "assistant", text: "You can also check expo-router." } },
    ];
    const display = groupTranscriptEntries(entries);
    const activityEntry = display.find((e) => e.kind === "activity");
    expect(activityEntry).toBeDefined();

    const expoMatches = findMatchingEntryIds(display, "expo");
    expect(expoMatches).toEqual(["a2", "a1", activityEntry!.id]);

    const pkgMatches = findMatchingEntryIds(display, "PACKAGE.JSON");
    expect(pkgMatches).toEqual([activityEntry!.id, "u1"]);

    expect(findMatchingEntryIds(display, "   ")).toEqual([]);
    expect(findMatchingEntryIds(display, "nonexistent")).toEqual([]);
  });
});
