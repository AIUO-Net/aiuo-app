import { describe, expect, it, vi } from "vitest";

import { createStore } from "@/lib/store";
import type { MachineLink } from "@/machines/link";
import { MemoryRemoteCache, compactRemoteSnapshot } from "@/machines/offline-cache";
import { RemoteConversation } from "@/machines/remote-conversation";
import {
  buildTurnsForModel,
  capToolPayload,
  fallbackCompactionSummary,
  shouldAutoCompact,
} from "@/models/compaction";
import { exportAllBackupJson, exportChatJson, exportChatMarkdown } from "@/models/export";
import { LocalConversation } from "@/models/local-conversation";
import type { StreamFetch } from "@/models/service";
import { MemoryWorkspace } from "@/models/tools";
import type { Chat, ChatMessage, ChatStore, Provider } from "@/models/types";

const encoder = new TextEncoder();

function sseText(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\n`));
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
}

function paginatedMemoryStore(): ChatStore {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, Array<ChatMessage & { seq: number }>>();
  let seq = 1;
  return {
    chats: (opts) => [...chats.values()].filter((c) => Boolean(c.archived) === Boolean(opts?.archived)),
    chat: (id) => chats.get(id) ?? null,
    save: (chat) => void chats.set(chat.id, chat),
    archive: (id, archived) => {
      const c = chats.get(id);
      if (c) chats.set(id, { ...c, archived, ...(archived ? { pinned: false } : {}) });
    },
    remove: (id) => { chats.delete(id); messages.delete(id); },
    messages: (id) => (messages.get(id) ?? []).map(({ seq: _s, ...m }) => m),
    messagesPage(chatId, opts) {
      const all = messages.get(chatId) ?? [];
      const limit = opts?.limit ?? 60;
      const filtered = opts?.beforeSeq !== undefined ? all.filter((m) => m.seq < opts.beforeSeq!) : all;
      const hasOlder = filtered.length > limit;
      const slice = filtered.slice(-limit);
      return {
        messages: slice.map(({ seq: _s, ...m }) => m),
        hasOlder,
        oldestSeq: slice[0]?.seq ?? null,
      };
    },
    append: (id, message) => void messages.set(id, [...(messages.get(id) ?? []), { ...message, seq: seq++ }]),
  };
}

describe("context compaction & tool payload capping", () => {
  it("caps oversized tool outputs and preserves compact inline images", () => {
    const huge = "x".repeat(20_000);
    const tinyImg = "data:image/png;base64,AAAA";
    const capped = capToolPayload(huge, { content: [{ type: "text", text: huge }, { type: "image", data: tinyImg }] }, 1000, 1000);
    expect(capped.text.length).toBeLessThan(1100);
    expect(capped.text).toContain("truncated");
    const content = (capped.result as { content: Array<{ text?: string; data?: string }> }).content;
    expect(content[0]!.text!.length).toBeLessThan(1100);
    expect(content[1]!.data).toBe(tinyImg);
  });

  it("respects compaction boundary and condenses older tool results when building model turns", () => {
    const msgs: ChatMessage[] = [
      { id: "1", role: "user", text: "old question", createdAt: 1 },
      { id: "2", role: "assistant", text: "", createdAt: 2, isCompaction: true, compactionSummary: "User built an MCP client." },
      {
        id: "a_calls",
        role: "assistant",
        text: "Running reads",
        toolCalls: Array.from({ length: 6 }, (_, i) => ({ id: `tc_${i}`, name: "Read", arguments: { path: `f${i}.ts` } })),
        createdAt: 9,
      },
      ...Array.from({ length: 6 }, (_, i): ChatMessage => ({
        id: `t${i}`,
        role: "tool",
        text: `tool-${i}-` + "z".repeat(1200),
        toolCallId: `tc_${i}`,
        toolName: "Read",
        createdAt: 10 + i,
      })),
      { id: "last", role: "user", text: "next step", createdAt: 30 },
    ];
    const turns = buildTurnsForModel(msgs);
    expect(turns[0]!.text).toContain("User built an MCP client.");
    expect(turns.some((t) => t.text === "old question")).toBe(false);
    // First two tool messages (beyond the 4 most recent) are condensed; last 4 stay verbatim.
    expect(turns[2]!.text).toContain("older tool output condensed");
    expect(turns[3]!.text).toContain("older tool output condensed");
    expect(turns[4]!.text).not.toContain("older tool output condensed");
    expect(turns[7]!.text).not.toContain("older tool output condensed");
  });

  it("triggers auto-compaction threshold and builds deterministic fallback summary", () => {
    const bigMsgs: ChatMessage[] = Array.from({ length: 10 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      text: `msg-${i} ` + "a".repeat(12_000),
      createdAt: i,
    }));
    expect(shouldAutoCompact(bigMsgs)).toBe(true);
    const fallback = fallbackCompactionSummary(bigMsgs);
    expect(fallback).toContain("Recent requests:");
    expect(fallback).toContain("Latest conclusion:");
  });

  it("runs manual compaction and message pagination on LocalConversation", async () => {
    const store = paginatedMemoryStore();
    const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
    const chat: Chat = { id: "c1", title: "Long chat", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0 };
    store.save(chat);
    for (let i = 0; i < 75; i += 1) {
      store.append("c1", { id: `m${i}`, role: i % 2 === 0 ? "user" : "assistant", text: `line ${i}`, createdAt: i });
    }

    const fetch: StreamFetch = async () => ({ ok: true, status: 200, text: async () => "", body: sseText("Concise summary of 75 lines.") });
    const talk = new LocalConversation(chat, {
      store,
      fetch,
      provider: () => provider,
      key: async () => "sk",
      changed: vi.fn(),
      agent: { workspace: new MemoryWorkspace(), mcpServers: () => [], mcpSecret: async () => "", skills: () => [] },
    });

    // Initial page loads 60 most recent messages with hasOlder = true.
    expect(talk.state.get().messages).toHaveLength(60);
    expect(talk.state.get().hasOlder).toBe(true);
    expect(talk.state.get().messages[0]!.id).toBe("m15");

    talk.loadOlder();
    expect(talk.state.get().messages).toHaveLength(75);
    expect(talk.state.get().hasOlder).toBe(false);
    expect(talk.state.get().messages[0]!.id).toBe("m0");

    const compacted = await talk.compact();
    expect(compacted).toBe(true);
    const marker = talk.state.get().messages.at(-1)!;
    expect(marker.isCompaction).toBe(true);
    expect(marker.compactionSummary).toBe("Concise summary of 75 lines.");

    talk.archive(true);
    expect(store.chat("c1")?.archived).toBe(true);
  });
});

describe("chat export & full backup", () => {
  it("exports Markdown, lossless JSON, and full backup JSON", () => {
    const store = paginatedMemoryStore();
    const chat: Chat = { id: "c1", title: "Release Plan", model: { providerId: "p", modelId: "claude-opus-4-6" }, updatedAt: 1_700_000_000_000 };
    store.save(chat);
    const msgs: ChatMessage[] = [
      { id: "1", role: "user", text: "Check version", createdAt: 1_700_000_000_000 },
      { id: "2", role: "tool", text: "0.2.1", toolCallId: "tc1", toolName: "Read", toolArgs: { path: "app.json" }, toolStatus: "success", createdAt: 1_700_000_001_000 },
      { id: "3", role: "assistant", text: "Version is 0.2.1.", thinking: "Verified app.json", createdAt: 1_700_000_002_000 },
    ];
    for (const m of msgs) store.append("c1", m);

    const md = exportChatMarkdown(chat, msgs);
    expect(md).toContain("# Release Plan");
    expect(md).toContain("### Tool: Read");
    expect(md).toContain("<details><summary>Thinking</summary>");
    expect(md).toContain("Version is 0.2.1.");

    const json = JSON.parse(exportChatJson(chat, msgs));
    expect(json.chat.id).toBe("c1");
    expect(json.messages).toHaveLength(3);

    const backup = JSON.parse(exportAllBackupJson(store, [{ path: "notes.md", content: "hi", updatedAt: 1 }]));
    expect(backup.chats).toHaveLength(1);
    expect(backup.workspace).toEqual([{ path: "notes.md", content: "hi", updatedAt: 1 }]);
  });
});

describe("remote session offline read-only cache", () => {
  it("hydrates cached messages when offline and refreshes cache when online", async () => {
    const cache = new MemoryRemoteCache();
    cache.put({
      machineId: "mac-1",
      sessionId: "sess-1",
      title: "Refactor auth",
      messages: [
        { id: "m1", role: "user", text: "Fix login" },
        { id: "m2", role: "assistant", text: "Done fixing login." },
      ],
      updatedAt: 1234,
    });

    const linkState = createStore({ status: "offline" as "offline" | "online", roles: ["full" as const] });
    let shouldFail = true;
    const fakeLink = {
      machine: { id: "mac-1", name: "Mac Studio", kind: "desktop", deviceId: "d1", endpoints: [], publicKey: "" },
      state: linkState,
      supports: () => false,
      listen: () => () => undefined,
      noteWaiting: () => undefined,
      call: async () => {
        if (shouldFail) throw new Error("offline");
        return {
          session: { id: "sess-1", title: "Refactor auth v2", projectId: null, pinned: false, archived: false, revision: "r2", readOnly: false, status: "idle", updatedAt: new Date().toISOString() },
          messages: { items: [{ id: "m1", role: "user", text: "Fix login" }, { id: "m2", role: "assistant", text: "Synced fresh response." }], nextCursor: null },
          activeTurnId: null,
          waiting: null,
          queue: [],
          liveText: null,
          modelLabel: null,
          thinking: null,
          toolApproval: null,
          proposal: null,
          input: null,
          confirmation: null,
        };
      },
    } as unknown as MachineLink;

    const conv = new RemoteConversation(fakeLink, "sess-1", cache);
    const close = conv.open();

    // Immediately hydrated from offline cache without blocking on network.
    expect(conv.state.get().phase).toBe("ready");
    expect(conv.state.get().offlineCache).toBe(true);
    expect(conv.state.get().messages.map((m) => m.text)).toEqual(["Fix login", "Done fixing login."]);

    // Let the initial offline refresh attempt settle, then reconnect and refresh.
    await Promise.resolve();
    await Promise.resolve();
    shouldFail = false;
    linkState.set({ status: "online", roles: ["full"] });
    await conv.refresh();

    await vi.waitFor(() => expect(conv.state.get().offlineCache).toBe(false));
    expect(conv.state.get().messages.at(-1)?.text).toBe("Synced fresh response.");
    expect(cache.get("mac-1", "sess-1")?.messages.at(-1)?.text).toBe("Synced fresh response.");

    close();
  });

  it("strips bulky toolResult payloads in compactRemoteSnapshot", () => {
    const slim = compactRemoteSnapshot({
      machineId: "m",
      sessionId: "s",
      title: "t",
      messages: [{ id: "1", role: "tool", text: "ok", toolName: "Read", toolResult: { huge: "x".repeat(50_000) } }],
      updatedAt: 1,
    });
    expect(slim.messages[0]).not.toHaveProperty("toolResult");
  });
});
