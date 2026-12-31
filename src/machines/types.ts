import type { LanSession, LanToolApproval, RacpRole } from "@/racp";

export const MACHINE_KINDS = ["laptop", "desktop", "mini", "server"] as const;
export type MachineKind = (typeof MACHINE_KINDS)[number];

/** A paired computer. Its device token lives in the secure store, never here. */
export type Machine = {
  /** The Host's own stable id, so pairing the same computer again replaces it. */
  id: string;
  hostPublicKey: string;
  deviceId: string;
  name: string;
  kind: MachineKind;
  /** Addresses to try; the one that worked last comes first. */
  endpoints: string[];
  pairedAt: number;
};

/**
 * `offline` keeps retrying; the others need the user. `refused`: the computer
 * no longer knows this phone. `identity`: something else answers at its address
 * and cannot prove to be it. `outdated`: the two speak different protocols.
 */
export type LinkStatus = "connecting" | "online" | "offline" | "refused" | "identity" | "outdated";
export const needsUser = (status: LinkStatus): boolean => status === "refused" || status === "identity" || status === "outdated";

/** What a conversation waits for, short enough for a list. */
export type Waiting = {
  kind: "tool" | "question" | "plan" | "confirm";
  /** Tool name, question, plan or result title. */
  title: string;
  /** The command or file a tool asks for. */
  detail?: string;
  risk?: LanToolApproval["risk"];
};

export type LinkState = {
  status: LinkStatus;
  version: string | null;
  roles: readonly RacpRole[];
  /** The first catalog page has arrived. */
  loaded: boolean;
  sessions: readonly LanSession[];
  nextCursor: string | null;
  waiting: Readonly<Record<string, Waiting>>;
};
