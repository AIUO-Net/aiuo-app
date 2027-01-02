import { describe, expect, it, vi } from "vitest";

import {
  createBackgroundGuard,
  createBackgroundLifecycleController,
  type ActiveLocalSummary,
  type NativeBackgroundSessionAdapter,
} from "@/lib/background-guard";
import { LocalConversation } from "@/models/local-conversation";
import type { StreamFetch } from "@/models/service";
import { MemoryWorkspace } from "@/models/tools";
import type { Chat, ChatMessage, ChatStore, Provider } from "@/models/types";

const encoder = new TextEncoder();

function sseStream(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

function memoryStore(): ChatStore {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, ChatMessage[]>();
  return {
    chats: () => [...chats.values()],
    chat: (id) => chats.get(id) ?? null,
    save: (chat) => void chats.set(chat.id, chat),
    remove: (id) => void chats.delete(id),
    messages: (id) => messages.get(id) ?? [],
    append: (id, message) => void messages.set(id, [...(messages.get(id) ?? []), message]),
  };
}

describe("createBackgroundGuard", () => {
  const formatCopy = (summary: ActiveLocalSummary) => ({
    title: summary.busyCount > 1 ? `${summary.busyCount} tasks` : summary.firstTitle || "Running",
    body: summary.waitingCount > 0 ? "Waiting" : "Active",
  });

  it("begins when busy, updates when copy changes, and ends when idle", async () => {
    const adapter: NativeBackgroundSessionAdapter = {
      begin: vi.fn(async () => ({ ok: true })),
      update: vi.fn(async () => ({ ok: true })),
      end: vi.fn(async () => ({ ok: true })),
    };
    const guard = createBackgroundGuard(adapter, formatCopy);

    guard.sync({ busyCount: 0, waitingCount: 0, firstTitle: "" });
    expect(adapter.begin).not.toHaveBeenCalled();

    guard.sync({ busyCount: 1, waitingCount: 0, firstTitle: "Refactor" });
    expect(adapter.begin).toHaveBeenCalledTimes(1);
    expect(adapter.begin).toHaveBeenCalledWith("Refactor", "Active");

    // Duplicate state does not spam native bridge.
    guard.sync({ busyCount: 1, waitingCount: 0, firstTitle: "Refactor" });
    expect(adapter.update).not.toHaveBeenCalled();

    // Waiting approval updates the ongoing notification copy.
    guard.sync({ busyCount: 1, waitingCount: 1, firstTitle: "Refactor" });
    expect(adapter.update).toHaveBeenCalledWith("Refactor", "Waiting");

    // Dropping to idle tears down immediately.
    guard.sync({ busyCount: 0, waitingCount: 0, firstTitle: "" });
    expect(adapter.end).toHaveBeenCalledTimes(1);
  });

  it("re-arms on foreground after expiration or failed background begin", async () => {
    let ok = false;
    const adapter: NativeBackgroundSessionAdapter = {
      begin: vi.fn(async () => ({ ok })),
      update: vi.fn(async () => ({ ok: true })),
      end: vi.fn(async () => ({ ok: true })),
    };
    const guard = createBackgroundGuard(adapter, formatCopy);

    guard.sync({ busyCount: 1, waitingCount: 0, firstTitle: "Task A" });
    await Promise.resolve();
    expect(adapter.begin).toHaveBeenCalledTimes(1);

    // Returning to foreground retries begin when previous begin failed.
    ok = true;
    guard.onForeground();
    await Promise.resolve();
    expect(adapter.begin).toHaveBeenCalledTimes(2);

    // If OS signals expiration while active, returning to foreground re-arms again.
    guard.onExpiring();
    guard.onForeground();
    await Promise.resolve();
    expect(adapter.begin).toHaveBeenCalledTimes(3);

    guard.dispose();
    expect(adapter.end).toHaveBeenCalledTimes(1);
  });
});

describe("LocalConversation background interruption resilience", () => {
  const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
  const chat: Chat = { id: "c1", title: "Background test", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0 };

  it("pauses and resumes cleanly when OS cuts the stream in background", async () => {
    const store = memoryStore();
    const lifecycle = createBackgroundLifecycleController({ initialState: "active" });
    let attempts = 0;

    const mockFetch: StreamFetch = async () => {
      attempts += 1;
      if (attempts === 1) {
        lifecycle.setAppState("background");
        throw new TypeError("Software caused connection abort");
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Completed after resume" }, finish_reason: "stop" }] })}\n\n`,
          "data: [DONE]\n\n",
        ]),
      };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      lifecycle,
    });

    const sending = talk.send("Long task");
    await vi.waitFor(() => expect(talk.state.get().step?.name).toBe("BackgroundResume"));
    expect(talk.busy).toBe(true);
    expect(talk.state.get().error).toBeNull();

    // User switches back to the app -> automatically resumes and finishes without error.
    lifecycle.setAppState("active");
    await sending;

    expect(attempts).toBe(2);
    expect(talk.busy).toBe(false);
    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c1").at(-1)).toMatchObject({ role: "assistant", text: "Completed after resume" });
  });

  it("pauses between multi-step agent rounds when OS background time is expiring", async () => {
    const store = memoryStore();
    const workspace = new MemoryWorkspace();
    workspace.write("notes.txt", "hello world");
    const lifecycle = createBackgroundLifecycleController({ initialState: "active" });
    let calls = 0;

    const mockFetch: StreamFetch = async () => {
      calls += 1;
      if (calls === 1) {
        lifecycle.setAppState("background");
        lifecycle.notifyExpiring();
        return {
          ok: true,
          status: 200,
          text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "tc1", function: { name: "Read", arguments: '{"path":"notes.txt"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Read notes.txt: hello world" }, finish_reason: "stop" }] })}\n\n`,
          "data: [DONE]\n\n",
        ]),
      };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      lifecycle,
      agent: {
        workspace,
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
        defaultApprovalPolicy: () => "tiered",
      },
    });

    const sending = talk.send("Read notes.txt");
    await vi.waitFor(() => expect(talk.state.get().step?.name).toBe("BackgroundResume"));
    expect(calls).toBe(1);

    lifecycle.setAppState("active");
    await sending;

    expect(calls).toBe(2);
    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c1").at(-1)?.text).toBe("Read notes.txt: hello world");
  });

  it("preserves partial streamed text if user stops while waiting for foreground resume", async () => {
    const store = memoryStore();
    const lifecycle = createBackgroundLifecycleController({ initialState: "active" });

    const mockFetch: StreamFetch = async () => {
      let sent = false;
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!sent) {
              sent = true;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Partial answer" } }] })}\n\n`));
              return;
            }
            lifecycle.setAppState("background");
            controller.error(new Error("Connection reset by peer"));
          },
        }),
      };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      lifecycle,
    });

    const sending = talk.send("Write a draft");
    await vi.waitFor(() => expect(talk.state.get().step?.name).toBe("BackgroundResume"));
    expect(talk.state.get().live).toBe("Partial answer");

    talk.stop();
    await sending;

    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c1").at(-1)).toMatchObject({ role: "assistant", text: "Partial answer", end: "stopped" });
  });

  it("fails immediately on foreground network errors while preserving any partial text", async () => {
    const store = memoryStore();
    const lifecycle = createBackgroundLifecycleController({ initialState: "active" });
    let calls = 0;

    const mockFetch: StreamFetch = async () => {
      calls += 1;
      let sent = false;
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!sent) {
              sent = true;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Halfway" } }] })}\n\n`));
              return;
            }
            controller.error(new Error("ECONNRESET"));
          },
        }),
      };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      lifecycle,
    });

    await talk.send("Say hello");
    expect(calls).toBe(1);
    expect(talk.state.get().error).toEqual({ code: "NETWORK", message: "" });
    expect(store.messages("c1").at(-1)).toMatchObject({ role: "assistant", text: "Halfway", end: "stopped" });
  });

  it("retries WebFetch cleanly after a background network drop", async () => {
    const store = memoryStore();
    const workspace = new MemoryWorkspace();
    const lifecycle = createBackgroundLifecycleController({ initialState: "active" });
    let modelCalls = 0;
    let webCalls = 0;

    const mockFetch: StreamFetch = async (url) => {
      if (url === "https://example.com" || url === "https://example.com/") {
        webCalls += 1;
        if (webCalls === 1) {
          lifecycle.setAppState("background");
          throw new TypeError("Network request failed");
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => "text/plain" },
          text: async () => "fresh page content",
          body: null,
        };
      }
      modelCalls += 1;
      if (modelCalls === 1) {
        return {
          ok: true,
          status: 200,
          text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "wf1", function: { name: "WebFetch", arguments: '{"url":"https://example.com/"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Fetched successfully" }, finish_reason: "stop" }] })}\n\n`,
          "data: [DONE]\n\n",
        ]),
      };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      lifecycle,
      agent: {
        workspace,
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
        defaultApprovalPolicy: () => "auto",
      },
    });

    const sending = talk.send("Fetch example.com");
    await vi.waitFor(() => expect(talk.state.get().step?.name).toBe("BackgroundResume"));
    lifecycle.setAppState("active");
    await sending;

    expect(webCalls).toBe(2);
    expect(modelCalls).toBe(2);
    const toolMsg = store.messages("c1").find((m) => m.role === "tool");
    expect(toolMsg?.toolStatus).toBe("success");
    expect(toolMsg?.text).toContain("fresh page content");
    expect(store.messages("c1").at(-1)?.text).toBe("Fetched successfully");
  });
});
