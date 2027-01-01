import { describe, expect, it, vi } from "vitest";

import { extractToolImages } from "@/machines/tool-presentation";
import { describeUiAction, formatScreenTree, type AccessibilityExecutor } from "@/models/accessibility";
import { LocalConversation } from "@/models/local-conversation";
import type { StreamFetch } from "@/models/service";
import { buildLocalSystemPrompt } from "@/models/skills";
import { MemoryWorkspace, activeBuiltinTools, createAndroidControlTool, createAndroidScreenTool } from "@/models/tools";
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

function mockA11y(supported = true): AccessibilityExecutor & { performAction: ReturnType<typeof vi.fn> } {
  const performAction = vi.fn(async () => ({ ok: true, detail: 'Tapped "Settings"' }));
  return {
    supported,
    getStatus: async () => ({ connected: true, apiLevel: 35, canTakeScreenshot: true, currentPackage: "com.android.launcher", currentActivity: "Launcher" }),
    openSettings: async () => true,
    listApps: async () => [{ packageName: "com.android.settings", label: "Settings" }],
    getScreenTree: async () => ({
      ok: true,
      packageName: "com.android.launcher",
      activity: "Launcher",
      screenWidth: 1080,
      screenHeight: 2400,
      nodes: [
        {
          index: 0,
          text: "Settings",
          desc: "",
          id: "icon_settings",
          className: "TextView",
          clickable: true,
          editable: false,
          scrollable: false,
          checkable: false,
          checked: false,
          focused: false,
          bounds: { left: 100, top: 200, right: 300, bottom: 400, cx: 200, cy: 300 },
        },
      ],
    }),
    takeScreenshot: async () => ({ ok: true, mimeType: "image/jpeg", width: 720, height: 1600, data: "AAAA" }),
    performAction,
  };
}

describe("Android Accessibility tools & UI formatting", () => {
  it("formats UI trees, describes actions, and extracts screenshot images", async () => {
    const a11y = mockA11y(true);
    const tree = await a11y.getScreenTree();
    const formatted = formatScreenTree(tree);
    expect(formatted).toContain("App: com.android.launcher");
    expect(formatted).toContain('[0] TextView "Settings" {click} @(200,300) id=icon_settings');

    expect(describeUiAction({ action: "tap", text: "Send" })).toBe('Tap "Send"');
    expect(describeUiAction({ action: "swipe", x1: 500, y1: 1800, x2: 500, y2: 400 })).toBe("Swipe (500,1800) → (500,400)");
    expect(describeUiAction({ action: "launch_app", packageName: "com.android.settings" })).toBe("Launch app: com.android.settings");

    const screenTool = createAndroidScreenTool(a11y);
    const controlTool = createAndroidControlTool(a11y);
    expect(screenTool.readOnly).toBe(true);
    expect(controlTool.readOnly).toBe(false);
    expect(controlTool.risk).toBe("high");

    const ctx = { workspace: new MemoryWorkspace(), fetch: vi.fn() as unknown as StreamFetch, skills: [], signal: new AbortController().signal };
    const shotRes = await screenTool.execute({ action: "screenshot" }, ctx);
    expect(shotRes.failed).toBe(false);
    expect(extractToolImages(shotRes.result)).toEqual([{ src: "data:image/jpeg;base64,AAAA", mimeType: "image/jpeg" }]);

    const appsRes = await screenTool.execute({ action: "apps" }, ctx);
    expect(appsRes.text).toContain("Settings (com.android.settings)");

    expect(activeBuiltinTools([], { accessibility: mockA11y(false) }).some((t) => t.def.name === "AndroidScreen")).toBe(false);
    expect(activeBuiltinTools([], { accessibility: a11y }).map((t) => t.def.name)).toEqual(expect.arrayContaining(["AndroidScreen", "AndroidControl"]));
    expect(buildLocalSystemPrompt({ skills: [], mcpServers: [], hasAccessibility: true })).toContain("AndroidScreen");
  });

  it("auto-runs AndroidScreen and prompts approval for AndroidControl in tiered mode", async () => {
    const a11y = mockA11y(true);
    const store = memoryStore();
    const provider: Provider = { id: "p", name: "OpenAI", protocol: "openai", baseUrl: "https://api.example.com/v1", models: ["gpt-5"] };
    const chat: Chat = { id: "c1", title: "UI control", model: { providerId: "p", modelId: "gpt-5" }, updatedAt: 0 };
    store.save(chat);

    let step = 0;
    const mockFetch: StreamFetch = async () => {
      step += 1;
      if (step === 1) {
        // Read-only AndroidScreen auto-executes in tiered mode.
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "AndroidScreen", arguments: '{"action":"tree"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      if (step === 2) {
        // Mutating AndroidControl pauses for user approval.
        return {
          ok: true, status: 200, text: async () => "",
          body: sseStream([
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c2", function: { name: "AndroidControl", arguments: '{"action":"tap","text":"Settings"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
            "data: [DONE]\n\n",
          ]),
        };
      }
      return {
        ok: true, status: 200, text: async () => "",
        body: sseStream([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Opened Settings." }, finish_reason: "stop" }] })}\n\n`,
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
        accessibility: () => a11y,
      },
    });

    const running = talk.send("Open Settings");
    await vi.waitFor(() => expect(talk.state.get().approval).not.toBeNull());
    expect(talk.state.get().approval?.toolName).toBe("AndroidControl");
    expect(talk.state.get().approval?.reason).toContain('Tap "Settings"');

    talk.decide(talk.state.get().approval!.requestId, "allow-once");
    await running;

    expect(a11y.performAction).toHaveBeenCalledWith({ action: "tap", text: "Settings" });
    expect(talk.state.get().messages.at(-1)?.text).toBe("Opened Settings.");
  });
});
