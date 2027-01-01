import { isRacpError, mayApprove, type LanConversation, type LanMessage, type LanModelCatalog, type RacpEventEnvelope, type RacpPermissionMode, type RacpRole } from "@/racp";
import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";

import type { MachineLink } from "./link";
import { waitingOf } from "./link";
import { LiveText, type TextUpdate } from "./live-text";

const REFRESH_MS = 120;
/** Before a conversation that could not be read at all is asked for again. */
const AGAIN_MS = 2_000;
/** How long a delivered message may be missing from the record before its copy goes. */
const DELIVERED_MS = 30_000;

export type Pending = { id: string; text: string; state: "sending" | "sent" | "failed"; error?: string; turnId?: string; sentAt?: number };
export type ConversationState = {
  phase: "loading" | "ready" | "gone";
  view: LanConversation | null;
  messages: readonly LanMessage[];
  hasOlder: boolean;
  live: string | null;
  /** The tool at work now. */
  step: { id: string; name: string; detail: string } | null;
  pending: readonly Pending[];
};

/** Model services say `NOT_FOUND` too, about an address or a model; what is missing on a computer was deleted there. */
export const errorCode = (error: unknown): string => (!isRacpError(error) ? "FAILED" : error.code === "NOT_FOUND" ? "GONE" : error.code);

const DETAIL_KEYS = ["command", "path", "file_path", "url", "pattern", "query", "description"];
function detailOf(args: unknown): string {
  const values = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const found = DETAIL_KEYS.map((key) => values[key]).find((value): value is string => typeof value === "string" && value.trim() !== "");
  return found?.trim().split("\n", 1)[0]?.slice(0, 200) ?? "";
}

/** A conversation on a computer, as one screen shows it. */
export class RemoteConversation {
  readonly state = createStore<ConversationState>({
    phase: "loading", view: null, messages: [], hasOlder: false, live: null, step: null, pending: [],
  });
  private readonly live = new LiveText();
  private older: LanMessage[] = [];
  /** `undefined` until older messages were asked for. */
  private olderCursor: string | null | undefined;
  private leave: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private reading = false;
  private readAgain = false;
  private loadingOlder = false;
  /** How often the newest page had lost touch with what was known. */
  private gaps = 0;

  constructor(private readonly link: MachineLink, readonly sessionId: string) {}

  open(): () => void {
    this.leave = this.link.listen(this.sessionId, (event) => this.hear(event));
    void this.refresh();
    return () => {
      this.leave?.();
      this.leave = null;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    };
  }

  async refresh(): Promise<void> {
    if (this.reading) { this.readAgain = true; return; }
    this.reading = true;
    const mark = this.live.mark();
    try {
      const view = stillWaiting(await this.link.call("session/conversation", { sessionId: this.sessionId }), this.link.state.get().roles);
      this.live.settle(mark, view.liveText);
      this.link.noteWaiting(this.sessionId, waitingOf(view));
      this.state.set((state) => {
        const messages = this.follow(state, view);
        return {
          ...state, phase: "ready", view, messages,
          hasOlder: (this.olderCursor === undefined ? view.messages.nextCursor : this.olderCursor) !== null,
          live: this.live.text, step: view.activeTurnId ? state.step : null, pending: unrecorded(state.pending, messages, view),
        };
      });
    } catch (error) {
      if (errorCode(error) === "GONE") this.state.set((state) => ({ ...state, phase: "gone" }));
      // What is on screen waits for the next event. An empty screen would wait forever.
      else if (this.leave && this.state.get().phase === "loading") this.schedule(AGAIN_MS);
    } finally {
      this.reading = false;
      if (this.readAgain) { this.readAgain = false; this.schedule(); }
    }
  }

  async loadOlder(): Promise<void> {
    const { view } = this.state.get();
    const cursor = this.olderCursor === undefined ? view?.messages.nextCursor ?? null : this.olderCursor;
    if (!cursor || this.loadingOlder) return;
    this.loadingOlder = true;
    const { gaps } = this;
    try {
      const page = await this.link.call("session/transcript", { sessionId: this.sessionId, cursor });
      if (gaps !== this.gaps) return;
      this.older = [...page.items, ...this.older];
      this.olderCursor = page.nextCursor;
      this.state.set((state) => ({ ...state, messages: this.merge(state.view?.messages.items ?? []), hasOlder: page.nextCursor !== null }));
    } catch {
      // Scrolling on asks again.
    } finally {
      this.loadingOlder = false;
    }
  }

  send(text: string): Promise<void> {
    const id = newId();
    this.state.set((state) => ({ ...state, pending: [...state.pending, { id, text, state: "sending" }] }));
    return this.deliver(id, text);
  }

  /** The key stays the same, so a message that did arrive is not sent twice. */
  retry(id: string): Promise<void> {
    const entry = this.state.get().pending.find((candidate) => candidate.id === id);
    if (!entry) return Promise.resolve();
    this.patchPending(id, { state: "sending", error: undefined });
    return this.deliver(id, entry.text);
  }

  discard(id: string): void {
    this.state.set((state) => ({ ...state, pending: state.pending.filter((entry) => entry.id !== id) }));
  }

  async stop(): Promise<void> {
    const turnId = this.state.get().view?.activeTurnId;
    if (turnId) await this.settling(this.link.call("turn/interrupt", { turnId }));
  }

  cancelQueued(turnId: string): Promise<void> {
    return this.settling(this.link.call("turn/cancel", { turnId }));
  }

  /** Throws `APPROVAL_STALE` when someone else decided first. */
  async decide(approvalId: string, decision: "allow-once" | "deny" | "approve" | "reject", permissionMode?: RacpPermissionMode): Promise<void> {
    await this.settling(this.link.call("approval/respond", {
      approvalId, decision, ...(permissionMode ? { permissionMode } : {}), context: { requestId: newId() },
    }).then((result) => {
      if (result.alreadyResolved || result.status !== "resolved") throw Object.assign(new Error("decided elsewhere"), { code: "APPROVAL_STALE" });
    }));
  }

  /** `null` skips a question. */
  answer(inputId: string, answers: Array<string[] | null>): Promise<void> {
    return this.settling(this.link.call("input/respond", { inputId, answers, context: { requestId: newId() } }));
  }

  confirm(confirmationId: string, actionId: string, note?: string): Promise<void> {
    return this.settling(this.link.call("expert/confirmResolve", {
      confirmationId, sessionId: this.sessionId, actionId, ...(note ? { note } : {}),
    }));
  }

  models(): Promise<LanModelCatalog> {
    return this.link.call("session/models", { sessionId: this.sessionId });
  }

  selectModel(choice: { providerId: string; modelId: string; revision: string }): Promise<void> {
    return this.settling(this.link.call("session/selectModel", { sessionId: this.sessionId, ...choice }, { idempotencyKey: newId() }));
  }

  selectThinking(level: string, revision: string): Promise<void> {
    return this.settling(this.link.call("session/selectThinking", { sessionId: this.sessionId, level, revision }, { idempotencyKey: newId() }));
  }

  organize(change: { name: string } | { pinned: boolean } | { archived: boolean }): Promise<void> {
    const revision = this.state.get().view?.session.revision ?? "";
    return this.settling(this.link.call("session/organize", { sessionId: this.sessionId, revision, ...change }, { idempotencyKey: newId() }));
  }

  private async settling(work: Promise<unknown>): Promise<void> {
    try {
      await work;
    } finally {
      await this.refresh();
    }
  }

  private async deliver(id: string, text: string): Promise<void> {
    try {
      const { turn } = await this.link.call("turn/start", {
        sessionId: this.sessionId, idempotencyKey: id, admission: "queue", input: { text, messageId: id }, context: { requestId: id },
      }, { timeoutMs: 30_000 });
      this.patchPending(id, { state: "sent", turnId: turn.id, sentAt: Date.now() });
    } catch (error) {
      this.patchPending(id, { state: "failed", error: errorCode(error) });
    }
    await this.refresh();
  }

  private patchPending(id: string, change: Partial<Pending>): void {
    this.state.set((state) => ({ ...state, pending: state.pending.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) }));
  }

  private merge(current: readonly LanMessage[]): LanMessage[] {
    const known = new Set(current.map(({ id }) => id));
    return [...this.older.filter(({ id }) => !known.has(id)), ...current];
  }

  /** The Host sends the newest page only, and that moves on with every message. What it leaves behind stays known. */
  private follow(state: ConversationState, { messages }: LanConversation): LanMessage[] {
    const before = passed(state.messages, messages.items);
    if (!before) {
      this.older = [];
      this.olderCursor = undefined;
      this.gaps += 1;
    } else if (before.length) {
      this.older = before;
      if (this.olderCursor === undefined) this.olderCursor = state.view?.messages.nextCursor ?? null;
    }
    return this.merge(messages.items);
  }

  private schedule(ms = REFRESH_MS): void {
    this.timer ??= setTimeout(() => { this.timer = null; void this.refresh(); }, ms);
  }

  private hear(envelope: RacpEventEnvelope | null): void {
    if (!envelope) return this.schedule();
    // A subagent's own steps stay on the computer.
    if (!envelope.parentToolCallId) this.play(envelope);
    if (envelope.sequence !== undefined) this.schedule();
  }

  /** What changes on screen before the next full view: words and the current step. */
  private play({ kind, payload }: RacpEventEnvelope): void {
    const { event } = (payload ?? {}) as { event?: { type?: string; toolCallId?: string; toolName?: string; args?: unknown; message?: { role?: string } } & TextUpdate };
    if (!event) return;
    const assistant = event.message?.role === "assistant";
    if (event.type === "message_start" && assistant) this.live.begin();
    else if (event.type === "message_update" && assistant) this.live.update(event);
    else if (event.type === "message_end" && assistant) this.live.end();
    else if (event.type === "tool_start" && event.toolCallId) {
      const step = { id: event.toolCallId, name: event.toolName ?? "", detail: detailOf(event.args) };
      this.state.set((state) => ({ ...state, step }));
      return;
    } else if (event.type === "tool_end") {
      this.state.set((state) => (state.step?.id === event.toolCallId ? { ...state, step: null } : state));
      return;
    } else if (kind !== "item.delta") return;
    this.state.set((state) => (state.live === this.live.text ? state : { ...state, live: this.live.text }));
  }
}

/**
 * A tool or a question waits inside a turn. The Host can go on listing one that
 * timed out after its turn has ended; answering it would do nothing. Plans and
 * results do wait without a turn: a phone that may decide is sent them, for any
 * other `waiting` is all there is to know.
 */
export function stillWaiting(view: LanConversation, roles: readonly RacpRole[]): LanConversation {
  if (view.activeTurnId || !view.waiting) return view;
  const waits = view.proposal || view.confirmation || (view.waiting === "approval" && !mayApprove(roles));
  return { ...view, toolApproval: null, input: null, waiting: waits ? view.waiting : null };
}

/** The known messages from before a newer page, or `null` when the page starts after all of them: then some in between were never seen. */
export function passed(known: readonly LanMessage[], page: readonly LanMessage[]): LanMessage[] | null {
  const at = known.findIndex(({ id }) => id === page[0]?.id);
  return at < 0 ? null : known.slice(0, at);
}

/** Messages of this phone the record does not show yet. */
export function unrecorded(pending: readonly Pending[], messages: readonly LanMessage[], view: Pick<LanConversation, "queue">, now = Date.now()): Pending[] {
  const recorded = new Set(messages.map(({ id }) => id));
  const queued = new Set(view.queue.map(({ id }) => id));
  return pending.filter(({ id, turnId, state, sentAt }) =>
    !recorded.has(id) && !(turnId && queued.has(turnId)) && !(state === "sent" && now - (sentAt ?? now) > DELIVERED_MS));
}
