import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { AllPackages } from "mathjax-full/js/input/tex/AllPackages.js";

export type RenderedMath = {
  svg: string;
  /** Width in `ex` units reported by MathJax. */
  widthEx: number;
  /** Height in `ex` units reported by MathJax. */
  heightEx: number;
  /** Baseline vertical offset in `ex` units (usually negative). */
  verticalAlignEx: number;
};

type MathDoc = ReturnType<typeof mathjax.document>;
let doc: MathDoc | null = null;
let adaptor: ReturnType<typeof liteAdaptor> | null = null;

function ensureDoc(): { doc: MathDoc; adaptor: ReturnType<typeof liteAdaptor> } {
  if (!doc || !adaptor) {
    adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({ packages: AllPackages });
    // `fontCache: "none"` inlines every glyph `<path>` so react-native-svg renders with zero `<use>` issues.
    const svg = new SVG({ fontCache: "none" });
    doc = mathjax.document("", { InputJax: tex, OutputJax: svg });
  }
  return { doc, adaptor };
}

const CACHE_LIMIT = 200;
const cache = new Map<string, RenderedMath | null>();

function parseEx(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const num = Number.parseFloat(raw.replace(/ex$/i, ""));
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

/**
 * Render TeX math synchronously into a standalone SVG string using MathJax 3.
 * Pure JavaScript (works in Hermes and Node) with bounded LRU caching.
 */
export function renderTexToSvg(texSource: string, display: boolean): RenderedMath | null {
  const trimmed = texSource.trim();
  if (!trimmed) return null;
  const key = `${display ? "D" : "I"}\0${trimmed}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  try {
    const engine = ensureDoc();
    const node = engine.doc.convert(trimmed, { display });
    const rawHtml = engine.adaptor.innerHTML(node);
    const svgMatch = /<svg\b[^>]*>[\s\S]*<\/svg>/i.exec(rawHtml);
    if (!svgMatch) {
      cache.set(key, null);
      return null;
    }
    const svgTag = svgMatch[0];
    const widthEx = parseEx(/\bwidth="([^"]+)"/i.exec(svgTag)?.[1], 4);
    const heightEx = parseEx(/\bheight="([^"]+)"/i.exec(svgTag)?.[1], 1.6);
    const vaMatch = /vertical-align:\s*(-?[0-9.]+)ex/i.exec(svgTag);
    const verticalAlignEx = vaMatch ? Number.parseFloat(vaMatch[1]!) || 0 : 0;

    // Strip `style` attribute and `ex` units so react-native-svg sizes cleanly via explicit pixel width/height.
    const cleanedSvg = svgTag
      .replace(/\sstyle="[^"]*"/i, "")
      .replace(/\swidth="[^"]*"/i, "")
      .replace(/\sheight="[^"]*"/i, "");

    const result: RenderedMath = { svg: cleanedSvg, widthEx, heightEx, verticalAlignEx };
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, result);
    return result;
  } catch {
    cache.set(key, null);
    return null;
  }
}

/** Replace `currentColor` with a concrete color hex so react-native-svg paints in theme ink. */
export function colorizeMathSvg(svg: string, color: string): string {
  return svg.replace(/currentColor/g, color);
}
