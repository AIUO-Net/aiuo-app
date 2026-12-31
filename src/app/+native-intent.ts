import { handPairing } from "@/lib/handoff";

/** `aiuo://pair#…` opens the pairing screen; the code itself is passed beside the route. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (!/^aiuo:\/\/pair#/.test(path)) return path.startsWith("aiuo://") ? "/" : path;
  return `/pair?link=${handPairing(path)}`;
}
