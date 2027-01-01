import type { RichMessage } from "./messages";

export type CachedRemoteSession = {
  machineId: string;
  sessionId: string;
  title: string;
  projectLabel?: string;
  messages: RichMessage[];
  updatedAt: number;
};

export interface RemoteCacheStore {
  get(machineId: string, sessionId: string): CachedRemoteSession | null;
  put(entry: CachedRemoteSession): void;
  remove(machineId: string, sessionId: string): void;
  clear(): number;
}

const MAX_CACHED_MESSAGES = 80;
const MAX_CACHED_TEXT = 16_000;

function slimMessage(message: RichMessage): RichMessage {
  const text = message.text.length > MAX_CACHED_TEXT
    ? `${message.text.slice(0, MAX_CACHED_TEXT)}\n…`
    : message.text;
  const thinking = message.thinking && message.thinking.length > 4_000
    ? `${message.thinking.slice(0, 4_000)}\n…`
    : message.thinking;
  // Drop bulky raw toolResult payloads in offline cache while keeping readable tool metadata.
  const { toolResult: _dropped, ...rest } = message;
  return {
    ...rest,
    text,
    ...(thinking ? { thinking } : {}),
  };
}

/** Trim a remote session snapshot to a compact, fast offline-readable payload. */
export function compactRemoteSnapshot(entry: CachedRemoteSession): CachedRemoteSession {
  return {
    ...entry,
    messages: entry.messages.slice(-MAX_CACHED_MESSAGES).map(slimMessage),
  };
}

export class MemoryRemoteCache implements RemoteCacheStore {
  private readonly items = new Map<string, CachedRemoteSession>();
  private key(machineId: string, sessionId: string): string {
    return `${machineId}\0${sessionId}`;
  }
  get(machineId: string, sessionId: string): CachedRemoteSession | null {
    return this.items.get(this.key(machineId, sessionId)) ?? null;
  }
  put(entry: CachedRemoteSession): void {
    this.items.set(this.key(entry.machineId, entry.sessionId), compactRemoteSnapshot(entry));
  }
  remove(machineId: string, sessionId: string): void {
    this.items.delete(this.key(machineId, sessionId));
  }
  clear(): number {
    const count = this.items.size;
    this.items.clear();
    return count;
  }
}

let activeCache: RemoteCacheStore | null = null;

/** Register the persistent SQLite remote cache store at startup. */
export function setRemoteCacheStore(store: RemoteCacheStore | null): void {
  activeCache = store;
}

export function getRemoteCacheStore(): RemoteCacheStore | null {
  return activeCache;
}
