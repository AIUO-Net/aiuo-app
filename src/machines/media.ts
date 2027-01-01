import type { MachineLink } from "./link";

const BLOB_REF_RE = /(?:^|[/\\])(attachments\/[0-9a-f]{64})$/i;
const SCRATCH_REF_RE = /(?:^|[/\\])(scratch\/[A-Za-z0-9_-]{1,128}\/[^\0\\?#]+)$/;
const DIRECT_URI_RE = /^(?:https?:\/\/|data:image\/)/i;
/** Multiple of 3 bytes so non-final chunks align cleanly; bounded for RACP frames. */
const CHUNK_BYTES = 192 * 1024;
const MAX_BLOB_BYTES = 24 * 1024 * 1024;
const CACHE_MAX_ENTRIES = 60;
const CACHE_MAX_BYTES = 48 * 1024 * 1024;

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < B64_CHARS.length; i += 1) B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;

export function decodeBase64(input: string): Uint8Array {
  const clean = input.replace(/[\r\n\s]/g, "");
  const len = clean.length;
  if (!len) return new Uint8Array(0);
  const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((len * 3) / 4 - pad);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const a = B64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const b = B64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c = B64_LOOKUP[clean.charCodeAt(i + 2)] ?? 0;
    const d = B64_LOOKUP[clean.charCodeAt(i + 3)] ?? 0;
    out[p++] = (a << 2) | (b >> 4);
    if (p < out.length) out[p++] = ((b & 15) << 4) | (c >> 2);
    if (p < out.length) out[p++] = ((c & 3) << 6) | d;
  }
  return out;
}

export function encodeBase64(bytes: Uint8Array): string {
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < len ? bytes[i + 1]! : 0;
    const c = i + 2 < len ? bytes[i + 2]! : 0;
    out += B64_CHARS[a >> 2]! + B64_CHARS[((a & 3) << 4) | (b >> 4)]!;
    out += i + 1 < len ? B64_CHARS[((b & 15) << 2) | (c >> 6)]! : "=";
    out += i + 2 < len ? B64_CHARS[c & 63]! : "=";
  }
  return out;
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]!);
  return out;
}

export function sniffImageMime(bytes: Uint8Array, fallback?: string): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  const head = bytesToUtf8(bytes.subarray(0, Math.min(bytes.length, 256))).trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  if (fallback && /^image\//i.test(fallback)) return fallback;
  return "image/png";
}

/** Decode a `data:image/svg+xml,...` URL into raw SVG XML for `SvgXml`. */
export function decodeSvgDataUrl(uri: string): string | null {
  const m = /^data:image\/svg\+xml([^,]*),([\s\S]*)$/i.exec(uri.trim());
  if (!m) return null;
  const meta = m[1] ?? "";
  const body = m[2] ?? "";
  if (/;base64/i.test(meta)) {
    return bytesToUtf8(decodeBase64(body));
  }
  try {
    return decodeURIComponent(body);
  } catch {
    return body;
  }
}

/** Extract MIME type and base64 payload from a `data:image/...;base64,...` URI. */
export function parseDataImageUri(uri: string): { mimeType: string; base64: string } | null {
  const m = /^data:(image\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]+)$/i.exec(uri.trim());
  if (!m) return null;
  const mimeType = m[1]!.toLowerCase();
  const base64 = m[2]!.replace(/[\r\n\s]/g, "");
  return base64 ? { mimeType, base64 } : null;
}

/** Canonical file extension for an image MIME type. */
export function extensionForImageMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
    case "image/jpg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/svg+xml":
      return "svg";
    default:
      return "png";
  }
}

/** Build a safe filename for saving an image from conversation metadata. */
export function buildImageFileName(alt: string | undefined, mimeType: string, now = Date.now()): string {
  const ext = extensionForImageMime(mimeType);
  const rawBase = (alt ?? "")
    .trim()
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const base = rawBase || `AIUO-${now}`;
  return `${base}.${ext}`;
}

/** True when a URI is known to return SVG (which React Native `<Image>` cannot render directly). */
export function isLikelySvgUri(uri: string, mimeType?: string): boolean {
  if (mimeType && /svg/i.test(mimeType)) return true;
  const trimmed = uri.trim();
  if (/^data:image\/svg\+xml/i.test(trimmed)) return true;
  if (/\.svg(?:[?#]|$)/i.test(trimmed)) return true;
  if (/^https?:\/\/img\.shields\.io\//i.test(trimmed)) return true;
  if (/^https?:\/\/placehold\.co\/[^?#]*$/i.test(trimmed) && !/\.(?:png|jpe?g|gif|webp)$/i.test(trimmed)) return true;
  return false;
}

/** Parse intrinsic aspect ratio from an SVG root tag (`viewBox` or numeric `width`/`height`). */
export function svgDimensions(xml: string): { width: number; height: number } | null {
  const tag = /<svg\b[^>]*>/i.exec(xml)?.[0];
  if (!tag) return null;
  const vb = /\bviewBox\s*=\s*["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i.exec(tag);
  if (vb) {
    const w = Number.parseFloat(vb[1]!);
    const h = Number.parseFloat(vb[2]!);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  const wm = /\bwidth\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i.exec(tag);
  const hm = /\bheight\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i.exec(tag);
  if (wm && hm) {
    const w = Number.parseFloat(wm[1]!);
    const h = Number.parseFloat(hm[1]!);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return null;
}

export function extractBlobRef(raw: string): string | null {
  const normalized = safeDecode(raw.trim()).replace(/^file:\/\//i, "").replace(/\\/g, "/");
  const match = BLOB_REF_RE.exec(normalized);
  if (match) return match[1]!.toLowerCase();
  const scratch = SCRATCH_REF_RE.exec(normalized);
  if (scratch && !/(?:^|\/)\.\.(?:\/|$)/.test(scratch[1]!)) return scratch[1]!;
  return null;
}

export function isDirectImageUri(raw: string): boolean {
  return DIRECT_URI_RE.test(raw.trim());
}

/** Decode percent-encoded paths safely without crashing on malformed escapes. */
function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Convert an absolute path inside `projectRoot` to a workspace-relative path for `workspace/read`. */
export function toWorkspaceRelativePath(rawPath: string, projectRoot?: string | null): string {
  let cleaned = safeDecode(rawPath.trim()).replace(/^file:\/\//i, "").replace(/\\/g, "/");
  if (projectRoot) {
    const root = projectRoot.replace(/\\/g, "/").replace(/\/+$/, "");
    if (cleaned.startsWith(`${root}/`)) {
      cleaned = cleaned.slice(root.length + 1);
    }
  }
  return cleaned.replace(/^\.\//, "");
}

export type MediaCaller = Pick<MachineLink, "call" | "supports">;

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();
let cacheBytes = 0;

function cachePut(key: string, uri: string): void {
  const prev = cache.get(key);
  if (prev !== undefined) {
    cacheBytes -= prev.length;
    cache.delete(key);
  }
  cacheBytes += uri.length;
  cache.set(key, uri);
  while (cache.size > CACHE_MAX_ENTRIES || cacheBytes > CACHE_MAX_BYTES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    const val = cache.get(oldest);
    if (val !== undefined) cacheBytes -= val.length;
    cache.delete(oldest);
  }
}

export function clearMediaCache(): void {
  cache.clear();
  inflight.clear();
  cacheBytes = 0;
}

async function readBlobDataUrl(caller: MediaCaller, ref: string, mimeType?: string): Promise<string | null> {
  if (!caller.supports("blob/read")) return null;
  const chunks: Uint8Array[] = [];
  let offset = 0;
  let total = 0;
  for (;;) {
    const page = await caller.call("blob/read", { ref, offset, length: CHUNK_BYTES });
    const bytes = decodeBase64(page.data);
    total += bytes.length;
    if (total > MAX_BLOB_BYTES) return null;
    if (bytes.length > 0) chunks.push(bytes);
    offset += bytes.length;
    if (page.eof || bytes.length === 0) break;
  }
  if (total === 0) return null;
  const merged = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    merged.set(chunk, cursor);
    cursor += chunk.length;
  }
  const mime = sniffImageMime(merged, mimeType);
  return `data:${mime};base64,${encodeBase64(merged)}`;
}

async function readWorkspaceImageDataUrl(
  caller: MediaCaller,
  sessionId: string,
  rawPath: string,
  projectRoot?: string | null,
): Promise<string | null> {
  if (!caller.supports("workspace/read")) return null;
  const cleaned = toWorkspaceRelativePath(rawPath, projectRoot);
  if (!cleaned) return null;
  const result = await caller.call("workspace/read", { sessionId, path: cleaned }) as { kind?: string; dataUrl?: string } | null;
  return result?.kind === "image" && typeof result.dataUrl === "string" ? result.dataUrl : null;
}

/**
 * Resolve any image source (remote URL, data URL, `attachments/<sha256>` blob ref,
 * or workspace-relative / absolute-within-workspace file path) to a displayable URI.
 */
export function resolveImageUri(
  caller: MediaCaller | null,
  cacheScope: string,
  sessionId: string | null,
  src: string,
  mimeType?: string,
  projectRoot?: string | null,
): Promise<string | null> {
  const trimmed = src.trim();
  if (!trimmed) return Promise.resolve(null);
  if (isDirectImageUri(trimmed)) return Promise.resolve(trimmed);
  if (!caller) return Promise.resolve(null);

  const key = `${cacheScope}\0${sessionId ?? ""}\0${projectRoot ?? ""}\0${trimmed}\0${mimeType ?? ""}`;
  const hit = cache.get(key);
  if (hit !== undefined) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) return pending;

  const task = (async (): Promise<string | null> => {
    try {
      const blobRef = extractBlobRef(trimmed);
      const resolved = blobRef
        ? await readBlobDataUrl(caller, blobRef, mimeType)
        : sessionId
          ? await readWorkspaceImageDataUrl(caller, sessionId, trimmed, projectRoot)
          : null;
      if (resolved) cachePut(key, resolved);
      return resolved;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}

export function peekCachedImageUri(
  cacheScope: string,
  sessionId: string | null,
  src: string,
  mimeType?: string,
  projectRoot?: string | null,
): string | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (isDirectImageUri(trimmed)) return trimmed;
  return cache.get(`${cacheScope}\0${sessionId ?? ""}\0${projectRoot ?? ""}\0${trimmed}\0${mimeType ?? ""}`) ?? null;
}
