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
import { streamTurn, type StreamFetch } from "./service";
import { isDestructiveShellCommand, type ShellExecutor } from "./shell";
import { buildLocalSystemPrompt, resolveSlashSkill } from "./skills";
import { activeBuiltinTools } from "./tools";
import type {
  ApprovalPolicy,
  Chat,
  ChatMessage,
  ChatStore,
  LocalToolApproval,
  LocalToolDecision,
  McpServerConfig,
  ModelRef,
  Provider,
  SkillRecord,
  WorkspaceStore,
} from "./types";

const MAX_AGENT_STEPS = 20;
const INITIAL_PAGE_SIZE = 60;
const OLDER_PAGE_SIZE = 50;

export type LocalError = { code: ServiceErrorCode | "NO_MODEL"; message: string };
export type LocalStep = { name: string; detail: string; args?: unknown };
export type LocalState = {
  chat: Chat;
  messages: readonly ChatMessage[];
  hasOlder: boolean;
  live: string | null;
  liveThinking: string | null;
  step: LocalStep | null;
  approval: LocalToolApproval | null;
  error: LocalError | null;
};

export type LocalAgentDeps = {
  workspace: WorkspaceStore;
  mcpServers(): readonly McpServerConfig[];
  mcpSecret(serverId: string): Promise<string>;
  skills(): readonly SkillRecord[];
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

  async send(text: string): Promise<void> {
    if (this.running) return;
    this.breaker.noteUserPrompt();
    const message: ChatMessage = { id: newId(), role: "user", text, createdAt: Date.now() };
    this.deps.store.append(this.state.get().chat.id, message);
    this.state.set((state) => ({ ...state, messages: [...state.messages, message] }));
    const userCount = this.state.get().messages.filter((m) => m.role === "user").length;
    this.touch(!this.state.get().hasOlder && userCount === 1 ? { title: titleOf(text) } : {});
    await this.runLoop(text);
  }

  /** Ask again for the answer that failed. */
  async retry(): Promise<void> {
    if (this.running) return;
    const last = this.state.get().messages.at(-1);
    if (last && (last.role === "user" || last.role === "tool")) {
      await this.runLoop(last.role === "user" ? last.text : "");
    }
  }

  /**
   * Edit a user message and resend from that point (1:1 with PI-Desktop `editUserMessage`):
   * truncates the target user message and all following messages, then submits the edited prompt.
   */
  async editMessage(messageId: string, text: string): Promise<boolean> {
    if (this.running || this.removed) return false;
    const trimmed = text.trim();
    if (!trimmed) return false;
    const chatId = this.state.get().chat.id;
    const all = this.allMessages();
    const index = all.findIndex((m) => m.id === messageId);
    if (index < 0 || all[index]!.role !== "user") return false;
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

    this.breaker.noteUserPrompt();
    const message: ChatMessage = { id: newId(), role: "user", text: trimmed, createdAt: Date.now() };
    this.deps.store.append(chatId, message);
    this.state.set((state) => ({ ...state, messages: [...state.messages, message] }));
    const userCount = this.state.get().messages.filter((m) => m.role === "user").length;
    this.touch(!this.state.get().hasOlder && userCount === 1 ? { title: titleOf(trimmed) } : {});
    await this.runLoop(trimmed);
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
      if (candidate.role === "user" && candidate.text.trim()) {
        root = candidate;
        break;
      }
    }
    if (!root) return false;
    return this.editMessage(root.id, root.text);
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

  stop(): void {
    this.running?.abort();
    if (this.pendingDecision) {
      const { resolve } = this.pendingDecision;
      this.pendingDecision = null;
      resolve("deny");
    }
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
    const skills = agent ? agent.skills() : [];
    const slashMatch = agent && latestUserText ? resolveSlashSkill(latestUserText, skills) : null;
    const key = await this.deps.key(provider.id);
    let overflowRecovered = false;

    let error: LocalError | null = null;
    try {
      for (let stepIndex = 0; stepIndex < MAX_AGENT_STEPS; stepIndex += 1) {
        if (controller.signal.aborted || this.removed) break;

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
        const system = agent
          ? buildLocalSystemPrompt({
            skills: currentSkills,
            mcpServers: currentMcp,
            activeSkill: stepIndex === 0 ? (slashMatch?.skill ?? null) : null,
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
              ...(meta?.maxOutputTokens ? { maxOutputTokens: meta.maxOutputTokens } : {}),
              onText: (piece) => {
                text += piece;
                if (!controller.signal.aborted) this.state.set((state) => ({ ...state, live: text }));
              },
              onThinking: (piece) => {
                thinking += piece;
                if (!controller.signal.aborted) this.state.set((state) => ({ ...state, liveThinking: thinking }));
              },
            },
          );
          toolCalls = res.toolCalls;
          usage = res.usage;
          if (res.end === "length") end = "length";
          this.breaker.noteModelRound();
        } catch (failure) {
          if (controller.signal.aborted) {
            end = "stopped";
          } else if (agent && !overflowRecovered && isContextOverflowError(failure) && this.breaker.canAutoCompact("overflow", bindingKey)) {
            overflowFailure = failure;
          } else {
            error = failure instanceof ServiceError
              ? { code: failure.code, message: failure.message }
              : { code: "NETWORK", message: "" };
          }
        }

        if (this.removed) return;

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
        }

        if (error || controller.signal.aborted || !agent || !toolCalls.length) break;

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
            outcome = await builtin.execute(call.arguments, {
              workspace: agent.workspace,
              fetch: this.deps.fetch,
              skills: currentSkills,
              signal: controller.signal,
              deviceFiles,
            });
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
      }
    } finally {
      this.running = null;
      this.pendingDecision = null;
      if (!this.removed) {
        this.state.set((state) => ({ ...state, live: null, liveThinking: null, step: null, approval: null, error }));
        this.touch({});
      }
    }
  }
}
