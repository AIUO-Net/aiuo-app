import { describe, expect, it } from "vitest";

import { appendTerminalOutput, stripAnsi } from "@/lib/ansi";

describe("terminal ANSI sanitization", () => {
  it("strips CSI color codes, OSC window titles, and bell characters", () => {
    const raw = "\x1b]0;zsh — repo\x07\x1b[32mPASS\x1b[0m test/ansi.test.ts\r\n\x1b[1;34mDone\x1b[0m";
    expect(stripAnsi(raw)).toBe("PASS test/ansi.test.ts\nDone");
  });

  it("collapses bare carriage-return progress overwrites and backspaces", () => {
    expect(stripAnsi("10%\r50%\r100% done\nabc\bd")).toBe("100% done\nabd");
  });

  it("bounds accumulated terminal buffer size cleanly", () => {
    const res = appendTerminalOutput("hello ", "\x1b[31mworld!\x1b[0m", 8);
    expect(res).toBe("o world!");
  });
});
