import type { DeviceFilesStatus } from "./device-files";
import { readBaseUrl } from "./protocol";
import type { StreamFetch } from "./service";
import type { McpServerConfig, SkillRecord } from "./types";

export type ParsedSkill = {
  name: string;
  description: string;
  content: string;
  raw: string;
};

function unquote(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parse a standard Agent Skills / PI-Desktop `SKILL.md` file with YAML frontmatter:
 * ```markdown
 * ---
 * name: my-skill
 * description: When to use this skill
 * ---
 * # Instructions
 * ```
 */
export function parseSkillMarkdown(raw: string, fallbackName = "untitled-skill"): ParsedSkill {
  const normalized = raw.replace(/\r\n/g, "\n");
  let name = "";
  let description = "";
  let body = normalized.trim();

  const fm = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (fm) {
    const frontmatter = fm[1]!;
    body = normalized.slice(fm[0].length).trim();
    const lines = frontmatter.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      const match = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1]!.toLowerCase();
      let value = match[2]!.trim();
      // Support YAML folded/literal multiline scalars (`|` or `>`).
      if (value === "|" || value === ">" || value === "|-" || value === ">-") {
        const block: string[] = [];
        while (i + 1 < lines.length && /^\s+/.test(lines[i + 1]!)) {
          i += 1;
          block.push(lines[i]!.trim());
        }
        value = block.join(value.startsWith(">") ? " " : "\n");
      } else {
        value = unquote(value);
      }
      if (key === "name" && value) name = value;
      else if (key === "description" && value) description = value;
    }
  }

  if (!name) {
    const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
    name = heading || fallbackName;
  }
  if (!description) {
    const firstPara = body
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#") && !line.startsWith("```"));
    description = firstPara ? firstPara.slice(0, 140) : "";
  }

  return { name: name.slice(0, 80), description: description.slice(0, 260), content: body, raw: normalized };
}

/** Convert GitHub `blob` URLs to `raw.githubusercontent.com` and validate HTTPS / private-LAN policy. */
export function normalizeSkillUrl(rawUrl: string): { url: string } | { problem: "format" | "insecure" } {
  const checked = readBaseUrl(rawUrl);
  if ("problem" in checked) return checked;
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i.exec(checked.url);
  if (gh) return { url: `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}` };
  return checked;
}

/** Download and parse a remote `SKILL.md` file from an HTTPS (or private LAN) URL. */
export async function fetchSkillFromUrl(fetch: StreamFetch, rawUrl: string, signal?: AbortSignal): Promise<ParsedSkill & { url: string }> {
  const resolved = normalizeSkillUrl(rawUrl);
  if ("problem" in resolved) {
    throw new Error(resolved.problem === "insecure" ? "Public URLs must use https://" : "Invalid URL");
  }
  const response = await fetch(resolved.url, {
    method: "GET",
    headers: { Accept: "text/markdown, text/plain, */*" },
    ...(signal ? { signal } : {}),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const fallback = resolved.url.split("/").filter(Boolean).at(-2) || "imported-skill";
  return { ...parseSkillMarkdown(body, fallback), url: resolved.url };
}

/**
 * Resolve an explicit `/skill-name` or `/skill name` invocation at the start of a user prompt.
 * Returns the matched enabled skill and the remaining prompt text.
 */
export function resolveSlashSkill(
  text: string,
  skills: readonly SkillRecord[],
): { skill: SkillRecord; prompt: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const enabled = skills.filter((s) => s.enabled);
  if (!enabled.length) return null;

  const explicit = /^\/skill\s+([^\s]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (explicit) {
    const target = explicit[1]!.toLowerCase();
    const skill = enabled.find((s) => s.name.toLowerCase() === target);
    if (skill) return { skill, prompt: (explicit[2] ?? "").trim() };
  }

  const direct = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (direct) {
    const target = direct[1]!.toLowerCase();
    const skill = enabled.find((s) => s.name.toLowerCase() === target);
    if (skill) return { skill, prompt: (direct[2] ?? "").trim() };
  }

  return null;
}

/** Build the system prompt for phone-local agent turns, including progressive-disclosure skill catalog. */
export function buildLocalSystemPrompt(options: {
  skills: readonly SkillRecord[];
  mcpServers: readonly McpServerConfig[];
  activeSkill?: SkillRecord | null;
  customInstructions?: string | null;
  hasRootShell?: boolean;
  hasAccessibility?: boolean;
  deviceFilesStatus?: DeviceFilesStatus | null;
  allowRunJs?: boolean;
}): string {
  const realFolders = options.deviceFilesStatus?.authorizedFolders ?? [];
  const allowRunJs = options.allowRunJs ?? true;
  const lines: string[] = [
    "You are AIUO, a helpful AI agent running locally on the user's phone.",
    allowRunJs
      ? "You have access to sandboxed workspace file tools (Read, Write, Edit, Glob, Grep), WebFetch for web pages/APIs, and RunJS for sandboxed JavaScript calculation and scripting."
      : "You have access to sandboxed workspace file tools (Read, Write, Edit, Glob, Grep) and WebFetch for web pages/APIs.",
    ...(realFolders.length
      ? [
        `Real device file access is enabled (${options.deviceFilesStatus?.platform ?? "mobile"}). Use ListDir to inspect directories and Read/Write/Edit/DeleteFile with absolute paths or device:// URIs. Accessible roots: ${realFolders.map((f) => f.id === "documents" ? `device://Documents (${f.name})` : f.id === "sdcard" ? `device://sdcard (${f.name})` : `device://folder/${f.id} (${f.name})`).join(", ")}.`,
      ]
      : []),
    ...(options.hasRootShell
      ? ["Android root shell (Bash via `su -c`) is enabled on this device. Inspect state safely before making system-level changes, and avoid destructive commands unless explicitly requested."]
      : []),
    ...(options.hasAccessibility
      ? ["Android Accessibility UI automation is enabled: use AndroidScreen (tree/screenshot/apps) to inspect the screen first, then AndroidControl (tap/swipe/input_text/global/launch_app) to operate apps step-by-step."]
      : []),
    "Use tools when they help accomplish the user's task accurately. Keep responses clear, concise, and faithful to tool outputs.",
  ];

  const activeMcp = options.mcpServers.filter((s) => s.enabled && s.tools.length);
  if (activeMcp.length) {
    lines.push(
      "",
      `Connected MCP servers: ${activeMcp.map((s) => `${s.name} (${s.tools.length} tools)`).join(", ")}.`,
    );
  }

  const enabledSkills = options.skills.filter((s) => s.enabled);
  if (enabledSkills.length) {
    lines.push(
      "",
      "<available_skills>",
      "When a user request matches one of these skills, call ReadSkill with its exact name to load full instructions before acting:",
      ...enabledSkills.map((s) => `- ${s.name}: ${s.description || "(no description)"}`),
      "</available_skills>",
    );
  }

  if (options.activeSkill) {
    lines.push(
      "",
      `<active_skill name="${options.activeSkill.name}">`,
      options.activeSkill.content.trim(),
      "</active_skill>",
    );
  }

  if (options.customInstructions?.trim()) {
    lines.push(
      "",
      "<user_instructions>",
      options.customInstructions.trim(),
      "</user_instructions>",
    );
  }

  return lines.join("\n");
}
