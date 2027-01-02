export type PromptPresetKey = "Summarize" | "Polish" | "Debug" | "Translate";

export type PromptTemplate = {
  id: string;
  title: string;
  /** Slash trigger without leading slash (e.g. "summarize"). */
  shortcut: string;
  body: string;
  /** When set, untouched starter templates follow the active UI language dynamically. */
  presetKey?: PromptPresetKey;
  updatedAt: number;
};

export const STARTER_PROMPT_TEMPLATES: readonly PromptTemplate[] = [
  { id: "preset-summarize", title: "Summarize", shortcut: "summarize", body: "", presetKey: "Summarize", updatedAt: 1 },
  { id: "preset-polish", title: "Polish writing", shortcut: "polish", body: "", presetKey: "Polish", updatedAt: 2 },
  { id: "preset-debug", title: "Debug issue", shortcut: "debug", body: "", presetKey: "Debug", updatedAt: 3 },
  { id: "preset-translate", title: "Translate", shortcut: "translate", body: "", presetKey: "Translate", updatedAt: 4 },
];

/** Normalize a user-typed shortcut into a clean slash command slug. */
export function normalizePromptShortcut(raw: string, fallbackTitle = ""): string {
  const source = raw.trim().replace(/^\/+/, "") || fallbackTitle.trim();
  const slug = source
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9\u4e00-\u9fff_-]/g, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || "prompt";
}

/** Match templates against a `/` composer query across shortcut, title, and body. */
export function filterPromptTemplates(templates: readonly PromptTemplate[], query: string): PromptTemplate[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...templates];
  return templates.filter((item) =>
    item.shortcut.toLowerCase().includes(needle)
    || item.title.toLowerCase().includes(needle)
    || item.body.toLowerCase().includes(needle),
  );
}
