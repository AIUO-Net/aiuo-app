import { describe, expect, it, vi } from "vitest";

import { LocalConversation } from "@/models/local-conversation";
import type { StreamFetch } from "@/models/service";
import { isDestructiveShellCommand, type ShellExecutor } from "@/models/shell";
import { buildLocalSystemPrompt } from "@/models/skills";
import { MemoryWorkspace, activeBuiltinTools, createAndroidBashTool } from "@/models/tools";
import type { Chat, ChatMessage, ChatStore, Provider } from "@/models/types";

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
    remove: (id) => { chats.delete(id); messages.delete(id); },
    messages: (id) => messages.get(id) ?? [],
    append: (id, message) => void messages.set(id, [...(messages.get(id) ?? []), message]),
  };
}

describe("Android root shell tool & safety guards", () => {
  it("flags destructive root commands and allows normal inspection", () => {
    expect(isDestructiveShellCommand("rm -rf /")).toBe(true);
    expect(isDestructiveShellCommand("dd if=/dev/zero of=/dev/block/sda")).toBe(true);
    expect(isDestructiveShellCommand("mkfs.ext4 /dev/block/by-name/userdata")).toBe(true);
    expect(isDestructiveShellCommand("reboot bootloader")).toBe(true);

    expect(isDestructiveShellCommand("getprop ro.build.version.release")).toBe(false);
    expect(isDestructiveShellCommand("dumpsys battery")).toBe(false);
    expect(isDestructiveShellCommand("rm -rf /data/local/tmp/aiuo-test")).toBe(false);
  });

  it("exposes Bash tool only when rootShell is supported and executes with useRoot", async () => {
    const exec = vi.fn(async (command: string) => ({
      exitCode: command.includes("fail") ? 1 : 0,
      stdout: command.includes("fail") ? "" : "uid=0(root)\n",
      stderr: command.includes("fail") ? "permission denied" : "",
      timedOut: false,
      truncated: false,
    }));
    const shell: ShellExecutor = {
      supported: true,
      checkRoot: async () => ({ available: true, granted: true, suPath: "/system/bin/su", detail: "uid=0(root)" }),
      exec,
    };

    expect(activeBuiltinTools([], { rootShell: null }).some((t) => t.def.name === "Bash")).toBe(false);
    expect(activeBuiltinTools([], { rootShell: { ...shell, supported: false } }).some((t) => t.def.name === "Bash")).toBe(false);
    expect(activeBuiltinTools([], { rootShell: shell }).some((t) => t.def.name === "Bash")).toBe(true);

    const bash = createAndroidBashTool(shell);
    expect(bash.risk).toBe("high");
    expect(bash.readOnly).toBe(false);

    const ctx = { workspace: new MemoryWorkspace(), fetch: vi.fn() as unknown as StreamFetch, skills: [], signal: new AbortController().signal };
    const okRes = await bash.execute({ command: "id", cwd: "/data/local/tmp", timeoutMs: 5000 }, ctx);
    expect(okRes.failed).toBe(false);
    expect(okRes.text).toContain("uid=0(root)");
    expect(exec).toHaveBeenCalledWith("id", { useRoot: true, cwd: "/data/local/tmp", timeoutMs: 5000 });

    const failRes = await bash.execute({ command: "fail-cmd" }, ctx);
    expect(failRes.failed).toBe(true);
    expect(failRes.text).toContain("permission denied");

    expect(buildLocalSystemPrompt({ skills: [], mcpServers: [], hasRootShell: true })).toContain("su -c");
  });

  it("forces approval on destructive root Bash commands even when chat policy is auto", async () => {
    const store = memoryStore();
    const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
    const chat: Chat = { id: "c1", title: "Root test", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0, approvalPolicy: "auto" };
    store.save(chat);

    const exec = vi.fn(async () => ({ exitCode: 0, stdout: "ok", stderr: "", timedOut: false, truncated: false }));
    const shell: ShellExecutor = {
      supported: true,
      checkRoot: async () => ({ available: true, granted: true, suPath: "/system/bin/su", detail: "uid=0(root)" }),
      exec,
    };

    let turn = 0;
    const mockFetch: StreamFetch = async () => {
      turn += 1;
      if (turn === 1) {
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "Bash", arguments: '{"command":"rm -rf /"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true, status: 200, text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Cancelled destructive command." }, finish_reason: "stop" }] })}\n\n`,
          "data: [DONE]\n\n",
        ]),
      };
    };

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
        rootShell: () => shell,
      },
    });

    const running = talk.send("Wipe everything");
    await vi.waitFor(() => expect(talk.state.get().approval).not.toBeNull());
    const pending = talk.state.get().approval!;
    expect(pending.toolName).toBe("Bash");
    expect(pending.risk).toBe("high");
    expect(pending.reason).toContain("Destructive");

    talk.decide(pending.requestId, "deny");
    await running;

    expect(exec).not.toHaveBeenCalled();
    expect(talk.state.get().messages.at(-1)?.text).toBe("Cancelled destructive command.");
  });
});
