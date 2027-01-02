const MAX_HISTORY = 50;

export function pushCommandHistory(history: readonly string[], command: string): string[] {
  const trimmed = command.trim();
  if (!trimmed) return [...history];
  if (history[history.length - 1] === trimmed) return [...history];
  const next = [...history, trimmed];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export function stepCommandHistory(
  history: readonly string[],
  cursor: number,
  direction: "prev" | "next",
): { cursor: number; value: string } {
  if (!history.length) return { cursor: -1, value: "" };
  if (direction === "prev") {
    const nextCursor = cursor < 0 ? history.length - 1 : Math.max(0, cursor - 1);
    return { cursor: nextCursor, value: history[nextCursor] ?? "" };
  }
  if (cursor < 0) return { cursor: -1, value: "" };
  if (cursor >= history.length - 1) return { cursor: -1, value: "" };
  const nextCursor = cursor + 1;
  return { cursor: nextCursor, value: history[nextCursor] ?? "" };
}
