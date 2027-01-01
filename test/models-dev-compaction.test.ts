import { describe, expect, it, vi } from "vitest";

import {
  CompactionCircuitBreaker,
  admitCheckpoint,
  computeContextBudget,
  estimateContextUsage,
  estimateTextTokens,
  planCompaction,
  pruneOrphanToolResults,
} from "@/models/compaction";
import { LocalConversation } from "@/models/local-conversation";
import {
  ModelsDevCatalog,
  formatTokenCount,
  parseModelsDevPayload,
  thinkingLevelsFromModelsDev,
  type ModelsDevCacheStore,
  type ModelsDevSnapshot,
} from "@/models/models-dev";
import bundledModelsDev from "@/models/models-dev-snapshot.json";
import { StreamAccumulator, isContextOverflowError } from "@/models/protocol";
import type { StreamFetch } from "@/models/service";
import { MemoryWorkspace } from "@/models/tools";
import type { Chat, ChatMessage, ChatStore, Provider } from "@/models/types";

const encoder = new TextEncoder();

function sseText(text: string, usage?: Record<string, unknown>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }], ...(usage ? { usage } : {}) })}\n\n`));
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
}

function memoryChatStore(): ChatStore {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, ChatMessage[]>();
  return {
    chats: () => [...chats.values()],
    chat: (id) => chats.get(id) ?? null,
    save: (chat) => void chats.set(chat.id, chat),
    remove: (id) => { chats.delete(id); messages.delete(id); },
    messages: (id) => messages.get(id) ?? [],
    append: (id, message) => void messages.set(id, [...(messages.get(id) ?? []), message]),
  };
}

describe("models.dev catalog & lookup", () => {
  it("parses raw models.dev payload, reasoning levels, and persists to cache", async () => {
    let saved: ModelsDevSnapshot | null = null;
    const cache: ModelsDevCacheStore = {
      load: () => saved,
      save: (snap) => { saved = snap; },
      clear: () => { saved = null; },
    };
    const rawCatalog = {
      anthropic: {
        name: "Anthropic",
        models: {
          "claude-opus-4-6": {
            id: "claude-opus-4-6",
            name: "Claude Opus 4.6",
            reasoning: true,
            reasoning_options: [{ type: "effort", values: ["none", "low", "medium", "high", "max"] }],
            tool_call: true,
            modalities: { input: ["text", "image", "pdf"], output: ["text"] },
            limit: { context: 1_000_000, output: 128_000 },
            cost: { input: 5, output: 25 },
          },
        },
      },
      customlab: {
        name: "Custom Lab",
        models: {
          "tiny-chat-32k": {
            id: "tiny-chat-32k",
            name: "Tiny Chat 32K",
            reasoning: false,
            tool_call: false,
            limit: { context: 32_768, output: 4_096 },
          },
        },
      },
    };

    const parsed = parseModelsDevPayload(rawCatalog, 1000);
    expect(parsed.providerCount).toBe(2);
    expect(parsed.records).toHaveLength(2);
    expect(thinkingLevelsFromModelsDev(true, [{ type: "effort", values: ["none", "low", "high", "max"] }])).toEqual(["off", "low", "high", "max"]);

    const catalog = new ModelsDevCatalog(cache);
    // Builtin lookup works offline before refresh.
    expect(catalog.lookup("gpt-5.4").contextWindow).toBe(1_050_000);

    const mockFetch: StreamFetch = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(rawCatalog),
      body: null,
    });
    const res = await catalog.refresh(mockFetch);
    expect(res.modelCount).toBe(2);
    expect(cache.load()?.records).toHaveLength(2);

    // Strips vendor prefix and date suffix during lookup.
    const opus = catalog.lookup("anthropic/claude-opus-4-6-20260101");
    expect(opus.source).toBe("models.dev");
    expect(opus.contextWindow).toBe(1_000_000);
    expect(opus.maxOutputTokens).toBe(128_000);
    expect(opus.thinkingLevels).toEqual(["off", "low", "medium", "high", "max"]);

    const tiny = catalog.lookup("tiny-chat-32k");
    expect(tiny.toolCall).toBe(false);
    expect(tiny.contextWindow).toBe(32_768);

    expect(formatTokenCount(1_000_000)).toBe("1M");
    expect(formatTokenCount(200_000)).toBe("200K");
    expect(formatTokenCount(8_192)).toBe("8.2K");
  });

  it("prefers canonical & matching providers over resellers and normalizes dot/dash versions", () => {
    const parsed = parseModelsDevPayload({
      edenai: {
        name: "Eden AI",
        models: {
          "deepseek-chat": { id: "deepseek-chat", name: "DeepSeek Chat", limit: { context: 131_072, output: 131_072 } },
          "claude-sonnet-4.6": { id: "claude-sonnet-4.6", name: "Claude Sonnet 4.6", limit: { context: 200_000, output: 64_000 } },
        },
      },
      "perplexity-agent": {
        name: "Perplexity",
        models: {
          "anthropic/claude-sonnet-4-6": { id: "anthropic/claude-sonnet-4-6", name: "Claude Sonnet 4.6", limit: { context: 200_000, output: 128_000 } },
        },
      },
      anthropic: {
        name: "Anthropic",
        models: {
          "claude-sonnet-4-6": { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", limit: { context: 1_000_000, output: 128_000 }, reasoning: true },
        },
      },
      openrouter: {
        name: "OpenRouter",
        api: "https://openrouter.ai/api/v1",
        models: {
          "anthropic/claude-sonnet-4.6": { id: "anthropic/claude-sonnet-4.6", name: "Claude Sonnet 4.6", limit: { context: 1_000_000, output: 128_000 } },
          "deepseek/deepseek-chat": { id: "deepseek/deepseek-chat", name: "DeepSeek Chat", limit: { context: 163_840, output: 16_000 } },
        },
      },
      customhost: {
        name: "Custom Host",
        api: "https://api.customhost.example/v1",
        models: {
          "my-model": { id: "my-model", name: "My Model", limit: { context: 512_000, output: 32_768 } },
        },
      },
    }, 2000);

    const catalog = new ModelsDevCatalog({ load: () => parsed, save() {}, clear() {} });

    // Dot/dash version normalization resolves custom relay `claude-sonnet-4.6` to canonical Anthropic (1M/128K), not edenai.
    const dotClaude = catalog.lookup("claude-sonnet-4.6", { baseUrl: "https://relay.example.com/v1", protocol: "openai", name: "Relay" });
    expect(dotClaude.source).toBe("models.dev");
    expect(dotClaude.providerKey).toBe("anthropic");
    expect(dotClaude.contextWindow).toBe(1_000_000);
    expect(dotClaude.maxOutputTokens).toBe(128_000);

    // OpenRouter `anthropic/claude-sonnet-4-6` matches OpenRouter's `anthropic/claude-sonnet-4.6` (1M), not perplexity-agent (200K).
    const orClaude = catalog.lookup("anthropic/claude-sonnet-4-6", { baseUrl: "https://openrouter.ai/api/v1", protocol: "openai", name: "OpenRouter" });
    expect(orClaude.providerKey).toBe("openrouter");
    expect(orClaude.contextWindow).toBe(1_000_000);

    // DeepSeek skips edenai's implausible output==context record in favor of OpenRouter's sane metadata.
    const ds = catalog.lookup("deepseek-chat", { baseUrl: "https://api.deepseek.com/v1", protocol: "openai", name: "DeepSeek" });
    expect(ds.source).toBe("models.dev");
    expect(ds.providerKey).toBe("openrouter");
    expect(ds.maxOutputTokens).toBe(16_000);

    // Provider `api` URL extracted from models.dev automatically matches custom endpoints.
    const custom = catalog.lookup("my-model", { baseUrl: "https://api.customhost.example/v1", protocol: "openai", name: "Custom" });
    expect(custom.providerKey).toBe("customhost");
    expect(custom.contextWindow).toBe(512_000);
    expect(custom.maxOutputTokens).toBe(32_768);
  });

  it("loads the build-time bundled models.dev snapshot offline immediately", () => {
    const catalog = new ModelsDevCatalog(null, bundledModelsDev);
    const status = catalog.status();
    expect(status.source).toBe("models.dev");
    expect(status.modelCount).toBeGreaterThan(1_000);
    expect(status.providerCount).toBeGreaterThan(50);

    const claude = catalog.lookup("claude-sonnet-4-6", { baseUrl: "https://api.anthropic.com", protocol: "anthropic", name: "Anthropic" });
    expect(claude.source).toBe("models.dev");
    expect(claude.providerKey).toBe("anthropic");
    expect(claude.contextWindow).toBe(1_000_000);
    expect(claude.maxOutputTokens).toBe(128_000);

    const gpt = catalog.lookup("gpt-5.4", { baseUrl: "https://api.openai.com/v1", protocol: "openai", name: "OpenAI" });
    expect(gpt.source).toBe("models.dev");
    expect(gpt.providerKey).toBe("openai");
    expect(gpt.contextWindow).toBe(1_050_000);
    expect(gpt.maxOutputTokens).toBe(128_000);
  });
});

describe("usage capture & PI-Desktop compaction invariants", () => {
  it("captures OpenAI and Anthropic token usage from streams and detects overflow errors", () => {
    const oa = new StreamAccumulator();
    oa.push("openai", JSON.stringify({ choices: [{ delta: { content: "hi" } }], usage: { prompt_tokens: 1200, completion_tokens: 80, total_tokens: 1280 } }));
    expect(oa.usage()).toEqual({ input: 1200, output: 80, total: 1280 });

    const an = new StreamAccumulator();
    an.push("anthropic", JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 900, cache_read_input_tokens: 300, output_tokens: 0 } } }));
    an.push("anthropic", JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 120 } }));
    expect(an.usage()).toEqual({ input: 900, output: 120, cacheRead: 300, total: 1320 });

    expect(isContextOverflowError(new Error("This model's maximum context length is 128000 tokens"))).toBe(true);
    expect(isContextOverflowError(new Error("prompt is too long: 210000 tokens > 200000"))).toBe(true);
    expect(isContextOverflowError(new Error("Invalid API key"))).toBe(false);
  });

  it("applies CJK-aware estimation, usage anchoring, models.dev budgets, orphan pruning, admission & circuit breaker", () => {
    // CJK characters cost ~1 token each vs ~3.5 chars/token for ASCII.
    expect(estimateTextTokens("你好世界测试上下文")).toBeGreaterThan(estimateTextTokens("abcdefghi"));

    const budget32k = computeContextBudget({ contextWindow: 32_768, maxOutputTokens: 4_096 });
    const budget1m = computeContextBudget({ contextWindow: 1_000_000, maxOutputTokens: 128_000 });
    expect(budget32k.autoThreshold).toBeLessThan(budget1m.autoThreshold);
    expect(budget1m.summaryCapTokens).toBe(8_192);

    // Usage anchoring trusts real provider usage and adds only trailing messages.
    const msgs: ChatMessage[] = [
      { id: "1", role: "user", text: "short", createdAt: 1 },
      { id: "2", role: "assistant", text: "reply", createdAt: 2, usage: { input: 15_000, output: 500, total: 15_500 } },
      { id: "3", role: "user", text: "follow up", createdAt: 3 },
    ];
    const occ = estimateContextUsage(msgs, { contextWindow: 200_000, maxOutputTokens: 64_000 });
    expect(occ.usageAnchored).toBe(true);
    expect(occ.tokens).toBeGreaterThan(15_500);
    expect(occ.tokens).toBeLessThan(15_600);

    // Orphan tool results are pruned safely.
    const cleaned = pruneOrphanToolResults([
      { id: "t1", role: "tool", text: "orphan", toolCallId: "missing", createdAt: 1 },
      { id: "a1", role: "assistant", text: "", toolCalls: [{ id: "ok1", name: "Read", arguments: {} }], createdAt: 2 },
      { id: "t2", role: "tool", text: "valid", toolCallId: "ok1", createdAt: 3 },
    ]);
    expect(cleaned.map((m) => m.id)).toEqual(["a1", "t2"]);

    // Admission gate rejects non-shrinking checkpoints.
    expect(admitCheckpoint({ reason: "threshold", before: 10_000, after: 10_500, hardLimit: 20_000, autoThreshold: 16_000 })).toEqual({ ok: false, code: "not_smaller" });
    expect(admitCheckpoint({ reason: "threshold", before: 18_000, after: 17_000, hardLimit: 20_000, autoThreshold: 16_000 })).toEqual({ ok: false, code: "over_auto_threshold" });
    expect(admitCheckpoint({ reason: "threshold", before: 18_000, after: 6_000, hardLimit: 20_000, autoThreshold: 16_000 })).toEqual({ ok: true });

    // Circuit breaker pauses after 3 consecutive failures, resets on manual/different model.
    const cb = new CompactionCircuitBreaker();
    cb.recordFailure("threshold", "p/m1");
    cb.recordFailure("threshold", "p/m1");
    cb.recordFailure("threshold", "p/m1");
    expect(cb.canAutoCompact("threshold", "p/m1")).toBe(false);
    expect(cb.canAutoCompact("manual", "p/m1")).toBe(true);
    expect(cb.canAutoCompact("threshold", "p/m2")).toBe(true);
  });

  it("collects touched files in planCompaction and auto-recovers from provider overflow errors", async () => {
    const store = memoryChatStore();
    const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["tiny-32k"] };
    const chat: Chat = { id: "c1", title: "Overflow test", model: { providerId: "p", modelId: "tiny-32k" }, updatedAt: 0 };
    store.save(chat);
    store.append("c1", { id: "u1", role: "user", text: "Edit app.ts", createdAt: 1 });
    store.append("c1", { id: "a1", role: "assistant", text: "", toolCalls: [{ id: "tc1", name: "Edit", arguments: { path: "src/app.ts" } }], createdAt: 2 });
    store.append("c1", { id: "t1", role: "tool", text: "Updated src/app.ts", toolCallId: "tc1", toolName: "Edit", toolArgs: { path: "src/app.ts" }, toolStatus: "success", createdAt: 3 });
    store.append("c1", { id: "a2", role: "assistant", text: "Edited src/app.ts cleanly.", createdAt: 4 });

    const plan = planCompaction(store.messages("c1"), { contextWindow: 32_768, maxOutputTokens: 4_096 }, "manual");
    expect(plan.modifiedFiles).toEqual(["src/app.ts"]);

    let call = 0;
    const mockFetch: StreamFetch = async () => {
      call += 1;
      if (call === 1) {
        // First model call rejects with context length overflow.
        return { ok: false, status: 400, text: async () => '{"error":{"message":"maximum context length exceeded"}}', body: null };
      }
      if (call === 2) {
        // Second call is the automatic overflow compaction summary request.
        return { ok: true, status: 200, text: async () => "", body: sseText("Compacted brief after editing src/app.ts.") };
      }
      // Third call retries the user turn after compaction and succeeds.
      return { ok: true, status: 200, text: async () => "", body: sseText("Recovered after overflow compaction!", { prompt_tokens: 400, completion_tokens: 20, total_tokens: 420 }) };
    };

    const catalog = new ModelsDevCatalog();
    const talk = new LocalConversation(chat, {
      store,
      fetch: mockFetch,
      provider: () => provider,
      key: async () => "sk",
      changed: vi.fn(),
      agent: {
        workspace: new MemoryWorkspace(),
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
        modelMeta: (p, id) => catalog.lookup(id, p),
      },
    });

    await talk.send("Now run tests");
    expect(talk.state.get().error).toBeNull();
    const compactMsg = talk.state.get().messages.find((m) => m.isCompaction);
    expect(compactMsg?.compactionSummary).toContain("Compacted brief");
    expect(compactMsg?.compactionSummary).toContain("src/app.ts");
    expect(compactMsg?.compactionMeta?.reason).toBe("overflow");
    const last = talk.state.get().messages.at(-1)!;
    expect(last.text).toBe("Recovered after overflow compaction!");
    expect(last.usage?.total).toBe(420);
  });
});
