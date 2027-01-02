import { openDatabaseSync } from "expo-sqlite";

import { newId } from "@/lib/id";
import { compactRemoteSnapshot, type CachedRemoteSession, type RemoteCacheStore } from "@/machines/offline-cache";

import { capToolPayload } from "./compaction";
import type { ModelsDevCacheStore, ModelsDevSnapshot } from "./models-dev";
import type {
  ApprovalPolicy,
  Chat,
  ChatAttachment,
  ChatMessage,
  ChatStore,
  CompactionMeta,
  DailyUsageBucket,
  MessagePage,
  StorageStats,
  TokenUsage,
  ToolCall,
  WorkspaceFile,
  WorkspaceStore,
} from "./types";

const MAX_REMOTE_CACHE_SESSIONS = 50;

type ChatRow = {
  id: string;
  title: string;
  provider_id: string;
  model_id: string;
  updated_at: number;
  pinned?: number;
  archived?: number;
  approval?: string | null;
  system_prompt?: string | null;
  last_text?: string | null;
};
type MessageRow = {
  seq: number;
  id: string;
  role: ChatMessage["role"];
  text: string;
  end: ChatMessage["end"] | null;
  created_at: number;
  meta?: string | null;
};
type WorkspaceRow = { path: string; content: string; updated_at: number };
type RemoteCacheRow = {
  machine_id: string;
  session_id: string;
  title: string;
  project_label: string | null;
  messages_json: string;
  updated_at: number;
};

type MessageMeta = {
  attachments?: ChatAttachment[];
  thinking?: string;
  usage?: TokenUsage;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  toolResult?: unknown;
  toolStatus?: "success" | "error" | "denied";
  toolDurationMs?: number;
  failed?: boolean;
  isCompaction?: boolean;
  compactionSummary?: string;
  compactionMeta?: CompactionMeta;
};

const isApprovalPolicy = (value: unknown): value is ApprovalPolicy =>
  value === "tiered" || value === "auto" || value === "ask";

function cleanPreview(raw: string | null | undefined, title: string): string | undefined {
  if (!raw) return undefined;
  const plain = raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, " ").replace(/```/g, " "))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`~>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return undefined;
  const normalizedTitle = title.replace(/\s+/g, " ").trim();
  if (normalizedTitle && plain === normalizedTitle) return undefined;
  return plain.length > 120 ? `${plain.slice(0, 120)}…` : plain;
}

const toChat = (row: ChatRow): Chat => {
  const preview = cleanPreview(row.last_text, row.title);
  return {
    id: row.id,
    title: row.title,
    model: { providerId: row.provider_id, modelId: row.model_id },
    updatedAt: row.updated_at,
    pinned: Boolean(row.pinned),
    archived: Boolean(row.archived),
    ...(isApprovalPolicy(row.approval) ? { approvalPolicy: row.approval } : {}),
    ...(row.system_prompt?.trim() ? { systemPrompt: row.system_prompt } : {}),
    ...(preview ? { preview } : {}),
  };
};

function parseMeta(raw: string | null | undefined): MessageMeta {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as MessageMeta) : {};
  } catch {
    return {};
  }
}

function packMeta(message: ChatMessage): string | null {
  const meta: MessageMeta = {};
  if (message.attachments?.length) meta.attachments = message.attachments;
  if (message.thinking) meta.thinking = message.thinking;
  if (message.usage) meta.usage = message.usage;
  if (message.toolCalls?.length) meta.toolCalls = message.toolCalls;
  if (message.toolCallId) meta.toolCallId = message.toolCallId;
  if (message.toolName) meta.toolName = message.toolName;
  if (message.toolArgs !== undefined) meta.toolArgs = message.toolArgs;
  if (message.toolResult !== undefined) meta.toolResult = message.toolResult;
  if (message.toolStatus) meta.toolStatus = message.toolStatus;
  if (message.toolDurationMs !== undefined) meta.toolDurationMs = message.toolDurationMs;
  if (message.failed) meta.failed = true;
  if (message.isCompaction) meta.isCompaction = true;
  if (message.compactionSummary) meta.compactionSummary = message.compactionSummary;
  if (message.compactionMeta) meta.compactionMeta = message.compactionMeta;
  return Object.keys(meta).length ? JSON.stringify(meta) : null;
}

const toMessage = ({ id, role, text, end, created_at, meta }: MessageRow): ChatMessage => ({
  id,
  role,
  text,
  createdAt: created_at,
  ...(end ? { end } : {}),
  ...parseMeta(meta),
});

/** Conversations, sandboxed workspace, and offline remote cache. Schema changes add a step to `MIGRATIONS`. */
const MIGRATIONS = [`
  CREATE TABLE chat (id TEXT PRIMARY KEY, title TEXT NOT NULL, provider_id TEXT NOT NULL, model_id TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE message (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, chat_id TEXT NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
    role TEXT NOT NULL, text TEXT NOT NULL, "end" TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX message_chat ON message(chat_id, seq);
`, `
  ALTER TABLE chat ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
`, `
  ALTER TABLE chat ADD COLUMN approval TEXT;
  ALTER TABLE message ADD COLUMN meta TEXT;
  CREATE TABLE IF NOT EXISTS workspace_file (
    path TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`, `
  ALTER TABLE chat ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS remote_cache (
    machine_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    title TEXT NOT NULL,
    project_label TEXT,
    messages_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (machine_id, session_id)
  );
  CREATE INDEX IF NOT EXISTS remote_cache_updated ON remote_cache(updated_at DESC);
`, `
  CREATE TABLE IF NOT EXISTS models_dev_cache (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    fetched_at INTEGER NOT NULL,
    provider_count INTEGER NOT NULL,
    records_json TEXT NOT NULL
  );
`, `
  CREATE TABLE IF NOT EXISTS models_dev_cache_chunk (
    chunk_index INTEGER PRIMARY KEY,
    payload TEXT NOT NULL
  );
`, `
  ALTER TABLE chat ADD COLUMN system_prompt TEXT;
`];

function initFts(db: ReturnType<typeof openDatabaseSync>): boolean {
  try {
    const existed = db.getFirstSync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'message_fts'",
    );
    db.execSync(`
      CREATE VIRTUAL TABLE IF NOT EXISTS message_fts USING fts5(
        text,
        chat_id UNINDEXED,
        tokenize = 'unicode61'
      );
      CREATE TRIGGER IF NOT EXISTS message_fts_insert AFTER INSERT ON message WHEN NEW.role != 'tool' BEGIN
        INSERT INTO message_fts(rowid, text, chat_id) VALUES (NEW.seq, NEW.text, NEW.chat_id);
      END;
      CREATE TRIGGER IF NOT EXISTS message_fts_delete AFTER DELETE ON message BEGIN
        DELETE FROM message_fts WHERE rowid = OLD.seq;
      END;
    `);
    if (!existed) {
      db.execSync(`
        INSERT INTO message_fts(rowid, text, chat_id)
        SELECT seq, text, chat_id FROM message WHERE role != 'tool';
      `);
    }
    return true;
  } catch {
    return false;
  }
}

function openDb(name: string) {
  const db = openDatabaseSync(name);
  db.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const version = db.getFirstSync<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0;
  for (let step = version; step < MIGRATIONS.length; step += 1) {
    db.withTransactionSync(() => db.execSync(`${MIGRATIONS[step]!}; PRAGMA user_version = ${step + 1};`));
  }
  const ftsReady = initFts(db);
  return { db, ftsReady };
}

function toFtsQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((tok) => tok.replace(/["'*^():-]/g, ""))
    .filter((tok) => tok.length >= 2 && !/[\u4e00-\u9fff]/.test(tok));
  if (!tokens.length) return null;
  return tokens.map((tok) => `"${tok}"*`).join(" AND ");
}

export function openChatStore(name = "chats.db"): ChatStore & { workspace: WorkspaceStore; remoteCache: RemoteCacheStore; modelsDevCache: ModelsDevCacheStore } {
  const { db, ftsReady } = openDb(name);

  const CHUNK_SIZE = 200_000;
  const modelsDevCache: ModelsDevCacheStore = {
    load(): ModelsDevSnapshot | null {
      try {
        const row = db.getFirstSync<{ fetched_at: number; provider_count: number; records_json: string }>(
          "SELECT fetched_at, provider_count, records_json FROM models_dev_cache WHERE id = 1",
        );
        if (!row) return null;
        let payloadText = row.records_json;
        if (!payloadText) {
          const chunks = db.getAllSync<{ payload: string }>(
            "SELECT payload FROM models_dev_cache_chunk ORDER BY chunk_index ASC",
          );
          if (!chunks.length) return null;
          payloadText = chunks.map((c) => c.payload).join("");
        }
        const parsed = JSON.parse(payloadText);
        if (Array.isArray(parsed)) {
          return { fetchedAt: row.fetched_at, providerCount: row.provider_count, records: parsed };
        }
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.records)) {
          return {
            fetchedAt: row.fetched_at,
            providerCount: row.provider_count,
            records: parsed.records,
            ...(parsed.providerApis && typeof parsed.providerApis === "object" ? { providerApis: parsed.providerApis } : {}),
          };
        }
        return null;
      } catch {
        return null;
      }
    },
    save(snapshot) {
      try {
        const payload = JSON.stringify({
          records: snapshot.records,
          ...(snapshot.providerApis ? { providerApis: snapshot.providerApis } : {}),
        });
        db.withTransactionSync(() => {
          db.runSync("DELETE FROM models_dev_cache_chunk");
          for (let offset = 0, index = 0; offset < payload.length; offset += CHUNK_SIZE, index += 1) {
            db.runSync(
              "INSERT INTO models_dev_cache_chunk (chunk_index, payload) VALUES (?, ?)",
              index, payload.slice(offset, offset + CHUNK_SIZE),
            );
          }
          db.runSync(
            `INSERT INTO models_dev_cache (id, fetched_at, provider_count, records_json) VALUES (1, ?, ?, '')
             ON CONFLICT(id) DO UPDATE SET fetched_at = excluded.fetched_at, provider_count = excluded.provider_count, records_json = ''`,
            snapshot.fetchedAt, snapshot.providerCount,
          );
        });
      } catch {
        // Ignore storage write errors so in-memory models.dev catalog still works for the session.
      }
    },
    clear() {
      try {
        db.withTransactionSync(() => {
          db.runSync("DELETE FROM models_dev_cache");
          db.runSync("DELETE FROM models_dev_cache_chunk");
        });
      } catch {
        // ignore
      }
    },
  };

  const workspace: WorkspaceStore = {
    read(path) {
      const row = db.getFirstSync<WorkspaceRow>("SELECT path, content, updated_at FROM workspace_file WHERE path = ?", path);
      return row ? { path: row.path, content: row.content, updatedAt: row.updated_at } : null;
    },
    write(path, content) {
      const updatedAt = Date.now();
      db.runSync(
        `INSERT INTO workspace_file (path, content, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
        path, content, updatedAt,
      );
      return { path, content, updatedAt };
    },
    remove(path) {
      const res = db.runSync("DELETE FROM workspace_file WHERE path = ?", path);
      return (res.changes ?? 0) > 0;
    },
    list(): WorkspaceFile[] {
      return db.getAllSync<WorkspaceRow>("SELECT path, content, updated_at FROM workspace_file ORDER BY path ASC")
        .map((row) => ({ path: row.path, content: row.content, updatedAt: row.updated_at }));
    },
  };

  const remoteCache: RemoteCacheStore = {
    get(machineId, sessionId): CachedRemoteSession | null {
      const row = db.getFirstSync<RemoteCacheRow>(
        "SELECT machine_id, session_id, title, project_label, messages_json, updated_at FROM remote_cache WHERE machine_id = ? AND session_id = ?",
        machineId, sessionId,
      );
      if (!row) return null;
      try {
        const messages = JSON.parse(row.messages_json);
        if (!Array.isArray(messages)) return null;
        return {
          machineId: row.machine_id,
          sessionId: row.session_id,
          title: row.title,
          ...(row.project_label ? { projectLabel: row.project_label } : {}),
          messages,
          updatedAt: row.updated_at,
        };
      } catch {
        return null;
      }
    },
    put(entry) {
      const compact = compactRemoteSnapshot(entry);
      const json = JSON.stringify(compact.messages);
      db.runSync(
        `INSERT INTO remote_cache (machine_id, session_id, title, project_label, messages_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(machine_id, session_id) DO UPDATE SET
           title = excluded.title, project_label = excluded.project_label,
           messages_json = excluded.messages_json, updated_at = excluded.updated_at`,
        compact.machineId, compact.sessionId, compact.title, compact.projectLabel ?? null, json, compact.updatedAt,
      );
      // Cap total cached sessions to prevent unbounded growth.
      db.runSync(
        `DELETE FROM remote_cache WHERE rowid NOT IN (
           SELECT rowid FROM remote_cache ORDER BY updated_at DESC LIMIT ?
         )`,
        MAX_REMOTE_CACHE_SESSIONS,
      );
    },
    remove(machineId, sessionId) {
      db.runSync("DELETE FROM remote_cache WHERE machine_id = ? AND session_id = ?", machineId, sessionId);
    },
    clear() {
      const res = db.runSync("DELETE FROM remote_cache");
      return res.changes ?? 0;
    },
  };

  return {
    workspace,
    remoteCache,
    modelsDevCache,
    chats(options) {
      const archived = options?.archived ? 1 : 0;
      return db.getAllSync<ChatRow>(
        `SELECT c.*, (
           SELECT m.text FROM message m
           WHERE m.chat_id = c.id AND m.role IN ('user', 'assistant') AND trim(m.text) != ''
           ORDER BY m.seq DESC LIMIT 1
         ) AS last_text
         FROM chat c WHERE c.archived = ? ORDER BY c.pinned DESC, c.updated_at DESC`,
        archived,
      ).map(toChat);
    },
    chat(id) {
      const row = db.getFirstSync<ChatRow>("SELECT * FROM chat WHERE id = ?", id);
      return row ? toChat(row) : null;
    },
    save({ id, title, model, updatedAt, pinned, archived, approvalPolicy, systemPrompt }) {
      db.runSync(
        `INSERT INTO chat (id, title, provider_id, model_id, updated_at, pinned, archived, approval, system_prompt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, provider_id = excluded.provider_id, model_id = excluded.model_id,
           updated_at = excluded.updated_at, pinned = excluded.pinned, archived = excluded.archived, approval = excluded.approval, system_prompt = excluded.system_prompt`,
        id, title, model.providerId, model.modelId, updatedAt, pinned ? 1 : 0, archived ? 1 : 0, approvalPolicy ?? null, systemPrompt?.trim() ? systemPrompt : null,
      );
    },
    archive(id, archived) {
      db.runSync("UPDATE chat SET archived = ?, pinned = CASE WHEN ? = 1 THEN 0 ELSE pinned END WHERE id = ?", archived ? 1 : 0, archived ? 1 : 0, id);
    },
    fork(sourceChatId, targetChatId, title, throughMessageId) {
      const src = db.getFirstSync<ChatRow>("SELECT * FROM chat WHERE id = ?", sourceChatId);
      if (!src) return null;
      let maxSeq: number | null = null;
      if (throughMessageId) {
        const anchor = db.getFirstSync<{ seq: number }>(
          "SELECT seq FROM message WHERE chat_id = ? AND id = ?",
          sourceChatId, throughMessageId,
        );
        if (!anchor) return null;
        maxSeq = anchor.seq;
      }
      const now = Date.now();
      const forkedTitle = title ?? (src.title ? `${src.title} (Fork)` : "");
      const rows = maxSeq !== null
        ? db.getAllSync<MessageRow>(
          'SELECT seq, id, role, text, "end", created_at, meta FROM message WHERE chat_id = ? AND seq <= ? ORDER BY seq ASC',
          sourceChatId, maxSeq,
        )
        : db.getAllSync<MessageRow>(
          'SELECT seq, id, role, text, "end", created_at, meta FROM message WHERE chat_id = ? ORDER BY seq ASC',
          sourceChatId,
        );
      db.withTransactionSync(() => {
        db.runSync(
          "INSERT INTO chat (id, title, provider_id, model_id, updated_at, pinned, archived, approval, system_prompt) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)",
          targetChatId, forkedTitle, src.provider_id, src.model_id, now, src.approval ?? null, src.system_prompt ?? null,
        );
        for (const row of rows) {
          db.runSync(
            'INSERT INTO message (id, chat_id, role, text, "end", created_at, meta) VALUES (?, ?, ?, ?, ?, ?, ?)',
            newId(), targetChatId, row.role, row.text, row.end ?? null, row.created_at, row.meta ?? null,
          );
        }
      });
      return toChat({ ...src, id: targetChatId, title: forkedTitle, updated_at: now, pinned: 0, archived: 0 });
    },
    remove: (id) => void db.runSync("DELETE FROM chat WHERE id = ?", id),
    messages: (chatId) =>
      db.getAllSync<MessageRow>('SELECT seq, id, role, text, "end", created_at, meta FROM message WHERE chat_id = ? ORDER BY seq', chatId)
        .map(toMessage),
    messagesPage(chatId, options): MessagePage {
      const limit = Math.max(1, options?.limit ?? 60);
      const beforeSeq = options?.beforeSeq;
      const rows = beforeSeq !== undefined
        ? db.getAllSync<MessageRow>(
          'SELECT seq, id, role, text, "end", created_at, meta FROM message WHERE chat_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?',
          chatId, beforeSeq, limit + 1,
        )
        : db.getAllSync<MessageRow>(
          'SELECT seq, id, role, text, "end", created_at, meta FROM message WHERE chat_id = ? ORDER BY seq DESC LIMIT ?',
          chatId, limit + 1,
        );
      const hasOlder = rows.length > limit;
      const sliced = (hasOlder ? rows.slice(0, limit) : rows).reverse();
      return {
        messages: sliced.map(toMessage),
        hasOlder,
        oldestSeq: sliced[0]?.seq ?? null,
      };
    },
    append: (chatId, message) =>
      void db.runSync(
        'INSERT INTO message (id, chat_id, role, text, "end", created_at, meta) VALUES (?, ?, ?, ?, ?, ?, ?)',
        message.id, chatId, message.role, message.text, message.end ?? null, message.createdAt, packMeta(message),
      ),
    truncateFrom(chatId, messageId) {
      const anchor = db.getFirstSync<{ seq: number }>(
        "SELECT seq FROM message WHERE chat_id = ? AND id = ?",
        chatId, messageId,
      );
      if (!anchor) return false;
      db.withTransactionSync(() => {
        db.runSync("DELETE FROM message WHERE chat_id = ? AND seq >= ?", chatId, anchor.seq);
      });
      return true;
    },
    deleteMessage(chatId, messageId) {
      const rows = db.getAllSync<{ seq: number; id: string; role: ChatMessage["role"] }>(
        "SELECT seq, id, role FROM message WHERE chat_id = ? ORDER BY seq ASC",
        chatId,
      );
      const start = rows.findIndex((row) => row.id === messageId);
      if (start < 0) return false;
      let end = start + 1;
      if (rows[start]!.role === "user") {
        while (end < rows.length && rows[end]!.role !== "user") end += 1;
      }
      db.withTransactionSync(() => {
        if (end < rows.length) {
          db.runSync(
            "DELETE FROM message WHERE chat_id = ? AND seq >= ? AND seq < ?",
            chatId, rows[start]!.seq, rows[end]!.seq,
          );
        } else {
          db.runSync(
            "DELETE FROM message WHERE chat_id = ? AND seq >= ?",
            chatId, rows[start]!.seq,
          );
        }
      });
      return true;
    },
    searchMessages(query) {
      const needle = query.trim();
      if (!needle) return [];
      const seen = new Set<string>();
      const out: Array<{ chatId: string; snippet: string }> = [];

      // Fast path: SQLite FTS5 for Latin/alphanumeric tokens.
      const ftsQuery = ftsReady ? toFtsQuery(needle) : null;
      if (ftsQuery) {
        try {
          const ftsRows = db.getAllSync<{ chat_id: string; text: string }>(
            "SELECT chat_id, text FROM message_fts WHERE message_fts MATCH ? ORDER BY rowid DESC LIMIT 120",
            ftsQuery,
          );
          for (const row of ftsRows) {
            if (seen.has(row.chat_id)) continue;
            seen.add(row.chat_id);
            out.push({ chatId: row.chat_id, snippet: excerptAround(row.text, needle) });
          }
          if (out.length) return out;
        } catch {
          // Fall through to LIKE query if FTS5 rejects syntax.
        }
      }

      // Fallback & CJK substring search.
      const escaped = needle.replace(/[\\%_]/g, "\\$&");
      const rows = db.getAllSync<{ chat_id: string; text: string }>(
        "SELECT chat_id, text FROM message WHERE role != 'tool' AND text LIKE ? ESCAPE '\\' ORDER BY seq DESC LIMIT 120",
        `%${escaped}%`,
      );
      for (const row of rows) {
        if (seen.has(row.chat_id)) continue;
        seen.add(row.chat_id);
        out.push({ chatId: row.chat_id, snippet: excerptAround(row.text, needle) });
      }
      return out;
    },
    stats(): StorageStats {
      const chatCounts = db.getFirstSync<{ active: number; archived: number }>(
        "SELECT SUM(CASE WHEN archived = 0 THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN archived = 1 THEN 1 ELSE 0 END) AS archived FROM chat",
      );
      const msgStats = db.getFirstSync<{ count: number; textBytes: number; metaBytes: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(CAST(text AS BLOB))), 0) AS textBytes, COALESCE(SUM(LENGTH(CAST(COALESCE(meta, '') AS BLOB))), 0) AS metaBytes FROM message",
      );
      const wsStats = db.getFirstSync<{ count: number; bytes: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(CAST(content AS BLOB))), 0) AS bytes FROM workspace_file",
      );
      const rcStats = db.getFirstSync<{ count: number; bytes: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(CAST(messages_json AS BLOB))), 0) AS bytes FROM remote_cache",
      );
      return {
        chats: chatCounts?.active ?? 0,
        archivedChats: chatCounts?.archived ?? 0,
        messages: msgStats?.count ?? 0,
        messageBytes: msgStats?.textBytes ?? 0,
        toolMetaBytes: msgStats?.metaBytes ?? 0,
        workspaceFiles: wsStats?.count ?? 0,
        workspaceBytes: wsStats?.bytes ?? 0,
        remoteCacheSessions: rcStats?.count ?? 0,
        remoteCacheBytes: rcStats?.bytes ?? 0,
      };
    },
    usageHistory(days = 7): DailyUsageBucket[] {
      const span = Math.max(1, Math.min(90, Math.round(days)));
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (span - 1)).getTime();
      const rows = db.getAllSync<{ created_at: number; meta: string | null }>(
        "SELECT created_at, meta FROM message WHERE role = 'assistant' AND created_at >= ? AND meta IS NOT NULL",
        start,
      );
      const buckets = new Map<string, DailyUsageBucket>();
      for (let i = 0; i < span; i += 1) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (span - 1 - i));
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        buckets.set(key, { date: key, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, totalTokens: 0, turnCount: 0 });
      }
      for (const row of rows) {
        const meta = parseMeta(row.meta);
        if (!meta.usage) continue;
        const d = new Date(row.created_at);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const bucket = buckets.get(key);
        if (!bucket) continue;
        bucket.inputTokens += meta.usage.input ?? 0;
        bucket.outputTokens += meta.usage.output ?? 0;
        bucket.cacheReadTokens += meta.usage.cacheRead ?? 0;
        bucket.totalTokens += meta.usage.total ?? ((meta.usage.input ?? 0) + (meta.usage.output ?? 0));
        bucket.turnCount += 1;
      }
      return [...buckets.values()];
    },
    pruneToolResults(maxChars = 600): number {
      const rows = db.getAllSync<{ seq: number; text: string; meta: string | null }>(
        "SELECT seq, text, meta FROM message WHERE role = 'tool' AND (LENGTH(text) > ? OR LENGTH(COALESCE(meta, '')) > ?)",
        maxChars,
        maxChars * 2,
      );
      if (!rows.length) return 0;
      db.withTransactionSync(() => {
        for (const row of rows) {
          const meta = parseMeta(row.meta);
          const capped = capToolPayload(row.text, meta.toolResult, maxChars, maxChars);
          const nextMeta: MessageMeta = { ...meta, toolResult: capped.result };
          db.runSync("UPDATE message SET text = ?, meta = ? WHERE seq = ?", capped.text, JSON.stringify(nextMeta), row.seq);
        }
      });
      try {
        db.execSync("VACUUM;");
      } catch {
        // Ignore vacuum failure if another transaction is active.
      }
      return rows.length;
    },
    clearWorkspace() {
      const res = db.runSync("DELETE FROM workspace_file");
      return res.changes ?? 0;
    },
    clearRemoteCache() {
      return remoteCache.clear();
    },
  };
}

/** Pull a compact single-line snippet centered around the matched query. */
export function excerptAround(text: string, query: string, radius = 48): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const idx = flat.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return flat.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  const end = Math.min(flat.length, idx + query.length + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}
