/** The part of an assistant `message_update` event this app reads. */
export type TextUpdate = {
  stream?: "delta";
  deltaText?: string;
  deltaThinking?: string;
  resetText?: boolean;
  resetThinking?: boolean;
  message?: { content?: unknown; thinking?: unknown };
};

/**
 * The answer or reasoning being written. Updates arrive as events while full views are read
 * now and then; a view may be older than the text already on screen, and must
 * not take words back.
 */
export class LiveText {
  private value: string | null = null;
  private ended = false;
  /** Counts messages, so a view asked for before one began cannot erase it. */
  private round = 0;

  constructor(private readonly channel: "text" | "thinking" = "text") {}

  get text(): string | null {
    return this.value;
  }

  begin(): void {
    this.value = "";
    this.ended = false;
    this.round += 1;
  }

  update(event: TextUpdate): void {
    const delta = this.channel === "thinking" ? event.deltaThinking : event.deltaText;
    const reset = this.channel === "thinking" ? event.resetThinking : event.resetText;
    const full = this.channel === "thinking" ? event.message?.thinking : event.message?.content;
    if (event.stream === "delta") {
      if (delta === undefined && !reset) return;
      // Joined in the middle: wait for the next view, which has the beginning.
      if (this.value === null && !reset) return;
      this.value = (reset ? "" : this.value ?? "") + (delta ?? "");
    } else if (typeof full === "string") {
      this.value = full;
    }
  }

  /** The message is complete; its text stays until a view brings the record. */
  end(): void {
    this.ended = true;
  }

  /** Call when asking for a view; pass the result to `settle` with its answer. */
  mark(): number {
    return this.round;
  }

  settle(mark: number, seen: string | null): void {
    if (seen === null) {
      if (this.ended || mark === this.round) this.value = null;
      return;
    }
    if (this.value === null || mark !== this.round || !this.value.startsWith(seen)) this.value = seen;
  }
}
