export type Phase = "running" | "waiting" | "idle";
export type Target = { id: string; machine: string | null };

export function alertFor(before: Phase | undefined, after: Phase) {
  if (!before || before === after) return null;
  if (after === "waiting") return "alertWaiting";
  if (after === "idle") return "alertEnded";
  return null;
}

/** Never interpret a notification payload as an arbitrary URL. */
export function alertPath(data: Record<string, unknown> = {}): string | null {
  const { id, machine } = data;
  const valid = (value: unknown): value is string => typeof value === "string" && !!value && value !== "." && value !== "..";
  if (!valid(id)) return null;
  if (machine === null) return `/chat/${encodeURIComponent(id)}`;
  return valid(machine) ? `/s/${encodeURIComponent(machine)}/${encodeURIComponent(id)}` : null;
}
