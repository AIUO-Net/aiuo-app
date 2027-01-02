import {
  RacpClient, RacpError, createRacpFeed, rolesAllowOperation,
  type ClientTransportFactory, type LanConversation, type RacpEventEnvelope, type RacpOperation, type RacpParams, type RacpResult,
} from "@/racp";
import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";

import { appendPage, applyFirstPage } from "./catalog";
import { raceEndpoints } from "./endpoint-race";
import { createNoiseTransport } from "./noise-transport";
import { notifyRemoteModelsChanged } from "./remote-models";
import type { LinkState, Machine, Waiting } from "./types";

const REFRESH_MS = 250;
const POLL_MS = 4_000;
/** A short gap, as after unlocking the phone, is not worth calling the machine offline. */
const GRACE_MS = 5_000;
/** Public TLS tunnels (e.g. Cloudflare) routinely take 5–8s for TLS + Noise + auth handshakes. */
const WSS_GRACE_MS = 12_000;

export type LinkDeps = {
  token(machineId: string): Promise<string | null>;
  client: { name: string; version: string };
  /** The address that answered, so the next start tries it first. */
  reached?(machineId: string, endpoint: string): void;
  WebSocket?: typeof WebSocket;
};

/** What one open conversation hears: an event of its own, or that it should read itself again. */
export type ConversationListener = (event: RacpEventEnvelope | null) => void;

const EMPTY: LinkState = {
  status: "connecting", version: null, roles: [], loaded: false, sessions: [], nextCursor: null, waiting: {},
};

let count = 0;

/** One paired computer: its connection, its conversations and what they wait for. */
export class MachineLink {
  /** A computer gets a new link when it is paired again or moves to another address. The old one stays closed, so nothing may hold on to it. */
  readonly serial = ++count;
  readonly state = createStore<LinkState>(EMPTY);
  private readonly client: RacpClient;
  private readonly feed: ReturnType<typeof createRacpFeed>;
  private readonly listeners = new Map<string, Set<ConversationListener>>();
  private endpoints: string[];
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private refreshAgain = false;
  private loadingMore = false;
  private polling = false;
  private stopped = false;

  constructor(readonly machine: Machine, private readonly deps: LinkDeps) {
    this.endpoints = [...machine.endpoints];
    this.client = new RacpClient({
      transport: this.transport(),
      client: deps.client,
      reconnect: { enabled: true },
      onEvent: (event) => this.feed.handle(event),
      onSubscriptionClosed: (notice) => this.feed.closed(notice),
      onReconnected: async () => { await this.feed.reconnected(); this.opened(); },
      onStateChange: (state, error) => this.follow(state, error),
    });
    this.feed = createRacpFeed({
      client: this.client,
      onEvent: (event) => this.dispatch(event),
      onSnapshot: ({ session }) => this.tell(session.id, null),
      onHostResync: () => this.scheduleRefresh(),
    });
  }

  async start(): Promise<void> {
    try {
      await this.client.connect();
      await this.feed.watchHost();
      // A conversation that was opened before this moment has not been heard yet.
      for (const sessionId of this.listeners.keys()) void this.feed.watch(sessionId).catch(() => undefined);
      this.opened();
    } catch {
      // Register the Host stream; it opens with the connection the retry makes.
      void this.feed.watchHost().catch(() => undefined);
      this.client.wake();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const timer of [this.refreshTimer, this.graceTimer]) if (timer) clearTimeout(timer);
    this.watchWaiting(false);
    await this.feed.dispose();
    await this.client.close();
  }

  suspend(): void { this.client.suspend(); }
  /** Update the candidate endpoint list for future dials without dropping an already-open socket. */
  setEndpoints(endpoints: readonly string[]): void { this.endpoints = [...endpoints]; }
  /** Back in the foreground, or on another network. */
  wake(): void {
    if (this.client.state === "reconnecting") this.client.resume();
    else this.client.wake();
  }

  call<K extends RacpOperation>(operation: K, params: RacpParams<K>, options?: { idempotencyKey?: string; timeoutMs?: number }): Promise<RacpResult<K>> {
    return this.client.call(operation, params, options);
  }

  /** Whether this computer offers the operation to this phone. */
  supports(operation: RacpOperation): boolean {
    const stateRoles = this.state.get().roles;
    const roles = stateRoles.length ? stateRoles : (this.client.initialized?.principal.roles ?? []);
    return this.client.supports(operation) && rolesAllowOperation([...roles], operation);
  }

  /**
   * Start a conversation in a project of `project/catalog`, or in none.
   * `aiuo-host` lists projects under ids its own `session/create` refuses, so a
   * refused one is asked for again by its folder.
   */
  async createSession(projectId: string | null, idempotencyKey: string, model?: { providerId: string; modelId: string; thinkingLevel?: string } | null): Promise<string> {
    const modelParams = model ? {
      providerId: model.providerId, modelId: model.modelId,
      ...(model.thinkingLevel ? { thinkingLevel: model.thinkingLevel } : {}),
    } : {};
    const create = async (id: string | null, key: string) =>
      (await this.call("session/create", { ...(id ? { projectId: id } : {}), ...modelParams }, { idempotencyKey: key })).session.id;
    try {
      return await create(projectId, idempotencyKey);
    } catch (error) {
      const unknown = error instanceof RacpError && error.code === "NOT_FOUND";
      if (!projectId || !unknown || !this.supports("projectGroup/list") || !this.supports("project/register")) throw error;
      const { groups } = await this.call("projectGroup/list", {});
      const path = groups.find(({ id }) => id === projectId)?.primaryPath;
      if (!path) throw error;
      // A key belongs to one set of parameters.
      return create((await this.call("project/register", { path })).project.id, `${idempotencyKey}:folder`);
    }
  }

  /** Rename, pin, archive or restore a session right from the list. */
  async organizeSession(sessionId: string, revision: string, change: { name: string } | { pinned: boolean } | { archived: boolean }): Promise<void> {
    await this.call("session/organize", { sessionId, revision, ...change }, { idempotencyKey: newId() });
    this.patch((state) => {
      if ("archived" in change && change.archived) {
        const { [sessionId]: _gone, ...waiting } = state.waiting;
        return { ...state, waiting, sessions: state.sessions.filter(({ id }) => id !== sessionId) };
      }
      if ("name" in change) {
        return { ...state, sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, title: change.name } : s)) };
      }
      if ("pinned" in change) {
        return { ...state, sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, pinned: change.pinned } : s)) };
      }
      return state;
    });
    this.scheduleRefresh(0);
  }

  /** Permanently remove a session on this computer when permitted. */
  async deleteSession(sessionId: string): Promise<void> {
    await this.call("session/delete", { sessionId });
    this.patch((state) => {
      const { [sessionId]: _gone, ...waiting } = state.waiting;
      return { ...state, waiting, sessions: state.sessions.filter(({ id }) => id !== sessionId) };
    });
    this.scheduleRefresh(0);
  }

  /** Archived conversations stored on this computer. */
  listArchived(params: { cursor?: string; query?: string } = {}) {
    return this.call("session/catalog", { archived: true, ...params });
  }

  /** Move a session into another project (or `null` for temporary). */
  async moveSessionProject(sessionId: string, projectId: string | null, projectLabel?: string | null): Promise<void> {
    await this.call("session/moveProject", { sessionId, projectId });
    this.patch((state) => ({
      ...state,
      sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, projectId, ...(projectLabel !== undefined ? { projectLabel: projectLabel ?? undefined } : {}) } : s)),
    }));
    this.scheduleRefresh(0);
  }

  /** Fork a session into an independent copy (optionally up through a specific message) and return its new id. */
  async forkSession(sessionId: string, options?: string | { title?: string; throughMessageId?: string }): Promise<string> {
    const title = typeof options === "string" ? options : options?.title;
    const throughMessageId = typeof options === "string" ? undefined : options?.throughMessageId;
    const { session } = await this.call(
      "session/fork",
      {
        sessionId,
        ...(title ? { title } : {}),
        ...(throughMessageId ? { throughMessageId } : {}),
      },
      { idempotencyKey: newId() },
    );
    this.scheduleRefresh(0);
    return session.id;
  }

  /** Ask the host to compact the session's context window. */
  async compactSession(sessionId: string): Promise<boolean> {
    const { accepted } = await this.call("session/compact", { sessionId }, { idempotencyKey: newId() });
    return accepted;
  }

  /** Search titles and (when supported) full message text, returning matched snippets. */
  async searchSessions(query: string): Promise<Array<{ session: import("@/racp").LanSession; snippet?: string }>> {
    const [catalogRes, fullRes] = await Promise.all([
      this.call("session/catalog", { query }).catch(() => ({ items: [] })),
      this.supports("session/search") ? this.call("session/search", { query }).catch(() => null) : Promise.resolve(null),
    ]);
    const byId = new Map<string, { session: import("@/racp").LanSession; snippet?: string }>();
    for (const item of fullRes?.items ?? []) {
      const snippet = item.matches[0]?.snippet?.replace(/\s+/g, " ").trim();
      byId.set(item.session.id, snippet ? { session: item.session, snippet } : { session: item.session });
    }
    for (const session of catalogRes.items) {
      if (!byId.has(session.id)) byId.set(session.id, { session });
    }
    return [...byId.values()];
  }

  /** Follow one conversation. Returns the end of it. */
  listen(sessionId: string, listener: ConversationListener): () => void {
    const set = this.listeners.get(sessionId) ?? new Set();
    const first = set.size === 0;
    set.add(listener);
    this.listeners.set(sessionId, set);
    if (first) void this.feed.watch(sessionId).catch(() => undefined);
    return () => {
      set.delete(listener);
      if (set.size) return;
      this.listeners.delete(sessionId);
      void this.feed.unwatch(sessionId).catch(() => undefined);
    };
  }

  async refresh(): Promise<void> {
    if (this.refreshing) { this.refreshAgain = true; return; }
    this.refreshing = true;
    try {
      const page = await this.call("session/catalog", {});
      this.patch((state) => ({ ...state, loaded: true, ...applyFirstPage(state.sessions, state.nextCursor, page) }));
      void this.pollWaiting();
    } catch {
      // A lost connection shows as the machine's state; the next one reads again.
    } finally {
      this.refreshing = false;
      if (this.refreshAgain) { this.refreshAgain = false; this.scheduleRefresh(); }
    }
  }

  async loadMore(): Promise<void> {
    const { nextCursor } = this.state.get();
    if (!nextCursor || this.loadingMore) return;
    this.loadingMore = true;
    try {
      const page = await this.call("session/catalog", { cursor: nextCursor });
      this.patch((state) => ({ ...state, sessions: appendPage(state.sessions, page), nextCursor: page.nextCursor }));
    } catch {
      // Scrolling on asks again.
    } finally {
      this.loadingMore = false;
    }
  }

  /** The Host announces turns but not what they wait for, so a visible list asks. */
  watchWaiting(on: boolean): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = on && !this.stopped ? setInterval(() => void this.pollWaiting(), POLL_MS) : null;
    if (on) void this.pollWaiting();
  }

  /** An open conversation knows first; the list follows it. */
  noteWaiting(sessionId: string, waiting: Waiting | null): void {
    this.patch((state) => {
      const { [sessionId]: before, ...rest } = state.waiting;
      if (!before && !waiting) return state;
      return { ...state, waiting: waiting ? { ...rest, [sessionId]: waiting } : rest };
    });
  }

  private async pollWaiting(): Promise<void> {
    if (this.polling || this.state.get().status !== "online") return;
    this.polling = true;
    try {
      const { sessions, waiting } = this.state.get();
      // Plans and Goals wait without a running turn.
      const ids = sessions.filter(({ id, status, mode }) => status === "running" || mode === "plan" || mode === "goal" || waiting[id]).map(({ id }) => id);
      const found = await Promise.all(ids.map(async (sessionId) => {
        try {
          if (!await this.isWaiting(sessionId)) return null;
          return [sessionId, waitingOf(await this.call("session/conversation", { sessionId }))] as const;
        } catch (error) {
          // Keep what is known when the question itself failed.
          const known = error instanceof RacpError && error.code === "NOT_FOUND" ? undefined : waiting[sessionId];
          return known ? [sessionId, known] as const : null;
        }
      }));
      const next = Object.fromEntries(found.filter((entry): entry is readonly [string, Waiting] => Boolean(entry?.[1])));
      this.patch((state) => (JSON.stringify(state.waiting) === JSON.stringify(next) ? state : { ...state, waiting: next }));
    } finally {
      this.polling = false;
    }
  }

  private async isWaiting(sessionId: string): Promise<boolean> {
    const { session } = await this.call("session/get", { sessionId });
    if (session.status === "waiting_permission" || session.planningState === "awaiting_approval") return true;
    if (!session.activeTurnId) return false;
    const { turn } = await this.call("turn/get", { turnId: session.activeTurnId });
    return turn.status === "waiting_input" || turn.status === "waiting_approval";
  }

  private transport(): ClientTransportFactory {
    return async () => {
      const token = await this.deps.token(this.machine.id);
      if (!token) throw new RacpError("REMOTE_AUTH_FAILED", "this phone holds no credential", { retriable: false });
      const { id: hostId, hostPublicKey } = this.machine;
      const { url, transport } = await raceEndpoints(
        this.endpoints,
        (candidate, signal) => createNoiseTransport({
          url: candidate, hostId, hostPublicKey, token, signal,
          ...(this.deps.WebSocket ? { WebSocket: this.deps.WebSocket } : {}),
        })(),
      );
      if (url !== this.endpoints[0]) this.endpoints = [url, ...this.endpoints.filter((endpoint) => endpoint !== url)];
      this.deps.reached?.(this.machine.id, url);
      return transport;
    };
  }

  private follow(state: RacpClient["state"], error?: RacpError): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
    if (this.stopped) return;
    if (state === "connected") {
      const init = this.client.initialized;
      this.patch((cur) => ({
        ...cur,
        status: "online",
        ...(init ? { version: init.server.version, roles: init.principal.roles } : {}),
      }));
      return;
    }
    if (state === "error") return this.setStatus(error ? statusOf(error) : "offline");
    if (state === "disconnected") return this.setStatus("offline");
    if (this.state.get().status === "offline") return;
    this.setStatus("connecting");
    const graceMs = this.endpoints.some((url) => /^wss:\/\//i.test(url)) ? WSS_GRACE_MS : GRACE_MS;
    this.graceTimer = setTimeout(() => this.setStatus("offline"), graceMs);
  }

  private setStatus(status: LinkState["status"]): void {
    this.patch((state) => (state.status === status ? state : { ...state, status }));
  }

  private opened(): void {
    const init = this.client.initialized;
    if (!init) return;
    this.patch((state) => ({ ...state, version: init.server.version, roles: init.principal.roles }));
    this.scheduleRefresh(0);
    for (const sessionId of this.listeners.keys()) this.tell(sessionId, null);
  }

  private dispatch(event: RacpEventEnvelope): void {
    if (event.scope === "session") {
      if (event.sessionId) this.tell(event.sessionId, event);
      return;
    }
    if (event.kind === "session.archived" && event.sessionId) {
      this.patch((state) => {
        const { [event.sessionId!]: _gone, ...waiting } = state.waiting;
        return { ...state, waiting, sessions: state.sessions.filter(({ id }) => id !== event.sessionId) };
      });
    }
    const { topic } = (event.payload ?? {}) as { topic?: unknown };
    if (event.kind === "host.changed" && (topic === "provider" || topic === "setting" || topic === undefined)) {
      notifyRemoteModelsChanged(this.machine.id);
    }
    if (event.kind !== "host.changed" || topic === "session" || topic === "project") this.scheduleRefresh();
  }

  private tell(sessionId: string, event: RacpEventEnvelope | null): void {
    for (const listener of this.listeners.get(sessionId) ?? []) listener(event);
  }

  private scheduleRefresh(delay = REFRESH_MS): void {
    if (this.refreshTimer || this.stopped) return;
    this.refreshTimer = setTimeout(() => { this.refreshTimer = null; void this.refresh(); }, delay);
  }

  private patch(change: (state: LinkState) => LinkState): void {
    if (!this.stopped) this.state.set(change);
  }
}

/** Only a refusal, a failed proof of identity or another protocol end the retries. */
function statusOf({ code, retriable }: RacpError): LinkState["status"] {
  if (retriable) return "offline";
  return code === "HOST_AUTH_FAILED" ? "identity" : code === "PROTOCOL_MISMATCH" ? "outdated" : "refused";
}

/** One line on what a conversation waits for, or `null`. */
export function waitingOf({ toolApproval, proposal, input, confirmation, waiting }: LanConversation): Waiting | null {
  if (toolApproval) {
    const { toolName, risk, details } = toolApproval;
    return { kind: "tool", title: toolName, risk, ...(details[0] ? { detail: details[0].text.trim().slice(0, 300) } : {}) };
  }
  if (proposal) return { kind: "plan", title: proposal.title };
  if (input) return { kind: "question", title: input.questions[0]?.question ?? "" };
  if (confirmation) return { kind: "confirm", title: confirmation.title };
  // This phone may look but not decide.
  return waiting === "approval" ? { kind: "tool", title: "" } : waiting === "input" ? { kind: "question", title: "" } : null;
}
