/** How a service is spoken to. Most vendors offer the OpenAI form. */
export type Protocol = "openai" | "anthropic";

/** A model service this phone calls itself. Its key lives in the secure store, never here. */
export type Provider = {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  /** Models offered in the pickers, in the order they were chosen. */
  models: string[];
};

export type ModelRef = { providerId: string; modelId: string };

/** Tool definition passed to OpenAI / Anthropic tool-calling APIs. */
export type ToolDef = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

/** One tool invocation requested by the model during a turn. */
export type ToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

/**
 * Approval policy for phone-local agent tool calls:
 * - `tiered`: read-only tools auto-run; mutating / web / JS / MCP tools ask for approval.
 * - `auto`: run all enabled tools automatically without pausing.
 * - `ask`: ask before every tool invocation.
 */
export type ApprovalPolicy = "tiered" | "auto" | "ask";

export type LocalToolDecision = "allow-once" | "allow-chat" | "deny";

export type LocalToolApproval = {
  requestId: string;
  toolName: string;
  displayName: string;
  reason: string;
  risk: "low" | "medium" | "high";
  args: Record<string, unknown>;
  before?: string;
  after?: string;
  serverName?: string;
};

export type TokenUsage = {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
  total: number;
};

export type CompactionMeta = {
  generation: number;
  tokensBefore: number;
  tokensAfter: number;
  modelId?: string;
  reason?: "threshold" | "manual" | "overflow";
  fallback?: "retained_tail";
  readFiles?: string[];
  modifiedFiles?: string[];
};

export type ChatAttachment = {
  kind: "image" | "file";
  name: string;
  mimeType?: string;
  size?: number;
  /** Raw base64 (without data: prefix) or data URL for images; UTF-8 text excerpt for files. */
  data?: string;
  ref?: string;
};

export type QueuedLocalPrompt = {
  id: string;
  text: string;
  attachments?: ChatAttachment[];
};

export type ChatRole = "user" | "assistant" | "tool";
export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  attachments?: ChatAttachment[];
  /** `stopped` by the user, or cut off by the model's `length` limit. */
  end?: "stopped" | "length";
  createdAt: number;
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

export type Chat = {
  id: string;
  title: string;
  model: ModelRef;
  updatedAt: number;
  pinned?: boolean;
  archived?: boolean;
  approvalPolicy?: ApprovalPolicy;
  /** Optional per-conversation system instructions for local phone chats. */
  systemPrompt?: string;
  /** Compact plain-text snippet of the most recent message, when available. */
  preview?: string;
};

/** Remote MCP server configuration. Secret token / auth header value lives in `secrets`, never here. */
export type McpTransport = "auto" | "streamable-http" | "sse";

export type McpToolInfo = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type McpServerConfig = {
  id: string;
  name: string;
  url: string;
  transport: McpTransport;
  enabled: boolean;
  /** Header name for the secret token, defaults to `Authorization` (Bearer prefixed if bare token). */
  headerName?: string;
  tools: McpToolInfo[];
  lastSyncedAt?: number;
};

/** Standard SKILL.md entry compatible with Agent Skills / PI-Desktop. */
export type SkillRecord = {
  id: string;
  name: string;
  description: string;
  /** Markdown instruction body (frontmatter stripped). */
  content: string;
  /** Original raw SKILL.md text preserved for editing. */
  raw: string;
  sourceUrl?: string;
  enabled: boolean;
  updatedAt: number;
};

/** Virtual sandboxed file stored on the phone for built-in workspace tools. */
export type WorkspaceFile = {
  path: string;
  content: string;
  updatedAt: number;
};

export interface WorkspaceStore {
  read(path: string): WorkspaceFile | null;
  write(path: string, content: string): WorkspaceFile;
  remove(path: string): boolean;
  list(): WorkspaceFile[];
}

export type StorageStats = {
  chats: number;
  archivedChats: number;
  messages: number;
  messageBytes: number;
  toolMetaBytes: number;
  workspaceFiles: number;
  workspaceBytes: number;
  remoteCacheSessions: number;
  remoteCacheBytes: number;
};

export type MessagePage = {
  messages: ChatMessage[];
  hasOlder: boolean;
  oldestSeq: number | null;
};

export type DailyUsageBucket = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  turnCount: number;
};

/** Where conversations of this phone are kept. */
export interface ChatStore {
  chats(options?: { archived?: boolean }): Chat[];
  chat(id: string): Chat | null;
  save(chat: Chat): void;
  remove(id: string): void;
  messages(chatId: string): ChatMessage[];
  messagesPage?(chatId: string, options?: { beforeSeq?: number; limit?: number }): MessagePage;
  append(chatId: string, message: ChatMessage): void;
  truncateFrom?(chatId: string, messageId: string): boolean;
  deleteMessage?(chatId: string, messageId: string): boolean;
  archive?(id: string, archived: boolean): void;
  fork?(sourceChatId: string, targetChatId: string, title?: string, throughMessageId?: string): Chat | null;
  searchMessages?(query: string): Array<{ chatId: string; snippet: string }>;
  stats?(): StorageStats;
  usageHistory?(days?: number): DailyUsageBucket[];
  pruneToolResults?(maxChars?: number): number;
  clearWorkspace?(): number;
  clearRemoteCache?(): number;
}
