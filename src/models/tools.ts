import { describeUiAction, formatScreenTree, type AccessibilityExecutor, type UiActionRequest } from "./accessibility";
import { isDeviceFilePath, type DeviceFilesExecutor } from "./device-files";
import { readBaseUrl } from "./protocol";
import type { StreamFetch } from "./service";
import { isDestructiveShellCommand, type ShellExecutor } from "./shell";
import type { SkillRecord, ToolDef, WorkspaceFile, WorkspaceStore } from "./types";

const MAX_WEB_BYTES = 200_000;
const MAX_WEB_CHARS = 24_000;
const MAX_READ_CHARS = 32_000;
const MAX_JS_OUTPUT = 16_000;

export class MemoryWorkspace implements WorkspaceStore {
  private readonly files = new Map<string, WorkspaceFile>();

  read(path: string): WorkspaceFile | null {
    return this.files.get(path) ?? null;
  }

  write(path: string, content: string): WorkspaceFile {
    const entry: WorkspaceFile = { path, content, updatedAt: Date.now() };
    this.files.set(path, entry);
    return entry;
  }

  remove(path: string): boolean {
    return this.files.delete(path);
  }

  list(): WorkspaceFile[] {
    return [...this.files.values()].sort((a, b) => a.path.localeCompare(b.path));
  }
}

/** Normalize a relative workspace path and block directory traversal. */
export function normalizeWorkspacePath(raw: string): string | null {
  const cleaned = raw.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("\0")) return null;
  const parts: string[] = [];
  for (const part of cleaned.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  return parts.length ? parts.join("/") : null;
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.trim().replace(/\\/g, "/").replace(/^\/+/, "") || "*";
  let regex = "^";
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        regex += ".*";
        i += 1;
        if (normalized[i + 1] === "/") i += 1;
      } else {
        regex += "[^/]*";
      }
    } else if (ch === "?") {
      regex += "[^/]";
    } else if ("+.^$|()[]{}".includes(ch)) {
      regex += `\\${ch}`;
    } else {
      regex += ch;
    }
  }
  return new RegExp(`${regex}$`, "i");
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export type ToolExecutionOutcome = {
  /** Text returned to the LLM as the tool_result content. */
  text: string;
  /** Structured envelope stored for rich UI rendering (`buildToolPresentation`). */
  result: unknown;
  failed: boolean;
};

export type BuiltinToolContext = {
  workspace: WorkspaceStore;
  fetch: StreamFetch;
  skills: readonly SkillRecord[];
  signal: AbortSignal;
  deviceFiles?: DeviceFilesExecutor | null;
};

export type BuiltinToolSpec = {
  def: ToolDef;
  readOnly: boolean;
  risk: "low" | "medium" | "high";
  /** Optional preview diff shown in the approval sheet before running. */
  preview?(args: Record<string, unknown>, ctx: Pick<BuiltinToolContext, "workspace">): { before?: string; after?: string; reason?: string };
  execute(args: Record<string, unknown>, ctx: BuiltinToolContext): Promise<ToolExecutionOutcome>;
};

const asStr = (args: Record<string, unknown>, ...keys: string[]): string => {
  for (const key of keys) {
    const val = args[key];
    if (typeof val === "string") return val;
  }
  return "";
};

const asNum = (args: Record<string, unknown>, key: string): number | undefined => {
  const val = args[key];
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
};

const ok = (text: string, details?: Record<string, unknown>): ToolExecutionOutcome => ({
  text,
  result: { content: [{ type: "text", text }], ...(details ? { details } : {}) },
  failed: false,
});

const fail = (message: string, details?: Record<string, unknown>): ToolExecutionOutcome => ({
  text: message,
  result: { content: [{ type: "text", text: message }], ...(details ? { details: { error: message, ...details } } : { details: { error: message } }) },
  failed: true,
});

export const READ_TOOL: BuiltinToolSpec = {
  def: {
    name: "Read",
    description: "Read a file from the sandboxed workspace (relative path) or from the real device filesystem (absolute path or device://Documents/..., device://sdcard/..., device://folder/<id>/... when enabled). Optionally pass 1-based offset and limit lines.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative sandbox path (e.g. notes/todo.md) or real device path (e.g. device://Documents/a.md or /sdcard/Download/a.txt)" },
        offset: { type: "number", description: "1-based starting line number" },
        limit: { type: "number", description: "Maximum number of lines to return" },
      },
      required: ["path"],
    },
  },
  readOnly: true,
  risk: "low",
  async execute(args, { workspace, deviceFiles }) {
    const raw = asStr(args, "path", "file_path");
    if (isDeviceFilePath(raw) && deviceFiles?.supported) {
      const res = await deviceFiles.readFile(raw);
      if (!res.ok || res.content === undefined) return fail(res.error || `Failed to read ${raw}`);
      const lines = res.content.split("\n");
      const offset = Math.max(1, Math.floor(asNum(args, "offset") ?? 1));
      const limit = Math.max(1, Math.floor(asNum(args, "limit") ?? lines.length));
      const slice = lines.slice(offset - 1, offset - 1 + limit).join("\n");
      const truncated = Boolean(res.truncated) || slice.length > MAX_READ_CHARS || offset - 1 + limit < lines.length;
      const text = slice.length > MAX_READ_CHARS ? `${slice.slice(0, MAX_READ_CHARS)}\n…` : slice;
      return ok(text, { path: res.path ?? raw, content: text, truncated });
    }
    if (/^device:\/\//i.test(raw.trim())) {
      return fail("Real device file access is disabled. Enable it in Settings first.");
    }
    const path = normalizeWorkspacePath(raw);
    if (!path) return fail("Invalid workspace file path.");
    const file = workspace.read(path);
    if (!file) return fail(`File not found: ${path}`);
    const lines = file.content.split("\n");
    const offset = Math.max(1, Math.floor(asNum(args, "offset") ?? 1));
    const limit = Math.max(1, Math.floor(asNum(args, "limit") ?? lines.length));
    const slice = lines.slice(offset - 1, offset - 1 + limit).join("\n");
    const truncated = slice.length > MAX_READ_CHARS || offset - 1 + limit < lines.length;
    const text = slice.length > MAX_READ_CHARS ? `${slice.slice(0, MAX_READ_CHARS)}\n…` : slice;
    return ok(text, { path, content: text, truncated });
  },
};

export const WRITE_TOOL: BuiltinToolSpec = {
  def: {
    name: "Write",
    description: "Create or overwrite a file in the sandboxed workspace (relative path) or on the real device filesystem (absolute path or device://... when enabled).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative sandbox path or real device path" },
        content: { type: "string", description: "Full file content to write" },
      },
      required: ["path", "content"],
    },
  },
  readOnly: false,
  risk: "medium",
  preview(args, { workspace }) {
    const raw = asStr(args, "path", "file_path");
    const after = asStr(args, "content");
    if (isDeviceFilePath(raw)) {
      return { before: "", after, reason: `Write real device file: ${raw}` };
    }
    const path = normalizeWorkspacePath(raw);
    const before = path ? workspace.read(path)?.content ?? "" : "";
    return { before, after, reason: path ? `Write ${path}` : "Write workspace file" };
  },
  async execute(args, { workspace, deviceFiles }) {
    const raw = asStr(args, "path", "file_path");
    const content = asStr(args, "content");
    if (isDeviceFilePath(raw) && deviceFiles?.supported) {
      const prev = await deviceFiles.readFile(raw).catch(() => null);
      const before = prev?.ok && prev.content !== undefined ? prev.content : "";
      const res = await deviceFiles.writeFile(raw, content);
      if (!res.ok) return fail(res.error || `Failed to write ${raw}`);
      const target = res.path ?? raw;
      return ok(`Wrote ${content.length} characters to ${target}.`, { path: target, review: { before, after: content } });
    }
    if (/^device:\/\//i.test(raw.trim())) {
      return fail("Real device file access is disabled. Enable it in Settings first.");
    }
    const path = normalizeWorkspacePath(raw);
    if (!path) return fail("Invalid workspace file path.");
    const before = workspace.read(path)?.content ?? "";
    workspace.write(path, content);
    return ok(`Wrote ${content.length} characters to ${path}.`, { path, review: { before, after: content } });
  },
};

export const EDIT_TOOL: BuiltinToolSpec = {
  def: {
    name: "Edit",
    description: "Replace an exact string occurrence inside a file in the sandboxed workspace or on the real device filesystem.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative sandbox path or real device path" },
        old_string: { type: "string", description: "Exact text to find and replace" },
        new_string: { type: "string", description: "Replacement text" },
      },
      required: ["path", "old_string", "new_string"],
    },
  },
  readOnly: false,
  risk: "medium",
  preview(args, { workspace }) {
    const raw = asStr(args, "path", "file_path");
    const before = asStr(args, "old_string", "oldText");
    const after = asStr(args, "new_string", "newText");
    if (isDeviceFilePath(raw)) {
      return { before, after, reason: `Edit real device file: ${raw}` };
    }
    const path = normalizeWorkspacePath(raw);
    const exists = path ? workspace.read(path) : null;
    return { before, after, reason: path ? (exists ? `Edit ${path}` : `Edit ${path} (missing)`) : "Edit workspace file" };
  },
  async execute(args, { workspace, deviceFiles }) {
    const raw = asStr(args, "path", "file_path");
    const oldStr = asStr(args, "old_string", "oldText");
    const newStr = asStr(args, "new_string", "newText");
    if (!oldStr) return fail("old_string must not be empty.");

    if (isDeviceFilePath(raw) && deviceFiles?.supported) {
      const readRes = await deviceFiles.readFile(raw);
      if (!readRes.ok || readRes.content === undefined) return fail(readRes.error || `File not found: ${raw}`);
      const first = readRes.content.indexOf(oldStr);
      if (first < 0) return fail(`old_string not found in ${raw}.`);
      if (readRes.content.indexOf(oldStr, first + oldStr.length) >= 0) {
        return fail(`old_string matched multiple times in ${raw}; provide more surrounding context.`);
      }
      const updated = `${readRes.content.slice(0, first)}${newStr}${readRes.content.slice(first + oldStr.length)}`;
      const writeRes = await deviceFiles.writeFile(raw, updated);
      if (!writeRes.ok) return fail(writeRes.error || `Failed to write ${raw}`);
      const target = writeRes.path ?? raw;
      return ok(`Updated ${target}.`, { path: target, review: { before: oldStr, after: newStr } });
    }
    if (/^device:\/\//i.test(raw.trim())) {
      return fail("Real device file access is disabled. Enable it in Settings first.");
    }

    const path = normalizeWorkspacePath(raw);
    if (!path) return fail("Invalid workspace file path.");
    const file = workspace.read(path);
    if (!file) return fail(`File not found: ${path}`);
    const first = file.content.indexOf(oldStr);
    if (first < 0) return fail(`old_string not found in ${path}.`);
    if (file.content.indexOf(oldStr, first + oldStr.length) >= 0) {
      return fail(`old_string matched multiple times in ${path}; provide more surrounding context.`);
    }
    const updated = `${file.content.slice(0, first)}${newStr}${file.content.slice(first + oldStr.length)}`;
    workspace.write(path, updated);
    return ok(`Updated ${path}.`, { path, review: { before: oldStr, after: newStr } });
  },
};

export const GLOB_TOOL: BuiltinToolSpec = {
  def: {
    name: "Glob",
    description: "List files in the phone's sandboxed workspace matching a glob pattern (e.g. '**/*' or '*.md').",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern (defaults to '**/*')" },
      },
    },
  },
  readOnly: true,
  risk: "low",
  async execute(args, { workspace }) {
    const pattern = asStr(args, "pattern") || "**/*";
    const regex = globToRegExp(pattern);
    const files = workspace.list().map((entry) => entry.path).filter((path) => regex.test(path));
    return ok(files.length ? files.join("\n") : "(no files matched)", { files });
  },
};

export const GREP_TOOL: BuiltinToolSpec = {
  def: {
    name: "Grep",
    description: "Search for a text or regular expression pattern across files in the phone's sandboxed workspace.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Search string or regular expression" },
        path: { type: "string", description: "Optional single file path or prefix to narrow search" },
      },
      required: ["pattern"],
    },
  },
  readOnly: true,
  risk: "low",
  async execute(args, { workspace }) {
    const pattern = asStr(args, "pattern", "query");
    if (!pattern) return fail("pattern is required.");
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, "i");
    } catch {
      regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    }
    const prefix = normalizeWorkspacePath(asStr(args, "path"));
    const matches: Array<{ path: string; line: number; text: string }> = [];
    for (const file of workspace.list()) {
      if (prefix && file.path !== prefix && !file.path.startsWith(`${prefix}/`)) continue;
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        if (regex.test(lines[i]!)) {
          matches.push({ path: file.path, line: i + 1, text: lines[i]! });
          if (matches.length >= 120) break;
        }
      }
      if (matches.length >= 120) break;
    }
    const text = matches.length ? matches.map((m) => `${m.path}:${m.line}:${m.text}`).join("\n") : "(no matches)";
    return ok(text, { matches, truncated: matches.length >= 120 });
  },
};

export const WEB_FETCH_TOOL: BuiltinToolSpec = {
  def: {
    name: "WebFetch",
    description: "Fetch a web page or JSON/text resource over HTTPS (or private LAN HTTP) and return readable text.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target URL starting with https:// (or http:// on private LAN)" },
        raw: { type: "boolean", description: "If true, return raw response body without stripping HTML" },
      },
      required: ["url"],
    },
  },
  readOnly: false,
  risk: "medium",
  preview(args) {
    return { reason: asStr(args, "url") || "Fetch web resource" };
  },
  async execute(args, { fetch, signal }) {
    const rawUrl = asStr(args, "url");
    const parsed = readBaseUrl(rawUrl);
    if ("problem" in parsed) {
      return fail(parsed.problem === "insecure"
        ? "Public URLs must use https:// (plain http:// is allowed on private networks only)."
        : `Invalid URL: ${rawUrl}`);
    }
    try {
      const response = await fetch(parsed.url, {
        method: "GET",
        headers: { Accept: "text/html, text/plain, application/json, */*;q=0.8" },
        signal,
      });
      const body = (await response.text()).slice(0, MAX_WEB_BYTES);
      if (!response.ok) return fail(`HTTP ${response.status}: ${body.slice(0, 400)}`, { status: response.status, url: parsed.url });
      const contentType = response.headers?.get?.("content-type") ?? "";
      const wantRaw = Boolean(args.raw);
      const readable = !wantRaw && (/text\/html/i.test(contentType) || /<!doctype html|<html[\s>]/i.test(body.slice(0, 200)))
        ? stripHtml(body)
        : body;
      const truncated = readable.length > MAX_WEB_CHARS;
      const text = truncated ? `${readable.slice(0, MAX_WEB_CHARS)}\n…` : readable;
      return ok(text || "(empty response)", { url: parsed.url, status: response.status, truncated });
    } catch (error) {
      return fail(`Request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
};

export const RUN_JS_TOOL: BuiltinToolSpec = {
  def: {
    name: "RunJS",
    description: "Run a lightweight sandboxed JavaScript snippet for math, JSON transforms, parsing, or formatting. No network or host shell access; use `console.log(...)` or `return` a value.",
    parameters: {
      type: "object",
      properties: {
        code: { type: "string", description: "JavaScript code to execute (can use return or console.log)" },
      },
      required: ["code"],
    },
  },
  readOnly: false,
  risk: "high",
  preview(args) {
    return { reason: "Execute sandboxed JavaScript snippet" };
  },
  async execute(args, { workspace }) {
    const code = asStr(args, "code", "command");
    if (!code.trim()) return fail("code must not be empty.");
    const logs: string[] = [];
    const errors: string[] = [];
    const sandboxConsole = {
      log: (...items: unknown[]) => logs.push(items.map(formatValue).join(" ")),
      info: (...items: unknown[]) => logs.push(items.map(formatValue).join(" ")),
      warn: (...items: unknown[]) => errors.push(items.map(formatValue).join(" ")),
      error: (...items: unknown[]) => errors.push(items.map(formatValue).join(" ")),
    };
    const sandboxWorkspace = Object.freeze({
      read: (path: string) => {
        const clean = normalizeWorkspacePath(path);
        return clean ? workspace.read(clean)?.content ?? null : null;
      },
      list: () => workspace.list().map((entry) => entry.path),
    });

    try {
      // Shadow ambient host/network/code-gen globals inside strict function scope.
      const runner = new Function(
        "console",
        "workspace",
        "fetch",
        "globalThis",
        "window",
        "self",
        "global",
        "process",
        "require",
        "Function",
        "setTimeout",
        "setInterval",
        `"use strict";\n${code}`,
      );
      const returned = runner(
        sandboxConsole,
        sandboxWorkspace,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      );
      if (returned !== undefined) logs.push(formatValue(returned));
      const stdout = logs.join("\n").slice(0, MAX_JS_OUTPUT);
      const stderr = errors.join("\n").slice(0, MAX_JS_OUTPUT);
      const text = [stdout, stderr ? `stderr:\n${stderr}` : ""].filter(Boolean).join("\n") || "(no output)";
      return ok(text, { exitCode: 0, stdout, ...(stderr ? { stderr } : {}) });
    } catch (error) {
      const msg = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      const stdout = logs.join("\n").slice(0, MAX_JS_OUTPUT);
      const stderr = [...errors, msg].join("\n").slice(0, MAX_JS_OUTPUT);
      return fail(stderr, { exitCode: 1, ...(stdout ? { stdout } : {}), stderr });
    }
  },
};

export const READ_SKILL_TOOL: BuiltinToolSpec = {
  def: {
    name: "ReadSkill",
    description: "Load the full Markdown instructions of an enabled SKILL.md skill by its name.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact skill name from <available_skills>" },
      },
      required: ["name"],
    },
  },
  readOnly: true,
  risk: "low",
  async execute(args, { skills }) {
    const query = asStr(args, "name").trim().toLowerCase();
    if (!query) return fail("Skill name is required.");
    const match = skills.find((s) => s.enabled && s.name.toLowerCase() === query);
    if (!match) {
      const names = skills.filter((s) => s.enabled).map((s) => s.name).join(", ");
      return fail(`Skill "${query}" not found. Available skills: ${names || "(none)"}`);
    }
    const header = `# Skill: ${match.name}${match.description ? `\n> ${match.description}` : ""}\n\n`;
    const body = `${header}${match.content.trim()}`;
    return ok(body, { content: body, skill: match.name });
  },
};

export function createAndroidBashTool(shell: ShellExecutor): BuiltinToolSpec {
  return {
    def: {
      name: "Bash",
      description: "Execute a system shell command with Android root privileges (su -c) on this device. Use carefully; prefer read-only inspection commands before modifying system state.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to run via su -c" },
          cwd: { type: "string", description: "Optional working directory path on Android (e.g. /sdcard or /data/local/tmp)" },
          timeoutMs: { type: "number", description: "Optional timeout in milliseconds (1000-120000, default 30000)" },
        },
        required: ["command"],
      },
    },
    readOnly: false,
    risk: "high",
    preview(args) {
      const cmd = asStr(args, "command", "cmd");
      const cwd = asStr(args, "cwd");
      const danger = isDestructiveShellCommand(cmd);
      const base = cwd ? `Android root (su) · ${cwd}` : "Android root (su)";
      return { reason: danger ? `⚠ Destructive system command · ${base}` : base };
    },
    async execute(args) {
      const command = asStr(args, "command", "cmd").trim();
      if (!command) return fail("command must not be empty.");
      const cwd = asStr(args, "cwd").trim() || undefined;
      const timeoutMs = asNum(args, "timeoutMs");
      const res = await shell.exec(command, {
        useRoot: true,
        ...(cwd ? { cwd } : {}),
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      });
      const parts: string[] = [];
      if (res.stdout.trim()) parts.push(res.stdout.trimEnd());
      if (res.stderr.trim()) parts.push(`stderr:\n${res.stderr.trimEnd()}`);
      if (res.timedOut) parts.push("[command timed out]");
      if (res.truncated) parts.push("[output truncated]");
      const text = parts.join("\n") || `(exit ${res.exitCode})`;
      const failed = res.exitCode !== 0 || res.timedOut;
      const details = {
        exitCode: res.exitCode,
        ...(res.stdout ? { stdout: res.stdout } : {}),
        ...(res.stderr ? { stderr: res.stderr } : {}),
        ...(res.truncated ? { truncated: true } : {}),
      };
      return failed ? fail(text, details) : ok(text, details);
    },
  };
}

export function createAndroidScreenTool(a11y: AccessibilityExecutor): BuiltinToolSpec {
  return {
    def: {
      name: "AndroidScreen",
      description: "Inspect the Android device screen via Accessibility: read the interactive UI node tree (`tree`), capture a screenshot on Android 11+ (`screenshot`), or list installed launchable apps (`apps`).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["tree", "screenshot", "apps"], description: "Inspection mode (defaults to 'tree')" },
          maxNodes: { type: "number", description: "Max UI nodes for 'tree' (20-400, default 180)" },
          query: { type: "string", description: "Optional app name/package filter for 'apps'" },
          maxWidth: { type: "number", description: "Max pixel width for 'screenshot' (240-1440, default 720)" },
        },
      },
    },
    readOnly: true,
    risk: "low",
    async execute(args) {
      const action = (asStr(args, "action") || "tree").toLowerCase();
      if (action === "apps") {
        const apps = await a11y.listApps(asStr(args, "query") || undefined);
        const text = apps.length
          ? apps.map((app) => `${app.label} (${app.packageName})`).join("\n")
          : "(no matching apps)";
        return ok(text, { apps });
      }
      if (action === "screenshot") {
        const shot = await a11y.takeScreenshot(asNum(args, "maxWidth"), 65);
        if (!shot.ok || !shot.data) return fail(shot.error || "Failed to take screenshot");
        const mimeType = shot.mimeType || "image/jpeg";
        const summary = `Captured screenshot (${shot.width ?? "?"}x${shot.height ?? "?"}, ${mimeType}).`;
        return {
          text: summary,
          result: {
            content: [
              { type: "text", text: summary },
              { type: "image", mimeType, data: shot.data },
            ],
            details: { width: shot.width, height: shot.height, mimeType },
          },
          failed: false,
        };
      }
      const tree = await a11y.getScreenTree(asNum(args, "maxNodes"));
      if (!tree.ok) return fail(tree.error || "Failed to inspect screen UI tree");
      const text = formatScreenTree(tree);
      return ok(text, { content: text, packageName: tree.packageName, activity: tree.activity, nodeCount: tree.nodes.length });
    },
  };
}

export function createAndroidControlTool(a11y: AccessibilityExecutor): BuiltinToolSpec {
  return {
    def: {
      name: "AndroidControl",
      description: "Control the Android UI via Accessibility: tap or long-press nodes/coordinates, swipe, input text into focused/target fields, press global system buttons, or launch an app by package name.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["tap", "long_press", "swipe", "input_text", "global", "launch_app"] },
          index: { type: "number", description: "Node index from AndroidScreen tree" },
          text: { type: "string", description: "Target text to tap, or text to enter for input_text" },
          id: { type: "string", description: "Target view resource ID" },
          x: { type: "number", description: "Tap X coordinate in pixels" },
          y: { type: "number", description: "Tap Y coordinate in pixels" },
          x1: { type: "number", description: "Swipe start X" },
          y1: { type: "number", description: "Swipe start Y" },
          x2: { type: "number", description: "Swipe end X" },
          y2: { type: "number", description: "Swipe end Y" },
          durationMs: { type: "number", description: "Swipe duration in ms (100-2500)" },
          globalAction: { type: "string", enum: ["back", "home", "recents", "notifications", "quick_settings", "power_dialog", "lock_screen"] },
          packageName: { type: "string", description: "Android package name for launch_app" },
        },
        required: ["action"],
      },
    },
    readOnly: false,
    risk: "high",
    preview(args) {
      return { reason: `Android Accessibility · ${describeUiAction(args)}` };
    },
    async execute(args) {
      const action = asStr(args, "action").toLowerCase() as UiActionRequest["action"];
      if (!["tap", "long_press", "swipe", "input_text", "global", "launch_app"].includes(action)) {
        return fail(`Unsupported AndroidControl action: ${String(args.action ?? "")}`);
      }
      const res = await a11y.performAction(args as unknown as UiActionRequest);
      if (!res.ok) return fail(res.error || "Android UI action failed");
      return ok(res.detail || `Completed ${action}`, { exitCode: 0, stdout: res.detail || `Completed ${action}` });
    },
  };
}

export const CORE_BUILTIN_TOOLS: readonly BuiltinToolSpec[] = [
  READ_TOOL,
  WRITE_TOOL,
  EDIT_TOOL,
  GLOB_TOOL,
  GREP_TOOL,
  WEB_FETCH_TOOL,
  RUN_JS_TOOL,
];

export function createListDirTool(deviceFiles: DeviceFilesExecutor): BuiltinToolSpec {
  return {
    def: {
      name: "ListDir",
      description: "List authorized real device folders (omit path or pass 'roots') or list files and subdirectories inside a real device directory (e.g. 'device://Documents', '/sdcard/Download', or 'device://folder/<id>').",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Real directory path, or omit to list accessible root folders" },
          maxEntries: { type: "number", description: "Maximum entries to return (default 200)" },
        },
      },
    },
    readOnly: true,
    risk: "low",
    async execute(args) {
      const raw = asStr(args, "path").trim();
      if (!raw || raw === "roots") {
        const status = await deviceFiles.getStatus();
        const lines = status.authorizedFolders.map((f) =>
          f.id === "documents"
            ? `${f.name} -> device://Documents (${f.path})`
            : f.id === "sdcard"
              ? `${f.name} -> device://sdcard (${f.path})`
              : `${f.name} -> device://folder/${f.id} (${f.path})`,
        );
        return ok(lines.length ? lines.join("\n") : "(no real folders authorized)", { files: status.authorizedFolders.map((f) => f.path) });
      }
      const res = await deviceFiles.listDir(raw, asNum(args, "maxEntries"));
      if (!res.ok) return fail(res.error || `Failed to list ${raw}`);
      const files = res.entries.map((e) => (e.isDirectory ? `${e.name}/` : `${e.name} (${e.size} B)`));
      return ok(files.length ? files.join("\n") : "(empty directory)", {
        path: res.path ?? raw,
        files: res.entries.map((e) => (e.isDirectory ? `${e.path}/` : e.path)),
        truncated: Boolean(res.truncated),
      });
    },
  };
}

export function createDeleteFileTool(deviceFiles: DeviceFilesExecutor): BuiltinToolSpec {
  return {
    def: {
      name: "DeleteFile",
      description: "Delete a file or folder on the real device filesystem (or a relative sandbox workspace file).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Target file or directory path to delete" },
        },
        required: ["path"],
      },
    },
    readOnly: false,
    risk: "high",
    preview(args) {
      return { reason: `Delete ${asStr(args, "path") || "file"}` };
    },
    async execute(args, { workspace }) {
      const raw = asStr(args, "path").trim();
      if (!raw) return fail("path is required.");
      if (isDeviceFilePath(raw)) {
        const res = await deviceFiles.deleteFile(raw);
        return res.ok ? ok(`Deleted ${res.path ?? raw}.`) : fail(res.error || `Failed to delete ${raw}`);
      }
      const clean = normalizeWorkspacePath(raw);
      if (!clean) return fail("Invalid workspace path.");
      return workspace.remove(clean) ? ok(`Deleted workspace file ${clean}.`) : fail(`File not found: ${clean}`);
    },
  };
}

export function activeBuiltinTools(
  skills: readonly SkillRecord[],
  options?: {
    rootShell?: ShellExecutor | null;
    accessibility?: AccessibilityExecutor | null;
    deviceFiles?: DeviceFilesExecutor | null;
    allowRunJs?: boolean;
  },
): BuiltinToolSpec[] {
  const allowRunJs = options?.allowRunJs ?? true;
  const list: BuiltinToolSpec[] = allowRunJs
    ? [...CORE_BUILTIN_TOOLS]
    : CORE_BUILTIN_TOOLS.filter((spec) => spec !== RUN_JS_TOOL);
  if (options?.deviceFiles?.supported) {
    list.push(createListDirTool(options.deviceFiles));
    list.push(createDeleteFileTool(options.deviceFiles));
  }
  if (options?.rootShell?.supported) list.push(createAndroidBashTool(options.rootShell));
  if (options?.accessibility?.supported) {
    list.push(createAndroidScreenTool(options.accessibility));
    list.push(createAndroidControlTool(options.accessibility));
  }
  if (skills.some((skill) => skill.enabled)) list.push(READ_SKILL_TOOL);
  return list;
}
