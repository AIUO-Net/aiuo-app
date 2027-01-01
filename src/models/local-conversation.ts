import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";

import {
  buildCompactionPrompt,
  buildTurnsForModel,
  capToolPayload,
  fallbackCompactionSummary,
  shouldAutoCompact,
} from "./compaction";
import { buildMcpToolBindings, callMcpTool } from "./mcp";
import { ServiceError, type ServiceErrorCode } from "./protocol";
import { streamTurn, type StreamFetch } from "./service";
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
  onWorkspaceChanged?(): void;
};

export type LocalDeps = {
  store: ChatStore;
  fetch: StreamFetch;
  provider(id: string): Provider | null;
  key(providerId: string): Promise<string>;
  changed(): void;
  /** When present, enables phone-local tools, MCP servers, SKILL.md, compaction, and tiered approvals. */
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

/** A conversation this phone holds with a model itself. Supports multi-step tools, MCP, Skills, compaction, pagination, and tiered approvals. */
export class LocalConversation {
  readonly state;
  private running: AbortController | null = null;
  private pendingDecision: { requestId: string; resolve(decision: LocalToolDecision): void } | null = null;
  private oldestSeq: number | null = null;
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

  /** Manually compact the current conversation into a concise summary boundary. */
  async compact(): Promise<boolean> {
    if (this.running) return false;
    const all = this.allMessages();
    if (all.length < 2) return false;
    const controller = new AbortController();
    this.running = controller;
    this.state.set((state) => ({ ...state, step: { name: "Compact", detail: "" }, error: null }));
    this.deps.changed();
    try {
      await this.performCompaction(all, controller.signal);
      return true;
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

  private async performCompaction(messages: readonly ChatMessage[], signal: AbortSignal): Promise<void> {
    const provider = this.deps.provider(this.state.get().chat.model.providerId);
    let summary = "";
    if (provider && !signal.aborted) {
      try {
        const key = await this.deps.key(provider.id);
        const res = await streamTurn(
          this.deps.fetch,
          provider,
          key,
          this.state.get().chat.model.modelId,
          [{ role: "user", text: buildCompactionPrompt(messages) }],
          { signal },
        );
        summary = res.text.trim();
      } catch {
        // Fall back to deterministic local summary if the model call fails.
      }
    }
    if (this.removed || signal.aborted) return;
    const finalSummary = summary || fallbackCompactionSummary(messages);
    this.appendMessage({
      id: newId(),
      role: "assistant",
      text: "",
      createdAt: Date.now(),
      isCompaction: true,
      compactionSummary: finalSummary,
    });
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

    let error: LocalError | null = null;
    try {
      for (let stepIndex = 0; stepIndex < MAX_AGENT_STEPS; stepIndex += 1) {
        if (controller.signal.aborted || this.removed) break;

        // Auto-compact before an agent turn if active context exceeds threshold.
        const history = this.allMessages();
        if (agent && shouldAutoCompact(history)) {
          this.state.set((state) => ({ ...state, live: null, step: { name: "Compact", detail: "" } }));
          await this.performCompaction(history, controller.signal);
          if (controller.signal.aborted || this.removed) break;
        }

        const currentSkills = agent ? agent.skills() : [];
        const currentMcp = agent ? agent.mcpServers() : [];
        const builtins = agent ? activeBuiltinTools(currentSkills) : [];
        const builtinByName = new Map(builtins.map((spec) => [spec.def.name, spec]));
        const mcpBindings = agent ? buildMcpToolBindings(currentMcp) : [];
        const mcpByName = new Map(mcpBindings.map((binding) => [binding.callName, binding]));
        const toolDefs = agent ? [...builtins.map((b) => b.def), ...mcpBindings.map((b) => b.def)] : undefined;
        const system = agent
          ? buildLocalSystemPrompt({
            skills: currentSkills,
            mcpServers: currentMcp,
            activeSkill: stepIndex === 0 ? (slashMatch?.skill ?? null) : null,
          })
          : undefined;

        let text = "";
        let thinking = "";
        let end: ChatMessage["end"];
        let toolCalls: ChatMessage["toolCalls"] = [];

        this.state.set((state) => ({ ...state, live: "", liveThinking: null, step: null, approval: null }));
        try {
          const res = await streamTurn(
            this.deps.fetch,
            provider,
            key,
            this.state.get().chat.model.modelId,
            buildTurnsForModel(this.allMessages()),
            {
              signal: controller.signal,
              ...(system ? { system } : {}),
              ...(toolDefs?.length ? { tools: toolDefs } : {}),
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
          if (res.end === "length") end = "length";
        } catch (failure) {
          if (controller.signal.aborted) {
            end = "stopped";
          } else {
            error = failure instanceof ServiceError
              ? { code: failure.code, message: failure.message }
              : { code: "NETWORK", message: "" };
          }
        }

        if (this.removed) return;

        if (!error && (text || thinking || toolCalls.length)) {
          this.appendMessage({
            id: newId(),
            role: "assistant",
            text,
            createdAt: Date.now(),
            ...(end ? { end } : {}),
            ...(thinking ? { thinking } : {}),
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
          const needsApproval = builtin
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
            });
            if (call.name === "Write" || call.name === "Edit") agent.onWorkspaceChanged?.();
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
