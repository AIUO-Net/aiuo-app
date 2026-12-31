import { locale } from "@/i18n";

const DAY = 86_400_000;
const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options);
const clock = format({ hour: "numeric", minute: "2-digit" });
const weekday = format({ weekday: "short" });
const day = format({ month: "short", day: "numeric" });
const full = format({ year: "numeric", month: "short", day: "numeric" });

/** Last activity as short as it stays clear: time today, weekday this week, then the date. */
export function when(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= today) return clock.format(date);
  if (date.getTime() >= today - 6 * DAY) return weekday.format(date);
  return (date.getFullYear() === now.getFullYear() ? day : full).format(date);
}
