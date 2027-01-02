import { describe, expect, it } from "vitest";

import {
  OUTSIDE_TAP_MAX_MS,
  OUTSIDE_TAP_SLOP,
  createOutsideTapTracker,
  nextActiveActionId,
} from "@/ui/transcript-interactions";

describe("transcript user-message action menu interactions", () => {
  it("dismisses when tapping blank space outside the active bubble and action pill", () => {
    let clock = 1_000;
    const tracker = createOutsideTapTracker(() => clock);

    tracker.start({ identifier: 1, pageX: 40, pageY: 220, touchesCount: 1 }, true);
    clock += 80;
    expect(tracker.end({ identifier: 1, pageX: 44, pageY: 222 }, true)).toBe(true);
  });

  it("does not dismiss when tapping inside a user bubble or its action pill", () => {
    let clock = 1_000;
    const tracker = createOutsideTapTracker(() => clock);

    tracker.markInside(1);
    tracker.start({ identifier: 1, pageX: 280, pageY: 220, touchesCount: 1 }, true);
    clock += 60;
    expect(tracker.end({ identifier: 1, pageX: 280, pageY: 220 }, true)).toBe(false);
  });

  it("does not dismiss when no menu is open on touch start", () => {
    let clock = 1_000;
    const tracker = createOutsideTapTracker(() => clock);

    tracker.start({ identifier: 1, pageX: 40, pageY: 220, touchesCount: 1 }, false);
    clock += 60;
    expect(tracker.end({ identifier: 1, pageX: 40, pageY: 220 }, true)).toBe(false);
  });

  it("ignores drags, cancelled touches, multi-touch, and long presses", () => {
    let clock = 1_000;
    const tracker = createOutsideTapTracker(() => clock);

    // Drag beyond tap slop
    tracker.start({ identifier: 1, pageX: 40, pageY: 220, touchesCount: 1 }, true);
    tracker.move({ identifier: 1, pageX: 40, pageY: 220 + OUTSIDE_TAP_SLOP + 4 });
    clock += 90;
    expect(tracker.end({ identifier: 1, pageX: 40, pageY: 220 }, true)).toBe(false);

    // Cancelled touch (e.g. scroll or native text selection takeover)
    tracker.start({ identifier: 2, pageX: 40, pageY: 220, touchesCount: 1 }, true);
    tracker.cancel();
    clock += 40;
    expect(tracker.end({ identifier: 2, pageX: 40, pageY: 220 }, true)).toBe(false);

    // Multi-touch
    tracker.start({ identifier: 3, pageX: 40, pageY: 220, touchesCount: 2 }, true);
    clock += 40;
    expect(tracker.end({ identifier: 3, pageX: 40, pageY: 220 }, true)).toBe(false);

    // Long press beyond max tap duration
    tracker.start({ identifier: 4, pageX: 40, pageY: 220, touchesCount: 1 }, true);
    clock += OUTSIDE_TAP_MAX_MS + 1;
    expect(tracker.end({ identifier: 4, pageX: 40, pageY: 220 }, true)).toBe(false);
  });

  it("keeps single-active menu semantics without letting a closing bubble clobber a newly opened one", () => {
    expect(nextActiveActionId(null, "u1", true)).toBe("u1");
    expect(nextActiveActionId("u1", "u2", true)).toBe("u2");
    expect(nextActiveActionId("u2", "u1", false)).toBe("u2");
    expect(nextActiveActionId("u2", "u2", false)).toBeNull();
  });
});
