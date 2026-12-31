import { newId } from "@/lib/id";
import { createStore } from "@/lib/store";

import { ServiceError, type ServiceErrorCode } from "./protocol";
import { streamAnswer, type StreamFetch } from "./service";
import type { Chat, ChatMessage, ChatStore, ModelRef, Provider } from "./types";

export type LocalError = { code: ServiceErrorCode | "NO_MODEL"; message: string };
export type LocalState = { chat: Chat; messages: readonly ChatMessage[]; live: string | null; error: LocalError | null };

export type LocalDeps = {
  store: ChatStore;
  fetch: StreamFetch;
  provider(id: string): Provider | null;
  key(providerId: string): Promise<string>;
  changed(): void;
};

const TITLE_LENGTH = 40;
export const titleOf = (text: string): string => {
  const line = text.trim().split("\n", 1)[0]!.trim();
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH)}…` : line;
};

/** A conversation this phone holds with a model itself. It goes on while another screen is open. */
export class LocalConversation {
  readonly state;
  private running: AbortController | null = null;
  private removed = false;

  constructor(chat: Chat, private readonly deps: LocalDeps) {
    this.state = createStore<LocalState>({ chat, messages: deps.store.messages(chat.id), live: null, error: null });
  }

  get busy(): boolean {
    return this.running !== null;
  }

  async send(text: string): Promise<void> {
    if (this.running) return;
    const message: ChatMessage = { id: newId(), role: "user", text, createdAt: Date.now() };
    this.deps.store.append(this.state.get().chat.id, message);
    this.state.set((state) => ({ ...state, messages: [...state.messages, message] }));
    this.touch(this.state.get().messages.length === 1 ? { title: titleOf(text) } : {});
    await this.answer();
  }

  /** Ask again for the answer that failed. */
  async retry(): Promise<void> {
    if (!this.running && this.state.get().messages.at(-1)?.role === "user") await this.answer();
  }

  stop(): void {
    this.running?.abort();
  }

  /** The conversation was deleted; an answer still on its way must not bring it back. */
  dispose(): void {
    this.removed = true;
    this.stop();
  }

  choose(model: ModelRef): void {
    this.touch({ model, updatedAt: this.state.get().chat.updatedAt });
  }

  rename(title: string): void {
    this.touch({ title, updatedAt: this.state.get().chat.updatedAt });
  }

  private touch(change: Partial<Chat>): void {
    const chat = { ...this.state.get().chat, updatedAt: Date.now(), ...change };
    this.deps.store.save(chat);
    this.state.set((state) => ({ ...state, chat }));
    this.deps.changed();
  }

  private async answer(): Promise<void> {
    const { chat, messages } = this.state.get();
    const provider = this.deps.provider(chat.model.providerId);
    if (!provider) return this.state.set((state) => ({ ...state, error: { code: "NO_MODEL", message: "" } }));
    const controller = new AbortController();
    this.running = controller;
    this.state.set((state) => ({ ...state, live: "", error: null }));
    this.deps.changed();
    let text = "";
    let end: ChatMessage["end"];
    let error: LocalError | null = null;
    try {
      const key = await this.deps.key(provider.id);
      const how = await streamAnswer(this.deps.fetch, provider, key, chat.model.modelId, messages, {
        signal: controller.signal,
        onText: (piece) => {
          text += piece;
          if (!controller.signal.aborted) this.state.set((state) => ({ ...state, live: text }));
        },
      });
      if (how === "length") end = "length";
    } catch (failure) {
      if (controller.signal.aborted) end = "stopped";
      else error = failure instanceof ServiceError ? { code: failure.code, message: failure.message } : { code: "NETWORK", message: "" };
    }
    this.running = null;
    if (this.removed) return;
    // A cut-off answer is kept only when the reader ended it; a failed one is asked for again.
    const answer: ChatMessage | null = text && !error ? { id: newId(), role: "assistant", text, createdAt: Date.now(), ...(end ? { end } : {}) } : null;
    if (answer) this.deps.store.append(chat.id, answer);
    this.state.set((state) => ({ ...state, live: null, error, messages: answer ? [...state.messages, answer] : state.messages }));
    this.touch({});
  }
}
