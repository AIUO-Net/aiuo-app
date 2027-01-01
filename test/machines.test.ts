import { describe, expect, it } from "vitest";

import { appendPage, applyFirstPage, mergeRecent, reconcileProjectSessions } from "@/machines/catalog";
import { LiveText } from "@/machines/live-text";
import { isExpired, pairFailure, readEndpoint, readPairing, showEndpoint } from "@/machines/pairing";
import type { MachineLink } from "@/machines/link";
import { RemoteConversation, stillWaiting, unrecorded, type Pending } from "@/machines/remote-conversation";
import { layoutTranscript } from "@/machines/transcript";
import { RacpError, formatPairingUri, type LanConversation, type LanMessage, type LanSession } from "@/racp";

const session = (id: string, day: number, status: LanSession["status"] = "idle"): LanSession => ({
  id, projectId: null, title: id, pinned: false, archived: false, revision: "r", readOnly: false, status,
  updatedAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`,
});
const ids = (sessions: readonly LanSession[]) => sessions.map(({ id }) => id);

describe("a machine's list", () => {
  it("keeps older pages below a fresh first page and drops what was removed", () => {
    const loaded = [session("a", 20), session("gone", 19), session("b", 18), session("old", 10)];
    const page = { items: [session("new", 21), session("a", 20), session("b", 18)], nextCursor: "3" };
    const next = applyFirstPage(loaded, "9", page);
    expect(ids(next.sessions)).toEqual(["new", "a", "b", "old"]);
    expect(next.nextCursor).toBe("9");
  });
  it("starts over when nothing older is left", () => {
    expect(applyFirstPage([session("a", 1)], "50", { items: [session("b", 2)], nextCursor: null })).toEqual({ sessions: [session("b", 2)], nextCursor: null });
    expect(ids(appendPage([session("a", 3)], { items: [session("a", 3), session("b", 2)], nextCursor: null }))).toEqual(["a", "b"]);
  });
  it("reconciles project-scoped sessions with live updates, moves, archives, and new entries", () => {
    const p1 = { ...session("a", 10), projectId: "proj-1", title: "old" };
    const moved = { ...session("b", 9), projectId: "proj-1" };
    const archived = { ...session("c", 8), projectId: "proj-1" };
    const live = [
      { ...session("a", 10), projectId: "proj-1", title: "renamed", pinned: true },
      { ...session("b", 9), projectId: "proj-2" },
      { ...session("c", 8), projectId: "proj-1", archived: true },
      { ...session("d", 12), projectId: "proj-1" },
      { ...session("other", 13), projectId: "proj-2" },
    ];
    const next = reconcileProjectSessions([p1, moved, archived], live, "proj-1", "__temporary__");
    expect(next.map(({ id, title, pinned }) => ({ id, title, pinned }))).toEqual([
      { id: "a", title: "renamed", pinned: true },
      { id: "d", title: "d", pinned: false },
    ]);
  });
});

describe("one list over several machines", () => {
  it("stops where an unfinished machine stops, so rows never appear above the reader", () => {
    const { rows, behind } = mergeRecent([
      { machineId: "mini", sessions: [session("m1", 20), session("m2", 15)], hasMore: true },
      { machineId: "i7", sessions: [session("i1", 18), session("i2", 5)], hasMore: false },
    ]);
    expect(rows.map(({ session: { id } }) => id)).toEqual(["m1", "i1", "m2"]);
    expect(behind).toEqual(["mini"]);
  });
  it("puts running work first, then pinned sessions, and never hides either", () => {
    const { rows, behind } = mergeRecent([
      { machineId: "a", sessions: [session("old-run", 1, "running"), { ...session("old-pin", 2), pinned: true }, session("a1", 20)], hasMore: true },
      { machineId: "b", sessions: [session("b1", 25), { ...session("b-pin", 5), pinned: true }], hasMore: false },
    ]);
    expect(rows.map(({ session: { id } }) => id)).toEqual(["old-run", "b-pin", "old-pin", "b1", "a1"]);
    expect(behind).toEqual(["a"]);
  });
  it("handles machines without conversations", () => {
    expect(mergeRecent([{ machineId: "a", sessions: [], hasMore: false }])).toEqual({ rows: [], behind: [] });
  });
});

describe("the answer being written", () => {
  it("does not take words back when an older view arrives", () => {
    const live = new LiveText();
    live.begin();
    live.update({ stream: "delta", deltaText: "Hello" });
    const mark = live.mark();
    live.update({ stream: "delta", deltaText: " world" });
    live.settle(mark, "Hello");
    expect(live.text).toBe("Hello world");
  });
  it("takes the beginning from a view when it joins midway", () => {
    const live = new LiveText();
    live.update({ stream: "delta", deltaText: "world" });
    expect(live.text).toBeNull();
    live.settle(live.mark(), "Hello world");
    live.update({ stream: "delta", deltaText: "!" });
    expect(live.text).toBe("Hello world!");
  });
  it("stays until the record replaces it, and a stale view cannot erase the next message", () => {
    const live = new LiveText();
    live.begin();
    live.update({ stream: "delta", deltaText: "one" });
    live.end();
    expect(live.text).toBe("one");
    const mark = live.mark();
    live.begin();
    live.update({ stream: "delta", deltaText: "two" });
    live.settle(mark, null);
    expect(live.text).toBe("two");
    live.end();
    live.settle(live.mark(), null);
    expect(live.text).toBeNull();
  });
  it("follows resets and full replacements", () => {
    const live = new LiveText();
    live.begin();
    live.update({ stream: "delta", deltaText: "draft" });
    live.update({ stream: "delta", resetText: true, deltaText: "final" });
    expect(live.text).toBe("final");
    live.update({ message: { content: "whole" } });
    expect(live.text).toBe("whole");
  });
});

describe("a transcript", () => {
  const message = (id: string, role: LanMessage["role"], text = id, more: Partial<LanMessage> = {}): LanMessage => ({ id, role, text, ...more });
  const shape = (messages: LanMessage[]) => layoutTranscript(messages).map((block) => (block.kind === "steps" ? [block.kind, block.tools, block.failed, block.names] : [block.kind, block.id]));

  it("folds finished work and keeps the answer", () => {
    expect(shape([
      message("u", "user"), message("t1", "tool", "Read"), message("note", "assistant"), message("t2", "tool", "Bash", { failed: true }), message("answer", "assistant"),
    ])).toEqual([["user", "u"], ["steps", 2, 1, ["Read", "Bash"]], ["text", "answer"]]);
  });
  it("leaves the latest note readable while work goes on", () => {
    expect(shape([message("u", "user"), message("note", "assistant"), message("t1", "tool", "Read"), message("t2", "tool", "Read")]))
      .toEqual([["user", "u"], ["text", "note"], ["steps", 2, 0, ["Read"]]]);
  });
  it("skips assistant messages that only called tools", () => {
    expect(shape([message("a", "assistant", " "), message("b", "assistant", "hi")])).toEqual([["text", "b"]]);
    expect(shape([])).toEqual([]);
  });
});

describe("a long conversation", () => {
  const range = (from: number, to: number): LanMessage[] => Array.from({ length: to - from + 1 }, (_, index) => ({ id: `m${from + index}`, role: "assistant", text: "" }));
  /** A Host that sends the newest 50 messages and older ones on request. */
  const host = (written: () => number) => ({
    state: { get: () => ({ roles: ["owner"] }) }, listen: () => () => undefined, noteWaiting: () => undefined,
    call: async (operation: string, { cursor }: { cursor?: string }) => {
      const last = operation === "session/transcript" ? Number(cursor) : written();
      const first = Math.max(1, last - 49);
      const messages = { items: range(first, last), nextCursor: first > 1 ? String(first - 1) : null };
      return operation === "session/transcript" ? messages
        : { session: session("s", 1), messages, liveText: null, activeTurnId: null, waiting: null, queue: [], modelLabel: null };
    },
  }) as unknown as MachineLink;
  const shown = (talk: RemoteConversation) => talk.state.get().messages.map(({ id }) => id);

  it("keeps what the newest page leaves behind, before and after older ones were loaded", async () => {
    let written = 60;
    const talk = new RemoteConversation(host(() => written), "s");
    await talk.refresh();
    written = 65;
    await talk.refresh();
    expect(shown(talk)).toEqual(range(11, 65).map(({ id }) => id));
    await talk.loadOlder();
    written = 90;
    await talk.refresh();
    expect(shown(talk)).toEqual(range(1, 90).map(({ id }) => id));
    expect(talk.state.get().hasOlder).toBe(false);
  });
  it("starts over when messages in between were never seen", async () => {
    let written = 60;
    const talk = new RemoteConversation(host(() => written), "s");
    await talk.refresh();
    await talk.loadOlder();
    written = 200;
    await talk.refresh();
    expect(shown(talk)).toEqual(range(151, 200).map(({ id }) => id));
    await talk.loadOlder();
    expect(shown(talk)).toEqual(range(101, 200).map(({ id }) => id));
  });
});

describe("messages on their way", () => {
  const entry = (id: string, more: Partial<Pending> = {}): Pending => ({ id, text: id, state: "sent", sentAt: 1_000, ...more });
  it("go once the record or the queue shows them, and failures stay", () => {
    const pending = [entry("recorded"), entry("queued", { turnId: "t1" }), entry("sending", { state: "sending" }), entry("failed", { state: "failed" }), entry("lost", { sentAt: 0 })];
    const left = unrecorded(pending, [{ id: "recorded", role: "user", text: "" }], { queue: [{ id: "t1", text: "" }] }, 30_500);
    expect(left.map(({ id }) => id)).toEqual(["sending", "failed"]);
  });
});

describe("pairing", () => {
  const pairing = {
    endpoints: ["ws://192.168.5.37:3712/v1/racp/ws"], hostId: "h", hostPublicKey: "A".repeat(43), pairingToken: "ppt1.x", expiresAt: "2026-12-31T00:00:00.000Z",
  };
  it("reads a code with text around it and refuses others", () => {
    expect(readPairing(` ${formatPairingUri(pairing)}\n`)).toEqual(pairing);
    expect(readPairing("http://192.168.5.37:3712/#pair=123456")).toBeNull();
    expect(isExpired(pairing, Date.parse(pairing.expiresAt))).toBe(true);
    expect(isExpired(pairing, Date.parse(pairing.expiresAt) - 1)).toBe(false);
  });
  it("tells what the user can do about a failure", () => {
    expect(pairFailure(new RacpError("REMOTE_CONNECTION_FAILED", ""))).toBe("unreachable");
    expect(pairFailure(new RacpError("REMOTE_AUTH_FAILED", ""))).toBe("refused");
    expect(pairFailure(new Error("x"))).toBe("failed");
  });
  it("completes an address and keeps a proxy's path", () => {
    expect(readEndpoint("192.168.5.40:3712")).toBe("ws://192.168.5.40:3712/v1/racp/ws");
    expect(readEndpoint("https://pi.example.com/")).toBe("wss://pi.example.com/v1/racp/ws");
    expect(readEndpoint("wss://pi.example.com/desk/ws")).toBe("wss://pi.example.com/desk/ws");
    expect(readEndpoint("not an address")).toBeNull();
    expect(readEndpoint("192。168。5。40：3712")).toBe("ws://192.168.5.40:3712/v1/racp/ws");
    expect(showEndpoint("ws://192.168.5.40:3712/v1/racp/ws")).toBe("192.168.5.40:3712");
    expect(showEndpoint("wss://pi.example.com/v1/racp/ws")).toBe("wss://pi.example.com");
  });
});

describe("what a conversation waits for", () => {
  const view = (change: Partial<LanConversation>): LanConversation => ({
    session: session("s", 1), messages: { items: [], nextCursor: null }, liveText: null, activeTurnId: null, waiting: null, queue: [], modelLabel: null, ...change,
  });
  const toolApproval = { requestId: "r", turnId: "t", toolName: "Bash", reason: "", risk: "high" as const, details: [], more: 0 };
  const input = { inputId: "i", questions: [] };
  it("keeps a request of the running turn", () => {
    const now = view({ activeTurnId: "t", waiting: "approval", toolApproval });
    expect(stillWaiting(now, ["owner"])).toBe(now);
  });
  it("drops a request that outlived its turn", () => {
    expect(stillWaiting(view({ waiting: "approval", toolApproval }), ["approver"])).toMatchObject({ waiting: null, toolApproval: null });
    expect(stillWaiting(view({ waiting: "input", input }), ["owner"])).toMatchObject({ waiting: null, input: null });
  });
  it("keeps a plan, which waits after its turn, also for a phone that may not decide", () => {
    const proposal = { approvalId: "a", kind: "plan" as const, title: "", question: "", markdown: "", permissionModes: [] };
    expect(stillWaiting(view({ waiting: "approval", proposal }), ["owner"])).toMatchObject({ waiting: "approval", proposal });
    expect(stillWaiting(view({ waiting: "approval" }), ["controller"])).toMatchObject({ waiting: "approval" });
  });
});

describe("remote session management helpers", () => {
  it("delegates organize, moveProject, fork, compact and delete to the link", async () => {
    const calls: Array<[string, unknown[]]> = [];
    const link = {
      state: { get: () => ({ roles: ["owner"] }) },
      listen: () => () => undefined,
      noteWaiting: () => undefined,
      call: async () => ({
        session: { ...session("s", 1), revision: "rev-1" },
        messages: { items: [], nextCursor: null },
        liveText: null,
        activeTurnId: null,
        waiting: null,
        queue: [],
        modelLabel: null,
      }),
      organizeSession: async (...args: unknown[]) => { calls.push(["organize", args]); },
      moveSessionProject: async (...args: unknown[]) => { calls.push(["moveProject", args]); },
      forkSession: async (...args: unknown[]) => { calls.push(["fork", args]); return "s-fork"; },
      compactSession: async (...args: unknown[]) => { calls.push(["compact", args]); return true; },
      deleteSession: async (...args: unknown[]) => { calls.push(["delete", args]); },
    } as unknown as MachineLink;
    const talk = new RemoteConversation(link, "s");
    await talk.refresh();
    await talk.organize({ pinned: true });
    await talk.moveProject("p1", "Project One");
    expect(await talk.fork("Branch")).toBe("s-fork");
    expect(await talk.compact()).toBe(true);
    await talk.delete();
    expect(calls).toEqual([
      ["organize", ["s", "rev-1", { pinned: true }]],
      ["moveProject", ["s", "p1", "Project One"]],
      ["fork", ["s", "Branch"]],
      ["compact", ["s"]],
      ["delete", ["s"]],
    ]);
  });
});
