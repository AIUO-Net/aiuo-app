/** The part of an assistant `message_update` event this app reads. */
export type TextUpdate = { stream?: "delta"; deltaText?: string; resetText?: boolean; message?: { content?: unknown } };

/**
 * The answer being written. Updates arrive as events while full views are read
 * now and then; a view may be older than the text already on screen, and must
 * not take words back.
 */
export class LiveText {
  private value: string | null = null;
  private ended = false;
  /** Counts messages, so a view asked for before one began cannot erase it. */
  private round = 0;

  get text(): string | null {
    return this.value;
  }

  begin(): void {
    this.value = "";
    this.ended = false;
    this.round += 1;
  }

  update(event: TextUpdate): void {
    if (event.stream === "delta") {
      // Joined in the middle: wait for the next view, which has the beginning.
      if (this.value === null && !event.resetText) return;
      this.value = (event.resetText ? "" : this.value ?? "") + (event.deltaText ?? "");
    } else if (typeof event.message?.content === "string") {
      this.value = event.message.content;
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
