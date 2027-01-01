import { describe, expect, it, vi } from "vitest";

import { isDeviceFilePath, type DeviceFilesExecutor, type DeviceFilesStatus } from "@/models/device-files";
import { LocalConversation } from "@/models/local-conversation";
import type { StreamFetch } from "@/models/service";
import { buildLocalSystemPrompt } from "@/models/skills";
import {
  EDIT_TOOL,
  MemoryWorkspace,
  READ_TOOL,
  WRITE_TOOL,
  activeBuiltinTools,
  createDeleteFileTool,
  createListDirTool,
} from "@/models/tools";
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

function memoryDeviceFiles(platform: "android" | "ios" = "android"): DeviceFilesExecutor {
  const files = new Map<string, string>([
    ["/sdcard/Download/report.txt", "hello\nold line\nend"],
  ]);
  const status: DeviceFilesStatus = platform === "android"
    ? {
      platform: "android",
      documentsPath: "/data/app/Documents",
      externalStoragePath: "/sdcard",
      allFilesGranted: true,
      authorizedFolders: [
        { id: "documents", name: "AIUO Documents", path: "/data/app/Documents" },
        { id: "sdcard", name: "Internal Storage (/sdcard)", path: "/sdcard" },
      ],
    }
    : {
      platform: "ios",
      documentsPath: "/var/mobile/Documents",
      externalStoragePath: "",
      allFilesGranted: false,
      authorizedFolders: [
        { id: "documents", name: "AIUO (Files App)", path: "/var/mobile/Documents" },
        { id: "vault1", name: "ObsidianVault", path: "/private/var/mobile/ObsidianVault" },
      ],
    };

  const resolve = (raw: string) =>
    raw.replace(/^device:\/\/sdcard/i, "/sdcard").replace(/^device:\/\/documents/i, status.documentsPath);

  return {
    supported: true,
    getStatus: async () => status,
    requestAllFilesPermission: async () => true,
    pickFolder: async () => ({ ok: true, folder: { id: "f1", name: "Vault", path: "/vault" } }),
    removeFolder: async () => true,
    listDir: async (raw) => {
      const prefix = resolve(raw).replace(/\/+$/, "");
      const entries = [...files.entries()]
        .filter(([p]) => p.startsWith(`${prefix}/`))
        .map(([p, content]) => ({
          name: p.slice(prefix.length + 1),
          path: p,
          isDirectory: false,
          size: content.length,
          modifiedAt: 1000,
        }));
      return { ok: true, path: prefix, entries };
    },
    readFile: async (raw) => {
      const path = resolve(raw);
      const content = files.get(path);
      return content !== undefined ? { ok: true, path, content, size: content.length } : { ok: false, error: `File not found: ${path}` };
    },
    writeFile: async (raw, content) => {
      const path = resolve(raw);
      files.set(path, content);
      return { ok: true, path, size: content.length };
    },
    deleteFile: async (raw) => {
      const path = resolve(raw);
      return files.delete(path) ? { ok: true, path } : { ok: false, error: `Not found: ${path}` };
    },
    mkdir: async (raw) => ({ ok: true, path: resolve(raw) }),
  };
}

describe("real device filesystem tools (Android + App Store safe iOS)", () => {
  it("distinguishes real device paths from sandbox paths and routes Read/Write/Edit/ListDir/DeleteFile", async () => {
    expect(isDeviceFilePath("/sdcard/Download/a.txt")).toBe(true);
    expect(isDeviceFilePath("device://Documents/note.md")).toBe(true);
    expect(isDeviceFilePath("device://folder/vault1/readme.md")).toBe(true);
    expect(isDeviceFilePath("notes/todo.md")).toBe(false);

    const workspace = new MemoryWorkspace();
    const deviceFiles = memoryDeviceFiles("android");
    const ctx = { workspace, fetch: vi.fn() as unknown as StreamFetch, skills: [], signal: new AbortController().signal, deviceFiles };

    const listTool = createListDirTool(deviceFiles);
    const deleteTool = createDeleteFileTool(deviceFiles);
    expect(listTool.readOnly).toBe(true);
    expect(deleteTool.readOnly).toBe(false);
    expect(deleteTool.risk).toBe("high");

    const roots = await listTool.execute({}, ctx);
    expect(roots.text).toContain("device://Documents");
    expect(roots.text).toContain("device://sdcard");

    const dir = await listTool.execute({ path: "/sdcard/Download" }, ctx);
    expect(dir.text).toContain("report.txt");

    // Read, Edit, Write on real path do not touch sandbox workspace.
    const r = await READ_TOOL.execute({ path: "device://sdcard/Download/report.txt" }, ctx);
    expect(r.failed).toBe(false);
    expect(r.text).toContain("old line");

    const e = await EDIT_TOOL.execute({ path: "/sdcard/Download/report.txt", old_string: "old line", new_string: "updated line" }, ctx);
    expect(e.failed).toBe(false);
    expect((await READ_TOOL.execute({ path: "/sdcard/Download/report.txt" }, ctx)).text).toContain("updated line");
    expect(workspace.list()).toHaveLength(0);

    // Sandbox relative path still works side-by-side.
    await WRITE_TOOL.execute({ path: "sandbox.md", content: "in sandbox" }, ctx);
    expect(workspace.read("sandbox.md")?.content).toBe("in sandbox");

    // Delete real file
    const d = await deleteTool.execute({ path: "/sdcard/Download/report.txt" }, ctx);
    expect(d.failed).toBe(false);
    expect((await READ_TOOL.execute({ path: "/sdcard/Download/report.txt" }, ctx)).failed).toBe(true);

    // System prompt advertises iOS authorized folders cleanly.
    const iosStatus = await memoryDeviceFiles("ios").getStatus();
    const prompt = buildLocalSystemPrompt({ skills: [], mcpServers: [], deviceFilesStatus: iosStatus });
    expect(prompt).toContain("device://Documents");
    expect(prompt).toContain("device://folder/vault1");
  });

  it("auto-runs ListDir and prompts approval for Write on real device files", async () => {
    const deviceFiles = memoryDeviceFiles("ios");
    const iosStatus = await deviceFiles.getStatus();
    const store = memoryStore();
    const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
    const chat: Chat = { id: "c1", title: "Real files", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0 };
    store.save(chat);

    expect(activeBuiltinTools([], { deviceFiles }).map((t) => t.def.name)).toEqual(expect.arrayContaining(["ListDir", "DeleteFile"]));

    let step = 0;
    const mockFetch: StreamFetch = async () => {
      step += 1;
      if (step === 1) {
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "ListDir", arguments: '{}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      if (step === 2) {
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c2", function: { name: "Write", arguments: '{"path":"device://Documents/hello.md","content":"Hello real file!"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true, status: 200, text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Saved hello.md to Documents." }, finish_reason: "stop" }] })}\n\n`,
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
        deviceFiles: () => deviceFiles,
        deviceFilesStatus: () => iosStatus,
      },
    });

    const running = talk.send("Save hello.md to Documents");
    await vi.waitFor(() => expect(talk.state.get().approval).not.toBeNull());
    expect(talk.state.get().approval?.toolName).toBe("Write");
    expect(talk.state.get().approval?.reason).toContain("device://Documents/hello.md");

    talk.decide(talk.state.get().approval!.requestId, "allow-once");
    await running;

    expect((await deviceFiles.readFile("device://Documents/hello.md")).content).toBe("Hello real file!");
    expect(talk.state.get().messages.at(-1)?.text).toBe("Saved hello.md to Documents.");
  });
});
