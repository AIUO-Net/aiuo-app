import type { LanPage, LanSession } from "@/racp";

const at = (session: LanSession) => Date.parse(session.updatedAt) || 0;
const elevated = (session: LanSession) => session.status === "running" || session.pinned;

/** Running and pinned work lead every page, so only the rest tells how far back a list reaches. */
function reach(sessions: readonly LanSession[]): number {
  const settled = sessions.filter((session) => !elevated(session));
  return settled.length ? Math.min(...settled.map(at)) : 0;
}

/**
 * Put a fresh first page over what is loaded. Older pages stay; a row that
 * should be on the first page but is not was deleted or archived meanwhile.
 */
export function applyFirstPage(
  loaded: readonly LanSession[], cursor: string | null, page: LanPage<LanSession>,
): { sessions: LanSession[]; nextCursor: string | null } {
  if (page.nextCursor === null) return { sessions: page.items, nextCursor: null };
  const fresh = new Set(page.items.map(({ id }) => id));
  const edge = reach(page.items);
  const older = loaded.filter((session) => !fresh.has(session.id) && !elevated(session) && at(session) <= edge);
  return { sessions: [...page.items, ...older], nextCursor: older.length ? cursor : page.nextCursor };
}

export function appendPage(loaded: readonly LanSession[], page: LanPage<LanSession>): LanSession[] {
  const known = new Set(loaded.map(({ id }) => id));
  return [...loaded, ...page.items.filter(({ id }) => !known.has(id))];
}

/**
 * Reconcile a project-filtered catalog page against live global session state
 * so pins, renames, running/waiting states, and newly created sessions stay fresh.
 */
export function reconcileProjectSessions(
  projectSessions: readonly LanSession[],
  liveSessions: readonly LanSession[],
  projectKey: string,
  temporaryKey: string,
): LanSession[] {
  const matchesProject = (session: LanSession) => (session.projectId ?? temporaryKey) === projectKey;
  const liveById = new Map(liveSessions.map((session) => [session.id, session]));
  const seen = new Set<string>();
  const merged: LanSession[] = [];

  for (const session of projectSessions) {
    const live = liveById.get(session.id);
    if (live) {
      if (live.archived || !matchesProject(live)) continue;
      merged.push(live);
    } else {
      merged.push(session);
    }
    seen.add(session.id);
  }

  for (const live of liveSessions) {
    if (!seen.has(live.id) && !live.archived && matchesProject(live)) {
      merged.push(live);
      seen.add(live.id);
    }
  }

  return merged;
}

export type Source = { machineId: string; sessions: readonly LanSession[]; hasMore: boolean };
export type Row = { machineId: string; session: LanSession };

/**
 * One list over several machines: running work first, then pinned sessions,
 * then recent activity. A machine whose older pages are not loaded limits how
 * far the list may go; otherwise its rows would later appear above what the
 * reader has already passed. `behind` names the machines to load next.
 */
export function mergeRecent(sources: readonly Source[]): { rows: Row[]; behind: string[] } {
  const partial = sources.filter(({ hasMore }) => hasMore).map(({ machineId, sessions }) => ({ machineId, edge: reach(sessions) }));
  const edge = Math.max(0, ...partial.map((source) => source.edge));
  const rows = sources
    .flatMap(({ machineId, sessions }) => sessions.map((session) => ({ machineId, session })))
    .filter(({ session }) => elevated(session) || at(session) >= edge)
    .sort((a, b) =>
      Number(b.session.status === "running") - Number(a.session.status === "running")
      || Number(b.session.pinned) - Number(a.session.pinned)
      || at(b.session) - at(a.session),
    );
  return { rows, behind: partial.filter((source) => source.edge === edge).map(({ machineId }) => machineId) };
}
