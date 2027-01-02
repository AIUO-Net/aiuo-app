/** Pure helpers for custom machine/place ordering and horizontal scope navigation. */

export function sortByOrder<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  if (!order.length || items.length <= 1) return [...items];
  const rank = new Map<string, number>();
  for (let i = 0; i < order.length; i++) {
    const id = order[i]!;
    if (!rank.has(id)) rank.set(id, i);
  }
  const indexed = items.map((item, index) => ({ item, index, pos: rank.get(item.id) }));
  indexed.sort((a, b) => {
    if (a.pos !== undefined && b.pos !== undefined) return a.pos - b.pos;
    if (a.pos !== undefined) return -1;
    if (b.pos !== undefined) return 1;
    return a.index - b.index;
  });
  return indexed.map(({ item }) => item);
}

/** Compare adjacent landing positions, not chip centers: chip widths can differ. */
export function dragTarget(slots: readonly { x: number; width: number }[], from: number, previous: number, dx: number): number {
  "worklet";
  const self = slots[from]!;
  let last = slots[0]!.x - self.x;
  for (let i = 1; i < slots.length; i++) {
    const slot = slots[i]!;
    const next = slot.x - self.x + (i > from ? slot.width - self.width : 0);
    // Keep a small dead band around each midpoint to avoid repeated haptics.
    if (dx < (last + next) / 2 + (previous < i ? 4 : -4)) return i - 1;
    last = next;
  }
  return slots.length - 1;
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/** Step forward (`1`, swipe left) or backward (`-1`, swipe right) across `[null, ...placeIds]`. */
export function stepScope(scopes: readonly (string | null)[], current: string | null, delta: -1 | 1): string | null | undefined {
  if (scopes.length <= 1) return undefined;
  const index = scopes.indexOf(current);
  const base = index >= 0 ? index : 0;
  const target = base + delta;
  if (target < 0 || target >= scopes.length) return undefined;
  return scopes[target];
}
