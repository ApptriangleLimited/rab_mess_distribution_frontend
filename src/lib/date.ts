export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** First day of `today`'s calendar month (`YYYY-MM-01`). */
export function monthStartISO(today = todayISO()): string {
  return `${today.slice(0, 7)}-01`;
}

/** Daily RR may paint every day of November 2026, including days already past. */
const DAILY_OPEN_FROM = "2026-11-01";
const DAILY_OPEN_TO = "2026-11-30";

/**
 * Through December 2026, Daily RR can still paint yesterday.
 * Turn this off when the desk says the previous-day edit should close.
 */
const DECEMBER_YESTERDAY_OPEN = "2026-12";

/** Keep 1–6 December 2026 paintable after those days pass, until the desk turns it off. */
const DAILY_OPEN_DEC_FROM = "2026-12-01";
const DAILY_OPEN_DEC_TO = "2026-12-06";

/** Daily RR: today, future days, November 2026, 1–6 December 2026, and yesterday in December. */
export function isDailyDateEditable(date: string, today = todayISO()): boolean {
  if (date >= DAILY_OPEN_FROM && date <= DAILY_OPEN_TO) return true;
  if (date >= DAILY_OPEN_DEC_FROM && date <= DAILY_OPEN_DEC_TO) return true;
  if (today.startsWith(DECEMBER_YESTERDAY_OPEN) && date === previousISODate(today)) {
    return true;
  }
  return date >= today;
}

export function dailyEditMinDate(today = todayISO()): string {
  return DAILY_OPEN_FROM < today ? DAILY_OPEN_FROM : today;
}

export function nowISO() {
  return new Date().toISOString();
}

export function formatClock(date = new Date()) {
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function monthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** `YYYY-MM` → `July 2026` (en-US long month). */
export function formatMonthLong(month: string, locale = "en-US") {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleString(locale, {
    month: "long",
    year: "numeric",
  });
}

/** `2026-07` → `July-2026` (en) or locale long month + year. */
export function formatMonthDash(month: string, locale = "en-US") {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  const name = new Date(y, m - 1, 1).toLocaleString(locale, { month: "long" });
  return `${name}-${y}`;
}

/** `2026-06` → `Jun-2026` */
export function formatMonthBill(month: string) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  const short = new Date(y, m - 1, 1).toLocaleString("en-US", {
    month: "short",
  });
  return `${short}-${y}`;
}

/** `2026-09-01` → `1st September 2026`. */
export function formatDateOrdinal(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.getDate();
  const suffix =
    day % 10 === 1 && day !== 11
      ? "st"
      : day % 10 === 2 && day !== 12
        ? "nd"
        : day % 10 === 3 && day !== 13
          ? "rd"
          : "th";
  const month = d.toLocaleString("en-US", { month: "long" });
  return `${day}${suffix} ${month} ${d.getFullYear()}`;
}

/** `2026-07-15` → `15 July 2026` */
export function formatDateLong(iso: string, locale = "en-GB") {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const BN_DIGIT = "০১২৩৪৫৬৭৮৯";

/** `2026-09-18` → `18-09-2026` or `১৮-০৯-২০২৬`. */
export function formatDateDmy(iso: string, locale = "en-GB") {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const raw = `${m[3]}-${m[2]}-${m[1]}`;
  if (!locale.toLowerCase().startsWith("bn")) return raw;
  return raw.replace(/\d/g, (d) => BN_DIGIT[Number(d)] ?? d);
}

/** `2026-09-26` → `26 Sep 2026`. Empty → `""`. */
export function formatDateDisplay(iso: string) {
  if (!iso.trim()) return "";
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Compact from–to label that fits a narrow filter field. */
export function formatDateRangeCompact(from: string, to: string) {
  const start = from.trim();
  const end = to.trim();
  if (!start && !end) return "";
  if (start && !end) return `${formatDateDisplay(start)} – …`;
  if (!start && end) return `… – ${formatDateDisplay(end)}`;
  if (start === end) return formatDateDisplay(start);

  const a = new Date(`${start}T12:00:00`);
  const b = new Date(`${end}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) {
    return `${start} – ${end}`;
  }

  const dayA = a.getDate();
  const dayB = b.getDate();
  const monA = a.toLocaleDateString("en-GB", { month: "short" });
  const monB = b.toLocaleDateString("en-GB", { month: "short" });
  const yearA = a.getFullYear();
  const yearB = b.getFullYear();

  if (yearA === yearB && a.getMonth() === b.getMonth()) {
    return `${dayA}–${dayB} ${monA} ${yearA}`;
  }
  if (yearA === yearB) {
    return `${dayA} ${monA}–${dayB} ${monB} ${yearA}`;
  }
  return `${dayA} ${monA} ${String(yearA).slice(-2)}–${dayB} ${monB} ${String(yearB).slice(-2)}`;
}

/** Calendar month before `date`, as `YYYY-MM`. */
export function previousMonthKey(date = new Date()) {
  const d = new Date(date);
  d.setMonth(d.getMonth() - 1);
  return monthKey(d);
}

/** Shift `YYYY-MM` by `delta` months. */
export function shiftMonthKey(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return previousMonthKey();
  return monthKey(new Date(y, m - 1 + delta, 1));
}

/** days back from today within same calendar month as ISO date strings */
export function recentMonthDates(count: number) {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    const x = new Date(d);
    x.setDate(d.getDate() - i);
    out.push(todayISOFrom(x));
  }
  return out;
}

function todayISOFrom(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseMonthInput(value: string) {
  if (/^\d{4}-\d{2}$/.test(value)) return value;
  return monthKey();
}

/** Days in calendar month `YYYY-MM` (local). */
export function daysInMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return 31;
  return new Date(y, m, 0).getDate();
}

/** Counted days in `YYYY-MM`: full month if past, through today if current, 0 if future. */
export function countedDaysInMonth(month: string, today = todayISO()) {
  const todayMonth = today.slice(0, 7);
  if (month > todayMonth) return 0;
  const dayCount = daysInMonth(month);
  if (month < todayMonth) return dayCount;
  return Math.min(dayCount, Number(today.slice(8, 10)));
}

/** ISO date `YYYY-MM-DD` for day-of-month within `YYYY-MM`. */
export function dateInMonth(month: string, day: number) {
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** Previous calendar day as ISO `YYYY-MM-DD`. */
export function previousISODate(date: string) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return todayISOFrom(d);
}

/** Next calendar day as ISO `YYYY-MM-DD`. */
export function nextISODate(date: string) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + 1);
  return todayISOFrom(d);
}

/** Shift an ISO date by a signed day count. */
export function shiftISODate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  d.setDate(d.getDate() + days);
  return todayISOFrom(d);
}

/** All ISO dates from day 1 of current month through today. */
export function monthDatesThroughToday() {
  const today = todayISO();
  const month = monthKey();
  const last = Number(today.slice(8, 10));
  const out: string[] = [];
  for (let d = 1; d <= last; d++) {
    out.push(dateInMonth(month, d));
  }
  return out;
}

/** First/last ISO date of calendar month (default: current). */
export function monthDateBounds(month = monthKey()) {
  return {
    from: dateInMonth(month, 1),
    to: dateInMonth(month, daysInMonth(month)),
  };
}

/** Inclusive ISO dates from `from` through `to` (order-safe). */
export function eachISODate(from: string, to: string): string[] {
  const a = from <= to ? from : to;
  const b = from <= to ? to : from;
  if (!a || !b) return [];
  const out: string[] = [];
  let cur = a;
  while (cur <= b) {
    out.push(cur);
    cur = nextISODate(cur);
  }
  return out;
}

/** Distinct `YYYY-MM` keys covering inclusive date range. */
export function monthsCoveringRange(from: string, to: string): string[] {
  const a = (from <= to ? from : to).slice(0, 7);
  const b = (from <= to ? to : from).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b)) return [];
  const out: string[] = [];
  let m = a;
  while (m <= b) {
    out.push(m);
    m = shiftMonthKey(m, 1);
  }
  return out;
}
