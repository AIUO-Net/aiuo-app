import { fetch } from "expo/fetch";
import { Platform } from "react-native";

import { localBackgroundLifecycle } from "@/lib/background-session";
import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";
import { readJson, secrets, writeJson } from "@/lib/storage";
import { setRemoteCacheStore } from "@/machines/offline-cache";

import type { AccessibilityStatus } from "./accessibility";
import { androidAccessibility } from "./android-accessibility";
import { androidShell } from "./android-shell";
import { openChatStore } from "./chat-db";
import type { DeviceFilesStatus, DevicePickFolderResult } from "./device-files";
import {
  applyBackupImport,
  exportAllBackupJson,
  exportChatJson,
  exportChatMarkdown,
  parseBackupJson,
  previewBackupImport,
  type BackupImportPreview,
  type BackupImportResult,
  type ParsedBackup,
} from "./export";
import { LocalConversation, type LocalDeps } from "./local-conversation";
import { discoverMcpTools } from "./mcp";
import { ModelsDevCatalog, type ModelMetadata } from "./models-dev";
import bundledModelsDev from "./models-dev-snapshot.json";
import { nativeDeviceFiles } from "./native-device-files";
import { normalizePromptShortcut, STARTER_PROMPT_TEMPLATES, type PromptTemplate } from "./prompts";
import { listModels, type StreamFetch } from "./service";
import type { RootStatus } from "./shell";
import { fetchSkillFromUrl, parseSkillMarkdown } from "./skills";
import { normalizeWorkspacePath } from "./tools";
import type {
  ApprovalPolicy,
  Chat,
  McpServerConfig,
  McpToolInfo,
  ModelRef,
  Provider,
  SkillRecord,
  StorageStats,
  WorkspaceFile,
} from "./types";

const PROVIDERS = "providers";
const LAST_MODEL = "last-model";
const MCP_SERVERS = "mcp-servers";
const SKILLS = "skills";
const APPROVAL_POLICY = "local-approval-policy";
const LOCAL_GLOBAL_INSTRUCTIONS = "local-global-instructions";
const PROMPT_TEMPLATES = "prompt-templates";
const ANDROID_ROOT_ENABLED = "android-root-enabled";
const ANDROID_A11Y_ENABLED = "android-a11y-enabled";
const DEVICE_FILES_ENABLED = "device-files-enabled";

const keyOf = (id: string) => `provider.${id}`;
const mcpKeyOf = (id: string) => `mcp.${id}`;
const request = fetch as unknown as StreamFetch;

export const providers = createStore<readonly Provider[]>(readJson<Provider[]>(PROVIDERS, []));
export const mcpServers = createStore<readonly McpServerConfig[]>(readJson<McpServerConfig[]>(MCP_SERVERS, []));
export const skills = createStore<readonly SkillRecord[]>(readJson<SkillRecord[]>(SKILLS, []));
export const defaultApprovalPolicy = createStore<ApprovalPolicy>(readJson<ApprovalPolicy>(APPROVAL_POLICY, "tiered"));
export const localGlobalInstructions = createStore<string>(readJson<string>(LOCAL_GLOBAL_INSTRUCTIONS, ""));
export const promptTemplates = createStore<readonly PromptTemplate[]>(
  readJson<PromptTemplate[] | null>(PROMPT_TEMPLATES, null) ?? [...STARTER_PROMPT_TEMPLATES],
);
export const androidRootEnabled = createStore<boolean>(readJson<boolean>(ANDROID_ROOT_ENABLED, false));
export const androidRootStatus = createStore<RootStatus | null>(null);
export const androidShellSupported = (): boolean => androidShell.supported;
export const androidA11yEnabled = createStore<boolean>(readJson<boolean>(ANDROID_A11Y_ENABLED, false));
export const androidA11yStatus = createStore<AccessibilityStatus | null>(null);
export const deviceFilesEnabled = createStore<boolean>(readJson<boolean>(DEVICE_FILES_ENABLED, true));
export const deviceFilesStatus = createStore<DeviceFilesStatus | null>(null);
export const deviceFilesExecutor = nativeDeviceFiles;

export function setDeviceFilesEnabled(enabled: boolean): void {
  writeJson(DEVICE_FILES_ENABLED, enabled);
  deviceFilesEnabled.set(enabled);
}

export async function refreshDeviceFilesStatus(): Promise<DeviceFilesStatus> {
  const status = await nativeDeviceFiles.getStatus();
  deviceFilesStatus.set(status);
  return status;
}

export async function requestAndroidAllFilesAccess(): Promise<boolean> {
  return nativeDeviceFiles.requestAllFilesPermission();
}

export async function pickIosAuthorizedFolder(): Promise<DevicePickFolderResult> {
  const res = await nativeDeviceFiles.pickFolder();
  if (res.ok) await refreshDeviceFilesStatus();
  return res;
}

export async function removeIosAuthorizedFolder(id: string): Promise<boolean> {
  const removed = await nativeDeviceFiles.removeFolder(id);
  await refreshDeviceFilesStatus();
  return removed;
}

// Warm initial real-file status in background so the system prompt immediately knows authorized roots.
if (nativeDeviceFiles.supported) {
  void refreshDeviceFilesStatus().catch(() => undefined);
}

export function setAndroidRootEnabled(enabled: boolean): void {
  writeJson(ANDROID_ROOT_ENABLED, enabled);
  androidRootEnabled.set(enabled);
}

export async function checkAndroidRoot(): Promise<RootStatus> {
  const status = await androidShell.checkRoot();
  androidRootStatus.set(status);
  if (!status.granted && androidRootEnabled.get()) {
    setAndroidRootEnabled(false);
  }
  return status;
}

export function setAndroidA11yEnabled(enabled: boolean): void {
  writeJson(ANDROID_A11Y_ENABLED, enabled);
  androidA11yEnabled.set(enabled);
}

export async function refreshAndroidA11yStatus(): Promise<AccessibilityStatus> {
  const status = await androidAccessibility.getStatus();
  androidA11yStatus.set(status);
  return status;
}

export async function openAndroidA11ySettings(): Promise<boolean> {
  return androidAccessibility.openSettings();
}

const store = openChatStore();
export const workspace = store.workspace;
setRemoteCacheStore(store.remoteCache);

const MODELS_DEV_TTL_MS = 24 * 60 * 60 * 1000;
const MODELS_DEV_RETRY_COOLDOWN_MS = 30_000;
export const modelsDev = new ModelsDevCatalog(store.modelsDevCache, bundledModelsDev);
export const modelsDevStatus = createStore(modelsDev.status());
let modelsDevInFlight: Promise<{ providerCount: number; modelCount: number; fetchedAt: number }> | null = null;
let modelsDevLastFailAt = 0;

export function lookupModelMeta(modelId: string, provider?: Pick<Provider, "baseUrl" | "protocol" | "name"> | null): ModelMetadata {
  return modelsDev.lookup(modelId, provider);
}

export async function refreshModelsDevCatalog(): Promise<{ providerCount: number; modelCount: number; fetchedAt: number }> {
  if (modelsDevInFlight) return modelsDevInFlight;
  modelsDevInFlight = (async () => {
    try {
      const res = await modelsDev.refresh(request);
      modelsDevLastFailAt = 0;
      modelsDevStatus.set(modelsDev.status());
      return res;
    } catch (error) {
      modelsDevLastFailAt = Date.now();
      throw error;
    } finally {
      modelsDevInFlight = null;
    }
  })();
  return modelsDevInFlight;
}

/** Ensure the live models.dev catalog is synced when missing or stale, with automatic retry after transient failures. */
export function ensureModelsDevCatalog(): void {
  const current = modelsDev.status();
  const stale = !current.fetchedAt || current.source !== "models.dev" || Date.now() - current.fetchedAt > MODELS_DEV_TTL_MS;
  if (!stale || modelsDevInFlight) return;
  if (modelsDevLastFailAt && Date.now() - modelsDevLastFailAt < MODELS_DEV_RETRY_COOLDOWN_MS) return;
  void refreshModelsDevCatalog().catch(() => undefined);
}

// Quietly sync the models.dev catalog in the background on startup if missing or stale.
ensureModelsDevCatalog();

export const workspaceFiles = createStore<readonly WorkspaceFile[]>(workspace.list());
export function refreshWorkspaceFiles(): void {
  workspaceFiles.set(workspace.list());
}

/** Active (non-archived) conversations of this phone, newest first. */
export const chats = createStore<ReadonlyArray<Chat & { busy: boolean; waiting: boolean }>>([]);
export const archivedChats = createStore<readonly Chat[]>([]);
const open = new Map<string, LocalConversation>();

function changed(): void {
  chats.set(store.chats({ archived: false }).map((chat) => {
    const conv = open.get(chat.id);
    return { ...chat, busy: conv?.busy ?? false, waiting: conv?.waitingApproval ?? false };
  }));
  archivedChats.set(store.chats({ archived: true }));
}
changed();

const findProvider = (id: string) => providers.get().find((provider) => provider.id === id) ?? null;
const deps: LocalDeps = {
  store,
  fetch: request,
  provider: findProvider,
  key: async (id: string) => await secrets.get(keyOf(id)) ?? "",
  changed,
  lifecycle: localBackgroundLifecycle,
  retry: { enabled: true },
  agent: {
    workspace,
    mcpServers: () => mcpServers.get(),
    mcpSecret: async (id: string) => await secrets.get(mcpKeyOf(id)) ?? "",
    skills: () => skills.get(),
    globalInstructions: () => localGlobalInstructions.get(),
    defaultApprovalPolicy: () => defaultApprovalPolicy.get(),
    modelMeta: (provider, modelId) => modelsDev.lookup(modelId, provider),
    rootShell: () => (androidRootEnabled.get() && androidShell.supported ? androidShell : null),
    accessibility: () => (androidA11yEnabled.get() && androidAccessibility.supported ? androidAccessibility : null),
    deviceFiles: () => (deviceFilesEnabled.get() && nativeDeviceFiles.supported ? nativeDeviceFiles : null),
    deviceFilesStatus: () => deviceFilesStatus.get(),
    allowRunJs: Platform.OS !== "ios",
    onWorkspaceChanged: refreshWorkspaceFiles,
  },
};

export function setDefaultApprovalPolicy(policy: ApprovalPolicy): void {
  writeJson(APPROVAL_POLICY, policy);
  defaultApprovalPolicy.set(policy);
}

export function setLocalGlobalInstructions(text: string): void {
  const cleaned = text.trim();
  writeJson(LOCAL_GLOBAL_INSTRUCTIONS, cleaned);
  localGlobalInstructions.set(cleaned);
}

export function savePromptTemplate(input: { id?: string; title: string; shortcut?: string; body: string }): PromptTemplate {
  const title = input.title.trim();
  const body = input.body;
  const shortcut = normalizePromptShortcut(input.shortcut ?? "", title);
  const existing = input.id ? promptTemplates.get().find((p) => p.id === input.id) : undefined;
  const record: PromptTemplate = {
    id: existing?.id ?? input.id ?? newId(),
    title: title || `/${shortcut}`,
    shortcut,
    body,
    updatedAt: Date.now(),
  };
  const next = existing
    ? promptTemplates.get().map((p) => (p.id === record.id ? record : p))
    : [record, ...promptTemplates.get()];
  writeJson(PROMPT_TEMPLATES, next);
  promptTemplates.set(next);
  return record;
}

export function removePromptTemplate(id: string): void {
  const next = promptTemplates.get().filter((p) => p.id !== id);
  writeJson(PROMPT_TEMPLATES, next);
  promptTemplates.set(next);
}

/** Restore any deleted built-in starter prompt templates without overwriting user templates. */
export function restoreStarterPromptTemplates(): number {
  const current = promptTemplates.get();
  const existingIds = new Set(current.map((p) => p.id));
  const missing = STARTER_PROMPT_TEMPLATES.filter((p) => !existingIds.has(p.id));
  if (!missing.length) return 0;
  const next = [...current, ...missing];
  writeJson(PROMPT_TEMPLATES, next);
  promptTemplates.set(next);
  return missing.length;
}

export async function saveProvider(provider: Provider, key: string | null): Promise<void> {
  if (key !== null) await secrets.set(keyOf(provider.id), key);
  const known = findProvider(provider.id);
  const next = known ? providers.get().map((entry) => (entry.id === provider.id ? provider : entry)) : [...providers.get(), provider];
  writeJson(PROVIDERS, next);
  providers.set(next);
}

export async function removeProvider(id: string): Promise<void> {
  const next = providers.get().filter((provider) => provider.id !== id);
  writeJson(PROVIDERS, next);
  providers.set(next);
  await secrets.remove(keyOf(id));
}

/** Models a service offers. Without a new `key` the stored one is used. */
export async function fetchModels(service: Pick<Provider, "id" | "protocol" | "baseUrl">, key: string | null): Promise<string[]> {
  return listModels(request, service, key ?? await deps.key(service.id));
}

// ── Workspace Files ──────────────────────────────────────────────────────────

export function saveWorkspaceFile(rawPath: string, content: string): WorkspaceFile | null {
  const clean = normalizeWorkspacePath(rawPath);
  if (!clean) return null;
  const saved = workspace.write(clean, content);
  refreshWorkspaceFiles();
  return saved;
}

export function deleteWorkspaceFile(path: string): boolean {
  const removed = workspace.remove(path);
  refreshWorkspaceFiles();
  return removed;
}

// ── Storage Maintenance & Export ─────────────────────────────────────────────

export function localStorageStats(): StorageStats {
  return store.stats!();
}

export function localUsageHistory(days = 7) {
  return store.usageHistory?.(days) ?? [];
}

export function pruneLocalToolResults(maxChars = 600): number {
  const count = store.pruneToolResults!(maxChars);
  // Reload open conversations so pruned tool payloads stay in sync.
  open.clear();
  changed();
  return count;
}

export function clearLocalWorkspace(): number {
  const count = store.clearWorkspace!();
  refreshWorkspaceFiles();
  return count;
}

export function clearOfflineRemoteCache(): number {
  return store.clearRemoteCache!();
}

export function exportLocalChatMarkdown(chatId: string): string | null {
  const chat = store.chat(chatId);
  if (!chat) return null;
  return exportChatMarkdown(chat, store.messages(chatId));
}

export function exportLocalChatJson(chatId: string): string | null {
  const chat = store.chat(chatId);
  if (!chat) return null;
  return exportChatJson(chat, store.messages(chatId));
}

export function exportAllLocalBackup(): string {
  return exportAllBackupJson(store, workspace.list());
}

export function inspectLocalBackup(raw: string): { backup: ParsedBackup; preview: BackupImportPreview } | { error: "invalid_json" | "unsupported_format" } {
  const parsed = parseBackupJson(raw);
  if ("error" in parsed) return parsed;
  return { backup: parsed, preview: previewBackupImport(store, parsed) };
}

export function importLocalBackup(backup: ParsedBackup): BackupImportResult {
  const result = applyBackupImport(store, workspace, backup);
  refreshWorkspaceFiles();
  changed();
  return result;
}

// ── MCP Servers ──────────────────────────────────────────────────────────────

export async function saveMcpServer(server: McpServerConfig, secret: string | null): Promise<void> {
  if (secret !== null) {
    if (secret.trim()) await secrets.set(mcpKeyOf(server.id), secret.trim());
    else await secrets.remove(mcpKeyOf(server.id));
  }
  const exists = mcpServers.get().some((entry) => entry.id === server.id);
  const next = exists
    ? mcpServers.get().map((entry) => (entry.id === server.id ? server : entry))
    : [...mcpServers.get(), server];
  writeJson(MCP_SERVERS, next);
  mcpServers.set(next);
}

export async function removeMcpServer(id: string): Promise<void> {
  const next = mcpServers.get().filter((entry) => entry.id !== id);
  writeJson(MCP_SERVERS, next);
  mcpServers.set(next);
  await secrets.remove(mcpKeyOf(id));
}

export function toggleMcpServer(id: string, enabled: boolean): void {
  const next = mcpServers.get().map((entry) => (entry.id === id ? { ...entry, enabled } : entry));
  writeJson(MCP_SERVERS, next);
  mcpServers.set(next);
}

export async function testMcpServer(
  server: Pick<McpServerConfig, "id" | "url" | "transport" | "headerName">,
  secret: string | null,
): Promise<McpToolInfo[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const token = secret !== null ? secret : (await secrets.get(mcpKeyOf(server.id)) ?? "");
    return await discoverMcpTools(request, server, token, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// ── Skills (SKILL.md) ────────────────────────────────────────────────────────

export function saveSkill(input: { id?: string; raw: string; sourceUrl?: string; enabled?: boolean }): SkillRecord {
  const existing = input.id ? skills.get().find((s) => s.id === input.id) : undefined;
  const parsed = parseSkillMarkdown(input.raw, existing?.name || "untitled-skill");
  const record: SkillRecord = {
    id: existing?.id ?? input.id ?? newId(),
    name: parsed.name,
    description: parsed.description,
    content: parsed.content,
    raw: parsed.raw,
    ...(input.sourceUrl ?? existing?.sourceUrl ? { sourceUrl: input.sourceUrl ?? existing?.sourceUrl } : {}),
    enabled: input.enabled ?? existing?.enabled ?? true,
    updatedAt: Date.now(),
  };
  const next = existing
    ? skills.get().map((entry) => (entry.id === record.id ? record : entry))
    : [record, ...skills.get()];
  writeJson(SKILLS, next);
  skills.set(next);
  return record;
}

export function removeSkill(id: string): void {
  const next = skills.get().filter((entry) => entry.id !== id);
  writeJson(SKILLS, next);
  skills.set(next);
}

export function toggleSkill(id: string, enabled: boolean): void {
  const next = skills.get().map((entry) => (entry.id === id ? { ...entry, enabled } : entry));
  writeJson(SKILLS, next);
  skills.set(next);
}

export async function importSkillUrl(url: string): Promise<{ name: string; description: string; content: string; raw: string; url: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetchSkillFromUrl(request, url, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// ── Phone Conversations ──────────────────────────────────────────────────────

const offered = ({ providerId, modelId }: ModelRef) => findProvider(providerId)?.models.includes(modelId) ?? false;

/** The model a new conversation starts with: the last one used, if it is still offered. */
export function defaultModel(): ModelRef | null {
  const last = readJson<ModelRef | null>(LAST_MODEL, null);
  if (last && offered(last)) return last;
  const first = providers.get().find(({ models }) => models.length);
  return first ? { providerId: first.id, modelId: first.models[0]! } : null;
}
export const rememberModel = (model: ModelRef): void => writeJson(LAST_MODEL, model);

export function openChat(id: string): LocalConversation | null {
  const known = open.get(id);
  if (known) return known;
  const chat = store.chat(id);
  if (!chat) return null;
  const conversation = new LocalConversation(chat, deps);
  open.set(id, conversation);
  return conversation;
}

export function startChat(model: ModelRef, text: string): string {
  const chat: Chat = { id: newId(), title: "", model, updatedAt: Date.now() };
  store.save(chat);
  rememberModel(model);
  void openChat(chat.id)!.send(text);
  return chat.id;
}

export function renameChat(id: string, title: string): void {
  openChat(id)?.rename(title);
}

export function pinChat(id: string, pinned: boolean): void {
  openChat(id)?.pin(pinned);
}

export function archiveChat(id: string, archived: boolean): void {
  const known = open.get(id);
  if (known) {
    known.archive(archived);
  } else {
    store.archive?.(id, archived);
    changed();
  }
}

export function forkChat(id: string, options?: { title?: string; throughMessageId?: string }): string | null {
  const targetId = newId();
  const forked = store.fork?.(id, targetId, options?.title, options?.throughMessageId);
  if (!forked) return null;
  changed();
  return forked.id;
}

export function removeChat(id: string): void {
  open.get(id)?.dispose();
  open.delete(id);
  store.remove(id);
  changed();
}

/** Search local phone chats by title and message body, returning a snippet for body matches. */
export function searchLocalChats(query: string): Array<{ chat: Chat & { busy: boolean; waiting: boolean }; snippet?: string }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const list = chats.get();
  const bodyHits = new Map((store.searchMessages?.(query) ?? []).map(({ chatId, snippet }) => [chatId, snippet]));
  const matched: Array<{ chat: Chat & { busy: boolean; waiting: boolean }; snippet?: string }> = [];
  for (const chat of list) {
    const snippet = bodyHits.get(chat.id);
    if (chat.title.toLowerCase().includes(needle) || snippet !== undefined) {
      matched.push(snippet !== undefined ? { chat, snippet } : { chat });
    }
  }
  return matched;
}

/** Every model this phone can call, enriched with models.dev limits for the picker. */
export const phoneModels = (
  list: readonly Provider[],
): Array<ModelRef & { label: string; providerLabel: string; contextWindow?: number; maxOutputTokens?: number }> =>
  list.flatMap((provider) =>
    provider.models.map((modelId) => {
      const meta = modelsDev.lookup(modelId, provider);
      return {
        providerId: provider.id,
        modelId,
        label: modelId,
        providerLabel: provider.name,
        ...(meta.source !== "default" ? { contextWindow: meta.contextWindow, maxOutputTokens: meta.maxOutputTokens } : {}),
      };
    }),
  );
