import type { Chat, ChatMessage, ChatStore, WorkspaceFile } from "./types";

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
