/** How a service is spoken to. Most vendors offer the OpenAI form. */
export type Protocol = "openai" | "anthropic";

/** A model service this phone calls itself. Its key lives in the secure store, never here. */
export type Provider = {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  /** Models offered in the pickers, in the order they were chosen. */
  models: string[];
};

export type ModelRef = { providerId: string; modelId: string };

export type ChatRole = "user" | "assistant";
export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  /** `stopped` by the user, or cut off by the model's `length` limit. */
  end?: "stopped" | "length";
  createdAt: number;
};
export type Chat = { id: string; title: string; model: ModelRef; updatedAt: number };

/** Where conversations of this phone are kept. */
export interface ChatStore {
  chats(): Chat[];
  chat(id: string): Chat | null;
  save(chat: Chat): void;
  remove(id: string): void;
  messages(chatId: string): ChatMessage[];
  append(chatId: string, message: ChatMessage): void;
}
