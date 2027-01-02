import { describe, expect, it, vi } from "vitest";

import { translate } from "@/i18n/format";

let mockLocale: "en" | "zh-CN" = "en";

vi.mock("@/i18n", () => ({
  t: (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(mockLocale, key, params),
}));

import { layoutTranscript } from "@/machines/transcript";
import {
  findTurnActivity,
  formatActivityDuration,
  groupTranscriptEntries,
  summarizeTurnActivity,
  type TranscriptEntry,
} from "@/ui/turn-activity";

describe("turn activity grouping and presentation", () => {
  it("groups multi-tool + thinking + stopped turn into one Antigravity-style activity row", () => {
    mockLocale = "en";
    const blocks = layoutTranscript([
      { id: "u1", role: "user", text: "Sync code" },
      {
        id: "t1", role: "tool", text: "Bash", toolName: "Bash", toolStatus: "success",
        summary: "git status -sb && git remote -v && git log -n 5 --oneline",
        toolArgs: { command: "git status -sb && git remote -v && git log -n 5 --oneline" },
      },
      {
        id: "t2", role: "tool", text: "Bash", toolName: "Bash", toolStatus: "error", failed: true,
        summary: "git fetch --all --tags --prune",
        toolArgs: { command: "git fetch --all --tags --prune" },
      },
      {
        id: "a-mid", role: "assistant", text: "",
        thinking: "Sandbox prevents remote git fetches due to restricted file writes within repository directories.",
      },
      {
        id: "t3", role: "tool", text: "Bash", toolName: "Bash", toolStatus: "denied",
        summary: "git fetch --all --tags --prune",
        toolArgs: { command: "git fetch --all --tags --prune" },
      },
    ]);

    const display = groupTranscriptEntries(blocks);
    expect(display.map((d) => d.kind)).toEqual(["user", "activity"]);
    const act = display[1]!;
    expect(act.kind).toBe("activity");
    if (act.kind === "activity") {
      expect(act.activity.running).toBe(false);
      expect(act.activity.stopped).toBe(true);
      expect(act.activity.items.map((item) => item.kind)).toEqual(["tool", "tool", "thinking", "tool"]);
      expect(act.activity.items[0]?.kind === "tool" ? act.activity.items[0].icon : "").toBe("terminalBox");
      expect(act.activity.items[3]?.kind === "tool" ? act.activity.items[3].status : "").toBe("stopped");
      expect(summarizeTurnActivity(act.activity)).toBe("Used Run and 2 more · Stopped");

      mockLocale = "zh-CN";
      expect(summarizeTurnActivity(act.activity)).toBe("已使用 运行 及另外 2 项 · 已停止");
    }
  });

  it("keeps a stable turn-anchored ID as a live turn streams from working to steps to finished", () => {
    mockLocale = "en";
    const user: TranscriptEntry = { kind: "user", id: "u2", message: { id: "u2", role: "user", text: "Continue" } };

    // 1. Turn just started with generic working placeholder
    const stage1: TranscriptEntry[] = [user, { kind: "working", id: "working", name: "Working", detail: "" }];
    const d1 = groupTranscriptEntries(stage1);
    expect(d1.map((d) => d.kind)).toEqual(["user", "activity"]);
    const id1 = d1[1]!.id;
    expect(d1[1]?.kind === "activity" && d1[1].activity.placeholderOnly).toBe(true);
    expect(d1[1]?.kind === "activity" ? summarizeTurnActivity(d1[1].activity) : "").toBe("Working…");

    // 2. Concrete command starts running
    const stage2: TranscriptEntry[] = [
      user,
      { kind: "working", id: "working", name: "Bash", detail: "git fetch --all --tags --prune" },
    ];
    const found2 = findTurnActivity(stage2, id1);
    expect(found2).not.toBeNull();
    expect(found2?.running).toBe(true);
    expect(found2?.placeholderOnly).toBe(false);
    expect(summarizeTurnActivity(found2!)).toBe("Running git fetch --all --tags --prune…");

    // 3. Tool completes and final answer arrives with thinking
    const stage3: TranscriptEntry[] = layoutTranscript([
      { id: "u2", role: "user", text: "Continue" },
      { id: "t1", role: "tool", text: "Bash", toolName: "Bash", toolStatus: "success", toolDurationMs: 4200, summary: "git fetch --all --tags --prune" },
      { id: "a2", role: "assistant", thinking: "Already up to date.", text: "Code is synced." },
    ]);
    const found3 = findTurnActivity(stage3, id1);
    expect(found3).not.toBeNull();
    expect(found3?.running).toBe(false);
    expect(found3?.items.map((item) => item.kind)).toEqual(["tool", "thinking"]);
    expect(summarizeTurnActivity(found3!)).toBe("Used Run · 4s");
  });

  it("extracts standalone thinking and hosted search into an activity row without duplicating empty assistant prose", () => {
    mockLocale = "en";
    const entries: TranscriptEntry[] = [
      { kind: "user", id: "u1", message: { id: "u1", role: "user", text: "Explain" } },
      {
        kind: "text",
        id: "a1",
        message: {
          id: "a1",
          role: "assistant",
          thinking: "Let me reason carefully.",
          text: "Here is the explanation.",
        },
      },
      { kind: "user", id: "u2", message: { id: "u2", role: "user", text: "Aborted" } },
      {
        kind: "text",
        id: "a2",
        message: {
          id: "a2",
          role: "assistant",
          thinking: "Halfway through thinking...",
          text: "",
          status: "aborted",
        },
      },
    ];

    const display = groupTranscriptEntries(entries);
    expect(display.map((d) => d.kind)).toEqual(["user", "activity", "text", "user", "activity"]);
    if (display[1]?.kind === "activity") {
      expect(summarizeTurnActivity(display[1].activity)).toBe("Thought");
    }
    if (display[4]?.kind === "activity") {
      expect(display[4].activity.stopped).toBe(true);
      expect(summarizeTurnActivity(display[4].activity)).toBe("Thought · Stopped");
    }
  });

  it("formats localized activity durations for en and zh-CN", () => {
    mockLocale = "en";
    expect(formatActivityDuration(500)).toBe("");
    expect(formatActivityDuration(4200)).toBe("4s");
    expect(formatActivityDuration(65_000)).toBe("1m 5s");
    expect(formatActivityDuration(120_000)).toBe("2m");

    mockLocale = "zh-CN";
    expect(formatActivityDuration(4200)).toBe("4秒");
    expect(formatActivityDuration(65_000)).toBe("1分5秒");
    expect(formatActivityDuration(120_000)).toBe("2分");
  });
});
