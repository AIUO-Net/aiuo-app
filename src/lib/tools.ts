/** What a tool does, for its icon and a word people know. Tools of plugins keep their own name. */
export type ToolKind = "run" | "read" | "edit" | "write" | "search" | "find" | "web" | "agent" | "ask" | "plan";

const KINDS = new Map<string, ToolKind>(Object.entries({
  bash: "run", shell: "run", powershell: "run", runjs: "run", androidcontrol: "run", read: "read", readskill: "read", androidscreen: "read", edit: "edit", multiedit: "edit", write: "write", deletefile: "write", grep: "search", websearch: "search",
  glob: "find", ls: "find", listdir: "find", webfetch: "web", fetch: "web", task: "agent", asktool: "ask", todowrite: "plan", submitplan: "plan", submitgoal: "plan",
} as const));
export const toolKind = (name: string): ToolKind | null => KINDS.get(name.toLowerCase()) ?? null;

export type DiffLine = { kind: "same" | "removed" | "added"; text: string };
/** Lines around a change that help to place it. */
const CONTEXT = 2;

/** An edit as its lines: what both sides share at the start and end frames what changes. */
export function diffLines(before: string, after: string): DiffLine[] {
  const [old, next] = [before.split("\n"), after.split("\n")];
  const shorter = Math.min(old.length, next.length);
  let head = 0;
  while (head < shorter && old[head] === next[head]) head += 1;
  let tail = 0;
  while (tail < shorter - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  const line = (kind: DiffLine["kind"]) => (text: string): DiffLine => ({ kind, text });
  return [
    ...old.slice(Math.max(0, head - CONTEXT), head).map(line("same")),
    ...(before ? old.slice(head, old.length - tail) : []).map(line("removed")),
    ...(after ? next.slice(head, next.length - tail) : []).map(line("added")),
    ...old.slice(old.length - tail, old.length - tail + CONTEXT).map(line("same")),
  ];
}
