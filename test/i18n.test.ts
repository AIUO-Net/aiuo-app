import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { en } from "@/i18n/en";
import { LANGUAGES, joinBy, resolveLocale, translate } from "@/i18n/format";
import { zh } from "@/i18n/zh";
import { PRESETS, presetLabel } from "@/models/presets";

const ROOT = process.cwd();

function placeholdersOf(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "i18n") continue;
      walkTsFiles(full, out);
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("global i18n integrity", () => {
  it("keeps zh and en catalogs strictly in sync with matching placeholders", () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys as Array<keyof typeof zh>) {
      expect(zh[key].length, `zh.${key} must not be empty`).toBeGreaterThan(0);
      expect(en[key].length, `en.${key} must not be empty`).toBeGreaterThan(0);
      expect(placeholdersOf(en[key]), `placeholders mismatch for ${key}`).toEqual(placeholdersOf(zh[key]));
    }
  });

  it("keeps native locale files in assets/locales in sync", () => {
    const enLocale = JSON.parse(readFileSync(join(ROOT, "assets/locales/en.json"), "utf8")) as { ios: Record<string, string> };
    const zhLocale = JSON.parse(readFileSync(join(ROOT, "assets/locales/zh-Hans.json"), "utf8")) as { ios: Record<string, string> };
    expect(Object.keys(enLocale.ios).sort()).toEqual(Object.keys(zhLocale.ios).sort());
  });

  it("resolves language preference, translates placeholders, joins separators, and localizes presets", () => {
    expect(LANGUAGES).toEqual(["system", "zh-CN", "en"]);
    expect(resolveLocale("system", "zh")).toBe("zh-CN");
    expect(resolveLocale("system", "zh-Hans")).toBe("zh-CN");
    expect(resolveLocale("system", "en")).toBe("en");
    expect(resolveLocale("system", "ja")).toBe("en");
    expect(resolveLocale("zh-CN", "en")).toBe("zh-CN");
    expect(resolveLocale("en", "zh")).toBe("en");

    expect(translate("zh-CN", "modelCount", { count: 3 })).toBe("3 个模型");
    expect(translate("en", "modelCount", { count: 3 })).toBe("3 models");
    expect(joinBy("zh-CN", "labelSep", ["AIUO", "", null, "在线"])).toBe("AIUO，在线");
    expect(joinBy("en", "labelSep", ["AIUO", undefined, "Online"])).toBe("AIUO, Online");
    expect(joinBy("zh-CN", "listSep", ["A", "B"])).toBe("A、B");
    expect(joinBy("en", "listSep", ["A", "B"])).toBe("A, B");

    for (const preset of PRESETS) {
      expect(presetLabel(preset, "zh-CN").length).toBeGreaterThan(0);
      expect(presetLabel(preset, "en").length).toBeGreaterThan(0);
    }
    expect(presetLabel(PRESETS.find((p) => p.id === "alibaba")!, "zh-CN")).toBe("阿里云百炼");
    expect(presetLabel(PRESETS.find((p) => p.id === "alibaba")!, "en")).toBe("Alibaba Cloud Bailian");
  });

  it("forbids hardcoded Chinese copy or full-width Chinese separators outside src/i18n", () => {
    const violations: string[] = [];
    const forbidden = /[\u4e00-\u9fff，、]/;
    for (const file of walkTsFiles(join(ROOT, "src"))) {
      const rel = relative(ROOT, file);
      if (rel === "src/lib/markdown.ts") continue; // URL trailing-punctuation regex intentionally strips CJK punctuation.
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
        if (forbidden.test(line)) {
          violations.push(`${rel}:${idx + 1}: ${trimmed}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
