import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n", () => ({
  errorText: (code: string) => code,
  t: (key: string) => key,
}));

import { parseInline, parseMarkdown } from "@/lib/markdown";
import { colorizeMathSvg, renderTexToSvg } from "@/lib/math";
import { remoteEntries } from "@/machines/entries";
import {
  buildImageFileName, clearMediaCache, decodeBase64, decodeSvgDataUrl, encodeBase64, extensionForImageMime,
  extractBlobRef, isLikelySvgUri, parseDataImageUri, resolveImageUri, sniffImageMime, svgDimensions,
  toWorkspaceRelativePath,
  type MediaCaller,
} from "@/machines/media";
import { mergeSnapshotItems, richMessageFromItem } from "@/machines/messages";
import type { ConversationState } from "@/machines/remote-conversation";
import { buildToolPresentation, extractToolImages } from "@/machines/tool-presentation";
import { layoutTranscript } from "@/machines/transcript";

describe("markdown images, math, details, footnotes, autolinks", () => {
  it("preserves image src and alt, HTML <img>, and autolinks", () => {
    expect(parseInline('![chart](https://example.com/a.png "Title")')).toEqual([
      { kind: "image", text: "chart", src: "https://example.com/a.png" },
    ]);
    expect(parseInline("![shot](<assets/my image.png>)")).toEqual([
      { kind: "image", text: "shot", src: "assets/my image.png" },
    ]);
    expect(parseInline('<img src="https://example.com/x.svg" alt="logo" />')).toEqual([
      { kind: "image", text: "logo", src: "https://example.com/x.svg" },
    ]);
    expect(parseInline("自动链接：<https://example.com>")).toEqual([
      { kind: "text", text: "自动链接：" },
      { kind: "link", href: "https://example.com", children: [{ kind: "text", text: "https://example.com" }] },
    ]);
  });

  it("parses block math, inline math, details, and footnotes (matching screenshot)", () => {
    const md = [
      "$$ f(x) = \\begin{cases} x^2, & x \\ge 0 \\\\",
      "-x, & x < 0 \\end{cases} $$",
      "",
      "$$ \\lim_{x \\to 0}\\frac{\\sin x}{x} = 1 $$",
      "",
      "价格 $5 和 $10 不是公式，但 $E = mc^2$ 是公式[^1]。",
      "",
      "[^1]: 脚注的正文内容，会显示在文末。",
      "",
      "<details> <summary>点击展开的折叠块</summary>",
      "",
      "折叠内部的内容，支持 **Markdown** 与 `代码`。",
      "",
      "</details>",
    ].join("\n");

    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.kind)).toEqual(["math", "math", "paragraph", "details", "footnotes"]);
    const firstMath = blocks[0]!;
    if (firstMath.kind === "math") {
      expect(firstMath.tex).toContain("\\begin{cases}");
      const svg = renderTexToSvg(firstMath.tex, true);
      expect(svg?.svg).toContain("<svg");
      expect(colorizeMathSvg(svg!.svg, "#17181A")).not.toContain("currentColor");
    }
    const para = blocks[2]!;
    if (para.kind === "paragraph") {
      expect(para.children).toContainEqual({ kind: "math", text: "E = mc^2" });
      expect(para.children).toContainEqual({ kind: "footnote", id: "1" });
    }
    const det = blocks[3]!;
    if (det.kind === "details") {
      expect(det.summary).toEqual([{ kind: "text", text: "点击展开的折叠块" }]);
      expect(det.blocks).toHaveLength(1);
    }
  });

  it("handles SVG data URLs, remote SVG detection, and absolute workspace paths", () => {
    const rawSvg = '<svg viewBox="0 0 200 100"><rect width="200" height="100"/></svg>';
    const encoded = `data:image/svg+xml;base64,${encodeBase64(new TextEncoder().encode(rawSvg))}`;
    expect(isLikelySvgUri(encoded)).toBe(true);
    expect(isLikelySvgUri("https://placehold.co/300x150")).toBe(true);
    expect(isLikelySvgUri("https://img.shields.io/badge/a-b-blue")).toBe(true);
    expect(decodeSvgDataUrl(encoded)).toBe(rawSvg);
    expect(svgDimensions(rawSvg)).toEqual({ width: 200, height: 100 });
    expect(toWorkspaceRelativePath("/Users/lan/Project/me/img/a.png", "/Users/lan/Project/me")).toBe("img/a.png");

    expect(parseDataImageUri("data:image/jpeg;base64, /9j/4AAQ \n")).toEqual({ mimeType: "image/jpeg", base64: "/9j/4AAQ" });
    expect(parseDataImageUri("https://example.com/a.png")).toBeNull();
    expect(extensionForImageMime("image/jpeg")).toBe("jpg");
    expect(extensionForImageMime("image/webp")).toBe("webp");
    expect(buildImageFileName("Architecture Diagram.png", "image/png", 123)).toBe("Architecture-Diagram.png");
    expect(buildImageFileName(undefined, "image/jpeg", 456)).toBe("AIUO-456.jpg");
  });
});

describe("RACP rich message hydration & transcript layout", () => {
  it("hydrates UiMessage attachments, thinking, tool args/results, compaction, and nests subagents", () => {
    const hash = "a".repeat(64);
    const { messages } = mergeSnapshotItems([
      {
        id: "sys", itemType: "message", status: "completed", createdAt: "2027-01-01T00:00:00Z",
        content: { id: "sys", role: "system", content: "hidden", modelSystem: { version: 1, messageJson: "{}" } },
      },
      {
        id: "u1", itemType: "message", status: "completed", createdAt: "2027-01-01T00:00:01Z",
        content: {
          id: "u1", role: "user", content: "Look at this",
          attachments: [{ kind: "image", name: "photo.png", ref: `attachments/${hash}`, mimeType: "image/png", size: 2048 }],
        },
      },
      {
        id: "t1", itemType: "message", status: "completed", createdAt: "2027-01-01T00:00:02Z",
        content: {
          id: "t1", role: "tool", toolName: "Task", toolCallId: "tc1", toolStatus: "success", toolDurationMs: 2500,
          toolArgs: { description: "Inspect code" }, toolResult: "done",
        },
      },
      {
        id: "sub1", itemType: "message", status: "completed", createdAt: "2027-01-01T00:00:03Z",
        parentToolCallId: "tc1", agentName: "research",
        content: { id: "sub1", role: "tool", toolName: "Read", toolArgs: { path: "src/a.ts" }, toolResult: { content: "hi" }, parentToolCallId: "tc1" },
      },
      {
        id: "a1", itemType: "message", status: "completed", createdAt: "2027-01-01T00:00:04Z",
        content: {
          id: "a1", role: "assistant", thinking: "Step by step", content: "Here is the answer",
          modelId: "claude-sonnet", usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
        },
      },
      {
        id: "c1", itemType: "compaction", status: "completed", createdAt: "2027-01-01T00:00:05Z",
        content: { summary: "Earlier turns compacted" },
      },
    ]);

    expect(messages.map((m) => m.id)).toEqual(["u1", "t1", "sub1", "a1", "c1"]);
    expect(messages[0]?.attachments?.[0]).toMatchObject({ kind: "image", ref: `attachments/${hash}`, mimeType: "image/png" });
    expect(messages[3]?.thinking).toBe("Step by step");
    expect(messages[3]?.usage?.totalTokens).toBe(150);

    const blocks = layoutTranscript(messages);
    expect(blocks.map((b) => b.kind)).toEqual(["user", "steps", "text", "compaction"]);
    const steps = blocks[1]!;
    expect(steps.kind).toBe("steps");
    if (steps.kind === "steps") {
      expect(steps.tools).toBe(1);
      expect(steps.childrenByToolCallId.tc1?.map((c) => c.id)).toEqual(["sub1"]);
    }
  });

  it("drops internal modelSystem rows", () => {
    expect(richMessageFromItem({
      id: "x", itemType: "message", status: "completed", createdAt: "",
      content: { id: "x", role: "assistant", content: "secret", modelSystem: { version: 1, messageJson: "{}" } },
    })).toBeNull();
  });

  it("deduplicates running tools between snapshot activeItems and live step", () => {
    const { messages } = mergeSnapshotItems(
      [
        {
          id: "u1", itemType: "message", status: "completed", createdAt: "2027-01-01T00:00:01Z",
          content: { id: "u1", role: "user", content: "Generate cat" },
        },
        {
          id: "t-done", itemType: "tool", status: "completed", createdAt: "2027-01-01T00:00:02Z",
          content: { id: "t-done", role: "tool", toolName: "Read", toolCallId: "tc-done", toolStatus: "success", toolArgs: { path: "cat.jpg" } },
        },
      ],
      [
        {
          id: "active-done", itemType: "tool", status: "streaming", createdAt: "2027-01-01T00:00:02Z",
          content: { id: "active-done", role: "tool", toolName: "Read", toolCallId: "tc-done", toolStatus: "running" },
        },
        {
          id: "active-gen", itemType: "tool", status: "streaming", createdAt: "2027-01-01T00:00:03Z",
          content: {
            id: "active-gen", role: "tool", toolName: "GenerateImages", toolCallId: "tc-gen",
            toolStatus: "running", toolArgs: { items: [{ prompt: "cat" }] },
          },
        },
      ],
    );

    // Completed tool is not duplicated or downgraded by stale activeItems.
    expect(messages.filter((m) => m.toolCallId === "tc-done")).toHaveLength(1);
    expect(messages.find((m) => m.toolCallId === "tc-done")?.toolStatus).toBe("success");

    const activeView = { activeTurnId: "turn-1", waiting: null } as unknown as ConversationState["view"];
    const entries = remoteEntries({
      phase: "ready",
      view: activeView,
      messages,
      hasOlder: false,
      live: null,
      liveThinking: null,
      step: { id: "tc-gen", name: "GenerateImages", detail: "", args: { items: [{ prompt: "cat" }] }, partialResult: "50%" },
      pending: [],
    });

    // Running GenerateImages already hydrated via activeItems must NOT render a second "working" card.
    expect(entries.filter((e) => e.kind === "working")).toHaveLength(0);
    const stepsEntry = entries.find((e) => e.kind === "steps");
    expect(stepsEntry?.kind).toBe("steps");
    if (stepsEntry?.kind === "steps") {
      const genStep = stepsEntry.steps.find((s) => s.toolCallId === "tc-gen");
      expect(genStep?.toolResult).toBe("50%");
    }

    // When a brand-new tool_start arrives before refresh() includes it in messages, "working" still renders immediately.
    const earlyEntries = remoteEntries({
      phase: "ready",
      view: activeView,
      messages: messages.slice(0, 1),
      hasOlder: false,
      live: null,
      liveThinking: null,
      step: { id: "tc-new", name: "GenerateImages", detail: "", args: { items: [{ prompt: "dog" }] } },
      pending: [],
    });
    expect(earlyEntries.filter((e) => e.kind === "working")).toHaveLength(1);
  });
});

describe("structured tool presentation", () => {
  it("formats Bash command, stdout, stderr, and exitCode", () => {
    const p = buildToolPresentation({
      toolName: "Bash", text: "Bash",
      toolArgs: { command: "ls -la" },
      toolResult: { details: { stdout: "file.txt", stderr: "warn", exitCode: 1 } },
    });
    expect(p.failed).toBe(true);
    expect(p.chips).toContainEqual({ kind: "exit", code: 1 });
    expect(p.blocks.map((b) => b.role)).toEqual(["command", "stdout", "stderr"]);
  });

  it("formats Edit diffs with added/removed chips", () => {
    const p = buildToolPresentation({
      toolName: "Edit", text: "Edit",
      toolArgs: { file_path: "a.ts", oldText: "const a = 1;", newText: "const a = 2;\nconst b = 3;" },
      toolResult: {},
    });
    expect(p.chips).toContainEqual({ kind: "diff", added: 2, removed: 1 });
    expect(p.blocks[0]?.kind).toBe("diff");
  });

  it("prefers inline base64 images over duplicate generated-image paths", () => {
    const imgs = extractToolImages({
      content: [{ type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" }],
      details: { kind: "generated-images", results: [{ status: "succeeded", path: "/tmp/gen.png", mimeType: "image/png" }] },
    });
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.src).toBe("data:image/png;base64,iVBORw0KGgo=");
  });
});

describe("RACP media resolver", () => {
  it("reassembles chunked blob/read base64 and sniffs PNG mime", async () => {
    clearMediaCache();
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const ref = `attachments/${"b".repeat(64)}`;
    expect(extractBlobRef(`/data/${ref}`)).toBe(ref);
    expect(extractBlobRef("/Users/lan/Project/backup/PiData/data/scratch/sess-1/generated-abc.png")).toBe("scratch/sess-1/generated-abc.png");
    expect(extractBlobRef("/data/scratch/sess-1/../secret.png")).toBeNull();
    expect(sniffImageMime(pngBytes)).toBe("image/png");
    expect(decodeBase64(encodeBase64(pngBytes))).toEqual(pngBytes);

    let calls = 0;
    const caller: MediaCaller = {
      supports: (op) => op === "blob/read" || op === "workspace/read",
      call: (async (op: string, params: Record<string, unknown>) => {
        calls += 1;
        if (op === "blob/read") {
          const offset = Number(params.offset);
          const slice = pngBytes.slice(offset, offset + 5);
          return { data: encodeBase64(slice), sizeBytes: pngBytes.length, eof: offset + slice.length >= pngBytes.length };
        }
        return { kind: "image", dataUrl: "data:image/jpeg;base64,/9j/4AAQ", size: 6 };
      }) as MediaCaller["call"],
    };

    const dataUrl = await resolveImageUri(caller, "m1", "s1", ref);
    expect(dataUrl).toBe(`data:image/png;base64,${encodeBase64(pngBytes)}`);
    expect(calls).toBe(3);

    // Cached second call makes no extra RACP request
    const cached = await resolveImageUri(caller, "m1", "s1", ref);
    expect(cached).toBe(dataUrl);
    expect(calls).toBe(3);

    // Workspace image uses workspace/read
    const ws = await resolveImageUri(caller, "m1", "s1", "./screenshots/a.jpg");
    expect(ws).toBe("data:image/jpeg;base64,/9j/4AAQ");
  });
});
