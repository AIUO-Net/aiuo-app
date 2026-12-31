import { openDatabaseSync } from "expo-sqlite";

import type { Chat, ChatMessage, ChatStore } from "./types";

type ChatRow = { id: string; title: string; provider_id: string; model_id: string; updated_at: number };
type MessageRow = { id: string; role: ChatMessage["role"]; text: string; end: ChatMessage["end"] | null; created_at: number };

const toChat = (row: ChatRow): Chat => ({ id: row.id, title: row.title, model: { providerId: row.provider_id, modelId: row.model_id }, updatedAt: row.updated_at });

/** Conversations of this phone. Schema changes add a step to `MIGRATIONS`. */
const MIGRATIONS = [`
  CREATE TABLE chat (id TEXT PRIMARY KEY, title TEXT NOT NULL, provider_id TEXT NOT NULL, model_id TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE message (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, chat_id TEXT NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
    role TEXT NOT NULL, text TEXT NOT NULL, "end" TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX message_chat ON message(chat_id, seq);
`];

export function openChatStore(name = "chats.db"): ChatStore {
  const db = openDatabaseSync(name);
  db.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const version = db.getFirstSync<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0;
  for (let step = version; step < MIGRATIONS.length; step += 1) {
    db.withTransactionSync(() => db.execSync(`${MIGRATIONS[step]!}; PRAGMA user_version = ${step + 1};`));
  }
  return {
    chats: () => db.getAllSync<ChatRow>("SELECT * FROM chat ORDER BY updated_at DESC").map(toChat),
    chat(id) {
      const row = db.getFirstSync<ChatRow>("SELECT * FROM chat WHERE id = ?", id);
      return row ? toChat(row) : null;
    },
    save({ id, title, model, updatedAt }) {
      db.runSync(
        `INSERT INTO chat (id, title, provider_id, model_id, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, provider_id = excluded.provider_id, model_id = excluded.model_id, updated_at = excluded.updated_at`,
        id, title, model.providerId, model.modelId, updatedAt,
      );
    },
    remove: (id) => void db.runSync("DELETE FROM chat WHERE id = ?", id),
    messages: (chatId) => db.getAllSync<MessageRow>('SELECT id, role, text, "end", created_at FROM message WHERE chat_id = ? ORDER BY seq', chatId)
      .map(({ id, role, text, end, created_at }) => ({ id, role, text, createdAt: created_at, ...(end ? { end } : {}) })),
    append: (chatId, { id, role, text, end, createdAt }) =>
      void db.runSync('INSERT INTO message (id, chat_id, role, text, "end", created_at) VALUES (?, ?, ?, ?, ?, ?)', id, chatId, role, text, end ?? null, createdAt),
  };
}
