import { describe, expect, it } from "vitest";

import { pushCommandHistory, stepCommandHistory } from "@/lib/terminal-history";

describe("terminal command history", () => {
  it("deduplicates consecutive commands and ignores blanks", () => {
    let h: string[] = [];
    h = pushCommandHistory(h, "  ");
    h = pushCommandHistory(h, "git status");
    h = pushCommandHistory(h, "git status");
    h = pushCommandHistory(h, "pnpm test");
    expect(h).toEqual(["git status", "pnpm test"]);
  });

  it("steps backward and forward through submitted commands cleanly", () => {
    const h = ["ls -la", "git status", "pnpm test"];
    const s1 = stepCommandHistory(h, -1, "prev");
    expect(s1).toEqual({ cursor: 2, value: "pnpm test" });
    const s2 = stepCommandHistory(h, s1.cursor, "prev");
    expect(s2).toEqual({ cursor: 1, value: "git status" });
    const s3 = stepCommandHistory(h, s2.cursor, "next");
    expect(s3).toEqual({ cursor: 2, value: "pnpm test" });
    const s4 = stepCommandHistory(h, s3.cursor, "next");
    expect(s4).toEqual({ cursor: -1, value: "" });
  });
});
