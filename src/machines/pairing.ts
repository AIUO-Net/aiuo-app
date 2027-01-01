import { typedAddress } from "@/lib/address";
import { RacpError, pairNativeDevice, parsePairingUri, type NativePairing } from "@/racp";

import type { Machine } from "./types";

/** Read a scanned or pasted code; anything around it is ignored. */
export function readPairing(text: string): NativePairing | null {
  const uri = /aiuo:\/\/pair#[A-Za-z0-9_-]+/.exec(text)?.[0];
  return uri ? parsePairingUri(uri) : null;
}

export const isExpired = (pairing: NativePairing, now = Date.now()): boolean => Date.parse(pairing.expiresAt) <= now;

/** Why pairing failed, in terms the user can act on. */
export type PairFailure = "expired" | "refused" | "unreachable" | "failed";
export function pairFailure(error: unknown): PairFailure {
  if (!(error instanceof RacpError)) return "failed";
  if (error.code === "PAIRING_TOKEN_EXPIRED") return "expired";
  if (error.code === "REMOTE_CONNECTION_FAILED" || error.code === "HOST_DISCONNECTED" || error.code === "TIMEOUT") return "unreachable";
  return ["REMOTE_AUTH_FAILED", "HOST_AUTH_FAILED", "PAIRING_FAILED"].includes(error.code) ? "refused" : "failed";
}

/** Spend a code. The caller stores the token before it shows the machine. */
export async function pairMachine(
  pairing: NativePairing,
  options: { label: string; client: { name: string; version: string }; WebSocket?: typeof WebSocket },
): Promise<{ machine: Omit<Machine, "name" | "kind">; token: string }> {
  const { url, hostId, hostPublicKey, deviceId, deviceToken } = await pairNativeDevice(pairing, options);
  return {
    token: deviceToken,
    machine: { id: hostId, hostPublicKey, deviceId, endpoints: [url, ...pairing.endpoints.filter((endpoint) => endpoint !== url)], pairedAt: Date.now() },
  };
}

/** Bare public domains (for example `pi.example.com`) default to `wss://`; LAN IPs, explicit ports, `localhost`, and `.local` default to `ws://`. */
function defaultScheme(authority: string): "ws" | "wss" {
  if (/:443$/.test(authority)) return "wss";
  if (authority.includes(":")) return "ws";
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(authority)) return "ws";
  const lower = authority.toLowerCase();
  if (lower === "localhost" || lower.endsWith(".local")) return "ws";
  return lower.includes(".") ? "wss" : "ws";
}

/** `192.168.1.5:3712`, `pi.example.com`, or a full URL, as the address of a paired computer. */
export function readEndpoint(text: string): string | null {
  const value = typedAddress(text);
  if (!value) return null;
  let withScheme: string;
  if (/^wss?:\/\//i.test(value)) withScheme = value;
  else if (/^https?:\/\//i.test(value)) withScheme = value.replace(/^http/i, "ws");
  else {
    const authority = value.split("/")[0] ?? "";
    withScheme = `${defaultScheme(authority)}://${value}`;
  }
  const match = /^(wss?):\/\/((?:\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::\d{1,5})?)(\/.*)?$/i.exec(withScheme);
  if (!match) return null;
  return `${match[1]!.toLowerCase()}://${match[2]!.toLowerCase()}${match[3] ?? "/v1/racp/ws"}`;
}

export const showEndpoint = (url: string): string => url.replace(/^ws:\/\//, "").replace(/\/v1\/racp\/ws$/, "");
