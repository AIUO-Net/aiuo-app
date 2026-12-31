/** Text a new conversation sends as soon as its screen opens. It never enters a route. */
const first = new Map<string, string>();
export const handOver = (sessionId: string, text: string): void => void first.set(sessionId, text);
export function takeOver(sessionId: string): string | null {
  const text = first.get(sessionId) ?? null;
  first.delete(sessionId);
  return text;
}

/** A pairing link that opened the app. It holds a secret, so the route carries only its number. */
let pairing: { id: string; uri: string } | null = null;
let links = 0;
export function handPairing(uri: string): string {
  pairing = { id: String(++links), uri };
  return pairing.id;
}
export const pairingOf = (id: string): string | null => (pairing?.id === id ? pairing.uri : null);
export const forgetPairing = (): void => { pairing = null; };
