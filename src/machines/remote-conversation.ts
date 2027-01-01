import { isRacpError, mayApprove, type LanConversation, type LanModelCatalog, type RacpEventEnvelope, type RacpPermissionMode, type RacpResult, type RacpRole } from "@/racp";
import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";

import { uploadRacpAttachment, type DraftAttachment } from "./attachments";
import type { MachineLink } from "./link";
import { waitingOf } from "./link";
import { LiveText, type TextUpdate } from "./live-text";
import { mergeSnapshotItems, richMessageFromItem, summarizeToolArgs, type RacpItemLike, type RichAttachment, type RichMessage } from "./messages";
import { getRemoteCacheStore, type RemoteCacheStore } from "./offline-cache";

const REFRESH_MS = 120;
/** Before a conversation that could not be read at all is asked for again. */
const AGAIN_MS = 2_000;
/** How long a delivered message may be missing from the record before its copy goes. */
const DELIVERED_MS = 30_000;
/** Default number of rich items requested per `session/history` page. */
const INITIAL_HISTORY_LIMIT = 50;
/** Maximum consecutive pages without a new visible user/assistant turn in a single `loadOlder()` call. */
const MAX_COLLAPSED_HISTORY_PAGES = 4;
/** Cooldown after a failed `loadOlder()` call so `FlatList` cannot tight-loop retries. */
const OLDER_RETRY_COOLDOWN_MS = 1_200;

function hasNewVisibleBlockBoundary(messages: readonly RichMessage[], existingTurnId: string | undefined): boolean {
  return messages.some((m) =>
    !m.parentToolCallId && (
      m.role === "user" ||
      m.isCompaction ||
      Boolean(existingTurnId && m.turnId && m.turnId !== existingTurnId)
    ),
  );
}

function prependUnique(incoming: readonly RichMessage[], existing: readonly RichMessage[]): RichMessage[] {
  const seen = new Set<string>();
  const out: RichMessage[] = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  for (const item of existing) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export type Pending = {
  id: string;
  text: string;
  state: "sending" | "sent" | "failed";
  error?: string;
  turnId?: string;
  sentAt?: number;
  attachmentIds?: readonly string[];
};
export type RemoteStopResult = { retractedText: string } | null;
export type LiveStep = { id: string; name: string; detail: string; args?: unknown; partialResult?: unknown };
export type ConversationState = {
  phase: "loading" | "ready" | "gone";
  view: LanConversation | null;
  messages: readonly RichMessage[];
  hasOlder: boolean;
  live: string | null;
  liveThinking: string | null;
  /** The tool at work now. */
  step: LiveStep | null;
  pending: readonly Pending[];
  /** True while showing an offline cached copy before the computer reconnects. */
  offlineCache?: boolean;
  cachedTitle?: string;
  cachedAt?: number;
};

/** Model services say `NOT_FOUND` too, about an address or a model; what is missing on a computer was deleted there. */
export const errorCode = (error: unknown): string => (!isRacpError(error) ? "FAILED" : error.code === "NOT_FOUND" ? "GONE" : error.code);

/** A conversation on a computer, as one screen shows it. */
export class RemoteConversation {
  readonly state = createStore<ConversationState>({
    phase: "loading", view: null, messages: [], hasOlder: false, live: null, liveThinking: null, step: null, pending: [],
  });
  private readonly live = new LiveText("text");
  private readonly liveThinking = new LiveText("thinking");
  private older: RichMessage[] = [];
  /** `undefined` until older messages were asked for. */
  private olderCursor: string | null | undefined;
  /** Whether the host provided full `UiMessage` items via `session/attach`. */
  private richMode = false;
  private richHasMore = false;
  /** Earliest raw RACP item ID seen so hidden `modelSystem` items never stall pagination. */
  private oldestRawItemId: string | null = null;
  private seenHistoryAnchors = new Set<string>();
  private seenTranscriptCursors = new Set<string>();
  private historyLimit = INITIAL_HISTORY_LIMIT;
  private historyFailures = 0;
  private historyDisabled = false;
  private olderCooldownUntil = 0;
  private leave: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private reading = false;
  private readAgain = false;
  private loadingOlder = false;
  /** How often the newest page had lost touch with what was known. */
  private gaps = 0;
  private lastSubmittedUser: { id: string; text: string; turnId?: string } | null = null;

  constructor(private readonly link: MachineLink, readonly sessionId: string, private readonly cacheOverride?: RemoteCacheStore | null) {}

  private cache(): RemoteCacheStore | null {
    return this.cacheOverride !== undefined ? this.cacheOverride : getRemoteCacheStore();
  }

  private hydrateFromCache(): boolean {
    const machineId = this.link.machine?.id;
    const store = this.cache();
    if (!machineId || !store) return false;
    const cached = store.get(machineId, this.sessionId);
    if (!cached || !cached.messages.length) return false;
    this.state.set((state) => ({
      ...state,
      phase: "ready",
      messages: cached.messages,
      hasOlder: false,
      offlineCache: true,
      cachedTitle: cached.title,
      cachedAt: cached.updatedAt,
    }));
    return true;
  }

  open(): () => void {
    this.leave = this.link.listen(this.sessionId, (event) => this.hear(event));
    if (this.link.state?.get?.().status !== "online") {
      this.hydrateFromCache();
    }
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
    const thinkingMark = this.liveThinking.mark();
    try {
      const canAttach = typeof this.link.supports === "function" && this.link.supports("session/attach");
      const [rawView, attachResult] = await Promise.all([
        this.link.call("session/conversation", { sessionId: this.sessionId }),
        canAttach
          ? this.link.call("session/attach", { sessionId: this.sessionId, role: "viewer", includeSnapshot: true }).catch(() => null)
          : Promise.resolve(null),
      ]);
      const view = stillWaiting(rawView, this.link.state.get().roles);
      const snapshot = attachResult?.snapshot;
      const rawSnapshotItems = snapshot ? (snapshot.items as RacpItemLike[]) : null;
      const merged = snapshot && rawSnapshotItems
        ? mergeSnapshotItems(rawSnapshotItems, (snapshot.activeItems ?? []) as RacpItemLike[])
        : null;
      const pageItems: RichMessage[] = merged ? merged.messages : view.messages.items;
      const rawOldestId = rawSnapshotItems?.[0]?.id ?? null;
      const liveText = view.liveText ?? merged?.liveAssistant?.text ?? null;
      const liveThinkingSeen = merged?.liveAssistant?.thinking ?? null;

      this.richMode = Boolean(snapshot);
      if (snapshot && this.olderCursor === undefined) {
        this.richHasMore = Boolean(snapshot.hasMoreHistory);
        this.oldestRawItemId = rawOldestId;
      }

      this.live.settle(mark, liveText);
      this.liveThinking.settle(thinkingMark, liveThinkingSeen);
      this.link.noteWaiting(this.sessionId, waitingOf(view));
      let latestMessages: RichMessage[] = [];
      this.state.set((state) => {
        const messages = this.follow(
          state,
          pageItems,
          snapshot ? Boolean(snapshot.hasMoreHistory) : view.messages.nextCursor !== null,
          rawOldestId,
        );
        latestMessages = messages;
        const hasOlder = this.richMode && !this.historyDisabled
          ? this.richHasMore
          : (this.olderCursor === undefined ? view.messages.nextCursor : this.olderCursor) !== null;
        return {
          ...state, phase: "ready", view, messages, hasOlder,
          offlineCache: false,
          live: this.live.text,
          liveThinking: this.liveThinking.text && this.liveThinking.text.trim() ? this.liveThinking.text : null,
          step: view.activeTurnId ? state.step : null,
          pending: unrecorded(state.pending, messages, view),
        };
      });
      const machineId = this.link.machine?.id;
      const cacheStore = this.cache();
      if (machineId && cacheStore && latestMessages.length) {
        try {
          cacheStore.put({
            machineId,
            sessionId: this.sessionId,
            title: view.session.title,
            ...(view.session.projectLabel ? { projectLabel: view.session.projectLabel } : {}),
            messages: latestMessages,
            updatedAt: Date.now(),
          });
        } catch {
          // Cache write failures must never disturb live remote conversations.
        }
      }
    } catch (error) {
      if (errorCode(error) === "GONE") {
        const machineId = this.link.machine?.id;
        if (machineId) this.cache()?.remove(machineId, this.sessionId);
        this.state.set((state) => ({ ...state, phase: "gone", offlineCache: false }));
      } else if (this.leave && (this.state.get().phase === "loading" || this.state.get().offlineCache)) {
        if (!this.state.get().offlineCache) this.hydrateFromCache();
        this.schedule(AGAIN_MS);
      }
    } finally {
      this.reading = false;
      if (this.readAgain) { this.readAgain = false; this.schedule(); }
    }
  }

  async loadOlder(): Promise<void> {
    if (this.loadingOlder || Date.now() < this.olderCooldownUntil) return;
    if (this.richMode && !this.historyDisabled && typeof this.link.supports === "function" && this.link.supports("session/history")) {
      if (!this.richHasMore) return;
      this.loadingOlder = true;
      const { gaps } = this;
      try {
        for (let step = 0; step < MAX_COLLAPSED_HISTORY_PAGES; step += 1) {
          const anchor = this.oldestRawItemId ?? this.state.get().messages[0]?.id ?? null;
          if (!anchor || this.seenHistoryAnchors.has(anchor)) {
            this.richHasMore = false;
            this.olderCursor = null;
            this.state.set((state) => (state.hasOlder ? { ...state, hasOlder: false } : state));
            return;
          }
          const page = await this.link.call("session/history", {
            sessionId: this.sessionId,
            beforeItemId: anchor,
            limit: this.historyLimit,
          });
          const rawItems = page.items as RacpItemLike[];
          if (gaps !== this.gaps) return;
          this.historyFailures = 0;
          this.seenHistoryAnchors.add(anchor);

          const nextRawOldest = rawItems[0]?.id ?? null;
          if (!rawItems.length || !nextRawOldest || nextRawOldest === anchor || this.seenHistoryAnchors.has(nextRawOldest)) {
            this.richHasMore = false;
            this.olderCursor = null;
            this.state.set((state) => (state.hasOlder ? { ...state, hasOlder: false } : state));
            return;
          }

          this.oldestRawItemId = nextRawOldest;
          const prevMessages = this.state.get().messages;
          const prevOldestTurnId = prevMessages[0]?.turnId;
          const existingIds = new Set(prevMessages.map((m) => m.id));
          const incoming = rawItems
            .map(richMessageFromItem)
            .filter((item): item is RichMessage => item !== null && !existingIds.has(item.id));
          this.older = prependUnique(incoming, this.older);
          this.richHasMore = Boolean(page.hasMore);
          this.olderCursor = this.richHasMore ? nextRawOldest : null;
          this.state.set((state) => {
            const olderIds = new Set(this.older.map((o) => o.id));
            const tail = state.messages.filter((m) => !olderIds.has(m.id));
            return { ...state, messages: this.merge(tail), hasOlder: this.richHasMore };
          });
          // Keep walking back if this page only added collapsed tool calls within the same turn so the list visibly grows.
          if (hasNewVisibleBlockBoundary(incoming, prevOldestTurnId) || !this.richHasMore) return;
        }
      } catch {
        if (gaps !== this.gaps) return;
        this.historyFailures += 1;
        if (this.historyLimit > 1 && this.historyFailures < 3) {
          // Halve page size in case rich tool payloads pushed this page over transport limits.
          this.historyLimit = Math.max(1, Math.floor(this.historyLimit / 2));
          this.olderCooldownUntil = Date.now() + OLDER_RETRY_COOLDOWN_MS;
        } else {
          // Fall back to compact `session/transcript` pagination if rich history keeps failing.
          this.historyDisabled = true;
          this.richHasMore = false;
          const fallbackCursor = this.state.get().view?.messages.nextCursor ?? null;
          this.olderCursor = fallbackCursor;
          this.olderCooldownUntil = Date.now() + (fallbackCursor ? 400 : OLDER_RETRY_COOLDOWN_MS);
          this.state.set((state) => ({ ...state, hasOlder: fallbackCursor !== null }));
        }
      } finally {
        this.loadingOlder = false;
      }
      return;
    }

    const { view } = this.state.get();
    const cursor = this.olderCursor === undefined ? view?.messages.nextCursor ?? null : this.olderCursor;
    if (!cursor || this.seenTranscriptCursors.has(cursor)) {
      this.olderCursor = null;
      this.state.set((state) => (state.hasOlder ? { ...state, hasOlder: false } : state));
      return;
    }
    this.loadingOlder = true;
    const { gaps } = this;
    try {
      const page = await this.link.call("session/transcript", { sessionId: this.sessionId, cursor });
      if (gaps !== this.gaps) return;
      this.seenTranscriptCursors.add(cursor);
      const nextCursor = page.nextCursor && page.nextCursor !== cursor && !this.seenTranscriptCursors.has(page.nextCursor) && page.items.length > 0
        ? page.nextCursor
        : null;
      this.older = prependUnique(page.items, this.older);
      this.olderCursor = nextCursor;
      this.state.set((state) => {
        const base = this.historyDisabled ? state.messages : (state.view?.messages.items ?? []);
        return { ...state, messages: this.merge(base), hasOlder: nextCursor !== null };
      });
    } catch {
      this.olderCooldownUntil = Date.now() + OLDER_RETRY_COOLDOWN_MS;
    } finally {
      this.loadingOlder = false;
    }
  }

  async send(text: string, options?: { attachments?: readonly DraftAttachment[]; attachmentIds?: readonly string[] }): Promise<void> {
    const id = newId();
    const label = text.trim() || options?.attachments?.map((a) => a.name).join(", ") || "";
    this.state.set((state) => ({ ...state, pending: [...state.pending, { id, text: label, state: "sending" }] }));
    let attachmentIds: string[] = [...(options?.attachmentIds ?? [])];
    if (options?.attachments?.length) {
      try {
        for (const att of options.attachments) {
          const uploadedId = await uploadRacpAttachment(this.link, this.sessionId, att);
          if (uploadedId) attachmentIds.push(uploadedId);
        }
      } catch (error) {
        this.patchPending(id, { state: "failed", error: errorCode(error) });
        return;
      }
    }
    this.patchPending(id, { ...(attachmentIds.length ? { attachmentIds } : {}) });
    this.lastSubmittedUser = { id, text };
    return this.deliver(id, text, attachmentIds);
  }

  /** Mid-turn steering via `turn/steer` when a turn is active (falls back to `send`). */
  async steer(text: string, options?: { attachments?: readonly DraftAttachment[] }): Promise<void> {
    const turnId = this.state.get().view?.activeTurnId;
    if (!turnId || typeof this.link.supports !== "function" || !this.link.supports("turn/steer")) {
      return this.send(text, options);
    }
    const attachmentIds: string[] = [];
    if (options?.attachments?.length) {
      for (const att of options.attachments) {
        const uploadedId = await uploadRacpAttachment(this.link, this.sessionId, att);
        if (uploadedId) attachmentIds.push(uploadedId);
      }
    }
    await this.settling(this.link.call("turn/steer", {
      turnId,
      input: { text, ...(attachmentIds.length ? { attachments: attachmentIds } : {}) },
    }));
  }

  /** The key stays the same, so a message that did arrive is not sent twice. */
  retry(id: string): Promise<void> {
    const entry = this.state.get().pending.find((candidate) => candidate.id === id);
    if (!entry) return Promise.resolve();
    this.patchPending(id, { state: "sending", error: undefined });
    return this.deliver(id, entry.text, entry.attachmentIds);
  }

  discard(id: string): void {
    this.state.set((state) => ({ ...state, pending: state.pending.filter((entry) => entry.id !== id) }));
  }

  /**
   * Stop the active turn. Matches Desktop Smart Stop: if stopped before any
   * substantive assistant output arrived for the pending user message, calls
   * `session/retractPendingPrompt` and returns the prompt text so the composer restores it.
   */
  async stop(): Promise<RemoteStopResult> {
    const { view, messages, live, liveThinking, step } = this.state.get();
    const turnId = view?.activeTurnId;
    if (!turnId) return null;

    const hasLiveOutput = Boolean(live?.trim() || liveThinking?.trim() || step);
    let retractCandidate: { id: string; text: string } | null = null;
    if (!hasLiveOutput) {
      // Find the trailing user prompt if no substantive reply follows it.
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const m = messages[i]!;
        if (m.role === "user") {
          retractCandidate = { id: m.id, text: m.command || m.text };
          break;
        }
        if (m.role === "tool" || (m.role === "assistant" && (m.text.trim() || m.thinking?.trim()))) {
          break;
        }
      }
      if (!retractCandidate && this.lastSubmittedUser) {
        retractCandidate = { id: this.lastSubmittedUser.id, text: this.lastSubmittedUser.text };
      }
    }

    await this.link.call("turn/interrupt", { turnId });

    let retracted: RemoteStopResult = null;
    if (
      retractCandidate &&
      typeof this.link.supports === "function" &&
      this.link.supports("session/retractPendingPrompt")
    ) {
      try {
        const res = await this.link.call("session/retractPendingPrompt", {
          sessionId: this.sessionId,
          userMessageId: retractCandidate.id,
          turnId,
        });
        if (res.retracted) {
          retracted = { retractedText: retractCandidate.text };
        }
      } catch {
        // Retraction is best-effort; if the host already wrote output, keep the interrupted reply.
      }
    }
    this.lastSubmittedUser = null;
    await this.refresh();
    return retracted;
  }

  cancelQueued(turnId: string): Promise<void> {
    return this.settling(this.link.call("turn/cancel", { turnId }));
  }

  async reorderQueued(turnId: string, direction: "up" | "down"): Promise<boolean> {
    let moved = false;
    await this.settling(
      this.link.call("turn/reorder", { turnId, direction }).then((res) => {
        moved = Boolean(res.moved);
      }),
    );
    return moved;
  }

  prioritizeQueued(turnId: string): Promise<void> {
    return this.settling(this.link.call("turn/prioritize", { turnId }));
  }

  async editQueued(turnId: string): Promise<string | null> {
    const item = this.state.get().view?.queue.find((q) => q.id === turnId);
    if (!item) return null;
    await this.cancelQueued(turnId);
    return item.text;
  }

  subagents(): Promise<RacpResult<"subagentRun/list">> {
    return this.link.call("subagentRun/list", { sessionId: this.sessionId });
  }

  stopSubagent(delegationIds?: string[]): Promise<RacpResult<"subagentRun/stop">> {
    return this.link.call("subagentRun/stop", {
      sessionId: this.sessionId,
      ...(delegationIds?.length ? { delegationIds } : {}),
    });
  }

  usageCost(): Promise<RacpResult<"session/usageCost">> {
    return this.link.call("session/usageCost", { sessionId: this.sessionId });
  }

  deriveTitle(seed?: string): Promise<RacpResult<"session/deriveTitle">> {
    const firstUser = this.state.get().messages.find((m) => m.role === "user" && (m.command?.trim() || m.text.trim()));
    const raw = (seed ?? firstUser?.command ?? firstUser?.text ?? this.state.get().view?.session.title ?? "").trim();
    const firstLine = raw.split("\n", 1)[0]!.trim();
    const title = firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine;
    return this.link.call("session/deriveTitle", { sessionId: this.sessionId, title });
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
    return this.settling(this.link.organizeSession(this.sessionId, revision, change));
  }

  delete(): Promise<void> {
    return this.link.deleteSession(this.sessionId);
  }

  moveProject(projectId: string | null, projectLabel?: string | null): Promise<void> {
    return this.settling(this.link.moveSessionProject(this.sessionId, projectId, projectLabel));
  }

  fork(options?: string | { title?: string; throughMessageId?: string }): Promise<string> {
    return this.link.forkSession(this.sessionId, options);
  }

  /**
   * Delete a message on the host (1:1 with PI-Desktop `deleteMessage`):
   * deleting a user message removes that prompt and all following non-user replies up to the next user prompt.
   */
  async deleteMessage(messageId: string): Promise<boolean> {
    const { view } = this.state.get();
    if (view?.activeTurnId || view?.waiting) return false;
    const result = await this.link.call("session/deleteMessage", { sessionId: this.sessionId, messageId });
    if (!result.deleted) {
      await this.refresh();
      return false;
    }
    this.state.set((state) => {
      const start = state.messages.findIndex((m) => m.id === messageId);
      if (start < 0) return state;
      let end = start + 1;
      if (state.messages[start]!.role === "user") {
        while (end < state.messages.length && state.messages[end]!.role !== "user") end += 1;
      }
      const removed = new Set(state.messages.slice(start, end).map((m) => m.id));
      this.older = this.older.filter((m) => !removed.has(m.id));
      return { ...state, messages: [...state.messages.slice(0, start), ...state.messages.slice(end)] };
    });
    await this.refresh();
    return true;
  }

  private async preserveAttachments(attachments: readonly RichAttachment[] | undefined, text: string): Promise<{ text: string; attachmentIds: string[] }> {
    if (!attachments?.length) return { text, attachmentIds: [] };
    const attachmentIds: string[] = [];
    let nextText = text;
    const canUpload =
      typeof this.link.supports === "function" &&
      this.link.supports("attachment/create") &&
      this.link.supports("attachment/append") &&
      this.link.supports("attachment/complete");
    for (const att of attachments) {
      if (att.kind === "image" && att.ref && canUpload) {
        if (/^data:image\//i.test(att.ref)) {
          const uploaded = await uploadRacpAttachment(this.link, this.sessionId, {
            id: newId(),
            kind: "image",
            name: att.name,
            mimeType: att.mimeType || "image/png",
            size: att.size ?? 0,
            base64: att.ref,
          }).catch(() => null);
          if (uploaded) attachmentIds.push(uploaded);
        } else if (typeof this.link.supports === "function" && this.link.supports("blob/read")) {
          // Read blob chunks from host before deleting the message so image attachments survive edit-resend.
          const chunks: string[] = [];
          let offset = 0;
          try {
            for (let page = 0; page < 64; page += 1) {
              const res = await this.link.call("blob/read", { ref: att.ref, offset, length: 48 * 1024 });
              if (res.data) chunks.push(res.data);
              offset += res.data ? Math.floor((res.data.replace(/=+$/, "").length * 3) / 4) : 0;
              if (res.eof || !res.data) break;
            }
          } catch {
            // Skip unreadable blob.
          }
          if (chunks.length) {
            const uploaded = await uploadRacpAttachment(this.link, this.sessionId, {
              id: newId(),
              kind: "image",
              name: att.name,
              mimeType: att.mimeType || "image/png",
              size: att.size ?? 0,
              base64: chunks.join(""),
            }).catch(() => null);
            if (uploaded) attachmentIds.push(uploaded);
          }
        }
      } else if (att.kind === "file" && att.ref) {
        const mention = att.inlinePath || `@${att.ref}`;
        if (!nextText.includes(att.ref) && !nextText.includes(mention)) {
          nextText = nextText ? `${nextText}\n${mention}` : mention;
        }
      }
    }
    return { text: nextText, attachmentIds };
  }

  /**
   * Edit a user message and resend from that point (1:1 with PI-Desktop `editUserMessage`):
   * preserves original attachments, removes that user prompt and all subsequent turns on the host, then submits the edited text.
   */
  async editMessage(messageId: string, text: string): Promise<boolean> {
    const trimmed = text.trim();
    const { view, messages } = this.state.get();
    if (view?.activeTurnId || view?.waiting) return false;
    const index = messages.findIndex((m) => m.id === messageId);
    if (index < 0 || messages[index]!.role !== "user" || messages[index]!.sessionMessage) return false;
    const original = messages[index]!;
    if (!trimmed && !original.attachments?.length) return false;

    // Re-stage any attachments BEFORE deleting the original message from the host.
    const preserved = await this.preserveAttachments(original.attachments, trimmed);

    const userIdsToRemove: string[] = [];
    for (let i = messages.length - 1; i >= index; i -= 1) {
      if (messages[i]!.role === "user") userIdsToRemove.push(messages[i]!.id);
    }
    try {
      for (const id of userIdsToRemove) {
        await this.link.call("session/deleteMessage", { sessionId: this.sessionId, messageId: id });
      }
    } catch (error) {
      await this.refresh();
      throw error;
    }

    const kept = messages.slice(0, index);
    const keptIds = new Set(kept.map((m) => m.id));
    this.older = this.older.filter((m) => keptIds.has(m.id));
    this.state.set((state) => ({ ...state, messages: kept }));
    await this.send(preserved.text, {
      ...(preserved.attachmentIds.length ? { attachmentIds: preserved.attachmentIds } : {}),
    });
    return true;
  }

  /** Retry the last user prompt by truncating from it onwards and resending (1:1 with Desktop `retryLastPrompt`). */
  async retryLastPrompt(): Promise<boolean> {
    const { view, messages } = this.state.get();
    if (view?.activeTurnId || view?.waiting) return false;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const row = messages[i]!;
      if (row.role === "user" && !row.steering && !row.sessionMessage && (row.command?.trim() || row.text.trim() || row.attachments?.length)) {
        return this.editMessage(row.id, row.command || row.text);
      }
    }
    return false;
  }

  /**
   * Regenerate an assistant reply (1:1 with PI-Desktop `retryAssistantMessage`):
   * locates the originating user prompt, truncates from it onwards, and re-runs the turn.
   */
  async regenerate(assistantMessageId: string): Promise<boolean> {
    const { view, messages } = this.state.get();
    if (view?.activeTurnId || view?.waiting) return false;
    const index = messages.findIndex((m) => m.id === assistantMessageId);
    if (index < 0 || messages[index]!.role !== "assistant") return false;
    let root: RichMessage | undefined;
    for (let i = index - 1; i >= 0; i -= 1) {
      const row = messages[i]!;
      if (row.parentToolCallId || row.nestedParentToolCallId) continue;
      if (row.role === "user" && !row.steering && !row.sessionMessage && (row.command?.trim() || row.text.trim() || row.attachments?.length)) {
        root = row;
        break;
      }
    }
    if (!root) return false;
    return this.editMessage(root.id, root.command || root.text);
  }

  compact(): Promise<boolean> {
    return this.link.compactSession(this.sessionId);
  }

  private async settling(work: Promise<unknown>): Promise<void> {
    try {
      await work;
    } finally {
      await this.refresh();
    }
  }

  private async deliver(id: string, text: string, attachmentIds?: readonly string[]): Promise<void> {
    try {
      const { turn } = await this.link.call("turn/start", {
        sessionId: this.sessionId,
        idempotencyKey: id,
        admission: "queue",
        input: {
          text,
          messageId: id,
          ...(attachmentIds?.length ? { attachments: [...attachmentIds] } : {}),
        },
        context: { requestId: id },
      }, { timeoutMs: 30_000 });
      if (this.lastSubmittedUser?.id === id) this.lastSubmittedUser.turnId = turn.id;
      this.patchPending(id, { state: "sent", turnId: turn.id, sentAt: Date.now() });
    } catch (error) {
      this.patchPending(id, { state: "failed", error: errorCode(error) });
    }
    await this.refresh();
  }

  private patchPending(id: string, change: Partial<Pending>): void {
    this.state.set((state) => ({ ...state, pending: state.pending.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) }));
  }

  private merge(current: readonly RichMessage[]): RichMessage[] {
    const tailIds = new Set(current.map(({ id }) => id));
    const seen = new Set<string>();
    const out: RichMessage[] = [];
    for (const item of this.older) {
      if (tailIds.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    for (const item of current) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }

  /** The Host sends the newest page only, and that moves on with every message. What it leaves behind stays known. */
  private follow(state: ConversationState, pageItems: readonly RichMessage[], hasMore: boolean, rawOldestId: string | null): RichMessage[] {
    const before = passed(state.messages, pageItems);
    if (!before) {
      this.older = [];
      this.olderCursor = undefined;
      this.richHasMore = hasMore;
      this.oldestRawItemId = rawOldestId;
      this.seenHistoryAnchors.clear();
      this.seenTranscriptCursors.clear();
      this.gaps += 1;
    } else if (before.length) {
      this.older = before;
      if (this.olderCursor === undefined) {
        this.olderCursor = state.view?.messages.nextCursor ?? null;
        this.richHasMore = state.hasOlder;
      }
      if (!this.oldestRawItemId && rawOldestId) {
        this.oldestRawItemId = rawOldestId;
      }
    }
    return this.merge(pageItems);
  }

  private schedule(ms = REFRESH_MS): void {
    this.timer ??= setTimeout(() => { this.timer = null; void this.refresh(); }, ms);
  }

  private hear(envelope: RacpEventEnvelope | null): void {
    if (!envelope) return this.schedule();
    if (!envelope.parentToolCallId) this.play(envelope);
    if (envelope.sequence !== undefined) this.schedule();
  }

  /** What changes on screen before the next full view: words, thinking and the current step. */
  private play({ kind, payload }: RacpEventEnvelope): void {
    const { event } = (payload ?? {}) as {
      event?: { type?: string; toolCallId?: string; toolName?: string; args?: unknown; partialResult?: unknown; message?: { role?: string } } & TextUpdate;
    };
    if (!event) return;
    const assistant = event.message?.role === "assistant";
    if (event.type === "message_start" && assistant) {
      this.live.begin();
      this.liveThinking.begin();
    } else if (event.type === "message_update" && assistant) {
      this.live.update(event);
      this.liveThinking.update(event);
    } else if (event.type === "message_end" && assistant) {
      this.live.end();
      this.liveThinking.end();
    } else if (event.type === "tool_start" && event.toolCallId) {
      const step: LiveStep = { id: event.toolCallId, name: event.toolName ?? "", detail: summarizeToolArgs(event.args), ...(event.args !== undefined ? { args: event.args } : {}) };
      this.state.set((state) => ({ ...state, step }));
      return;
    } else if (event.type === "tool_update" && event.toolCallId) {
      this.state.set((state) => (state.step && state.step.id === event.toolCallId ? { ...state, step: { ...state.step, partialResult: event.partialResult } } : state));
      return;
    } else if (event.type === "tool_end") {
      this.state.set((state) => (state.step?.id === event.toolCallId ? { ...state, step: null } : state));
      return;
    } else if (kind !== "item.delta") return;
    const nextThinking = this.liveThinking.text && this.liveThinking.text.trim() ? this.liveThinking.text : null;
    this.state.set((state) => (state.live === this.live.text && state.liveThinking === nextThinking ? state : { ...state, live: this.live.text, liveThinking: nextThinking }));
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
export function passed<T extends { id: string }>(known: readonly T[], page: readonly T[]): T[] | null {
  const at = known.findIndex(({ id }) => id === page[0]?.id);
  return at < 0 ? null : known.slice(0, at);
}

/** Messages of this phone the record does not show yet. */
export function unrecorded(pending: readonly Pending[], messages: readonly RichMessage[], view: Pick<LanConversation, "queue">, now = Date.now()): Pending[] {
  const recorded = new Set(messages.map(({ id }) => id));
  const queued = new Set(view.queue.map(({ id }) => id));
  return pending.filter(({ id, turnId, state, sentAt }) =>
    !recorded.has(id) && !(turnId && queued.has(turnId)) && !(state === "sent" && now - (sentAt ?? now) > DELIVERED_MS));
}
