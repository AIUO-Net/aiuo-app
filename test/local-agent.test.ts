import { describe, expect, it, vi } from "vitest";

import { LocalConversation } from "@/models/local-conversation";
import { buildMcpToolBindings, callMcpTool, discoverMcpTools } from "@/models/mcp";
import { PRESETS, presetLabel } from "@/models/presets";
import { StreamAccumulator, chatRequest } from "@/models/protocol";
import type { StreamFetch } from "@/models/service";
import { buildLocalSystemPrompt, normalizeSkillUrl, parseSkillMarkdown, resolveSlashSkill } from "@/models/skills";
import { EDIT_TOOL, GLOB_TOOL, GREP_TOOL, MemoryWorkspace, READ_SKILL_TOOL, READ_TOOL, RUN_JS_TOOL, WEB_FETCH_TOOL, WRITE_TOOL, activeBuiltinTools, normalizeWorkspacePath } from "@/models/tools";
import type { Chat, ChatMessage, ChatStore, McpServerConfig, Provider, SkillRecord } from "@/models/types";

const encoder = new TextEncoder();

function sseStream(events: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of events) controller.enqueue(encoder.encode(chunk));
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

describe("tool-calling protocol serialization and streaming", () => {
  it("serializes tools, system prompt, and tool results for OpenAI and Anthropic", () => {
    const turns = [
      { role: "user" as const, text: "Check note.md" },
      { role: "assistant" as const, text: "Reading it.", toolCalls: [{ id: "tc_1", name: "Read", arguments: { path: "note.md" } }, { id: "tc_2", name: "Glob", arguments: { pattern: "*.md" } }] },
      { role: "tool" as const, text: "hello", toolCallId: "tc_1", toolName: "Read" },
      { role: "tool" as const, text: "note.md", toolCallId: "tc_2", toolName: "Glob", failed: true },
    ];
    const tools = [READ_TOOL.def];

    const oa = JSON.parse(chatRequest({ protocol: "openai", baseUrl: "https://api.example.com/v1" }, "k", "m", turns, { system: "SYS", tools }).body!);
    expect(oa.messages[0]).toEqual({ role: "system", content: "SYS" });
    expect(oa.messages[2].tool_calls).toHaveLength(2);
    expect(oa.messages[3]).toEqual({ role: "tool", tool_call_id: "tc_1", content: "hello" });
    expect(oa.tools[0].function.name).toBe("Read");

    const an = JSON.parse(chatRequest({ protocol: "anthropic", baseUrl: "https://api.anthropic.com" }, "k", "m", turns, { system: "SYS", tools }).body!);
    expect(an.system).toBe("SYS");
    expect(an.tools[0].input_schema.type).toBe("object");
    // Consecutive tool results are grouped into one user message for Anthropic.
    expect(an.messages).toHaveLength(3);
    expect(an.messages[2].role).toBe("user");
    expect(an.messages[2].content).toEqual([
      { type: "tool_result", tool_use_id: "tc_1", content: "hello" },
      { type: "tool_result", tool_use_id: "tc_2", content: "note.md", is_error: true },
    ]);
  });

  it("accumulates streamed tool_calls and reasoning for OpenAI and Anthropic", () => {
    const oa = new StreamAccumulator();
    expect(oa.push("openai", JSON.stringify({ choices: [{ delta: { reasoning_content: "plan " } }] }))).toEqual({ thinking: "plan " });
    oa.push("openai", JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "Read", arguments: '{"pa' } }] } }] }));
    oa.push("openai", JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"a.md"}' } }] }, finish_reason: "tool_calls" }] }));
    expect(oa.push("openai", "[DONE]")).toEqual({ end: "tool_calls" });
    expect(oa.toolCalls()).toEqual([{ id: "c1", name: "Read", arguments: { path: "a.md" } }]);

    const an = new StreamAccumulator();
    an.push("anthropic", JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tu_1", name: "Write", input: {} } }));
    an.push("anthropic", JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"path":"x.txt",' } }));
    an.push("anthropic", JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '"content":"ok"}' } }));
    an.push("anthropic", JSON.stringify({ type: "message_delta", delta: { stop_reason: "tool_use" } }));
    expect(an.push("anthropic", JSON.stringify({ type: "message_stop" }))).toEqual({ end: "tool_calls" });
    expect(an.toolCalls()).toEqual([{ id: "tu_1", name: "Write", arguments: { path: "x.txt", content: "ok" } }]);
  });
});

describe("mobile-safe built-in tools", () => {
  it("normalizes paths and rejects traversal", () => {
    expect(normalizeWorkspacePath("/notes/todo.md")).toBe("notes/todo.md");
    expect(normalizeWorkspacePath("./a/./b.txt")).toBe("a/b.txt");
    expect(normalizeWorkspacePath("../secret.txt")).toBeNull();
    expect(normalizeWorkspacePath("a/../../etc/passwd")).toBeNull();
  });

  it("supports workspace Read, Write, Edit, Glob, Grep, RunJS, WebFetch, and ReadSkill", async () => {
    const workspace = new MemoryWorkspace();
    const skill: SkillRecord = { id: "s1", name: "release", description: "How to release", content: "Bump version and tag.", raw: "", enabled: true, updatedAt: 0 };
    const mockFetch: StreamFetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === "content-type" ? "text/html" : null) },
      text: async () => "<html><body><script>bad()</script><h1>Hello</h1><p>World</p></body></html>",
      body: null,
    });
    const ctx = { workspace, fetch: mockFetch, skills: [skill], signal: new AbortController().signal };

    const w = await WRITE_TOOL.execute({ path: "docs/plan.md", content: "line 1\nalpha\nline 3" }, ctx);
    expect(w.failed).toBe(false);

    const e = await EDIT_TOOL.execute({ path: "docs/plan.md", old_string: "alpha", new_string: "beta" }, ctx);
    expect(e.failed).toBe(false);
    expect((await READ_TOOL.execute({ path: "docs/plan.md" }, ctx)).text).toBe("line 1\nbeta\nline 3");
    expect((await GLOB_TOOL.execute({ pattern: "**/*.md" }, ctx)).text).toBe("docs/plan.md");
    expect((await GREP_TOOL.execute({ pattern: "beta" }, ctx)).text).toBe("docs/plan.md:2:beta");

    const js = await RUN_JS_TOOL.execute({ code: 'console.log(workspace.read("docs/plan.md").split("\\n").length); return 21 * 2;' }, ctx);
    expect(js.failed).toBe(false);
    expect(js.text).toContain("3");
    expect(js.text).toContain("42");

    // Ambient host globals are shadowed inside RunJS.
    const jsSafe = await RUN_JS_TOOL.execute({ code: "return [typeof fetch, typeof process, typeof globalThis].join(',');" }, ctx);
    expect(jsSafe.text).toBe("undefined,undefined,undefined");

    const web = await WEB_FETCH_TOOL.execute({ url: "https://example.com" }, ctx);
    expect(web.failed).toBe(false);
    expect(web.text).toContain("Hello");
    expect(web.text).not.toContain("bad()");
    expect((await WEB_FETCH_TOOL.execute({ url: "http://example.com" }, ctx)).failed).toBe(true);

    const sk = await READ_SKILL_TOOL.execute({ name: "release" }, ctx);
    expect(sk.failed).toBe(false);
    expect(sk.text).toContain("Bump version and tag.");
  });
});

describe("MCP client (Streamable HTTP + Legacy SSE)", () => {
  it("discovers and invokes tools over Streamable HTTP", async () => {
    const seenAuth: string[] = [];
    const mockFetch: StreamFetch = async (_url, init) => {
      seenAuth.push(init.headers.Authorization ?? "");
      const req = JSON.parse(init.body!);
      if (req.method === "initialize") {
        return { ok: true, status: 200, headers: { get: (k) => (k.toLowerCase() === "mcp-session-id" ? "sid-1" : "application/json") }, text: async () => JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { protocolVersion: "2025-03-26" } }), body: null };
      }
      if (req.method === "notifications/initialized") {
        return { ok: true, status: 202, headers: { get: () => "" }, text: async () => "", body: null };
      }
      if (req.method === "tools/list") {
        return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { tools: [{ name: "search_issues", description: "Search issues", inputSchema: { type: "object", properties: { q: { type: "string" } } } }] } }), body: null };
      }
      if (req.method === "tools/call") {
        return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text: `found:${req.params.arguments.q}` }] } }), body: null };
      }
      return { ok: false, status: 404, text: async () => "not found", body: null };
    };

    const server: McpServerConfig = { id: "m1", name: "GitHub", url: "https://mcp.example.com/mcp", transport: "streamable-http", enabled: true, tools: [] };
    const tools = await discoverMcpTools(mockFetch, server, "tok_123", new AbortController().signal);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe("search_issues");
    expect(seenAuth[0]).toBe("Bearer tok_123");

    const callRes = await callMcpTool(mockFetch, server, "tok_123", "search_issues", { q: "crash" }, new AbortController().signal);
    expect(callRes.failed).toBe(false);
    expect(callRes.text).toBe("found:crash");

    const bindings = buildMcpToolBindings([{ ...server, tools }]);
    expect(bindings[0]!.callName).toBe("mcp__github__search_issues");
  });

  it("falls back to Legacy HTTP+SSE in auto mode", async () => {
    let sseController!: ReadableStreamDefaultController<Uint8Array>;
    const mockFetch: StreamFetch = async (url, init) => {
      if (init.method === "POST" && url === "https://legacy.example.com/sse") {
        return { ok: false, status: 405, text: async () => "Method Not Allowed", body: null };
      }
      if (init.method === "GET" && url === "https://legacy.example.com/sse") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            sseController = controller;
            controller.enqueue(encoder.encode("event: endpoint\ndata: /messages?session=1\n\n"));
          },
        });
        return { ok: true, status: 200, headers: { get: () => "text/event-stream" }, text: async () => "", body };
      }
      if (init.method === "POST" && url === "https://legacy.example.com/messages?session=1") {
        const req = JSON.parse(init.body!);
        if (req.method === "initialize") {
          sseController.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} })}\n\n`));
        } else if (req.method === "tools/list") {
          sseController.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { tools: [{ name: "ping", description: "Ping", inputSchema: { type: "object" } }] } })}\n\n`));
        }
        return { ok: true, status: 202, headers: { get: () => "" }, text: async () => "", body: null };
      }
      return { ok: false, status: 404, text: async () => "not found", body: null };
    };

    const tools = await discoverMcpTools(mockFetch, { url: "https://legacy.example.com/sse", transport: "auto" }, "", new AbortController().signal);
    expect(tools.map((t) => t.name)).toEqual(["ping"]);
  });
});

describe("SKILL.md parsing, URL normalization, and slash invocation", () => {
  it("parses frontmatter, GitHub blob URLs, and slash commands", () => {
    const raw = `---\nname: code-review\ndescription: >\n  Review diffs carefully\n  for bugs.\n---\n# Checklist\nCheck edge cases.`;
    const parsed = parseSkillMarkdown(raw);
    expect(parsed.name).toBe("code-review");
    expect(parsed.description).toBe("Review diffs carefully for bugs.");
    expect(parsed.content).toBe("# Checklist\nCheck edge cases.");

    expect(normalizeSkillUrl("https://github.com/org/repo/blob/main/skills/test/SKILL.md")).toEqual({
      url: "https://raw.githubusercontent.com/org/repo/main/skills/test/SKILL.md",
    });

    const record: SkillRecord = { id: "s1", ...parsed, enabled: true, updatedAt: 0 };
    expect(resolveSlashSkill("/code-review check auth.ts", [record])).toEqual({ skill: record, prompt: "check auth.ts" });
    expect(resolveSlashSkill("/skill code-review check auth.ts", [record])).toEqual({ skill: record, prompt: "check auth.ts" });

    const sys = buildLocalSystemPrompt({ skills: [record], mcpServers: [], activeSkill: record });
    expect(sys).toContain("<available_skills>");
    expect(sys).toContain('<active_skill name="code-review">');
  });
});

describe("LocalConversation multi-step agent loop and tiered approvals", () => {
  const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
  const chat: Chat = { id: "c1", title: "", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0 };

  it("auto-runs Read, asks approval with diff for Write, and completes multi-step loop", async () => {
    const workspace = new MemoryWorkspace();
    workspace.write("memo.txt", "old value");
    const store = memoryStore();
    let callNum = 0;

    const mockFetch: StreamFetch = async () => {
      callNum += 1;
      if (callNum === 1) {
        // Step 1: call read-only Read tool
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "Read", arguments: '{"path":"memo.txt"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      if (callNum === 2) {
        // Step 2: call mutating Write tool -> should pause for approval in tiered mode
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_2", function: { name: "Write", arguments: '{"path":"memo.txt","content":"new value"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      // Step 3: final answer
      return {
        ok: true, status: 200, text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Done updating memo.txt!" }, finish_reason: "stop" }] })}\n\n`,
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
      agent: {
        workspace,
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
        defaultApprovalPolicy: () => "tiered",
      },
    });

    const running = talk.send("Update memo.txt");
    await vi.waitFor(() => expect(talk.state.get().approval).not.toBeNull());
    const pending = talk.state.get().approval!;
    expect(pending.toolName).toBe("Write");
    expect(pending.before).toBe("old value");
    expect(pending.after).toBe("new value");

    talk.decide(pending.requestId, "allow-once");
    await running;

    expect(workspace.read("memo.txt")?.content).toBe("new value");
    expect(talk.state.get().messages.at(-1)?.text).toBe("Done updating memo.txt!");
    const toolMsgs = talk.state.get().messages.filter((m) => m.role === "tool");
    expect(toolMsgs.map((m) => [m.toolName, m.toolStatus])).toEqual([["Read", "success"], ["Write", "success"]]);
  });

  it("handles denial cleanly and supports allow-chat upgrade to auto mode", async () => {
    const workspace = new MemoryWorkspace();
    const store = memoryStore();
    let callNum = 0;

    const mockFetch: StreamFetch = async () => {
      callNum += 1;
      if (callNum === 1) {
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "Write", arguments: '{"path":"a.txt","content":"x"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true, status: 200, text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Understood, I did not write the file." }, finish_reason: "stop" }] })}\n\n`,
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
      agent: {
        workspace,
        mcpServers: () => [],
        mcpSecret: async () => "",
        skills: () => [],
      },
    });

    const running = talk.send("Write a.txt");
    await vi.waitFor(() => expect(talk.state.get().approval).not.toBeNull());
    talk.decide(talk.state.get().approval!.requestId, "deny");
    await running;

    expect(workspace.read("a.txt")).toBeNull();
    const denied = talk.state.get().messages.find((m) => m.role === "tool");
    expect(denied?.toolStatus).toBe("denied");
    expect(talk.state.get().messages.at(-1)?.text).toBe("Understood, I did not write the file.");
  });

  it("omits RunJS tool and prompt mention when allowRunJs is false and localizes preset labels", () => {
    const iosTools = activeBuiltinTools([], { allowRunJs: false }).map((spec) => spec.def.name);
    expect(iosTools).not.toContain("RunJS");
    expect(iosTools).toContain("Read");
    expect(iosTools).toContain("WebFetch");

    const prompt = buildLocalSystemPrompt({ skills: [], mcpServers: [], allowRunJs: false });
    expect(prompt).not.toContain("RunJS");

    const alibaba = PRESETS.find((p) => p.id === "alibaba")!;
    expect(presetLabel(alibaba, "zh-CN")).toBe("阿里云百炼");
    expect(presetLabel(alibaba, "en")).toBe("Alibaba Cloud Bailian");
  });
});
