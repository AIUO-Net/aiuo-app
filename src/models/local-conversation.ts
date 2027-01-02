import type { BackgroundLifecycle } from "@/lib/background-guard";
import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";

import {
  CompactionCircuitBreaker,
  admitCheckpoint,
  appendFileAppendix,
  buildCompactionPrompt,
  buildTurnsForModel,
  capToolPayload,
  estimateContextUsage,
  estimateMessageTokens,
  estimateTextTokens,
  fallbackCompactionSummary,
  planCompaction,
  shouldAutoCompact,
  type CompactionReason,
  type ContextUsageEstimate,
} from "./compaction";
import type { AccessibilityExecutor } from "./accessibility";
import type { DeviceFilesExecutor, DeviceFilesStatus } from "./device-files";
import { buildMcpToolBindings, callMcpTool } from "./mcp";
import type { ModelMetadata } from "./models-dev";
import { ServiceError, isContextOverflowError, type ServiceErrorCode } from "./protocol";
import {
  LocalRetryTracker,
  STREAM_IDLE_TIMEOUT_DEFAULT_MS,
  delayWithAbort,
  outputLimitRepairAction,
  type LocalRetryOptions,
  type RetryClaim,
} from "./provider-retry";
import { streamTurn, type StreamFetch } from "./service";
import { isDestructiveShellCommand, type ShellExecutor } from "./shell";
import { buildLocalSystemPrompt, resolveSlashSkill } from "./skills";
import { activeBuiltinTools } from "./tools";
import type {
  ApprovalPolicy,
  Chat,
  ChatAttachment,
  ChatMessage,
  ChatStore,
  LocalToolApproval,
  LocalToolDecision,
  McpServerConfig,
  ModelRef,
  Provider,
  QueuedLocalPrompt,
  SkillRecord,
  WorkspaceStore,
} from "./types";

const MAX_AGENT_STEPS = 20;
const INITIAL_PAGE_SIZE = 60;
const OLDER_PAGE_SIZE = 50;
const MAX_BACKGROUND_RESUMES_PER_STEP = 3;
const BACKGROUND_GRACE_MS = 5_000;

export type LocalError = { code: ServiceErrorCode | "NO_MODEL"; message: string };
export type LocalStep = { name: string; detail: string; args?: unknown };
export type LocalStopResult = { retractedText: string; retractedAttachments?: ChatAttachment[] } | null;
export type LocalState = {
  chat: Chat;
  messages: readonly ChatMessage[];
  hasOlder: boolean;
  live: string | null;
  liveThinking: string | null;
  step: LocalStep | null;
  approval: LocalToolApproval | null;
  queue: readonly QueuedLocalPrompt[];
  error: LocalError | null;
};

export type LocalAgentDeps = {
  workspace: WorkspaceStore;
  mcpServers(): readonly McpServerConfig[];
  mcpSecret(serverId: string): Promise<string>;
  skills(): readonly SkillRecord[];
  globalInstructions?(): string;
  defaultApprovalPolicy?(): ApprovalPolicy;
  modelMeta?(provider: Provider, modelId: string): ModelMetadata;
  rootShell?(): ShellExecutor | null;
  accessibility?(): AccessibilityExecutor | null;
  deviceFiles?(): DeviceFilesExecutor | null;
  deviceFilesStatus?(): DeviceFilesStatus | null;
  allowRunJs?: boolean;
  onWorkspaceChanged?(): void;
};

export type LocalDeps = {
  store: ChatStore;
  fetch: StreamFetch;
  provider(id: string): Provider | null;
  key(providerId: string): Promise<string>;
  changed(): void;
  /** Optional app lifecycle bridge so OS background suspension pauses and resumes active turns cleanly. */
  lifecycle?: BackgroundLifecycle;
  /** Desktop-parity automatic retry for transient / rate-limit provider errors and output-limit repair. */
  retry?: LocalRetryOptions;
  /** When present, enables phone-local tools, MCP servers, SKILL.md, models.dev budgets, compaction, and tiered approvals. */
  agent?: LocalAgentDeps;
};

const TITLE_LENGTH = 40;
export const titleOf = (text: string): string => {
  const line = text.trim().split("\n", 1)[0]!.trim();
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH)}…` : line;
};

function stepDetail(name: string, args: Record<string, unknown>): string {
  for (const key of ["path", "file_path", "url", "pattern", "query", "name", "code", "command"]) {
    const val = args[key];
    if (typeof val === "string" && val.trim()) {
      const firstLine = val.trim().split("\n", 1)[0]!;
      return firstLine.length > 72 ? `${firstLine.slice(0, 72)}…` : firstLine;
    }
  }
  return name;
}

/** A conversation this phone holds with a model itself. Supports multi-step tools, MCP, Skills, models.dev budgets, compaction, pagination, and tiered approvals. */
export class LocalConversation {
  readonly state;
  private running: AbortController | null = null;
  private pendingDecision: { requestId: string; resolve(decision: LocalToolDecision): void } | null = null;
  private oldestSeq: number | null = null;
  private readonly breaker = new CompactionCircuitBreaker();
  private removed = false;
  private activeTurnUserMessageId: string | null = null;
  private activeTurnHasOutput = false;
  private pendingSteers: Array<{ text: string; attachments?: ChatAttachment[] }> = [];

  constructor(chat: Chat, private readonly deps: LocalDeps) {
    const initial = deps.store.messagesPage
      ? deps.store.messagesPage(chat.id, { limit: INITIAL_PAGE_SIZE })
      : { messages: deps.store.messages(chat.id), hasOlder: false, oldestSeq: null };
    this.oldestSeq = initial.oldestSeq;
    this.state = createStore<LocalState>({
      chat,
      messages: initial.messages,
      hasOlder: initial.hasOlder,
      live: null,
      liveThinking: null,
      step: null,
      approval: null,
      queue: [],
      error: null,
    });
  }

  get busy(): boolean {
    return this.running !== null;
  }

  get waitingApproval(): boolean {
    return this.state.get().approval !== null;
  }

  /** Current model's `models.dev` metadata, if available. */
  modelMeta(): ModelMetadata | null {
    const { chat } = this.state.get();
    const provider = this.deps.provider(chat.model.providerId);
    if (!provider || !this.deps.agent?.modelMeta) return null;
    return this.deps.agent.modelMeta(provider, chat.model.modelId);
  }

  /** Current active context usage anchored on real provider usage and `models.dev` window. */
  contextUsage(): ContextUsageEstimate {
    return estimateContextUsage(this.allMessages(), this.modelMeta());
  }

  /** Load an older page of persisted messages from SQLite. */
  loadOlder(): void {
    const { chat, hasOlder } = this.state.get();
    if (!hasOlder || this.oldestSeq === null || !this.deps.store.messagesPage) return;
    const page = this.deps.store.messagesPage(chat.id, { beforeSeq: this.oldestSeq, limit: OLDER_PAGE_SIZE });
    this.oldestSeq = page.oldestSeq;
    this.state.set((state) => ({
      ...state,
      messages: [...page.messages, ...state.messages],
      hasOlder: page.hasOlder,
    }));
  }

  async send(text: string, attachments?: readonly ChatAttachment[]): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed && !attachments?.length) return;
    if (this.running) {
      this.enqueue(trimmed, attachments);
      return;
    }
    await this.dispatchTurn(trimmed, attachments);
  }

  private async dispatchTurn(text: string, attachments?: readonly ChatAttachment[]): Promise<void> {
    this.breaker.noteUserPrompt();
    const message: ChatMessage = {
      id: newId(),
      role: "user",
      text,
      ...(attachments?.length ? { attachments: [...attachments] } : {}),
      createdAt: Date.now(),
    };
    this.deps.store.append(this.state.get().chat.id, message);
    this.state.set((state) => ({ ...state, messages: [...state.messages, message] }));
    const userCount = this.state.get().messages.filter((m) => m.role === "user").length;
    const titleSeed = text || attachments?.[0]?.name || "";
    this.touch(!this.state.get().hasOlder && userCount === 1 && titleSeed ? { title: titleOf(titleSeed) } : {});
    this.activeTurnUserMessageId = message.id;
    this.activeTurnHasOutput = false;
    await this.runLoop(text);
  }

  /** Queue a follow-up prompt while a turn is running (1:1 with Desktop composer queue). */
  enqueue(text: string, attachments?: readonly ChatAttachment[]): string {
    const id = newId();
    const entry: QueuedLocalPrompt = {
      id,
      text,
      ...(attachments?.length ? { attachments: [...attachments] } : {}),
    };
    this.state.set((state) => ({ ...state, queue: [...state.queue, entry] }));
    this.deps.changed();
    return id;
  }

  moveQueued(id: string, direction: "up" | "down"): boolean {
    const list = [...this.state.get().queue];
    const index = list.findIndex((item) => item.id === id);
    if (index < 0) return false;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return false;
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item!);
    this.state.set((state) => ({ ...state, queue: list }));
    return true;
  }

  prioritizeQueued(id: string): boolean {
    const list = [...this.state.get().queue];
    const index = list.findIndex((item) => item.id === id);
    if (index < 0) return false;
    const [item] = list.splice(index, 1);
    list.unshift(item!);
    this.state.set((state) => ({ ...state, queue: list }));
    if (!this.running && !this.removed) {
      void this.drainNextQueued();
    }
    return true;
  }

  removeQueued(id: string): boolean {
    const before = this.state.get().queue.length;
    const next = this.state.get().queue.filter((item) => item.id !== id);
    if (next.length === before) return false;
    this.state.set((state) => ({ ...state, queue: next }));
    this.deps.changed();
    return true;
  }

  editQueued(id: string): { text: string; attachments?: ChatAttachment[] } | null {
    const found = this.state.get().queue.find((item) => item.id === id);
    if (!found) return null;
    this.removeQueued(id);
    return { text: found.text, ...(found.attachments?.length ? { attachments: found.attachments } : {}) };
  }

  /** Inject mid-turn guidance while the local agent is running (1:1 with Desktop `turn/steer`). */
  async steer(text: string, attachments?: readonly ChatAttachment[]): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed && !attachments?.length) return;
    if (!this.running) {
      await this.dispatchTurn(trimmed, attachments);
      return;
    }
    this.pendingSteers.push({
      text: trimmed,
      ...(attachments?.length ? { attachments: [...attachments] } : {}),
    });
  }

  private async drainNextQueued(): Promise<void> {
    if (this.running || this.removed) return;
    const [next, ...rest] = this.state.get().queue;
    if (!next) return;
    this.state.set((state) => ({ ...state, queue: rest }));
    this.deps.changed();
    await this.dispatchTurn(next.text, next.attachments);
  }

  /** Ask again for the answer that failed (1:1 with Desktop `retryLastPrompt`: truncates from last user message and resends). */
  async retry(): Promise<void> {
    await this.retryLastPrompt();
  }

  async retryLastPrompt(): Promise<boolean> {
    if (this.running || this.removed) return false;
    const all = this.allMessages();
    let rootIndex = -1;
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const candidate = all[i]!;
      if (candidate.role === "user" && (candidate.text.trim() || candidate.attachments?.length)) {
        rootIndex = i;
        break;
      }
    }
    if (rootIndex < 0) return false;
    const root = all[rootIndex]!;
    if (rootIndex === all.length - 1) {
      this.activeTurnUserMessageId = root.id;
      this.activeTurnHasOutput = false;
      await this.runLoop(root.text);
      return true;
    }
    return this.editMessage(root.id, root.text, root.attachments);
  }

  /**
   * Edit a user message and resend from that point (1:1 with PI-Desktop `editUserMessage`):
   * truncates the target user message and all following messages, then submits the edited prompt.
   */
  async editMessage(messageId: string, text: string, attachments?: readonly ChatAttachment[]): Promise<boolean> {
    if (this.running || this.removed) return false;
    const trimmed = text.trim();
    const chatId = this.state.get().chat.id;
    const all = this.allMessages();
    const index = all.findIndex((m) => m.id === messageId);
    if (index < 0 || all[index]!.role !== "user") return false;
    const preservedAttachments = attachments ?? all[index]!.attachments;
    if (!trimmed && !preservedAttachments?.length) return false;
    if (this.deps.store.truncateFrom && !this.deps.store.truncateFrom(chatId, messageId)) {
      return false;
    }

    if (this.deps.store.messagesPage) {
      const page = this.deps.store.messagesPage(chatId, { limit: Math.max(INITIAL_PAGE_SIZE, index) });
      this.oldestSeq = page.oldestSeq;
      this.state.set((state) => ({ ...state, messages: page.messages, hasOlder: page.hasOlder, error: null }));
    } else {
      this.oldestSeq = null;
      this.state.set((state) => ({ ...state, messages: all.slice(0, index), hasOlder: false, error: null }));
    }

    await this.dispatchTurn(trimmed, preservedAttachments);
    return true;
  }

  /**
   * Regenerate an assistant reply (1:1 with PI-Desktop `retryAssistantMessage`):
   * locates the originating user prompt, truncates from it onwards, and re-runs the turn.
   */
  async regenerate(assistantMessageId: string): Promise<boolean> {
    if (this.running || this.removed) return false;
    const all = this.allMessages();
    const index = all.findIndex((m) => m.id === assistantMessageId);
    if (index < 0 || all[index]!.role !== "assistant") return false;
    let root: ChatMessage | undefined;
    for (let i = index - 1; i >= 0; i -= 1) {
      const candidate = all[i]!;
      if (candidate.role === "user" && (candidate.text.trim() || candidate.attachments?.length)) {
        root = candidate;
        break;
      }
    }
    if (!root) return false;
    return this.editMessage(root.id, root.text, root.attachments);
  }

  /**
   * Delete a message (1:1 with PI-Desktop `deleteMessage`):
   * deleting a user message removes that prompt and all following non-user replies up to the next user prompt.
   */
  deleteMessage(messageId: string): boolean {
    if (this.running || this.removed) return false;
    const chatId = this.state.get().chat.id;
    const all = this.allMessages();
    const start = all.findIndex((m) => m.id === messageId);
    if (start < 0) return false;
    if (this.deps.store.deleteMessage && !this.deps.store.deleteMessage(chatId, messageId)) {
      return false;
    }

    if (this.deps.store.messagesPage) {
      const page = this.deps.store.messagesPage(chatId, { limit: Math.max(INITIAL_PAGE_SIZE, this.state.get().messages.length) });
      this.oldestSeq = page.oldestSeq;
      this.state.set((state) => ({ ...state, messages: page.messages, hasOlder: page.hasOlder, error: null }));
    } else {
      let end = start + 1;
      if (all[start]!.role === "user") {
        while (end < all.length && all[end]!.role !== "user") end += 1;
      }
      const next = [...all.slice(0, start), ...all.slice(end)];
      this.state.set((state) => ({ ...state, messages: next, error: null }));
    }
    this.touch({});
    return true;
  }

  /** Manually compact the current conversation into a concise summary checkpoint. */
  async compact(): Promise<boolean> {
    if (this.running) return false;
    const all = this.allMessages();
    if (all.length < 2) return false;
    const controller = new AbortController();
    this.running = controller;
    this.state.set((state) => ({ ...state, step: { name: "Compact", detail: "" }, error: null }));
    this.deps.changed();
    try {
      return await this.performCompaction(all, controller.signal, "manual");
    } finally {
      this.running = null;
      if (!this.removed) {
        this.state.set((state) => ({ ...state, step: null, live: null, liveThinking: null }));
        this.touch({});
      }
    }
  }

  /**
   * Stop the current turn. Matches Desktop Smart Stop: if stopped before any
   * substantive assistant output or tool call arrived for the pending user turn,
   * retracts that user prompt and returns it so the composer can restore it.
   */
  stop(): LocalStopResult {
    const canRetract = Boolean(this.running && this.activeTurnUserMessageId && !this.activeTurnHasOutput);
    const retractId = this.activeTurnUserMessageId;
    this.activeTurnUserMessageId = null;
    this.pendingSteers = [];
    this.running?.abort();
    if (this.pendingDecision) {
      const { resolve } = this.pendingDecision;
      this.pendingDecision = null;
      resolve("deny");
    }
    if (!canRetract || !retractId || this.removed) return null;
    const target = this.state.get().messages.find((m) => m.id === retractId && m.role === "user");
    if (!target) return null;
    const chatId = this.state.get().chat.id;
    this.deps.store.deleteMessage?.(chatId, retractId);
    this.state.set((state) => ({
      ...state,
      messages: state.messages.filter((m) => m.id !== retractId),
    }));
    this.touch({});
    return {
      retractedText: target.text,
      ...(target.attachments?.length ? { retractedAttachments: target.attachments } : {}),
    };
  }

  /** Settle a pending local tool approval card. */
  decide(requestId: string, decision: LocalToolDecision): void {
    if (!this.pendingDecision || this.pendingDecision.requestId !== requestId) return;
    const { resolve } = this.pendingDecision;
    this.pendingDecision = null;
    if (decision === "allow-chat") {
      this.setApprovalPolicy("auto");
    }
    this.state.set((state) => ({ ...state, approval: null }));
    this.deps.changed();
    resolve(decision);
  }

  /** The conversation was deleted; an answer still on its way must not bring it back. */
  dispose(): void {
    this.removed = true;
    this.stop();
  }

  choose(model: ModelRef): void {
    this.touch({ model, updatedAt: this.state.get().chat.updatedAt });
  }

  rename(title: string): void {
    this.touch({ title, updatedAt: this.state.get().chat.updatedAt });
  }

  pin(pinned: boolean): void {
    this.touch({ pinned, updatedAt: this.state.get().chat.updatedAt });
  }

  archive(archived: boolean): void {
    this.touch({ archived, ...(archived ? { pinned: false } : {}), updatedAt: this.state.get().chat.updatedAt });
  }

  setApprovalPolicy(approvalPolicy: ApprovalPolicy): void {
    this.touch({ approvalPolicy, updatedAt: this.state.get().chat.updatedAt });
  }

  setSystemPrompt(systemPrompt: string): void {
    const trimmed = systemPrompt.trim();
    const nextChat: Chat = { ...this.state.get().chat };
    if (trimmed) nextChat.systemPrompt = trimmed;
    else delete nextChat.systemPrompt;
    this.deps.store.save(nextChat);
    this.state.set((state) => ({ ...state, chat: nextChat }));
    this.deps.changed();
  }

  private approvalPolicy(): ApprovalPolicy {
    return this.state.get().chat.approvalPolicy ?? this.deps.agent?.defaultApprovalPolicy?.() ?? "tiered";
  }

  private allMessages(): readonly ChatMessage[] {
    return this.state.get().hasOlder ? this.deps.store.messages(this.state.get().chat.id) : this.state.get().messages;
  }

  private touch(change: Partial<Chat>): void {
    const chat = { ...this.state.get().chat, updatedAt: Date.now(), ...change };
    this.deps.store.save(chat);
    this.state.set((state) => ({ ...state, chat }));
    this.deps.changed();
  }

  private appendMessage(message: ChatMessage): void {
    this.deps.store.append(this.state.get().chat.id, message);
    this.state.set((state) => ({ ...state, messages: [...state.messages, message] }));
  }

  private waitForApproval(approval: LocalToolApproval): Promise<LocalToolDecision> {
    return new Promise<LocalToolDecision>((resolve) => {
      this.pendingDecision = { requestId: approval.requestId, resolve };
      this.state.set((state) => ({ ...state, live: null, liveThinking: null, step: null, approval }));
      this.deps.changed();
    });
  }

  private async performCompaction(messages: readonly ChatMessage[], signal: AbortSignal, reason: CompactionReason): Promise<boolean> {
    const { chat } = this.state.get();
    const provider = this.deps.provider(chat.model.providerId);
    const bindingKey = `${chat.model.providerId}/${chat.model.modelId}`;
    const meta = this.modelMeta();
    const plan = planCompaction(messages, meta, reason);
    if (!plan.toSummarize.length) return false;

    let summary = "";
    let usedFallback = false;
    if (provider && !signal.aborted) {
      try {
        const key = await this.deps.key(provider.id);
        const prompt = buildCompactionPrompt(plan.toSummarize, {
          ...(plan.previousSummary ? { previousSummary: plan.previousSummary } : {}),
          targetTokens: plan.budget.summaryTargetTokens,
        });
        const res = await streamTurn(
          this.deps.fetch,
          provider,
          key,
          chat.model.modelId,
          [{ role: "user", text: prompt }],
          { signal, maxOutputTokens: plan.budget.summaryCapTokens },
        );
        // Reject truncated or empty summaries per PI-Desktop ADR 0282.
        if (res.end !== "length" && res.text.trim()) {
          summary = res.text.trim();
        }
      } catch {
        // Fall through to deterministic retained-tail fallback.
      }
    }
    if (this.removed || signal.aborted) return false;

    if (!summary) {
      usedFallback = true;
      summary = fallbackCompactionSummary(plan.toSummarize);
    }
    const finalSummary = appendFileAppendix(summary, plan.readFiles, plan.modifiedFiles);
    const summaryTokens = estimateTextTokens(finalSummary) + 16;

    // Admission gate + retained-tail ladder (1:1 with PI-Desktop `admitWithRetainedTailLadder`).
    let retainedTail = plan.retainedTail;
    let tokensAfter = summaryTokens + retainedTail.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
    if (reason !== "manual") {
      let verdict = admitCheckpoint({
        reason,
        before: plan.tokensBefore,
        after: tokensAfter,
        hardLimit: plan.budget.hardLimit,
        autoThreshold: plan.budget.autoThreshold,
      });
      if (!verdict.ok && retainedTail.length > 0) {
        // Shrink tail progressively down to keeping only the newest user request, then empty.
        const lastUserIdx = [...retainedTail].map((m) => m.role).lastIndexOf("user");
        const candidates: ChatMessage[][] = [
          ...(lastUserIdx > 0 ? [retainedTail.slice(lastUserIdx)] : []),
          [],
        ];
        for (const nextTail of candidates) {
          const nextAfter = summaryTokens + nextTail.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
          const nextVerdict = admitCheckpoint({
            reason,
            before: plan.tokensBefore,
            after: nextAfter,
            hardLimit: plan.budget.hardLimit,
            autoThreshold: plan.budget.autoThreshold,
          });
          if (nextVerdict.ok) {
            retainedTail = nextTail;
            tokensAfter = nextAfter;
            verdict = nextVerdict;
            break;
          }
        }
      }
      if (!verdict.ok) {
        this.breaker.recordFailure(reason, bindingKey);
        return false;
      }
    }

    this.appendMessage({
      id: newId(),
      role: "assistant",
      text: "",
      createdAt: Date.now(),
      isCompaction: true,
      compactionSummary: finalSummary,
      compactionMeta: {
        generation: plan.generation,
        tokensBefore: plan.tokensBefore,
        tokensAfter,
        modelId: chat.model.modelId,
        reason,
        ...(usedFallback ? { fallback: "retained_tail" as const } : {}),
        ...(plan.readFiles.length ? { readFiles: plan.readFiles } : {}),
        ...(plan.modifiedFiles.length ? { modifiedFiles: plan.modifiedFiles } : {}),
      },
    });
    // Replay retained tail messages after the checkpoint boundary so the next model turn preserves immediate context.
    for (const tailMsg of retainedTail) {
      this.appendMessage({ ...tailMsg, id: newId(), createdAt: Date.now() });
    }
    this.breaker.recordSuccess(reason);
    return true;
  }

  private async runLoop(latestUserText: string): Promise<void> {
    const provider = this.deps.provider(this.state.get().chat.model.providerId);
    if (!provider) return this.state.set((state) => ({ ...state, error: { code: "NO_MODEL", message: "" } }));

    const controller = new AbortController();
    this.running = controller;
    this.state.set((state) => ({ ...state, live: "", liveThinking: null, step: null, approval: null, error: null }));
    this.deps.changed();

    const agent = this.deps.agent;
    const lifecycle = this.deps.lifecycle;
    const retryEnabled = this.deps.retry?.enabled ?? Boolean(this.deps.retry || agent);
    const retryTracker = retryEnabled ? new LocalRetryTracker(this.deps.retry) : null;
    const retrySleep = this.deps.retry?.sleep ?? delayWithAbort;
    const idleTimeoutMs = retryEnabled ? (this.deps.retry?.idleTimeoutMs ?? STREAM_IDLE_TIMEOUT_DEFAULT_MS) : 0;
    const skills = agent ? agent.skills() : [];
    const slashMatch = agent && latestUserText ? resolveSlashSkill(latestUserText, skills) : null;
    const key = await this.deps.key(provider.id);
    let overflowRecovered = false;
    let bgRetriesForStep = 0;
    let outputLimitRepair = null as { kind: "clamp"; ceiling: number } | { kind: "strip" } | null;
    let outputLimitRepaired = false;

    let error: LocalError | null = null;
    try {
      for (let stepIndex = 0; stepIndex < MAX_AGENT_STEPS; stepIndex += 1) {
        if (controller.signal.aborted || this.removed) break;

        if (lifecycle?.isExpiring()) {
          this.state.set((state) => ({ ...state, live: null, liveThinking: null, step: { name: "BackgroundResume", detail: "" }, approval: null }));
          const resumed = await lifecycle.waitForForeground(controller.signal);
          if (!resumed || controller.signal.aborted || this.removed) break;
        }

        const modelId = this.state.get().chat.model.modelId;
        const bindingKey = `${provider.id}/${modelId}`;
        const meta = agent?.modelMeta?.(provider, modelId) ?? null;

        // Auto-compact before an agent turn when usage exceeds the model's models.dev autoThreshold.
        const history = this.allMessages();
        if (agent && shouldAutoCompact(history, meta) && this.breaker.canAutoCompact("threshold", bindingKey)) {
          this.state.set((state) => ({ ...state, live: null, step: { name: "Compact", detail: "" } }));
          await this.performCompaction(history, controller.signal, "threshold");
          if (controller.signal.aborted || this.removed) break;
        }

        const currentSkills = agent ? agent.skills() : [];
        const currentMcp = agent ? agent.mcpServers() : [];
        const rootShell = agent?.rootShell?.() ?? null;
        const accessibility = agent?.accessibility?.() ?? null;
        const deviceFiles = agent?.deviceFiles?.() ?? null;
        const allowRunJs = agent?.allowRunJs ?? true;
        const builtins = agent ? activeBuiltinTools(currentSkills, { rootShell, accessibility, deviceFiles, allowRunJs }) : [];
        const builtinByName = new Map(builtins.map((spec) => [spec.def.name, spec]));
        const mcpBindings = agent ? buildMcpToolBindings(currentMcp) : [];
        const mcpByName = new Map(mcpBindings.map((binding) => [binding.callName, binding]));
        const allowTools = meta ? meta.toolCall !== false : true;
        const toolDefs = agent && allowTools ? [...builtins.map((b) => b.def), ...mcpBindings.map((b) => b.def)] : undefined;
        const combinedInstructions = [agent?.globalInstructions?.()?.trim(), this.state.get().chat.systemPrompt?.trim()]
          .filter(Boolean)
          .join("\n\n");
        const system = agent
          ? buildLocalSystemPrompt({
            skills: currentSkills,
            mcpServers: currentMcp,
            activeSkill: stepIndex === 0 ? (slashMatch?.skill ?? null) : null,
            customInstructions: combinedInstructions || null,
            hasRootShell: Boolean(rootShell?.supported),
            hasAccessibility: Boolean(accessibility?.supported),
            deviceFilesStatus: deviceFiles?.supported ? (agent.deviceFilesStatus?.() ?? null) : null,
            allowRunJs,
          })
          : undefined;

        let text = "";
        let thinking = "";
        let end: ChatMessage["end"];
        let usage: ChatMessage["usage"];
        let toolCalls: ChatMessage["toolCalls"] = [];
        let overflowFailure: unknown = null;
        let backgroundInterrupted = false;
        let retryClaim: RetryClaim | null = null;
        let nextOutputLimitRepair: { kind: "clamp"; ceiling: number } | { kind: "strip" } | null = null;
        let stepSawBackground = Boolean(lifecycle?.isBackground() || lifecycle?.isExpiring());
        const stepStartedAt = Date.now();
        const unsubStepBg = lifecycle?.onBackground?.(() => {
          stepSawBackground = true;
        });

        const effectiveMaxOutputTokens: number | undefined = outputLimitRepair?.kind === "strip"
          ? undefined
          : outputLimitRepair?.kind === "clamp"
            ? (meta?.maxOutputTokens ? Math.min(meta.maxOutputTokens, outputLimitRepair.ceiling) : outputLimitRepair.ceiling)
            : meta?.maxOutputTokens;

        this.state.set((state) => ({ ...state, live: "", liveThinking: null, step: null, approval: null }));
        try {
          const res = await streamTurn(
            this.deps.fetch,
            provider,
            key,
            modelId,
            buildTurnsForModel(this.allMessages()),
            {
              signal: controller.signal,
              ...(system ? { system } : {}),
              ...(toolDefs?.length ? { tools: toolDefs } : {}),
              ...(effectiveMaxOutputTokens ? { maxOutputTokens: effectiveMaxOutputTokens } : {}),
              ...(idleTimeoutMs > 0 ? { idleTimeoutMs } : {}),
              onText: (piece) => {
                text += piece;
                if (piece.trim()) this.activeTurnHasOutput = true;
                if (!controller.signal.aborted) this.state.set((state) => ({ ...state, live: text }));
              },
              onThinking: (piece) => {
                thinking += piece;
                if (piece.trim()) this.activeTurnHasOutput = true;
                if (!controller.signal.aborted) this.state.set((state) => ({ ...state, liveThinking: thinking }));
              },
            },
          );
          toolCalls = res.toolCalls;
          if (toolCalls.length) this.activeTurnHasOutput = true;
          usage = res.usage;
          if (res.end === "length") end = "length";
          this.breaker.noteModelRound();
        } catch (failure) {
          if (controller.signal.aborted) {
            end = "stopped";
          } else if (agent && !overflowRecovered && isContextOverflowError(failure) && this.breaker.canAutoCompact("overflow", bindingKey)) {
            overflowFailure = failure;
          } else {
            const repair: ReturnType<typeof outputLimitRepairAction> = retryEnabled && !outputLimitRepaired
              ? outputLimitRepairAction(failure, effectiveMaxOutputTokens)
              : null;
            if (repair) {
              nextOutputLimitRepair = repair;
            } else {
              const isNetworkError = !(failure instanceof ServiceError) || failure.code === "NETWORK";
              const lastBgAt = lifecycle?.lastBackgroundAt() ?? 0;
              const recentBackground = Boolean(
                lifecycle &&
                bgRetriesForStep === 0 &&
                lastBgAt > 0 &&
                stepStartedAt - lastBgAt <= BACKGROUND_GRACE_MS &&
                Date.now() - lastBgAt <= BACKGROUND_GRACE_MS * 4,
              );
              const interruptedByBackground = Boolean(
                isNetworkError &&
                lifecycle &&
                bgRetriesForStep < MAX_BACKGROUND_RESUMES_PER_STEP &&
                (stepSawBackground || lifecycle.isBackground() || lifecycle.isExpiring() || recentBackground),
              );
              if (interruptedByBackground) {
                backgroundInterrupted = true;
              } else {
                const claimed = retryTracker?.claim(failure) ?? null;
                if (claimed) {
                  retryClaim = claimed;
                } else {
                  error = failure instanceof ServiceError
                    ? { code: failure.code, message: failure.message }
                    : { code: "NETWORK", message: "" };
                }
              }
            }
          }
        } finally {
          unsubStepBg?.();
        }

        if (this.removed) return;

        // One-shot output-limit repair (1:1 with PI-Desktop): clamp or strip derived maxOutputTokens without spending retry budget.
        if (nextOutputLimitRepair) {
          outputLimitRepair = nextOutputLimitRepair;
          outputLimitRepaired = true;
          stepIndex -= 1;
          continue;
        }

        // OS suspended the network stream while backgrounded: pause and resume seamlessly in foreground.
        if (backgroundInterrupted && lifecycle) {
          this.state.set((state) => ({
            ...state,
            live: text || null,
            liveThinking: thinking || null,
            step: { name: "BackgroundResume", detail: "" },
            approval: null,
          }));
          const resumed = await lifecycle.waitForForeground(controller.signal);
          if (this.removed) return;
          if (!resumed || controller.signal.aborted) {
            if (text || thinking) {
              this.appendMessage({
                id: newId(),
                role: "assistant",
                text,
                createdAt: Date.now(),
                end: "stopped",
                ...(thinking ? { thinking } : {}),
              });
            }
            break;
          }
          bgRetriesForStep += 1;
          stepIndex -= 1;
          continue;
        }

        // Desktop-parity provider retry (429 rate limits, 5xx gateway faults, 408/409, transient network & stream stalls).
        if (retryClaim) {
          const delaySeconds = Math.max(1, Math.ceil(retryClaim.delayMs / 1000));
          this.state.set((state) => ({
            ...state,
            live: text || null,
            liveThinking: thinking || null,
            step: {
              name: "Retrying",
              detail: "",
              args: {
                attempt: retryClaim!.attempt,
                maxAttempts: retryClaim!.maxAttempts,
                delaySeconds,
              },
            },
            approval: null,
          }));
          try {
            await retrySleep(retryClaim.delayMs, controller.signal);
          } catch {
            // Aborted while waiting to retry.
          }
          if (this.removed) return;
          if (controller.signal.aborted) {
            if (text || thinking) {
              this.appendMessage({
                id: newId(),
                role: "assistant",
                text,
                createdAt: Date.now(),
                end: "stopped",
                ...(thinking ? { thinking } : {}),
              });
            }
            break;
          }
          stepIndex -= 1;
          continue;
        }

        // Automatic overflow recovery: compact and retry once transparently.
        if (overflowFailure) {
          overflowRecovered = true;
          this.state.set((state) => ({ ...state, live: null, step: { name: "Compact", detail: "" } }));
          const compacted = await this.performCompaction(this.allMessages(), controller.signal, "overflow");
          if (compacted && !controller.signal.aborted && !this.removed) {
            continue;
          }
          error = overflowFailure instanceof ServiceError
            ? { code: overflowFailure.code, message: overflowFailure.message }
            : { code: "REQUEST_REJECTED", message: overflowFailure instanceof Error ? overflowFailure.message : "" };
          break;
        }

        bgRetriesForStep = 0;
        retryTracker?.reset();

        if (!error && (text || thinking || toolCalls.length)) {
          this.appendMessage({
            id: newId(),
            role: "assistant",
            text,
            createdAt: Date.now(),
            ...(end ? { end } : {}),
            ...(thinking ? { thinking } : {}),
            ...(usage ? { usage } : {}),
            ...(toolCalls.length ? { toolCalls } : {}),
          });
        } else if (error && (text || thinking)) {
          this.appendMessage({
            id: newId(),
            role: "assistant",
            text,
            createdAt: Date.now(),
            end: "stopped",
            ...(thinking ? { thinking } : {}),
          });
        }

        if (error || controller.signal.aborted) break;

        // Flush any mid-turn steering inputs injected while the previous model step ran.
        if (this.pendingSteers.length && !toolCalls.length) {
          const steers = this.pendingSteers.splice(0);
          for (const steer of steers) {
            this.appendMessage({
              id: newId(),
              role: "user",
              text: steer.text,
              ...(steer.attachments?.length ? { attachments: steer.attachments } : {}),
              createdAt: Date.now(),
            });
          }
          continue;
        }

        if (!agent || !toolCalls.length) break;

        for (const call of toolCalls) {
          if (controller.signal.aborted || this.removed) break;
          const builtin = builtinByName.get(call.name);
          const mcp = mcpByName.get(call.name);
          const displayName = mcp ? mcp.displayName : call.name;
          const policy = this.approvalPolicy();
          const destructiveBash = call.name === "Bash" && isDestructiveShellCommand(String(call.arguments.command ?? call.arguments.cmd ?? ""));
          const needsApproval = destructiveBash
            ? true
            : builtin
              ? policy === "ask" || (policy === "tiered" && !builtin.readOnly)
              : mcp
                ? policy !== "auto"
                : false;

          if (needsApproval) {
            const preview = builtin?.preview?.(call.arguments, { workspace: agent.workspace });
            const approval: LocalToolApproval = {
              requestId: newId(),
              toolName: call.name,
              displayName,
              reason: preview?.reason ?? (mcp ? `${mcp.server.name} · ${mcp.tool.name}` : stepDetail(displayName, call.arguments)),
              risk: builtin ? builtin.risk : "medium",
              args: call.arguments,
              ...(preview?.before !== undefined ? { before: preview.before } : {}),
              ...(preview?.after !== undefined ? { after: preview.after } : {}),
              ...(mcp ? { serverName: mcp.server.name } : {}),
            };
            const decision = await this.waitForApproval(approval);
            if (this.removed) return;
            if (decision === "deny" || controller.signal.aborted) {
              this.appendMessage({
                id: newId(),
                role: "tool",
                text: "Tool execution denied by user.",
                createdAt: Date.now(),
                toolCallId: call.id,
                toolName: displayName,
                toolArgs: call.arguments,
                toolResult: { content: [{ type: "text", text: "Tool execution denied by user." }] },
                toolStatus: "denied",
                failed: true,
              });
              if (controller.signal.aborted) break;
              continue;
            }
          }

          if (lifecycle?.isExpiring()) {
            this.state.set((state) => ({ ...state, live: null, liveThinking: null, approval: null, step: { name: "BackgroundResume", detail: "" } }));
            const resumed = await lifecycle.waitForForeground(controller.signal);
            if (this.removed) return;
            if (!resumed || controller.signal.aborted) {
              this.appendMessage({
                id: newId(),
                role: "tool",
                text: "Tool execution stopped by user.",
                createdAt: Date.now(),
                toolCallId: call.id,
                toolName: displayName,
                toolArgs: call.arguments,
                toolResult: { content: [{ type: "text", text: "Tool execution stopped by user." }] },
                toolStatus: "denied",
                failed: true,
              });
              break;
            }
          }

          this.state.set((state) => ({
            ...state,
            live: null,
            liveThinking: null,
            approval: null,
            step: { name: displayName, detail: stepDetail(displayName, call.arguments), args: call.arguments },
          }));

          const startedAt = Date.now();
          let outcome: { text: string; result: unknown; failed: boolean };
          if (builtin) {
            let toolAttempts = 0;
            for (;;) {
              let toolSawBackground = Boolean(lifecycle?.isBackground() || lifecycle?.isExpiring());
              const unsubToolBg = lifecycle?.onBackground?.(() => {
                toolSawBackground = true;
              });
              try {
                outcome = await builtin.execute(call.arguments, {
                  workspace: agent.workspace,
                  fetch: this.deps.fetch,
                  skills: currentSkills,
                  signal: controller.signal,
                  deviceFiles,
                });
              } finally {
                unsubToolBg?.();
              }
              const toolStatus = (outcome.result as { details?: { status?: number } } | undefined)?.details?.status;
              const isTransientWebFailure =
                call.name === "WebFetch" &&
                outcome.failed &&
                !controller.signal.aborted &&
                !this.removed &&
                toolAttempts < 2 &&
                (
                  (toolStatus !== undefined && (toolStatus === 408 || toolStatus === 429 || toolStatus >= 500)) ||
                  (toolStatus === undefined && /^Request failed:/i.test(outcome.text))
                );
              const retryableWebBackground =
                isTransientWebFailure &&
                Boolean(lifecycle) &&
                (toolSawBackground || lifecycle!.isBackground() || lifecycle!.isExpiring());
              if (retryableWebBackground) {
                toolAttempts += 1;
                this.state.set((state) => ({ ...state, live: null, liveThinking: null, approval: null, step: { name: "BackgroundResume", detail: "" } }));
                const resumed = await lifecycle!.waitForForeground(controller.signal);
                if (!resumed || controller.signal.aborted || this.removed) break;
                this.state.set((state) => ({
                  ...state,
                  step: { name: displayName, detail: stepDetail(displayName, call.arguments), args: call.arguments },
                }));
                continue;
              }
              if (isTransientWebFailure && retryEnabled) {
                toolAttempts += 1;
                const delayMs = 1_000 * 2 ** (toolAttempts - 1);
                this.state.set((state) => ({
                  ...state,
                  live: null,
                  liveThinking: null,
                  approval: null,
                  step: { name: "Retrying", detail: "", args: { attempt: toolAttempts, maxAttempts: 2, delaySeconds: Math.max(1, Math.ceil(delayMs / 1000)) } },
                }));
                try {
                  await retrySleep(delayMs, controller.signal);
                } catch {
                  break;
                }
                if (controller.signal.aborted || this.removed) break;
                this.state.set((state) => ({
                  ...state,
                  step: { name: displayName, detail: stepDetail(displayName, call.arguments), args: call.arguments },
                }));
                continue;
              }
              break;
            }
            if (call.name === "Write" || call.name === "Edit" || call.name === "DeleteFile") agent.onWorkspaceChanged?.();
          } else if (mcp) {
            const secret = await agent.mcpSecret(mcp.server.id);
            outcome = await callMcpTool(
              this.deps.fetch,
              mcp.server,
              secret,
              mcp.tool.name,
              call.arguments,
              controller.signal,
            );
          } else {
            const msg = `Unknown tool: ${call.name}`;
            outcome = { text: msg, result: { content: [{ type: "text", text: msg }] }, failed: true };
          }
          const toolDurationMs = Date.now() - startedAt;

          if (this.removed) return;
          const capped = capToolPayload(outcome.text, outcome.result);
          this.appendMessage({
            id: newId(),
            role: "tool",
            text: capped.text,
            createdAt: Date.now(),
            toolCallId: call.id,
            toolName: displayName,
            toolArgs: call.arguments,
            toolResult: capped.result,
            toolStatus: outcome.failed ? "error" : "success",
            toolDurationMs,
            ...(outcome.failed ? { failed: true } : {}),
          });
        }

        if (this.pendingSteers.length && !controller.signal.aborted && !this.removed) {
          const steers = this.pendingSteers.splice(0);
          for (const steer of steers) {
            this.appendMessage({
              id: newId(),
              role: "user",
              text: steer.text,
              ...(steer.attachments?.length ? { attachments: steer.attachments } : {}),
              createdAt: Date.now(),
            });
          }
        }
      }
    } finally {
      const wasAborted = controller.signal.aborted;
      this.running = null;
      this.pendingDecision = null;
      this.activeTurnUserMessageId = null;
      this.activeTurnHasOutput = false;
      this.pendingSteers = [];
      if (!this.removed) {
        this.state.set((state) => ({ ...state, live: null, liveThinking: null, step: null, approval: null, error }));
        this.touch({});
        if (!wasAborted && !error && this.state.get().queue.length) {
          void this.drainNextQueued();
        }
      }
    }
  }
}
