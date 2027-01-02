export type TouchPoint = {
  identifier?: string | number | null;
  pageX: number;
  pageY: number;
  touchesCount?: number;
};

/** Maximum finger travel (in logical px) that still counts as a tap instead of a drag. */
export const OUTSIDE_TAP_SLOP = 12;

/** Maximum press duration (in ms) that still counts as a tap instead of a long-press selection. */
export const OUTSIDE_TAP_MAX_MS = 600;

export type OutsideTapTracker = {
  /** Mark the current touch as originating inside a user bubble or its action pill. */
  markInside(identifier?: string | number | null): void;
  /** Record touch-start on the transcript container (runs after bubbling child `onTouchStart`). */
  start(point: TouchPoint, hasActiveMenu: boolean): void;
  /** Invalidate a pending outside tap once the finger moves beyond tap slop. */
  move(point: TouchPoint): void;
  /** Evaluate touch-end on the transcript container; returns true if the open menu should hide. */
  end(point: TouchPoint, hasActiveMenu: boolean): boolean;
  /** Clear any tracked touch (e.g. on `onTouchCancel` or `onScrollBeginDrag`). */
  cancel(): void;
};

/** Compute the next open user-message action menu id without letting stale bubbles clobber a newer open menu. */
export function nextActiveActionId(current: string | null, targetId: string, open: boolean): string | null {
  if (open) return targetId;
  return current === targetId ? null : current;
}

/**
 * Tracks whether a tap inside the transcript happened outside any user bubble or action pill.
 * Dismissing on touch-end (rather than touch-start) avoids shifting layout underneath the user's
 * finger when they tap another message or button in the conversation.
 */
export function createOutsideTapTracker(now: () => number = Date.now): OutsideTapTracker {
  let insidePending = false;
  let insideTouchId: string | number | null | undefined = undefined;
  let pending: { id: string | number | null; x: number; y: number; at: number } | null = null;

  return {
    markInside(identifier) {
      insidePending = true;
      insideTouchId = identifier ?? null;
    },
    start(point, hasActiveMenu) {
      const id = point.identifier ?? null;
      const touchedInside = insidePending && (insideTouchId === id || insideTouchId === null || id === null);
      insidePending = false;
      insideTouchId = undefined;

      if (!hasActiveMenu || touchedInside || (point.touchesCount ?? 1) > 1) {
        pending = null;
        return;
      }
      pending = { id, x: point.pageX, y: point.pageY, at: now() };
    },
    move(point) {
      if (!pending) return;
      const id = point.identifier ?? null;
      if (pending.id !== null && id !== null && pending.id !== id) return;
      const dx = point.pageX - pending.x;
      const dy = point.pageY - pending.y;
      if (dx * dx + dy * dy > OUTSIDE_TAP_SLOP * OUTSIDE_TAP_SLOP) {
        pending = null;
      }
    },
    end(point, hasActiveMenu) {
      const start = pending;
      pending = null;
      if (!start || !hasActiveMenu) return false;
      const id = point.identifier ?? null;
      if (start.id !== null && id !== null && start.id !== id) return false;
      const dx = point.pageX - start.x;
      const dy = point.pageY - start.y;
      const dt = now() - start.at;
      return dx * dx + dy * dy <= OUTSIDE_TAP_SLOP * OUTSIDE_TAP_SLOP && dt >= 0 && dt <= OUTSIDE_TAP_MAX_MS;
    },
    cancel() {
      insidePending = false;
      insideTouchId = undefined;
      pending = null;
    },
  };
}
