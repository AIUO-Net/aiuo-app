import { describe, expect, it } from "vitest";

import { moveItem, sortByOrder, stepScope } from "@/lib/place-order";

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
