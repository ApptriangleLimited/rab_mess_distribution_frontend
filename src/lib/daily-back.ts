/** Default when Daily opened a member from the roster list. */
export const DAILY_ROSTER_HREF = "/daily/roster";

/** Daily RR (cockpit) — name links should return here. */
export const DAILY_RR_HREF = "/daily/tags";

/** Daily paths, plus the mess ledger when a civilian name opened the member. */
export function safeDailyBack(raw: string | null | undefined): string {
  const value = (raw || "").trim();
  if (value.startsWith("//") || value.includes("://")) return DAILY_ROSTER_HREF;
  if (value.startsWith("/daily")) return value;
  if (value === "/admin/daily-rr" || value.startsWith("/admin/daily-rr?")) {
    return value;
  }
  if (value === "/mess/ledger" || value.startsWith("/mess/ledger?")) return value;
  return DAILY_ROSTER_HREF;
}

/** Mess ledger civilian name → the same member detail Daily RR opens. */
export function messLedgerMemberHref(id: string): string {
  const path = `/daily/users/${encodeURIComponent(id)}`;
  return `${path}?back=${encodeURIComponent("/mess/ledger")}`;
}

export function dailyUserHref(id: string, back?: string): string {
  const path = `/daily/users/${encodeURIComponent(id)}`;
  const next = back ? safeDailyBack(back) : DAILY_ROSTER_HREF;
  if (next === DAILY_ROSTER_HREF) return path;
  return `${path}?back=${encodeURIComponent(next)}`;
}

export function dailyUserEditHref(id: string, back?: string): string {
  const path = `/daily/users/${encodeURIComponent(id)}/edit`;
  const next = back ? safeDailyBack(back) : DAILY_ROSTER_HREF;
  if (next === DAILY_ROSTER_HREF) return path;
  return `${path}?back=${encodeURIComponent(next)}`;
}
