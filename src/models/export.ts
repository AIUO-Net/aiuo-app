import { newId } from "@/lib/id";
import { normalizeWorkspacePath } from "./tools";
import type { ApprovalPolicy, Chat, ChatMessage, ChatRole, ChatStore, WorkspaceFile, WorkspaceStore } from "./types";

export type ParsedBackup = {
  chats: Array<{ chat: Chat; messages: ChatMessage[] }>;
  workspace: Array<{ path: string; content: string; updatedAt: number }>;
};

export type BackupImportPreview = {
  newChats: number;
  skippedChats: number;
  newMessages: number;
  workspaceFiles: number;
};

export type BackupImportResult = BackupImportPreview;

const VALID_ROLES = new Set<ChatRole>(["user", "assistant", "tool"]);
const isPolicy = (v: unknown): v is ApprovalPolicy => v === "ask" || v === "tiered" || v === "auto";

function parseChatEntry(raw: unknown): { chat: Chat; messages: ChatMessage[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const rawChat = obj.chat && typeof obj.chat === "object" ? (obj.chat as Record<string, unknown>) : null;
  if (!rawChat || typeof rawChat.id !== "string" || !rawChat.id.trim()) return null;
  const rawModel = rawChat.model && typeof rawChat.model === "object" ? (rawChat.model as Record<string, unknown>) : null;
  const providerId = typeof rawModel?.providerId === "string" ? rawModel.providerId : "";
  const modelId = typeof rawModel?.modelId === "string" ? rawModel.modelId : "";
  const chat: Chat = {
    id: rawChat.id.trim(),
    title: typeof rawChat.title === "string" ? rawChat.title : "",
    model: { providerId, modelId },
    updatedAt: typeof rawChat.updatedAt === "number" && Number.isFinite(rawChat.updatedAt) ? rawChat.updatedAt : Date.now(),
    ...(rawChat.pinned ? { pinned: true } : {}),
    ...(rawChat.archived ? { archived: true } : {}),
    ...(isPolicy(rawChat.approvalPolicy) ? { approvalPolicy: rawChat.approvalPolicy } : {}),
    ...(typeof rawChat.systemPrompt === "string" && rawChat.systemPrompt.trim() ? { systemPrompt: rawChat.systemPrompt } : {}),
  };
  const rawMessages = Array.isArray(obj.messages) ? obj.messages : [];
  const messages: ChatMessage[] = [];
  const seenIds = new Set<string>();
  for (const item of rawMessages) {
    if (!item || typeof item !== "object") continue;
    const m = item as Record<string, unknown>;
    const role = typeof m.role === "string" && VALID_ROLES.has(m.role as ChatRole) ? (m.role as ChatRole) : null;
    if (!role) continue;
    let id = typeof m.id === "string" && m.id.trim() ? m.id.trim() : newId();
    if (seenIds.has(id)) id = newId();
    seenIds.add(id);
    messages.push({
      ...(m as Partial<ChatMessage>),
      id,
      role,
      text: typeof m.text === "string" ? m.text : "",
      createdAt: typeof m.createdAt === "number" && Number.isFinite(m.createdAt) ? m.createdAt : chat.updatedAt,
    });
  }
  return { chat, messages };
}

/**
 * Parse an AIUO JSON backup (supports both full multi-chat backups and single-chat JSON exports).
 */
export function parseBackupJson(raw: string): ParsedBackup | { error: "invalid_json" | "unsupported_format" } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object") return { error: "unsupported_format" };
  const root = parsed as Record<string, unknown>;

  const chats: Array<{ chat: Chat; messages: ChatMessage[] }> = [];
  if (Array.isArray(root.chats)) {
    for (const entry of root.chats) {
      const clean = parseChatEntry(entry);
      if (clean) chats.push(clean);
    }
  } else if (root.chat && typeof root.chat === "object") {
    const clean = parseChatEntry({ chat: root.chat, messages: root.messages });
    if (clean) chats.push(clean);
  } else if (!Array.isArray(root.workspace)) {
    return { error: "unsupported_format" };
  }

  const workspace: Array<{ path: string; content: string; updatedAt: number }> = [];
  if (Array.isArray(root.workspace)) {
    for (const entry of root.workspace) {
      if (!entry || typeof entry !== "object") continue;
      const w = entry as Record<string, unknown>;
      if (typeof w.path !== "string" || typeof w.content !== "string") continue;
      const cleanPath = normalizeWorkspacePath(w.path);
      if (!cleanPath) continue;
      workspace.push({
        path: cleanPath,
        content: w.content,
        updatedAt: typeof w.updatedAt === "number" && Number.isFinite(w.updatedAt) ? w.updatedAt : Date.now(),
      });
    }
  }

  if (!chats.length && !workspace.length) return { error: "unsupported_format" };
  return { chats, workspace };
}

/** Preview what a backup import will add without mutating local storage. */
export function previewBackupImport(store: ChatStore, backup: ParsedBackup): BackupImportPreview {
  let newChats = 0;
  let skippedChats = 0;
  let newMessages = 0;
  for (const entry of backup.chats) {
    if (store.chat(entry.chat.id)) {
      skippedChats += 1;
    } else {
      newChats += 1;
      newMessages += entry.messages.length;
    }
  }
  return { newChats, skippedChats, newMessages, workspaceFiles: backup.workspace.length };
}

/** Non-destructively merge a parsed backup into the local SQLite store & sandbox workspace. */
export function applyBackupImport(store: ChatStore, workspace: WorkspaceStore, backup: ParsedBackup): BackupImportResult {
  let newChats = 0;
  let skippedChats = 0;
  let newMessages = 0;
  for (const entry of backup.chats) {
    if (store.chat(entry.chat.id)) {
      skippedChats += 1;
      continue;
    }
    store.save(entry.chat);
    for (const message of entry.messages) {
      try {
        store.append(entry.chat.id, message);
        newMessages += 1;
      } catch {
        // Regenerate message ID if a duplicate message ID exists in another chat.
        store.append(entry.chat.id, { ...message, id: newId() });
        newMessages += 1;
      }
    }
    newChats += 1;
  }
  let workspaceFiles = 0;
  for (const file of backup.workspace) {
    workspace.write(file.path, file.content);
    workspaceFiles += 1;
  }
  return { newChats, skippedChats, newMessages, workspaceFiles };
}

function formatIso(ts: number): string {
  try {
    return new Date(ts).toISOString().replace("T", " ").slice(0, 19);
  } catch {
    return "";
  }
}

/** Export one local conversation into a clean, readable Markdown document. */
export function exportChatMarkdown(chat: Chat, messages: readonly ChatMessage[]): string {
  const lines: string[] = [
    `# ${chat.title || "Untitled conversation"}`,
    "",
    `- **Model**: \`${chat.model.modelId}\``,
    `- **Updated**: ${formatIso(chat.updatedAt)}`,
    `- **Messages**: ${messages.length}`,
    "",
    "---",
    "",
  ];

  for (const m of messages) {
    if (m.isCompaction) {
      lines.push("> **[Context Compacted]**", "");
      if (m.compactionSummary) {
        lines.push(...m.compactionSummary.split("\n").map((line) => `> ${line}`), "");
      }
      continue;
    }
    if (m.role === "user") {
      lines.push(`## User (${formatIso(m.createdAt)})`, "", m.text, "");
      continue;
    }
    if (m.role === "tool") {
      const status = m.failed || m.toolStatus === "error" || m.toolStatus === "denied" ? ` (${m.toolStatus ?? "error"})` : "";
      lines.push(`### Tool: ${m.toolName ?? "tool"}${status}`, "");
      if (m.toolArgs && Object.keys(m.toolArgs).length) {
        lines.push("```json", JSON.stringify(m.toolArgs, null, 2), "```", "");
      }
      if (m.text.trim()) {
        lines.push("```text", m.text.slice(0, 4000), "```", "");
      }
      continue;
    }
    lines.push(`## Assistant (${formatIso(m.createdAt)})`, "");
    if (m.thinking?.trim()) {
      lines.push("<details><summary>Thinking</summary>", "", m.thinking.trim(), "", "</details>", "");
    }
    if (m.text.trim()) lines.push(m.text, "");
  }

  return lines.join("\n").trimEnd() + "\n";
}

/** Export one local conversation as lossless JSON. */
export function exportChatJson(chat: Chat, messages: readonly ChatMessage[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      chat,
      messages,
    },
    null,
    2,
  );
}

/** Export all local conversations and optional sandboxed workspace files as a full JSON backup. */
export function exportAllBackupJson(store: ChatStore, workspaceFiles: readonly WorkspaceFile[] = []): string {
  const active = store.chats({ archived: false });
  const archived = store.chats({ archived: true });
  const allChats = [...active, ...archived];
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      chats: allChats.map((chat) => ({
        chat,
        messages: store.messages(chat.id),
      })),
      workspace: workspaceFiles,
    },
    null,
    2,
  );
}
