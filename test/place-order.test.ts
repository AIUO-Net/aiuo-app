import { describe, expect, it } from "vitest";

import { dragTarget, moveItem, sortByOrder, stepScope } from "@/lib/place-order";

it("crosses unequal slots both ways without jitter near a midpoint", () => {
  const slots = [{ x: 10, width: 40 }, { x: 58, width: 160 }, { x: 226, width: 40 }];
  expect(dragTarget(slots, 1, 1, 25)).toBe(1);
  expect(dragTarget(slots, 1, 1, 29)).toBe(2);
  expect(dragTarget(slots, 1, 2, 22)).toBe(2);
  expect(dragTarget(slots, 1, 2, 19)).toBe(1);
  expect(dragTarget(slots, 1, 2, -30)).toBe(0);
  expect(dragTarget(slots, 0, 0, 216)).toBe(2);
  expect(dragTarget(slots, 2, 2, -216)).toBe(0);
});

describe("place ordering & scope switching", () => {
  const items = [
    { id: "mac", name: "Mac" },
    { id: "win", name: "Win" },
    { id: "phone", name: "Phone" },
  ];

  it("keeps natural order when no custom order is saved", () => {
    expect(sortByOrder(items, []).map((i) => i.id)).toEqual(["mac", "win", "phone"]);
  });

  it("applies saved order, appends newly added places, and ignores removed ids", () => {
    const sorted = sortByOrder(items, ["phone", "removed-pc", "mac", "phone"]);
    expect(sorted.map((i) => i.id)).toEqual(["phone", "mac", "win"]);
  });

  it("moves items forward and backward cleanly without mutating the source array", () => {
    const ids = ["phone", "mac", "win"];
    expect(moveItem(ids, 0, 2)).toEqual(["mac", "win", "phone"]);
    expect(moveItem(ids, 2, 0)).toEqual(["win", "phone", "mac"]);
    expect(moveItem(ids, 1, 1)).toEqual(["phone", "mac", "win"]);
    expect(moveItem(ids, -1, 1)).toEqual(["phone", "mac", "win"]);
    expect(ids).toEqual(["phone", "mac", "win"]);
  });

  it("steps scopes along AIUO -> places with swipe left (+1) and swipe right (-1) and stops at bounds", () => {
    const scopes: Array<string | null> = [null, "phone", "mac", "win"];
    expect(stepScope(scopes, null, -1)).toBeUndefined();
    expect(stepScope(scopes, null, 1)).toBe("phone");
    expect(stepScope(scopes, "phone", 1)).toBe("mac");
    expect(stepScope(scopes, "mac", 1)).toBe("win");
    expect(stepScope(scopes, "win", 1)).toBeUndefined();
    expect(stepScope(scopes, "win", -1)).toBe("mac");
    expect(stepScope(scopes, "phone", -1)).toBeNull();
    expect(stepScope([null], null, 1)).toBeUndefined();
  });
});
