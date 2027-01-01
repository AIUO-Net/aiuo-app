import { describe, expect, it } from "vitest";

import { raceEndpoints } from "@/machines/endpoint-race";
import { WS_CONNECT_TIMEOUT_MS, WSS_CONNECT_TIMEOUT_MS, defaultConnectTimeoutMs } from "@/machines/noise-transport";
import { mergeEndpoints, prioritizeEndpoint, readEndpoint, removeEndpoint, showEndpoint } from "@/machines/pairing";
import { RacpError } from "@/racp";

describe("public and LAN endpoint normalization", () => {
  it("defaults bare public domains to wss:// while keeping LAN addresses on ws://", () => {
    expect(readEndpoint("pi.example.com")).toBe("wss://pi.example.com/v1/racp/ws");
    expect(readEndpoint("PI.Example.COM/")).toBe("wss://pi.example.com/v1/racp/ws");
    expect(readEndpoint("pi.example.com/v1/racp/ws")).toBe("wss://pi.example.com/v1/racp/ws");
    expect(readEndpoint("pi.example.com:443")).toBe("wss://pi.example.com:443/v1/racp/ws");
    expect(readEndpoint("pi。example。com")).toBe("wss://pi.example.com/v1/racp/ws");
    expect(readEndpoint("https://pi.example.com:8443")).toBe("wss://pi.example.com:8443/v1/racp/ws");

    expect(readEndpoint("192.168.1.5:37180")).toBe("ws://192.168.1.5:37180/v1/racp/ws");
    expect(readEndpoint("192.168.1.5")).toBe("ws://192.168.1.5/v1/racp/ws");
    expect(readEndpoint("localhost:37180")).toBe("ws://localhost:37180/v1/racp/ws");
    expect(readEndpoint("localhost")).toBe("ws://localhost/v1/racp/ws");
    expect(readEndpoint("macbook.local")).toBe("ws://macbook.local/v1/racp/ws");
    expect(readEndpoint("macbook.local:37180")).toBe("ws://macbook.local:37180/v1/racp/ws");
    expect(readEndpoint("[::1]:37180")).toBe("ws://[::1]:37180/v1/racp/ws");
    expect(readEndpoint("http://pi.example.com")).toBe("ws://pi.example.com/v1/racp/ws");
    expect(readEndpoint("pi.example.com:37180")).toBe("ws://pi.example.com:37180/v1/racp/ws");
    expect(showEndpoint("wss://pi.example.com/v1/racp/ws")).toBe("wss://pi.example.com");
  });

  it("prunes superseded ws/wss twins and old ephemeral trycloudflare quick tunnels while keeping LAN endpoints", () => {
    const existing = [
      "ws://192.168.5.37:37180/v1/racp/ws",
      "ws://old-one.trycloudflare.com/v1/racp/ws",
      "wss://old-one.trycloudflare.com/v1/racp/ws",
    ];
    expect(mergeEndpoints(existing, "wss://new-two.trycloudflare.com/v1/racp/ws")).toEqual([
      "wss://new-two.trycloudflare.com/v1/racp/ws",
      "ws://192.168.5.37:37180/v1/racp/ws",
    ]);

    expect(
      mergeEndpoints(["ws://pi.example.com/v1/racp/ws", "ws://192.168.5.37:37180/v1/racp/ws"], "wss://pi.example.com/v1/racp/ws"),
    ).toEqual([
      "wss://pi.example.com/v1/racp/ws",
      "ws://192.168.5.37:37180/v1/racp/ws",
    ]);
  });

  it("prioritizes an existing endpoint and refuses to remove the last remaining endpoint", () => {
    const endpoints = [
      "ws://192.168.5.37:37180/v1/racp/ws",
      "wss://tunnel.trycloudflare.com/v1/racp/ws",
      "wss://pi.example.com/v1/racp/ws",
    ];
    expect(prioritizeEndpoint(endpoints, "wss://pi.example.com/v1/racp/ws")).toEqual([
      "wss://pi.example.com/v1/racp/ws",
      "ws://192.168.5.37:37180/v1/racp/ws",
      "wss://tunnel.trycloudflare.com/v1/racp/ws",
    ]);
    expect(removeEndpoint(endpoints, "wss://tunnel.trycloudflare.com/v1/racp/ws")).toEqual([
      "ws://192.168.5.37:37180/v1/racp/ws",
      "wss://pi.example.com/v1/racp/ws",
    ]);
    expect(removeEndpoint(["ws://192.168.5.37:37180/v1/racp/ws"], "ws://192.168.5.37:37180/v1/racp/ws")).toEqual([
      "ws://192.168.5.37:37180/v1/racp/ws",
    ]);
  });

  it("gives wss:// tunnels a longer connect timeout than ws:// LAN addresses", () => {
    expect(defaultConnectTimeoutMs("wss://demo.trycloudflare.com/v1/racp/ws")).toBe(WSS_CONNECT_TIMEOUT_MS);
    expect(defaultConnectTimeoutMs("ws://192.168.5.37:37180/v1/racp/ws")).toBe(WS_CONNECT_TIMEOUT_MS);
    expect(WSS_CONNECT_TIMEOUT_MS).toBeGreaterThan(WS_CONNECT_TIMEOUT_MS);
  });
});

describe("staggered endpoint racing", () => {
  it("does not open backup endpoints when the primary connects within the stagger window", async () => {
    const tried: string[] = [];
    const result = await raceEndpoints(
      ["ws://192.168.5.37:37180/v1/racp/ws", "wss://tunnel.trycloudflare.com/v1/racp/ws"],
      async (url) => {
        tried.push(url);
        return { id: url, close() {} };
      },
      { staggerMs: 50 },
    );
    expect(result.url).toBe("ws://192.168.5.37:37180/v1/racp/ws");
    expect(tried).toEqual(["ws://192.168.5.37:37180/v1/racp/ws"]);
  });

  it("races remaining endpoints after stagger delay and aborts slower losers", async () => {
    const aborted: string[] = [];
    const result = await raceEndpoints(
      ["ws://192.168.5.37:37180/v1/racp/ws", "wss://tunnel.trycloudflare.com/v1/racp/ws"],
      (url, signal) => new Promise<{ id: string; close(): void }>((resolve, reject) => {
        signal.addEventListener("abort", () => {
          aborted.push(url);
          reject(new RacpError("REMOTE_CONNECTION_FAILED", "aborted", { retriable: true }));
        });
        if (url.startsWith("wss://")) {
          setTimeout(() => resolve({ id: url, close() {} }), 5);
        }
      }),
      { staggerMs: 15 },
    );
    expect(result.url).toBe("wss://tunnel.trycloudflare.com/v1/racp/ws");
    expect(aborted).toEqual(["ws://192.168.5.37:37180/v1/racp/ws"]);
  });

  it("starts fallback endpoints immediately when the primary fails early, and prefers non-retriable refusals if all fail", async () => {
    const authErr = new RacpError("REMOTE_AUTH_FAILED", "revoked", { retriable: false });
    await expect(
      raceEndpoints(
        ["ws://192.168.5.37:37180/v1/racp/ws", "wss://tunnel.trycloudflare.com/v1/racp/ws"],
        async (url) => {
          if (url.startsWith("ws://")) throw new RacpError("REMOTE_CONNECTION_FAILED", "unreachable", { retriable: true });
          throw authErr;
        },
        { staggerMs: 5_000 },
      ),
    ).rejects.toBe(authErr);
  });
});
