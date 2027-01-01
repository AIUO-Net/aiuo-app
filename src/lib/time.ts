import { currentLocale, type ResolvedLocale } from "@/i18n";

const DAY = 86_400_000;

type Formatters = {
  clock: Intl.DateTimeFormat;
  weekday: Intl.DateTimeFormat;
  day: Intl.DateTimeFormat;
  full: Intl.DateTimeFormat;
};

const cache = new Map<ResolvedLocale, Formatters>();

function formattersFor(locale: ResolvedLocale): Formatters {
  const hit = cache.get(locale);
  if (hit) return hit;
  const created: Formatters = {
    clock: new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat(locale, { weekday: "short" }),
    day: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }),
    full: new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }),
  };
  cache.set(locale, created);
  return created;
}

/** Last activity as short as it stays clear: time today, weekday this week, then the date. */
export function when(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const fmt = formattersFor(currentLocale());
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= today) return fmt.clock.format(date);
  if (date.getTime() >= today - 6 * DAY) return fmt.weekday.format(date);
  return (date.getFullYear() === now.getFullYear() ? fmt.day : fmt.full).format(date);
}

export type TimeBucket = "today" | "yesterday" | "week" | "earlier";

/** Group timestamps into human recency buckets aligned to local midnight. */
export function timeBucket(value: string | number): TimeBucket {
  const time = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(time)) return "earlier";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (time >= today) return "today";
  if (time >= today - DAY) return "yesterday";
  if (time >= today - 6 * DAY) return "week";
  return "earlier";
}
