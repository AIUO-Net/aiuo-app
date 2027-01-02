import type { DisplayEntry } from "./turn-activity";

function resultText(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

/** Extract searchable plain text from a rendered transcript entry. */
export function entrySearchText(entry: DisplayEntry): string {
  switch (entry.kind) {
    case "user":
      return [entry.message.text, entry.message.command ?? ""].join("\n");
    case "text":
      return [entry.message.text, entry.message.thinking ?? ""].join("\n");
    case "live":
      return entry.text;
    case "pending":
      return entry.text;
    case "compaction":
      return entry.summary ?? "";
    case "problem":
      return [entry.title, entry.detail ?? ""].join("\n");
    case "activity":
      return entry.activity.items
        .map((item) => {
          switch (item.kind) {
            case "tool":
              return [item.title, item.toolName, item.detail, item.step.text, resultText(item.step.toolResult)].join(" ");
            case "thinking":
              return item.text;
            case "search":
              return item.title;
            case "note":
              return item.text;
          }
        })
        .join("\n");
  }
}

/**
 * Return matching display entry IDs ordered newest-first so stepping "next"
 * walks naturally back through the conversation history.
 */
export function findMatchingEntryIds(displayEntries: readonly DisplayEntry[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches: string[] = [];
  for (let i = displayEntries.length - 1; i >= 0; i -= 1) {
    const entry = displayEntries[i]!;
    if (entrySearchText(entry).toLowerCase().includes(needle)) {
      matches.push(entry.id);
    }
  }
  return matches;
}
