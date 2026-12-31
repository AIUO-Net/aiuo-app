import { getRandomValues } from "expo-crypto";

// Hermes has no Web Crypto. Pairing keys and ids need a secure source.
const crypto = (globalThis.crypto ?? {}) as { getRandomValues?: unknown };
if (typeof crypto.getRandomValues !== "function") {
  crypto.getRandomValues = getRandomValues;
  Object.defineProperty(globalThis, "crypto", { value: crypto, configurable: true, writable: true });
}
