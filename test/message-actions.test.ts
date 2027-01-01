import { describe, expect, it, vi } from "vitest";

import { createStore } from "@/lib/store";
import type { MachineLink } from "@/machines/link";
import { RemoteConversation } from "@/machines/remote-conversation";
import { LocalConversation } from "@/models/local-conversation";
import type { StreamFetch } from "@/models/service";
import { MemoryWorkspace } from "@/models/tools";
import type { Chat, ChatMessage, ChatStore, Provider } from "@/models/types";

const encoder = new TextEncoder();

function sseReply(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\n`));
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
}

function fullMemoryStore(): ChatStore {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, Array<ChatMessage & { seq: number }>>();
  let seq = 1;
  return {
    chats: (opts) => [...chats.values()].filter((c) => Boolean(c.archived) === Boolean(opts?.archived)),
    chat: (id) => chats.get(id) ?? null,
    save: (chat) => void chats.set(chat.id, chat),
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
    truncateFrom(chatId, messageId) {
      const list = messages.get(chatId) ?? [];
      const idx = list.findIndex((m) => m.id === messageId);
      if (idx < 0) return false;
      messages.set(chatId, list.slice(0, idx));
      return true;
    },
    deleteMessage(chatId, messageId) {
      const list = messages.get(chatId) ?? [];
      const start = list.findIndex((m) => m.id === messageId);
      if (start < 0) return false;
      let end = start + 1;
      if (list[start]!.role === "user") {
        while (end < list.length && list[end]!.role !== "user") end += 1;
      }
      messages.set(chatId, [...list.slice(0, start), ...list.slice(end)]);
      return true;
    },
    fork(sourceChatId, targetChatId, title, throughMessageId) {
      const src = chats.get(sourceChatId);
      if (!src) return null;
      const list = messages.get(sourceChatId) ?? [];
      let slice = list;
      if (throughMessageId) {
        const idx = list.findIndex((m) => m.id === throughMessageId);
        if (idx < 0) return null;
        slice = list.slice(0, idx + 1);
      }
      const forked: Chat = { ...src, id: targetChatId, title: title ?? `${src.title} (Fork)`, updatedAt: Date.now() };
      chats.set(targetChatId, forked);
      messages.set(targetChatId, slice.map((m) => ({ ...m, id: `fork_${m.id}`, seq: seq++ })));
      return forked;
    },
  };
}

describe("LocalConversation desktop-parity message actions", () => {
  const provider: Provider = { id: "p1", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };

  function setupLocal(replies: string[]) {
    const store = fullMemoryStore();
    const chat: Chat = { id: "c1", title: "Turn 1", model: { providerId: "p1", modelId: "gpt-5" }, updatedAt: 1 };
    store.save(chat);
    store.append("c1", { id: "u1", role: "user", text: "first prompt", createdAt: 1 });
    store.append("c1", { id: "t1", role: "tool", text: "read output", toolName: "Read", toolCallId: "tc1", createdAt: 2 });
    store.append("c1", { id: "a1", role: "assistant", text: "first answer", createdAt: 3 });
    store.append("c1", { id: "u2", role: "user", text: "second prompt", createdAt: 4 });
    store.append("c1", { id: "a2", role: "assistant", text: "second answer", createdAt: 5 });

    const queue = [...replies];
    const seenPrompts: string[] = [];
    const fetch: StreamFetch = async (_url, init) => {
      const body = JSON.parse(String(init.body));
      const lastUser = [...body.messages].reverse().find((m: { role: string }) => m.role === "user");
      seenPrompts.push(lastUser?.content ?? "");
      return { ok: true, status: 200, text: async () => "", body: sseReply(queue.shift() ?? "ok") };
    };
    const talk = new LocalConversation(chat, {
      store,
      fetch,
      provider: () => provider,
      key: async () => "sk",
      changed: vi.fn(),
      agent: { workspace: new MemoryWorkspace(), mcpServers: () => [], mcpSecret: async () => "", skills: () => [] },
    });
    return { store, talk, seenPrompts };
  }

  it("edits a user message, truncates all following turns, and resends", async () => {
    const { store, talk, seenPrompts } = setupLocal(["revised answer"]);
    const ok = await talk.editMessage("u1", "revised first prompt");
    expect(ok).toBe(true);
    expect(seenPrompts).toEqual(["revised first prompt"]);
    const msgs = store.messages("c1");
    expect(msgs.map((m) => [m.role, m.text])).toEqual([
      ["user", "revised first prompt"],
      ["assistant", "revised answer"],
    ]);
    expect(talk.state.get().chat.title).toBe("revised first prompt");
  });

  it("regenerates an assistant answer by truncating from its originating user prompt", async () => {
    const { store, talk, seenPrompts } = setupLocal(["fresh first answer"]);
    const ok = await talk.regenerate("a1");
    expect(ok).toBe(true);
    expect(seenPrompts).toEqual(["first prompt"]);
    const msgs = store.messages("c1");
    expect(msgs.map((m) => [m.role, m.text])).toEqual([
      ["user", "first prompt"],
      ["assistant", "fresh first answer"],
    ]);
  });

  it("deletes a user prompt and its replies while preserving subsequent turns", () => {
    const { store, talk } = setupLocal([]);
    const ok = talk.deleteMessage("u1");
    expect(ok).toBe(true);
    const msgs = store.messages("c1");
    expect(msgs.map((m) => m.id)).toEqual(["u2", "a2"]);
    expect(talk.state.get().messages.map((m) => m.id)).toEqual(["u2", "a2"]);
  });

  it("forks up through a specific assistant reply", () => {
    const { store } = setupLocal([]);
    const forked = store.fork!("c1", "c2", "Turn 1（分支）", "a1");
    expect(forked?.title).toBe("Turn 1（分支）");
    expect(store.messages("c2").map((m) => m.text)).toEqual(["first prompt", "read output", "first answer"]);
  });
});

describe("RemoteConversation desktop-parity message actions", () => {
  function setupRemote() {
    let hostMessages: Array<{ id: string; role: "user" | "assistant" | "tool"; text: string; command?: string; steering?: boolean; sessionMessage?: boolean }> = [
      { id: "u1", role: "user", text: "expanded slash body", command: "/plan build it" },
      { id: "t1", role: "tool", text: "Read" },
      { id: "u_steer", role: "user", text: "keep it short", steering: true },
      { id: "a1", role: "assistant", text: "first reply" },
      { id: "u2", role: "user", text: "second question" },
      { id: "a2", role: "assistant", text: "second reply" },
    ];
    const deletedIds: string[] = [];
    const sentTexts: string[] = [];
    const forkCalls: Array<{ sessionId: string; options?: unknown }> = [];

    const link = {
      machine: { id: "m1" },
      state: createStore({ status: "online" as const, version: "1", roles: ["controller"], loaded: true, sessions: [], nextCursor: null, waiting: {} }),
      supports: (op: string) => op === "session/deleteMessage" || op === "session/fork" || op === "session/attach",
      listen: () => () => undefined,
      noteWaiting: vi.fn(),
      forkSession: async (sessionId: string, options?: unknown) => {
        forkCalls.push({ sessionId, options });
        return "forked_remote";
      },
      call: async (op: string, params: Record<string, unknown>) => {
        if (op === "session/conversation") {
          return {
            session: { id: "s1", title: "Remote", revision: "1", archived: false, pinned: false, readOnly: false },
            messages: { items: hostMessages, nextCursor: null },
            queue: [],
            activeTurnId: null,
            waiting: null,
          };
        }
        if (op === "session/attach") {
          return {
            snapshot: {
              hasMoreHistory: false,
              items: hostMessages.map((m) => ({
                id: m.id,
                itemType: m.role === "tool" ? "tool" : "message",
                status: "completed",
                createdAt: "2027-01-01T00:00:00Z",
                content: {
                  id: m.id,
                  role: m.role,
                  content: m.text,
                  ...(m.command ? { command: m.command } : {}),
                  ...(m.steering ? { steering: true } : {}),
                  ...(m.sessionMessage ? { sessionMessage: { kind: "task" } } : {}),
                },
              })),
            },
          };
        }
        if (op === "session/deleteMessage") {
          const id = String(params.messageId);
          deletedIds.push(id);
          const start = hostMessages.findIndex((m) => m.id === id);
          if (start < 0) return { ok: true, deleted: false, deletedCount: 0 };
          let end = start + 1;
          if (hostMessages[start]!.role === "user") {
            while (end < hostMessages.length && hostMessages[end]!.role !== "user") end += 1;
          }
          hostMessages = [...hostMessages.slice(0, start), ...hostMessages.slice(end)];
          return { ok: true, deleted: true, deletedCount: end - start };
        }
        if (op === "turn/start") {
          const input = params.input as { text: string; messageId: string };
          sentTexts.push(input.text);
          hostMessages = [...hostMessages, { id: input.messageId, role: "user", text: input.text }];
          return { accepted: true, turn: { id: "turn_new", status: "running" } };
        }
        throw new Error(`Unexpected op ${op}`);
      },
    } as unknown as MachineLink;

    const conv = new RemoteConversation(link, "s1", null);
    return { conv, deletedIds, sentTexts, forkCalls, getHostMessages: () => hostMessages };
  }

  it("edits a remote user message by truncating all turns from it onwards and sending new text", async () => {
    const { conv, deletedIds, sentTexts, getHostMessages } = setupRemote();
    await conv.refresh();
    const ok = await conv.editMessage("u1", "edited prompt");
    expect(ok).toBe(true);
    // Deletes user prompts from the tail back to the target message.
    expect(deletedIds).toEqual(["u2", "u_steer", "u1"]);
    expect(sentTexts).toEqual(["edited prompt"]);
    expect(getHostMessages().map((m) => m.text)).toEqual(["edited prompt"]);
  });

  it("regenerates a remote assistant answer skipping steering prompts and preserving slash command", async () => {
    const { conv, deletedIds, sentTexts } = setupRemote();
    await conv.refresh();
    const ok = await conv.regenerate("a1");
    expect(ok).toBe(true);
    expect(deletedIds).toEqual(["u2", "u_steer", "u1"]);
    expect(sentTexts).toEqual(["/plan build it"]);
  });

  it("deletes a single remote user turn while keeping later turns", async () => {
    const { conv, deletedIds, getHostMessages } = setupRemote();
    await conv.refresh();
    const ok = await conv.deleteMessage("u1");
    expect(ok).toBe(true);
    expect(deletedIds).toEqual(["u1"]);
    // u_steer is a separate user row in host-core, so u1 + t1 are removed while u_steer..a2 remain.
    expect(getHostMessages().map((m) => m.id)).toEqual(["u_steer", "a1", "u2", "a2"]);
  });

  it("forks from a specific remote assistant message via throughMessageId", async () => {
    const { conv, forkCalls } = setupRemote();
    const nextId = await conv.fork({ title: "Remote（分支）", throughMessageId: "a1" });
    expect(nextId).toBe("forked_remote");
    expect(forkCalls).toEqual([{ sessionId: "s1", options: { title: "Remote（分支）", throughMessageId: "a1" } }]);
  });
});
