import { sha256 } from "@noble/hashes/sha2.js";

import { RACP_CHUNK_BYTES } from "@/racp";

import type { MachineLink } from "./link";
import type { RichMessage } from "./messages";

export type DraftAttachment = {
  id: string;
  kind: "image" | "file";
  name: string;
  mimeType: string;
  size: number;
  /** Base64 bytes (without data: prefix) for images/binary files, or UTF-8 text for workspace/text files. */
  base64?: string;
  textContent?: string;
  /** Preview data URI for images or workspace path for file refs. */
  ref?: string;
};

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function base64ToBytes(raw: string): Uint8Array {
  const clean = raw.replace(/^data:[^;]+;base64,/i, "").replace(/[\r\n\s=]+/g, "");
  const outLen = Math.floor((clean.length * 3) / 4);
  const bytes = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_CHARS.indexOf(clean[i] ?? "");
    const c2 = B64_CHARS.indexOf(clean[i + 1] ?? "");
    const c3 = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]!) : 0;
    const c4 = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]!) : 0;
    if (c1 < 0 || c2 < 0) break;
    bytes[p++] = (c1 << 2) | (c2 >> 4);
    if (i + 2 < clean.length && p < outLen) bytes[p++] = ((c2 & 15) << 4) | (c3 >> 2);
    if (i + 3 < clean.length && p < outLen) bytes[p++] = ((c3 & 3) << 6) | c4;
  }
  return bytes.subarray(0, p);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += B64_CHARS[a >> 2];
    out += B64_CHARS[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64_CHARS[((b & 15) << 2) | (c >> 6)] : "=";
    out += i + 2 < bytes.length ? B64_CHARS[c & 63] : "=";
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

/** Upload a draft attachment to a RACP host via attachment/create -> append -> complete. */
export async function uploadRacpAttachment(
  link: Pick<MachineLink, "call" | "supports">,
  sessionId: string,
  attachment: DraftAttachment,
): Promise<string | null> {
  if (!link.supports("attachment/create") || !link.supports("attachment/append") || !link.supports("attachment/complete")) {
    return null;
  }
  let bytes: Uint8Array;
  if (attachment.base64) {
    bytes = base64ToBytes(attachment.base64);
  } else if (attachment.textContent !== undefined) {
    bytes = new TextEncoder().encode(attachment.textContent);
  } else {
    return null;
  }
  const digest = bytesToHex(sha256(bytes));
  const { attachment: created } = await link.call("attachment/create", {
    sessionId,
    name: attachment.name,
    mimeType: attachment.mimeType || (attachment.kind === "image" ? "image/png" : "application/octet-stream"),
    sizeBytes: bytes.length,
    sha256: digest,
  });
  const chunkSize = Math.max(4096, RACP_CHUNK_BYTES || 48 * 1024);
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
    await link.call("attachment/append", {
      attachmentId: created.id,
      offset,
      data: bytesToBase64(chunk),
    });
  }
  const { attachment: done } = await link.call("attachment/complete", { attachmentId: created.id });
  return done.id;
}

/** Format an entire conversation transcript for Copy Conversation (1:1 with Desktop `copyConversation`). */
export function formatConversationForCopy(
  messages: readonly Pick<RichMessage, "role" | "text" | "command" | "isCompaction">[],
  labels: { user: string; assistant: string },
): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.isCompaction) continue;
    if (m.role !== "user" && m.role !== "assistant") continue;
    const body = (m.role === "user" && m.command ? m.command : m.text).trim();
    if (!body) continue;
    parts.push(`${m.role === "user" ? labels.user : labels.assistant}:\n${body}`);
  }
  return parts.join("\n\n");
}
