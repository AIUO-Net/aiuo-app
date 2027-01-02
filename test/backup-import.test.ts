import { describe, expect, it } from "vitest";

import {
  applyBackupImport,
  exportAllBackupJson,
  exportChatJson,
  parseBackupJson,
  previewBackupImport,
} from "@/models/export";
import type { Chat, ChatMessage, ChatStore, WorkspaceFile, WorkspaceStore } from "@/models/types";

function makeMemoryStores() {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, ChatMessage[]>();
  const files = new Map<string, WorkspaceFile>();

  const store: ChatStore = {
    chats: (opts) => [...chats.values()].filter((c) => Boolean(c.archived) === Boolean(opts?.archived)),
    chat: (id) => chats.get(id) ?? null,
    save: (chat) => { chats.set(chat.id, chat); },
    remove: (id) => { chats.delete(id); messages.delete(id); },
    messages: (id) => messages.get(id) ?? [],
    append: (id, msg) => {
      const list = messages.get(id) ?? [];
      list.push(msg);
      messages.set(id, list);
    },
  };
  const workspace: WorkspaceStore = {
    read: (p) => files.get(p) ?? null,
    write: (p, content) => {
      const rec = { path: p, content, updatedAt: Date.now() };
      files.set(p, rec);
      return rec;
    },
    remove: (p) => files.delete(p),
    list: () => [...files.values()],
  };
  return { store, workspace, chats, messages, files };
}

describe("backup export & import", () => {
  it("round-trips a full backup and skips already-existing chats", () => {
    const src = makeMemoryStores();
    const chat1: Chat = {
      id: "c1",
      title: "Architecture",
      model: { providerId: "p1", modelId: "claude-sonnet-4" },
      updatedAt: 1000,
      pinned: true,
      systemPrompt: "Be brief",
    };
    src.store.save(chat1);
    src.store.append("c1", { id: "m1", role: "user", text: "hi", createdAt: 1000 });
    src.store.append("c1", { id: "m2", role: "assistant", text: "hello", createdAt: 1001 });
    src.workspace.write("notes/plan.md", "# Plan");

    const json = exportAllBackupJson(src.store, src.workspace.list());
    const parsed = parseBackupJson(json);
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;

    const dst = makeMemoryStores();
    const preview1 = previewBackupImport(dst.store, parsed);
    expect(preview1).toEqual({ newChats: 1, skippedChats: 0, newMessages: 2, workspaceFiles: 1 });

    const res1 = applyBackupImport(dst.store, dst.workspace, parsed);
    expect(res1).toEqual({ newChats: 1, skippedChats: 0, newMessages: 2, workspaceFiles: 1 });
    expect(dst.store.chat("c1")?.systemPrompt).toBe("Be brief");
    expect(dst.store.messages("c1")).toHaveLength(2);
    expect(dst.workspace.read("notes/plan.md")?.content).toBe("# Plan");

    // Re-importing skips existing chat cleanly without duplicating messages.
    const res2 = applyBackupImport(dst.store, dst.workspace, parsed);
    expect(res2.newChats).toBe(0);
    expect(res2.skippedChats).toBe(1);
    expect(dst.store.messages("c1")).toHaveLength(2);
  });

  it("supports importing a single-chat JSON export", () => {
    const chat: Chat = { id: "solo", title: "Solo", model: { providerId: "p1", modelId: "gpt-5" }, updatedAt: 2000 };
    const msgs: ChatMessage[] = [{ id: "u1", role: "user", text: "ping", createdAt: 2000 }];
    const parsed = parseBackupJson(exportChatJson(chat, msgs));
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.chats).toHaveLength(1);
    expect(parsed.chats[0]?.messages[0]?.text).toBe("ping");
  });

  it("rejects malformed or non-backup JSON safely", () => {
    expect(parseBackupJson("not json")).toEqual({ error: "invalid_json" });
    expect(parseBackupJson('{"foo":"bar"}')).toEqual({ error: "unsupported_format" });
  });
});
