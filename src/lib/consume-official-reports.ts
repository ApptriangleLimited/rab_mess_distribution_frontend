import {
  ADMIN_SUB_WINGS,
  CONSUME_REPORT_LEDGER_SOURCE_TAGS,
  CONSUME_REPORT_LEDGER_TAGS,
  CONSUME_REPORT_META,
  HQ_SUB_WINGS,
  wingOfficialName,
} from "@/lib/constants";
import {
  memberMatchesTypeFilter,
  type ConsumeMemberTypeFilter,
} from "@/lib/consume-filters";
import { countedDaysInMonth, formatMonthDash, formatMonthLong } from "@/lib/date";
import {
  buildMonthLedger,
  presentConsumeLedger,
  projectConsumeMonth,
} from "@/lib/reports";
import {
  chunkBillRows,
  CONSUME_BILL_ROWS_PER_PAGE,
} from "@/lib/consume-bill-pages";
import { memberMatchesWingFilter } from "@/lib/store/org-options";
import { compareUsers } from "@/lib/store/users";
import type { DailyTag, MemberType, User } from "@/lib/types";

export const CONSUME_OFFICIAL_SHEETS = [
  "wings",
  "fr",
  "cd",
  "leave",
] as const;

export type ConsumeOfficialSheet = (typeof CONSUME_OFFICIAL_SHEETS)[number];

export type OfficialConsumeRow = {
  id: string;
  sl: number;
  label: string;
  pageNo: string;
  manpower: number;
  /** Calendar days in the report month through today (e.g. 20 on 20 Sep). */
  days?: number;
  tagDays: Partial<Record<DailyTag, number>>;
  totalDays: number;
};

export type OfficialConsumeReport = {
  month: string;
  monthLabelBn: string;
  title: string;
  rows: OfficialConsumeRow[];
  totals: OfficialConsumeRow;
};

export type OfficialTableKind = "consume" | "consume-pages" | "tag" | "leave";

export type OfficialConsumeTable = {
  title: string;
  lines: string[];
  kind: OfficialTableKind;
  showPageNo: boolean;
  showManpower: boolean;
  remarks: boolean;
  tagLabel?: string;
  rows: OfficialConsumeRow[];
  totals: OfficialConsumeRow;
};

export type OfficialConsumePage = {
  id: string;
  tables: OfficialConsumeTable[];
};

export type OfficialConsumePack = {
  month: string;
  monthLabelBn: string;
  sheet: ConsumeOfficialSheet;
  pages: OfficialConsumePage[];
  summary: OfficialConsumeReport;
};

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBnDigits(value: number | string) {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/** `১২৩` / `123` → ASCII digits only. */
export function fromBnDigits(value: string) {
  return value.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
}

export function officialMsDays(tagDays: Partial<Record<DailyTag, number>>) {
  return tagDays.MS ?? 0;
}

/** Consume ledger FR column — FR + MFR from Daily RR. */
export function officialFrDays(tagDays: Partial<Record<DailyTag, number>>) {
  return (tagDays.FR ?? 0) + (tagDays.MFR ?? 0);
}

export function officialWitDays(tagDays: Partial<Record<DailyTag, number>>) {
  return tagDays.WIT ?? 0;
}

export function officialMedDays(tagDays: Partial<Record<DailyTag, number>>) {
  return tagDays.MED ?? 0;
}

export function officialBghDays(tagDays: Partial<Record<DailyTag, number>>) {
  return tagDays.BGH ?? 0;
}

export function officialLnkDays(tagDays: Partial<Record<DailyTag, number>>) {
  return tagDays.LNK ?? 0;
}

export function officialWrDays(tagDays: Partial<Record<DailyTag, number>>) {
  return tagDays.WR ?? 0;
}

function daysOf(tag: DailyTag) {
  return (tagDays: Partial<Record<DailyTag, number>>) => tagDays[tag] ?? 0;
}

export type OfficialDayColumn = {
  key: string;
  label: string;
  days: (tagDays: Partial<Record<DailyTag, number>>) => number;
};

/** Every register tag the monthly sheet shows. FR includes MFR once. ML stays its own column. */
export const MONTHLY_CONSUME_COLUMNS: OfficialDayColumn[] = [
  { key: "MS", label: "MS", days: officialMsDays },
  { key: "FR", label: "FR", days: officialFrDays },
  { key: "CL", label: "CL", days: daysOf("CL") },
  { key: "PL", label: "PL", days: daysOf("PL") },
  { key: "JL", label: "JL", days: daysOf("JL") },
  { key: "CD", label: "CD", days: daysOf("CD") },
  { key: "TRG", label: "TRG", days: daysOf("TRG") },
  { key: "WIT", label: "WT", days: officialWitDays },
  { key: "MED", label: "MED", days: officialMedDays },
  { key: "BGH", label: "BGH", days: officialBghDays },
  { key: "LNK", label: "LNK", days: officialLnkDays },
  { key: "RL", label: "RL", days: daysOf("RL") },
  { key: "ML", label: "ML", days: daysOf("ML") },
  { key: "MOL", label: "MOL", days: daysOf("MOL") },
  { key: "CMH", label: "CMH", days: daysOf("CMH") },
  { key: "RBH", label: "RBH", days: daysOf("RBH") },
  { key: "AWL", label: "AWL", days: daysOf("AWL") },
  { key: "OSL", label: "OSL", days: daysOf("OSL") },
  { key: "PE", label: "PE", days: daysOf("PE") },
  { key: "WR", label: "WR", days: officialWrDays },
];

export const LEAVE_CONSUME_COLUMNS: OfficialDayColumn[] = [
  { key: "CL", label: "CL", days: daysOf("CL") },
  { key: "PL", label: "PL", days: daysOf("PL") },
  { key: "JL", label: "JL", days: daysOf("JL") },
  { key: "TRG", label: "TRG", days: daysOf("TRG") },
  { key: "WIT", label: "WT", days: officialWitDays },
  { key: "MED", label: "MED", days: officialMedDays },
  { key: "BGH", label: "BGH", days: officialBghDays },
  { key: "LNK", label: "LNK", days: officialLnkDays },
  { key: "RL", label: "RL", days: daysOf("RL") },
  { key: "ML", label: "ML", days: daysOf("ML") },
  { key: "MOL", label: "MOL", days: daysOf("MOL") },
];

const MONTHLY_COUNTED_TAGS = new Set<string>([
  "MS",
  "FR",
  "MFR",
  "CL",
  "PL",
  "JL",
  "CD",
  "TRG",
  "WIT",
  "MED",
  "BGH",
  "LNK",
  "WR",
  "RL",
  "ML",
  "MOL",
  "CMH",
  "RBH",
  "AWL",
  "OSL",
  "PE",
]);

/** A register code that has no column of its own. */
export function officialOtherDays(tagDays: Partial<Record<DailyTag, number>>) {
  let total = 0;
  for (const [tag, days] of Object.entries(tagDays)) {
    if (!days || MONTHLY_COUNTED_TAGS.has(tag)) continue;
    total += days;
  }
  return total;
}

/** Sum of the columns printed on the monthly consume sheet. */
export function officialConsumeTotal(tagDays: Partial<Record<DailyTag, number>>) {
  return (
    MONTHLY_CONSUME_COLUMNS.reduce((sum, column) => sum + column.days(tagDays), 0) +
    officialOtherDays(tagDays)
  );
}

/** Sum of the columns printed on the leave sheet. */
export function officialLeaveTotal(tagDays: Partial<Record<DailyTag, number>>) {
  return LEAVE_CONSUME_COLUMNS.reduce((sum, column) => sum + column.days(tagDays), 0);
}

/** @deprecated Use officialWitDays — kept for older leave sheets. */
export function officialLeaveDays(tagDays: Partial<Record<DailyTag, number>>) {
  return officialWitDays(tagDays);
}

/** @deprecated Use officialMedDays. */
export function officialHospitalDays(
  tagDays: Partial<Record<DailyTag, number>>,
) {
  return officialMedDays(tagDays);
}

function sumTags(
  tagDays: Partial<Record<DailyTag, number>>,
  tags: readonly DailyTag[],
) {
  return tags.reduce((s, tag) => s + (tagDays[tag] ?? 0), 0);
}

function addTagDays(
  into: Partial<Record<DailyTag, number>>,
  from: Partial<Record<DailyTag, number>>,
) {
  for (const [tag, days] of Object.entries(from) as [DailyTag, number][]) {
    if (!days) continue;
    into[tag] = (into[tag] ?? 0) + days;
  }
}

function totalOf(tagDays: Partial<Record<DailyTag, number>>) {
  return officialConsumeTotal(tagDays);
}

const IEC_WINGS = new Set(["security branch - iec cell"]);
const ATTACHED_WINGS = new Set([
  "new / temporary attached",
  "new temp att",
]);

const WING_ALIASES: Record<string, string[]> = {
  admin: [
    "admin",
    "admin (new)",
    "admin (old)",
    "administration & finance wing",
    "প্রশাসন ও অর্থ উইং",
    ...ADMIN_SUB_WINGS.filter((w) => !IEC_WINGS.has(w.toLowerCase())).map(
      (w) => w.toLowerCase(),
    ),
    ...HQ_SUB_WINGS.filter((w) => !ATTACHED_WINGS.has(w.toLowerCase())).map(
      (w) => w.toLowerCase(),
    ),
  ],
  ops: ["ops wg", "operations wing", "অপস উইং", "অপারেশনস্ উইং"],
  int: ["int wg", "intelligence wing", "ইন্টেলিজেন্স উইং", "ইন্ট উইং"],
  inv: ["inv wg", "investigation & forensic wing", "তদন্ত উইং"],
  trg: [
    "trg wg",
    "training & orientation wing",
    "training school",
    "rfts",
    "ট্রেনিং উইং",
    "ট্রেনিং স্কুল",
    "আরএফটিএস",
  ],
  iec: ["security branch - iec cell", "আইইসি সেল", "আইসি সেল"],
  lm: ["l & m wg", "legal & media wing", "লিঃ এন্ড মিডিঃ উইং", "এল এন্ড এম উইং"],
  comm: ["comm & mis wg", "communication & mis wing", "যোগাযোগ উইং"],
  rd: ["r & d cell", "আরএন্ডডি সেল", "আর এন্ড ডি সেল"],
  air: ["air wg", "air wing", "এয়ার উইং"],
};

const WING_DEFS: { id: string; label: string }[] = [
  { id: "admin", label: "Admin & Finance Wing" },
  { id: "ops", label: "Operations Wing" },
  { id: "int", label: "Intelligence Wing" },
  { id: "inv", label: "Investigation & Forensic Wing" },
  { id: "trg", label: "Training & Orientation Wing" },
  { id: "iec", label: "IEC Cell" },
  { id: "lm", label: "Legal & Media Wing" },
  { id: "comm", label: "Communication & MIS Wing" },
  { id: "rd", label: "Research & Development Cell" },
  { id: "air", label: "Air Wing" },
  { id: "attached", label: "Attached members" },
  { id: "new", label: "New members" },
];

const WING_LOOKUP = new Map<string, string>();
for (const [id, aliases] of Object.entries(WING_ALIASES)) {
  for (const alias of aliases) WING_LOOKUP.set(alias, id);
}

function norm(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

const ATTACHED_TYPES = new Set<MemberType>(["attached", "guest"]);

const WING_LABEL = new Map(WING_DEFS.map((def) => [def.id, def.label]));

/**
 * One wing for one person.
 * New members stay on the New members row.
 * Attached members stay on the Attached row.
 * A branch outside the official list keeps its own name.
 */
function wingIdentity(
  user: User,
  separateNewMembers = true,
): { id: string; label: string } {
  if (separateNewMembers && user.member_type === "new") {
    return { id: "new", label: WING_LABEL.get("new") ?? "New members" };
  }
  const key = norm(user.wing);
  if (ATTACHED_TYPES.has(user.member_type) || ATTACHED_WINGS.has(key)) {
    return { id: "attached", label: WING_LABEL.get("attached") ?? "Attached members" };
  }
  const known = WING_LOOKUP.get(key);
  if (known) {
    return { id: known, label: WING_LABEL.get(known) ?? user.wing };
  }
  const name = user.wing.trim() || "Unassigned";
  return { id: `other:${norm(name) || "unassigned"}`, label: name };
}

export function officialRowId(user: User): string {
  return wingIdentity(user).id;
}

type CountedPerson = {
  user: User;
  tagDays: Partial<Record<DailyTag, number>>;
};

type ConsumeCountScope = "all" | "fr" | "cd" | "leave";

function countedPeople(
  month: string,
  memberType: ConsumeMemberTypeFilter,
): CountedPerson[] {
  return projectConsumeMonth(month).filter((row) =>
    memberMatchesTypeFilter(row.user.member_type, memberType),
  );
}

function scopeDays(
  tagDays: Partial<Record<DailyTag, number>>,
  scope: ConsumeCountScope,
) {
  if (scope === "fr") return officialFrDays(tagDays);
  if (scope === "cd") return tagDays.CD ?? 0;
  if (scope === "leave") return officialLeaveTotal(tagDays);
  return officialConsumeTotal(tagDays);
}

/** Same members and order as the consume ledger print (30 per page). */
function consumeLedgerMembers(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
) {
  const ledger = presentConsumeLedger(
    buildMonthLedger(month, CONSUME_REPORT_LEDGER_SOURCE_TAGS, { carry: true }),
    CONSUME_REPORT_LEDGER_TAGS,
  );
  // Wing food lists are consume reports: show red payable TRG only.
  const redTrg = new Map(
    projectConsumeMonth(month).map((row) => [row.user.id, row.tagDays.TRG ?? 0]),
  );
  return ledger.rows
    .filter((row) => memberMatchesTypeFilter(row.user.member_type, memberType))
    .map((row) => {
      const ledgerTrg = row.tagCounts.TRG ?? 0;
      const payableTrg = redTrg.get(row.user.id) ?? 0;
      if (ledgerTrg === payableTrg) return row;
      const tagCounts = { ...row.tagCounts };
      if (payableTrg) tagCounts.TRG = payableTrg;
      else delete tagCounts.TRG;
      return {
        ...row,
        tagCounts,
        totalDays: row.totalDays - ledgerTrg + payableTrg,
      };
    });
}

const SUMMARY_TAIL_IDS = ["attached", "new"] as const;

function orderedWingIds(
  buckets: Map<string, { label: string }>,
) {
  const extraIds = [...buckets.keys()]
    .filter((id) => !WING_LABEL.has(id))
    .sort((a, b) =>
      (buckets.get(a)?.label ?? "").localeCompare(buckets.get(b)?.label ?? ""),
    );
  return [
    ...WING_DEFS.map((def) => def.id).filter(
      (id) => id !== "attached" && id !== "new" && buckets.has(id),
    ),
    ...extraIds,
    ...SUMMARY_TAIL_IDS.filter((id) => buckets.has(id)),
  ];
}

function groupedConsume(
  month: string,
  memberType: ConsumeMemberTypeFilter,
  scope: ConsumeCountScope,
  separateNewMembers = true,
) {
  const buckets = new Map<string, { label: string; people: CountedPerson[] }>();
  for (const person of countedPeople(month, memberType)) {
    if (scopeDays(person.tagDays, scope) <= 0) continue;
    const wing = wingIdentity(person.user, separateNewMembers);
    const bucket = buckets.get(wing.id) ?? { label: wing.label, people: [] };
    bucket.people.push(person);
    buckets.set(wing.id, bucket);
  }
  return orderedWingIds(buckets).flatMap((id) => {
    const bucket = buckets.get(id);
    if (!bucket?.people.length) return [];
    return [
      {
        id,
        label: WING_LABEL.get(id) ?? bucket.label,
        people: bucket.people,
      },
    ];
  });
}

function totalsRow(rows: OfficialConsumeRow[], label = "Total"): OfficialConsumeRow {
  const tagDays: Partial<Record<DailyTag, number>> = {};
  let manpower = 0;
  let totalDays = 0;
  for (const row of rows) {
    manpower += row.manpower;
    totalDays += row.totalDays;
    addTagDays(tagDays, row.tagDays);
  }
  return {
    id: "total",
    sl: 0,
    label,
    pageNo: "",
    manpower,
    tagDays,
    totalDays,
  };
}

export function officialMonthLabelBn(month: string) {
  return formatMonthDash(month, "bn-BD");
}

export function parseOfficialSheet(
  raw: string | null,
): ConsumeOfficialSheet {
  if (raw === "camp") return "wings";
  if (raw && (CONSUME_OFFICIAL_SHEETS as readonly string[]).includes(raw)) {
    return raw as ConsumeOfficialSheet;
  }
  return "wings";
}

export function officialSheetOrientation(
  sheet?: ConsumeOfficialSheet,
): "portrait" | "landscape" {
  if (sheet === "fr" || sheet === "cd") return "portrait";
  return "landscape";
}

/** Same wing order as the consume summary: one group per wing that has rows. */
export function groupRowsByOfficialWing<T extends { user: User }>(rows: T[]) {
  const buckets = new Map<string, { label: string; rows: T[] }>();
  for (const row of rows) {
    const wing = wingIdentity(row.user);
    const bucket = buckets.get(wing.id) ?? { label: wing.label, rows: [] };
    bucket.rows.push(row);
    buckets.set(wing.id, bucket);
  }
  return orderedWingIds(buckets).flatMap((id) => {
    const bucket = buckets.get(id);
    if (!bucket?.rows.length) return [];
    return [{ id, label: WING_LABEL.get(id) ?? bucket.label, rows: bucket.rows }];
  });
}

function membersByWing(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
) {
  const byWing = new Map<string, CountedPerson[]>();
  for (const group of groupedConsume(month, memberType, "all")) {
    const people = [...group.people].sort((a, b) => compareUsers(a.user, b.user));
    byWing.set(group.id, people);
  }
  return byWing;
}

function registerPages(memberCount: number) {
  if (!memberCount) return 0;
  return Math.ceil(memberCount / CONSUME_BILL_ROWS_PER_PAGE);
}

export function pageRangeBn(pages: number) {
  return pageRangeEn(pages);
}

export function pageRangeEn(pages: number) {
  if (!pages) return "-";
  if (pages === 1) return "1";
  return `1 to ${pages}`;
}

function orgLine() {
  return `${CONSUME_REPORT_META.orgName}, ${CONSUME_REPORT_META.station}`;
}

function monthLabelEn(month: string) {
  return formatMonthDash(month);
}

export function buildOfficialWingConsume(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
  scope: ConsumeCountScope = "all",
): OfficialConsumeReport {
  const rows = groupedConsume(month, memberType, scope).map((group, index) => {
    const tagDays: Partial<Record<DailyTag, number>> = {};
    for (const person of group.people) addTagDays(tagDays, person.tagDays);
    return {
      id: group.id,
      sl: index + 1,
      label: group.label,
      pageNo: pageRangeEn(registerPages(group.people.length)),
      manpower: group.people.length,
      tagDays,
      totalDays: scopeDays(tagDays, scope),
    };
  });
  return {
    month,
    monthLabelBn: officialMonthLabelBn(month),
    title: `All WING CONSUME BILL SUMMARY - ${formatMonthLong(month)}`,
    rows,
    totals: totalsRow(rows),
  };
}

export function buildOfficialCampConsume(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
): OfficialConsumeReport {
  const wingRows = groupedConsume(month, memberType, "all", false).map((group) => {
    const tagDays: Partial<Record<DailyTag, number>> = {};
    for (const person of group.people) addTagDays(tagDays, person.tagDays);
    return {
      id: group.id,
      sl: 0,
      label: group.label,
      pageNo: "",
      manpower: group.people.length,
      tagDays,
      totalDays: scopeDays(tagDays, "all"),
    };
  });
  const hq = wingRows.filter((r) => r.id === "admin");
  const ashkona = wingRows.filter((r) => r.id !== "admin");
  const rows = [
    { ...totalsRow(hq, "SRB HQ Camp"), id: "hq" },
    { ...totalsRow(ashkona, "Ashkona Camp"), id: "ashkona" },
  ]
    .filter((row) => row.manpower > 0 || row.totalDays > 0)
    .map((row, index) => ({ ...row, sl: index + 1, pageNo: "" }));
  return {
    month,
    monthLabelBn: officialMonthLabelBn(month),
    title: `Monthly consume summary — ${monthLabelEn(month)}`,
    rows,
    totals: { ...totalsRow(rows), sl: rows.length + 1, pageNo: "" },
  };
}

export function buildOfficialFrBill(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
): OfficialConsumeReport {
  const wings = buildOfficialWingConsume(month, memberType, "fr");
  return {
    ...wings,
    title: `All WING FR BILL SUMMARY - ${formatMonthLong(month)}`,
  };
}

export function buildOfficialCdBill(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
): OfficialConsumeReport {
  const wings = buildOfficialWingConsume(month, memberType, "cd");
  return {
    ...wings,
    title: `All WING CD BILL SUMMARY - ${formatMonthLong(month)}`,
  };
}

export function buildOfficialLeaveBill(
  month: string,
  memberType: ConsumeMemberTypeFilter = "all",
): OfficialConsumeReport {
  const wings = buildOfficialWingConsume(month, memberType, "leave");
  return {
    ...wings,
    title: `All WING CL, PL, JL, TRG, WT, MED, BGH, LNK, RL, ML and MOL BILL SUMMARY - ${formatMonthLong(month)}`,
  };
}

export function buildOfficialConsumeSheet(
  month: string,
  sheet: ConsumeOfficialSheet,
  memberType: ConsumeMemberTypeFilter = "all",
): OfficialConsumeReport {
  if (sheet === "fr") return buildOfficialFrBill(month, memberType);
  if (sheet === "cd") return buildOfficialCdBill(month, memberType);
  if (sheet === "leave") return buildOfficialLeaveBill(month, memberType);
  return buildOfficialWingConsume(month, memberType);
}

function pageLabel(n: number, english = false) {
  return english ? String(n) : `পাতা নং-${n}`;
}

export function officialWingIdForName(wing: string) {
  const key = norm(wing);
  if (ATTACHED_WINGS.has(key)) return "attached";
  return WING_LOOKUP.get(key) ?? "admin";
}

function settingsWingTitle(
  wing: string,
  overrides?: Record<string, string>,
) {
  const named = wingOfficialName(wing, overrides);
  if (named && named.toLowerCase() !== wing.toLowerCase()) return named;
  const match = Object.keys(overrides ?? {}).find(
    (k) => k.toLowerCase() === wing.trim().toLowerCase(),
  );
  return match ? wingOfficialName(match, overrides) : named || wing;
}

/** Page-wise food list for one consume wing filter (paper Admin Wing sheet). */
export function buildWingFoodList(
  month: string,
  wingName: string,
  labelOverrides?: Record<string, string>,
): OfficialConsumeTable {
  const members = consumeLedgerMembers(month)
    .filter((row) => memberMatchesWingFilter(row.user.wing, wingName))
    .sort((a, b) => compareUsers(a.user, b.user));
  const monthDays = countedDaysInMonth(month);
  const rows = members.length
    ? wingPageRows(norm(wingName).replace(/\s+/g, "-") || "wing", members, {
        monthDays,
        english: true,
      })
    : [];
  const monthLabel = formatMonthDash(month);
  return consumeTable(
    settingsWingTitle(wingName, labelOverrides),
    [
      `Forces Mess food consumption list — ${monthLabel}`,
      `${CONSUME_REPORT_META.orgName}, ${CONSUME_REPORT_META.station}`,
    ],
    rows,
    {
      kind: "consume-pages",
      showPageNo: false,
      remarks: false,
      totals: { ...totalsRow(rows, "Total"), days: monthDays },
    },
  );
}

function memberTagDays(member: {
  tagDays?: Partial<Record<DailyTag, number>>;
  tagCounts?: Partial<Record<DailyTag, number>>;
}) {
  return member.tagDays ?? member.tagCounts ?? {};
}

function wingPageRows(
  wingId: string,
  members: readonly {
    user: User;
    tagDays?: Partial<Record<DailyTag, number>>;
    tagCounts?: Partial<Record<DailyTag, number>>;
  }[],
  extras?: { monthDays?: number; english?: boolean },
): OfficialConsumeRow[] {
  const english = extras?.english ?? false;
  const monthDays = extras?.monthDays;
  if (!members.length) return [];
  return chunkBillRows(members).map((chunk, i) => {
    const tagDays: Partial<Record<DailyTag, number>> = {};
    for (const member of chunk) addTagDays(tagDays, memberTagDays(member));
    return {
      id: `${wingId}-p${i + 1}`,
      sl: i + 1,
      label: pageLabel(i + 1, english),
      pageNo: String(i + 1),
      manpower: chunk.length,
      days: monthDays,
      tagDays,
      totalDays: totalOf(tagDays),
    };
  });
}

function consumeTable(
  title: string,
  lines: string[],
  rows: OfficialConsumeRow[],
  extras: Partial<OfficialConsumeTable> = {},
): OfficialConsumeTable {
  return {
    title,
    lines,
    kind: extras.kind ?? "consume",
    showPageNo: extras.showPageNo ?? false,
    showManpower: extras.showManpower ?? true,
    remarks: extras.remarks ?? true,
    tagLabel: extras.tagLabel,
    rows,
    totals: extras.totals ?? totalsRow(rows),
  };
}

function oneTablePages(
  prefix: string,
  tables: OfficialConsumeTable[],
): OfficialConsumePage[] {
  return tables.map((table, i) => ({
    id: `${prefix}-${i + 1}`,
    tables: [table],
  }));
}


export function buildOfficialConsumePack(
  month: string,
  sheet: ConsumeOfficialSheet,
  memberType: ConsumeMemberTypeFilter = "all",
): OfficialConsumePack {
  const monthLabelBn = officialMonthLabelBn(month);
  const monthLabel = monthLabelEn(month);
  const org = orgLine();

  if (sheet === "fr" || sheet === "cd") {
    const tagLabel = sheet === "fr" ? "Total FR" : "Total CD";
    const word = sheet === "fr" ? "FR" : "CD";
    const summary =
      sheet === "fr"
        ? buildOfficialFrBill(month, memberType)
        : buildOfficialCdBill(month, memberType);
    const perWing = summary.rows.map((row) =>
      consumeTable(
        `${word} bill — ${row.label} — ${monthLabel}`,
        [org],
        [{ ...row, sl: 1 }],
        {
          kind: "tag",
          showPageNo: true,
          remarks: true,
          tagLabel,
          totals: { ...row, id: "total", sl: 0, label: "Total", pageNo: "" },
        },
      ),
    );
    return {
      month,
      monthLabelBn,
      sheet,
      summary,
      pages: [
        {
          id: `${sheet}-all`,
          tables: [
            consumeTable(summary.title, [org], summary.rows, {
              kind: "tag",
              showPageNo: true,
              remarks: true,
              tagLabel,
              totals: { ...summary.totals, label: "Total" },
            }),
          ],
        },
        ...oneTablePages(sheet, perWing),
      ],
    };
  }

  if (sheet === "leave") {
    const summary = buildOfficialLeaveBill(month, memberType);
    const perWing = summary.rows.map((row) =>
      consumeTable(
        `Leave bill — ${row.label} — ${monthLabel}`,
        [org],
        [{ ...row, sl: 1 }],
        {
          kind: "leave",
          showPageNo: true,
          showManpower: true,
          remarks: true,
          totals: { ...row, id: "total", sl: 0, label: "Total", pageNo: "" },
        },
      ),
    );
    return {
      month,
      monthLabelBn,
      sheet,
      summary,
      pages: [
        {
          id: "leave-all",
          tables: [
            consumeTable(summary.title, [org], summary.rows, {
              kind: "leave",
              showPageNo: true,
              showManpower: true,
              remarks: true,
              totals: { ...summary.totals, label: "Total" },
            }),
          ],
        },
        ...oneTablePages("leave", perWing),
      ],
    };
  }

  const wings = buildOfficialWingConsume(month, memberType);
  const byWing = membersByWing(month, memberType);
  const camp = buildOfficialCampConsume(month, memberType);
  const admin = wings.rows.find((r) => r.id === "admin");
  const ashkona = wings.rows.filter((r) => r.id !== "admin");
  const hqRows = admin
    ? [{ ...admin, sl: 1, pageNo: "" }]
    : [];

  const filled = (id: string, table: OfficialConsumeTable): OfficialConsumePage[] =>
    table.rows.length ? [{ id, tables: [table] }] : [];

  const pages: OfficialConsumePage[] = [
    ...filled(
      "monthly-all",
      consumeTable(wings.title, [org], wings.rows, {
        showPageNo: true,
        remarks: false,
        totals: { ...wings.totals, label: "Total" },
      }),
    ),
    ...filled(
      "monthly-camp",
      consumeTable(camp.title, [org], camp.rows, {
        showPageNo: false,
        remarks: true,
        totals: { ...camp.totals, label: "Total" },
      }),
    ),
    ...filled(
      "monthly-hq",
      consumeTable(`Consume account by wing — ${monthLabel}`, [org], hqRows, {
        showPageNo: false,
        remarks: true,
      }),
    ),
    ...filled(
      "monthly-ashkona",
      consumeTable(
        `Consume account by wing — ${monthLabel}`,
        [org],
        ashkona.map((row, i) => ({ ...row, sl: i + 1, pageNo: "" })),
        { showPageNo: false, remarks: true },
      ),
    ),
    ...wings.rows.flatMap((row) => {
      const members = byWing.get(row.id) ?? [];
      const pageRows = wingPageRows(row.id, members, { english: true });
      if (!pageRows.length) return [];
      return [
        {
          id: `monthly-pages-${row.id}`,
          tables: [
            consumeTable(
              `Consume account by wing — ${monthLabel} (${row.label})`,
              [org],
              pageRows,
              {
                kind: "consume-pages",
                showPageNo: false,
                remarks: true,
                totals: { ...totalsRow(pageRows), label: "Total" },
              },
            ),
          ],
        },
      ];
    }),
  ];

  return {
    month,
    monthLabelBn,
    sheet: "wings",
    summary: wings,
    pages,
  };
}
