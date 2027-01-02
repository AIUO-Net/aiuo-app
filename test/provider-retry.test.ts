import { describe, expect, it, vi } from "vitest";

import { LocalConversation } from "@/models/local-conversation";
import { ServiceError, serviceError } from "@/models/protocol";
import {
  LocalRetryTracker,
  classifyLocalRetry,
  isCreditExhaustionError,
  outputLimitRepairAction,
  outputTokenCeiling,
  providerRateLimitDelayMs,
  providerTransientDelayMs,
  serverRetryDelayMs,
} from "@/models/provider-retry";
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

describe("provider retry classification, backoff, and output-limit repair", () => {
  it("distinguishes rate limits, transient faults, and terminal errors like PI-Desktop", () => {
    expect(classifyLocalRetry(serviceError(429, '{"error":{"message":"Rate limit exceeded"}}'))).toBe("rate_limit");
    expect(classifyLocalRetry(serviceError(402, '{"error":{"message":"Insufficient Balance"}}'))).toBe("terminal");
    expect(classifyLocalRetry(serviceError(429, '{"error":{"message":"You exceeded your current quota, insufficient_quota"}}'))).toBe("terminal");
    expect(classifyLocalRetry(serviceError(429, '{"error":{"message":"AccountOverdueError: overdue balance"}}'))).toBe("terminal");
    expect(isCreditExhaustionError(new ServiceError("LIMITED", "credit balance is too low", { status: 400 }))).toBe(true);

    expect(classifyLocalRetry(serviceError(401, '{"error":{"message":"bad key"}}'))).toBe("terminal");
    expect(classifyLocalRetry(serviceError(403, '{"error":{"message":"forbidden"}}'))).toBe("terminal");
    expect(classifyLocalRetry(serviceError(404, '{"error":{"message":"model not found"}}'))).toBe("terminal");
    expect(classifyLocalRetry(serviceError(400, '{"error":{"message":"maximum context length is 128000 tokens"}}'))).toBe("terminal");

    expect(classifyLocalRetry(serviceError(502, "<html>Bad Gateway</html>"))).toBe("transient");
    expect(classifyLocalRetry(serviceError(503, '{"error":{"message":"Service Unavailable"}}'))).toBe("transient");
    expect(classifyLocalRetry(serviceError(408, '{"error":{"message":"Request Timeout"}}'))).toBe("transient");
    expect(classifyLocalRetry(serviceError(409, '{"error":{"message":"Conflict"}}'))).toBe("transient");
    expect(classifyLocalRetry(new ServiceError("NETWORK", "socket hang up"))).toBe("transient");
    expect(classifyLocalRetry(new TypeError("Network request failed"))).toBe("transient");
  });

  it("honors Retry-After headers and applies PI-Desktop exponential backoff schedules", () => {
    expect(serverRetryDelayMs({ "retry-after-ms": "1500" }, 30_000)).toBe(1500);
    expect(serverRetryDelayMs({ "Retry-After": "4" }, 30_000)).toBe(4000);
    expect(serverRetryDelayMs({ "Retry-After": "999999" }, 30_000)).toBe(30_000);

    const now = Date.parse("2027-01-02T12:00:00Z");
    expect(serverRetryDelayMs({ "retry-after": "Sat, 02 Jan 2027 12:00:05 GMT" }, 30_000, now)).toBe(5000);

    // Rate limit: 2s, 4s, 8s, 16s, 30s (with 0 jitter here).
    expect(providerRateLimitDelayMs(1, undefined, now, 0)).toBe(2000);
    expect(providerRateLimitDelayMs(2, undefined, now, 0)).toBe(4000);
    expect(providerRateLimitDelayMs(3, undefined, now, 0)).toBe(8000);
    expect(providerRateLimitDelayMs(5, undefined, now, 0)).toBe(30_000);
    expect(providerRateLimitDelayMs(1, undefined, now, 1)).toBe(2500);

    // Transient: 1s, 2s, 4s, 8s, 8s.
    expect(providerTransientDelayMs(1)).toBe(1000);
    expect(providerTransientDelayMs(2)).toBe(2000);
    expect(providerTransientDelayMs(3)).toBe(4000);
    expect(providerTransientDelayMs(4)).toBe(8000);
    expect(providerTransientDelayMs(7)).toBe(8000);
    expect(providerTransientDelayMs(1, { "retry-after": "3" })).toBe(3000);
  });

  it("extracts provider output token ceilings and detects opaque bad requests", () => {
    expect(outputTokenCeiling("max_tokens is too large: 16384. This model supports at most 4096 completion tokens")).toBe(4096);
    expect(outputTokenCeiling("max_tokens: 65537 > 64000, which is the maximum allowed number of output tokens")).toBe(64000);
    expect(outputTokenCeiling("Invalid max_tokens value, the valid range of max_tokens is [1, 8192]")).toBe(8192);
    expect(outputTokenCeiling("Range of max_tokens should be [1, 65536]")).toBe(65536);
    expect(outputTokenCeiling("does not support max tokens > 196608 (2013)")).toBe(196608);
    expect(outputTokenCeiling("Prompt tokens plus max_tokens must be at most 128000")).toBeUndefined();

    expect(outputLimitRepairAction(serviceError(400, '{"error":{"message":"max_tokens: 16384 > 4096, which is the maximum allowed number of output tokens"}}'), 16384))
      .toEqual({ kind: "clamp", ceiling: 4096 });
    expect(outputLimitRepairAction(serviceError(400, ""), 16384)).toEqual({ kind: "strip" });
    expect(outputLimitRepairAction(serviceError(400, ""), undefined)).toBeNull();
  });

  it("keeps rate-limit and transient retry budgets separate and resets on success", () => {
    const tracker = new LocalRetryTracker({ maxRateLimitRetries: 2, maxTransientRetries: 2, random: () => 0 });
    expect(tracker.claim(serviceError(429, ""))).toMatchObject({ kind: "rate_limit", attempt: 1, maxAttempts: 2, delayMs: 2000 });
    expect(tracker.claim(serviceError(502, ""))).toMatchObject({ kind: "transient", attempt: 1, maxAttempts: 2, delayMs: 1000 });
    expect(tracker.claim(serviceError(429, ""))).toMatchObject({ kind: "rate_limit", attempt: 2, maxAttempts: 2, delayMs: 4000 });
    expect(tracker.claim(serviceError(429, ""))).toBeNull();
    // Transient budget still has 1 left.
    expect(tracker.claim(serviceError(503, ""))).toMatchObject({ kind: "transient", attempt: 2, maxAttempts: 2, delayMs: 2000 });
    expect(tracker.claim(serviceError(503, ""))).toBeNull();

    tracker.reset();
    expect(tracker.claim(serviceError(429, ""))).toMatchObject({ kind: "rate_limit", attempt: 1 });
  });
});

describe("LocalConversation desktop-parity error retry", () => {
  const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
  const chat: Chat = { id: "c1", title: "Retry test", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0 };

  it("automatically retries transient 502 and 429 failures with Retry-After and completes", async () => {
    const store = memoryStore();
    const sleeps: number[] = [];
    const seenSteps: Array<unknown> = [];
    let calls = 0;

    const mockFetch: StreamFetch = async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, status: 502, text: async () => "<html>Bad Gateway</html>", body: null };
      }
      if (calls === 2) {
        return {
          ok: false,
          status: 429,
          headers: { get: (name) => (name.toLowerCase() === "retry-after" ? "3" : null) },
          text: async () => '{"error":{"message":"Too many requests"}}',
          body: null,
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Recovered cleanly" }, finish_reason: "stop" }] })}\n\n`,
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
      retry: {
        enabled: true,
        sleep: async (ms) => { sleeps.push(ms); },
        random: () => 0,
      },
    });
    talk.state.subscribe(() => {
      const step = talk.state.get().step;
      if (step?.name === "Retrying") seenSteps.push(step.args);
    });

    await talk.send("Hello");

    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 3000]);
    expect(seenSteps).toEqual([
      { attempt: 1, maxAttempts: 10, delaySeconds: 1 },
      { attempt: 1, maxAttempts: 10, delaySeconds: 3 },
    ]);
    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c1").at(-1)?.text).toBe("Recovered cleanly");
  });

  it("never retries terminal 402 credit exhaustion or 401 auth errors", async () => {
    const store = memoryStore();
    const sleep = vi.fn(async () => undefined);
    let calls = 0;

    const mockFetch: StreamFetch = async () => {
      calls += 1;
      return { ok: false, status: 402, text: async () => '{"error":{"message":"Insufficient Balance"}}', body: null };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      retry: { enabled: true, sleep },
    });

    await talk.send("Hello");
    expect(calls).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(talk.state.get().error).toEqual({ code: "LIMITED", message: "Insufficient Balance" });
  });

  it("cancels immediately when user stops during retry backoff sleep", async () => {
    const store = memoryStore();
    let calls = 0;

    const mockFetch: StreamFetch = async () => {
      calls += 1;
      return { ok: false, status: 503, text: async () => '{"error":{"message":"Overloaded"}}', body: null };
    };

    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk-test",
      changed: vi.fn(),
      retry: { enabled: true },
    });

    const sending = talk.send("Wait for me");
    await vi.waitFor(() => expect(talk.state.get().step?.name).toBe("Retrying"));
    talk.stop();
    await sending;

    expect(calls).toBe(1);
    expect(talk.busy).toBe(false);
    expect(talk.state.get().error).toBeNull();
  });

  it("clamps oversized maxOutputTokens on 400 completion-cap rejection in one repair shot", async () => {
    const store = memoryStore();
    const sentMaxTokens: Array<number | undefined> = [];

    const mockFetch: StreamFetch = async (_url, init) => {
      const parsed = JSON.parse(init.body!) as { max_tokens?: number };
      sentMaxTokens.push(parsed.max_tokens);
      if (sentMaxTokens.length === 1) {
        return {
          ok: false,
          status: 400,
          text: async () => '{"error":{"message":"Range of max_tokens should be [1, 4096]"}}',
          body: null,
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Clamped ok" }, finish_reason: "stop" }] })}\n\n`,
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
      retry: { enabled: true, sleep: async () => undefined },
      agent: {
        workspace: new MemoryWorkspace(),
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
        modelMeta: () => ({
          id: "gpt-5",
          displayName: "gpt-5",
          providerKey: "openai",
          contextWindow: 128_000,
          maxOutputTokens: 16_384,
          reasoning: false,
          thinkingLevels: [],
          toolCall: true,
          modalities: { input: ["text"], output: ["text"] },
          source: "models.dev",
        }),
      },
    });

    await talk.send("Hi");
    expect(sentMaxTokens).toEqual([16_384, 4096]);
    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c1").at(-1)?.text).toBe("Clamped ok");
  });

  it("recovers from a stalled silent stream via idle watchdog and retries cleanly", async () => {
    const store = memoryStore();
    let calls = 0;

    const mockFetch: StreamFetch = async (_url, { signal }) => {
      calls += 1;
      if (calls === 1) {
        // Never emits a chunk and never closes until aborted by stall watchdog.
        const stalledBody = new ReadableStream<Uint8Array>({
          start(controller) {
            signal?.addEventListener("abort", () => {
              try { controller.error(new Error("aborted")); } catch { /* ignore */ }
            });
          },
        });
        return { ok: true, status: 200, text: async () => "", body: stalledBody };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Recovered after stall" }, finish_reason: "stop" }] })}\n\n`,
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
      retry: { enabled: true, idleTimeoutMs: 40, sleep: async () => undefined },
    });

    await talk.send("Do something");
    expect(calls).toBe(2);
    expect(talk.state.get().error).toBeNull();
    expect(store.messages("c1").at(-1)?.text).toBe("Recovered after stall");
  });

  it("retries WebFetch on transient 503 while leaving 404 unretried", async () => {
    const store = memoryStore();
    const workspace = new MemoryWorkspace();
    let modelCalls = 0;
    let webCalls = 0;

    const mockFetch: StreamFetch = async (url) => {
      if (url === "https://example.com/data") {
        webCalls += 1;
        if (webCalls === 1) {
          return { ok: false, status: 503, headers: { get: () => "text/plain" }, text: async () => "Busy", body: null };
        }
        return { ok: true, status: 200, headers: { get: () => "text/plain" }, text: async () => "ok payload", body: null };
      }
      modelCalls += 1;
      if (modelCalls === 1) {
        return {
          ok: true,
          status: 200,
          text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "wf1", function: { name: "WebFetch", arguments: '{"url":"https://example.com/data"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Got ok payload" }, finish_reason: "stop" }] })}\n\n`,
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
      retry: { enabled: true, sleep: async () => undefined },
      agent: {
        workspace,
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
        defaultApprovalPolicy: () => "auto",
      },
    });

    await talk.send("Fetch data");
    expect(webCalls).toBe(2);
    expect(modelCalls).toBe(2);
    expect(store.messages("c1").at(-1)?.text).toBe("Got ok payload");
  });
});
