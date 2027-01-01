import { describe, expect, it } from "vitest";

import { readEndpoint, showEndpoint } from "@/machines/pairing";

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
});
