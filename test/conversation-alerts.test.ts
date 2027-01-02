import { expect, it } from "vitest";
import { alertFor, alertPath } from "@/lib/conversation-alerts";

it("does not alert on initial sync, repeated updates, or resuming a task", () => {
  for (const phase of ["idle", "waiting", "running"] as const) {
    expect(alertFor(undefined, phase)).toBeNull();
    expect(alertFor(phase, phase)).toBeNull();
  }
  expect(alertFor("waiting", "running")).toBeNull();
  expect(alertFor("running", "waiting")).toBe("alertWaiting");
  expect(alertFor("running", "idle")).toBe("alertEnded");
});

it("routes only to local or paired conversation paths", () => {
  expect(alertPath({ machine: null, id: "a" })).toBe("/chat/a");
  expect(alertPath({ machine: "a b", id: "x/y" })).toBe("/s/a%20b/x%2Fy");
  expect(alertPath({ url: "https://example.com" })).toBeNull();
  expect(alertPath({ machine: "..", id: "a" })).toBeNull();
});
