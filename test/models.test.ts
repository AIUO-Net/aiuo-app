import { describe, expect, it, vi } from "vitest";

import { LocalConversation, titleOf } from "@/models/local-conversation";
import { ServiceError, chatRequest, eventData, modelsRequest, readBaseUrl, readModels, readPiece, serviceError } from "@/models/protocol";
import type { StreamFetch } from "@/models/service";
import type { Chat, ChatMessage, ChatStore, Provider } from "@/models/types";

const openai = { protocol: "openai" as const, baseUrl: "https://api.example.com/v1" };
const anthropic = { protocol: "anthropic" as const, baseUrl: "https://api.anthropic.com" };

describe("service addresses", () => {
  it("adds the version people leave out", () => {
    expect(chatRequest({ ...openai, baseUrl: "https://api.example.com" }, "k", "m", []).url).toBe("https://api.example.com/v1/chat/completions");
    expect(chatRequest(openai, "k", "m", []).url).toBe("https://api.example.com/v1/chat/completions");
    expect(chatRequest({ ...openai, baseUrl: "https://host/api/paas/v4" }, "k", "m", []).url).toBe("https://host/api/paas/v4/chat/completions");
    expect(chatRequest(anthropic, "k", "m", []).url).toBe("https://api.anthropic.com/v1/messages");
    expect(modelsRequest({ ...anthropic, baseUrl: "https://proxy.example/anthropic/v1" }, "k").url).toBe("https://proxy.example/anthropic/v1/models?limit=1000");
  });

  it("allows plain HTTP only on the user's own network", () => {
    for (const url of ["http://192.168.5.13:1314", "http://10.0.0.2/v1", "http://mac-mini.local:11434/v1", "http://localhost:11434", "http://100.101.1.2"]) {
      expect(readBaseUrl(url), url).toHaveProperty("url");
    }
    for (const url of ["http://api.example.com/v1", "http://8.8.8.8", "http://172.32.0.1", "http://192.168.1.1.evil.test"]) {
      expect(readBaseUrl(url), url).toEqual({ problem: "insecure" });
    }
    expect(readBaseUrl("api.example.com")).toEqual({ problem: "format" });
    expect(readBaseUrl(" https://API.Example.com/v1/ ")).toEqual({ url: "https://api.example.com/v1" });
    // Punctuation of a Chinese keyboard, and no way around the rule above.
    expect(readBaseUrl("https：／／api。example。com／v1／")).toEqual({ url: "https://api.example.com/v1" });
    expect(readBaseUrl("http：／／api。example。com／v1")).toEqual({ problem: "insecure" });
  });

  it("sends the key the way each protocol expects, and none when there is none", () => {
    expect(chatRequest(openai, "secret", "m", []).headers.Authorization).toBe("Bearer secret");
    expect(chatRequest(anthropic, "secret", "m", []).headers["x-api-key"]).toBe("secret");
    expect(chatRequest(openai, "", "m", []).headers).not.toHaveProperty("Authorization");
  });
});

describe("answers", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const read = async (parts: Uint8Array[]) => {
    const found: string[] = [];
    for await (const data of eventData((async function* () { yield* parts; })())) found.push(data);
    return found;
  };

  it("reads events however the network cuts them", async () => {
    const stream = bytes('event: x\r\ndata: {"a":"你好"}\r\n\r\n: ping\n\ndata: one\ndata: two\n\ndata: [DONE]');
    const expected = ['{"a":"你好"}', "one\ntwo", "[DONE]"];
    expect(await read([stream])).toEqual(expected);
    expect(await read([...stream].map((byte) => Uint8Array.of(byte)))).toEqual(expected);
  });

  it("understands both protocols", () => {
    expect(readPiece("openai", '{"choices":[{"delta":{"content":"hi"}}]}')).toEqual({ text: "hi" });
    expect(readPiece("openai", '{"choices":[{"delta":{},"finish_reason":"length"}]}')).toEqual({ end: "length" });
    expect(readPiece("openai", '{"choices":[],"usage":{}}')).toEqual({});
    expect(readPiece("openai", "[DONE]")).toEqual({ end: "stop" });
    expect(readPiece("anthropic", '{"type":"content_block_delta","delta":{"type":"text_delta","text":"hi"}}')).toEqual({ text: "hi" });
    expect(readPiece("anthropic", '{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hm"}}')).toEqual({});
    expect(readPiece("anthropic", '{"type":"message_delta","delta":{"stop_reason":"max_tokens"}}')).toEqual({ end: "length" });
    expect(readPiece("anthropic", '{"type":"message_stop"}')).toEqual({ end: "stop" });
    expect(() => readPiece("anthropic", '{"type":"error","error":{"message":"Overloaded"}}')).toThrow("Overloaded");
  });

  it("explains a refusal with the service's own words", () => {
    expect(serviceError(401, '{"error":{"message":"bad key"}}')).toMatchObject({ code: "KEY_REJECTED", message: "bad key" });
    expect(serviceError(402, '{"error":{"message":"Insufficient Balance"}}')).toMatchObject({ code: "LIMITED", message: "Insufficient Balance" });
    expect(serviceError(502, "<html>")).toMatchObject({ code: "SERVICE_DOWN", message: "" });
    expect(readModels({ data: [{ id: "a" }, { id: "a" }, { name: "x" }, { id: "b" }] })).toEqual(["a", "b"]);
    expect(readModels({ nothing: true })).toEqual([]);
  });
});

function memoryStore(): ChatStore {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, ChatMessage[]>();
  return {
    chats: () => [...chats.values()], chat: (id) => chats.get(id) ?? null, save: (chat) => void chats.set(chat.id, chat),
    remove: (id) => void chats.delete(id), messages: (id) => messages.get(id) ?? [],
    append: (id, message) => void messages.set(id, [...(messages.get(id) ?? []), message]),
  };
}

describe("a conversation on the phone", () => {
  const provider: Provider = { id: "p", name: "P", ...openai, models: ["m"] };
  const chat: Chat = { id: "c", title: "", model: { providerId: "p", modelId: "m" }, updatedAt: 0 };
  const sse = (texts: string[], close = true) => new ReadableStream<Uint8Array>({
    start(controller) {
      for (const content of texts) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`));
      if (close) controller.close();
    },
  });
  const setup = (fetch: StreamFetch, known: Provider | null = provider) => {
    const store = memoryStore();
    const changed = vi.fn();
    return { store, changed, talk: new LocalConversation(chat, { store, fetch, provider: () => known, key: async () => "secret", changed }) };
  };

  it("streams an answer, keeps it and names the conversation", async () => {
    const requests: string[] = [];
    const { store, talk } = setup(async (_url, { body }) => { requests.push(body!); return { ok: true, status: 200, text: async () => "", body: sse(["你", "好"]) }; });
    const seen: Array<string | null> = [];
    talk.state.subscribe(() => seen.push(talk.state.get().live));
    await talk.send("第一行\n第二行");
    expect(seen).toEqual(expect.arrayContaining(["", "你", "你好", null]));
    expect(store.messages("c").map(({ role, text }) => [role, text])).toEqual([["user", "第一行\n第二行"], ["assistant", "你好"]]);
    expect(store.chat("c")?.title).toBe("第一行");
    await talk.send("again");
    expect(JSON.parse(requests[1]!).messages).toHaveLength(3);
    expect(store.chat("c")?.title).toBe("第一行");
  });

  it("keeps the question when the service refuses, and answers it on retry", async () => {
    let fail = true;
    const { store, talk } = setup(async () => (fail
      ? { ok: false, status: 429, text: async () => '{"error":{"message":"slow down"}}', body: null }
      : { ok: true, status: 200, text: async () => "", body: sse(["ok"]) }));
    await talk.send("q");
    expect(talk.state.get()).toMatchObject({ live: null, error: { code: "LIMITED", message: "slow down" } });
    fail = false;
    await talk.retry();
    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c").map(({ text }) => text)).toEqual(["q", "ok"]);
  });

  it("keeps what was written when the reader stops it", async () => {
    const { store, talk } = setup(async (_url, { signal }) => {
      const body = sse(["half"], false);
      return { ok: true, status: 200, text: async () => "", body: body.pipeThrough(new TransformStream(), { signal }) };
    });
    const sending = talk.send("q");
    await vi.waitFor(() => expect(talk.state.get().live).toBe("half"));
    expect(talk.busy).toBe(true);
    talk.stop();
    await sending;
    expect(store.messages("c").at(-1)).toMatchObject({ role: "assistant", text: "half", end: "stopped" });
    expect(talk.state.get().error).toBeNull();
  });

  it("does not bring a deleted conversation back", async () => {
    const { store, talk } = setup(async (_url, { signal }) => (
      { ok: true, status: 200, text: async () => "", body: sse(["half"], false).pipeThrough(new TransformStream(), { signal }) }));
    const sending = talk.send("q");
    await vi.waitFor(() => expect(talk.state.get().live).toBe("half"));
    talk.dispose();
    store.remove("c");
    await sending;
    expect(store.chat("c")).toBeNull();
  });

  it("reports an unreachable service and a removed one", async () => {
    const offline = setup(async () => { throw new TypeError("Network request failed"); });
    await offline.talk.send("q");
    expect(offline.talk.state.get().error).toEqual({ code: "NETWORK", message: "" });
    const removed = setup(async () => { throw new ServiceError("NETWORK"); }, null);
    await removed.talk.send("q");
    expect(removed.talk.state.get().error).toEqual({ code: "NO_MODEL", message: "" });
  });

  it("pins and renames a conversation without changing its timestamp", () => {
    const { store, talk } = setup(async () => ({ ok: true, status: 200, text: async () => "", body: sse([]) }));
    talk.rename("Custom");
    expect(store.chat("c")).toMatchObject({ title: "Custom", updatedAt: 0 });
    talk.pin(true);
    expect(store.chat("c")).toMatchObject({ title: "Custom", pinned: true, updatedAt: 0 });
    talk.pin(false);
    expect(store.chat("c")).toMatchObject({ title: "Custom", pinned: false, updatedAt: 0 });
  });

  it("shortens long titles", () => expect(titleOf(`${"a".repeat(60)}\nb`)).toBe(`${"a".repeat(40)}…`));
});
