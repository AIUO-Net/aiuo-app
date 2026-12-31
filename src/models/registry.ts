import { fetch } from "expo/fetch";

import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";
import { readJson, secrets, writeJson } from "@/lib/storage";

import { openChatStore } from "./chat-db";
import { LocalConversation } from "./local-conversation";
import { listModels, type StreamFetch } from "./service";
import type { Chat, ModelRef, Provider } from "./types";

const PROVIDERS = "providers";
const LAST_MODEL = "last-model";
const keyOf = (id: string) => `provider.${id}`;
const request = fetch as unknown as StreamFetch;

export const providers = createStore<readonly Provider[]>(readJson<Provider[]>(PROVIDERS, []));
const store = openChatStore();
/** Conversations of this phone, newest first, with whether an answer is being written. */
export const chats = createStore<ReadonlyArray<Chat & { busy: boolean }>>([]);
const open = new Map<string, LocalConversation>();

function changed(): void {
  chats.set(store.chats().map((chat) => ({ ...chat, busy: open.get(chat.id)?.busy ?? false })));
}
changed();

const findProvider = (id: string) => providers.get().find((provider) => provider.id === id) ?? null;
const deps = { store, fetch: request, provider: findProvider, key: async (id: string) => await secrets.get(keyOf(id)) ?? "", changed };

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

export function removeChat(id: string): void {
  open.get(id)?.dispose();
  open.delete(id);
  store.remove(id);
  changed();
}

/** Every model this phone can call, for a picker. */
export const phoneModels = (list: readonly Provider[]): Array<ModelRef & { label: string; providerLabel: string }> =>
  list.flatMap(({ id, name, models }) => models.map((modelId) => ({ providerId: id, modelId, label: modelId, providerLabel: name })));
