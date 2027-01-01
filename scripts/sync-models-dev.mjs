/**
 * Fetches `https://models.dev/api.json` and writes a compact bundled snapshot
 * into `src/models/models-dev-snapshot.json` so builds always ship with full
 * offline models.dev metadata (context windows, output limits, capabilities).
 *
 *   node scripts/sync-models-dev.mjs [--soft]
 *
 * Pass `--soft` in CI/release pipelines to keep the committed snapshot if the
 * upstream endpoint is temporarily unreachable.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API_URL = "https://models.dev/api.json";
const TIMEOUT_MS = 30_000;
const DEFAULT_CONTEXT = 128_000;
const DEFAULT_OUTPUT = 8_192;
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const MODALITIES = ["image", "audio", "video", "pdf"];

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = join(app, "src/models/models-dev-snapshot.json");
const soft = process.argv.includes("--soft");

const asRecord = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const posInt = (v) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined);

function encodeThinkingMask(reasoning, options) {
  if (!reasoning || !Array.isArray(options)) return 0;
  let mask = 0;
  for (const opt of options) {
    const rec = asRecord(opt);
    const type = typeof rec?.type === "string" ? rec.type.trim() : "";
    if (type === "toggle" || type === "budget_tokens") {
      mask |= 1 << THINKING_LEVELS.indexOf("off");
      mask |= 1 << THINKING_LEVELS.indexOf("medium");
    }
    if (Array.isArray(rec?.values)) {
      for (const raw of rec.values) {
        const val = raw === "none" ? "off" : raw;
        const idx = typeof val === "string" ? THINKING_LEVELS.indexOf(val) : -1;
        if (idx >= 0) mask |= 1 << idx;
      }
    }
  }
  return mask;
}

function packPayload(raw, now = Date.now()) {
  const root = asRecord(raw);
  if (!root) throw new Error("models.dev payload is not a JSON object");

  const providers = [];
  const providerApis = {};
  const rows = [];

  for (const providerKey of Object.keys(root).sort()) {
    const providerRec = asRecord(root[providerKey]);
    const modelsRec = asRecord(providerRec?.models);
    if (!modelsRec) continue;

    const pIdx = providers.length;
    providers.push(providerKey);
    if (typeof providerRec.api === "string" && providerRec.api.trim()) {
      providerApis[providerKey] = providerRec.api.trim();
    }

    for (const rawId of Object.keys(modelsRec).sort()) {
      const m = asRecord(modelsRec[rawId]);
      if (!m) continue;
      const limit = asRecord(m.limit);
      const context = posInt(limit?.context);
      const input = posInt(limit?.input);
      const output = posInt(limit?.output);
      if (!context && !input && !output) continue;

      const modelId = typeof m.id === "string" && m.id.trim() ? m.id.trim() : rawId;
      const reasoning = Boolean(m.reasoning);
      const toolCall = m.tool_call !== false && m.toolCall !== false;
      const inputMods = Array.isArray(asRecord(m.modalities)?.input) ? asRecord(m.modalities).input : [];

      let flags = (reasoning ? 1 : 0) | (toolCall ? 2 : 0);
      for (let i = 0; i < MODALITIES.length; i += 1) {
        if (inputMods.includes(MODALITIES[i])) flags |= 1 << (i + 2);
      }

      const thinkingMask = encodeThinkingMask(reasoning, m.reasoning_options ?? m.reasoningOptions);
      const ctx = context ?? input ?? DEFAULT_CONTEXT;
      const out = output ?? DEFAULT_OUTPUT;

      if (thinkingMask > 0) {
        rows.push([pIdx, modelId, ctx, out, flags, input ?? 0, thinkingMask]);
      } else if (input) {
        rows.push([pIdx, modelId, ctx, out, flags, input]);
      } else {
        rows.push([pIdx, modelId, ctx, out, flags]);
      }
    }
  }

  if (!rows.length) throw new Error("models.dev payload contained zero models");
  return { fetchedAt: now, providers, providerApis, rows };
}

const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
try {
  const res = await fetch(API_URL, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: controller.signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = await res.json();
  const packed = packPayload(raw);
  const json = `${JSON.stringify(packed)}\n`;
  await writeFile(outPath, json, "utf8");
  console.log(
    `src/models/models-dev-snapshot.json ← models.dev (${packed.providers.length} providers, ${packed.rows.length} models, ${(json.length / 1024).toFixed(0)} KB)`,
  );
} catch (error) {
  if (soft && existsSync(outPath)) {
    console.warn(`[sync-models-dev] failed (${error instanceof Error ? error.message : String(error)}); keeping committed snapshot`);
    process.exit(0);
  }
  throw error;
} finally {
  clearTimeout(timer);
}
