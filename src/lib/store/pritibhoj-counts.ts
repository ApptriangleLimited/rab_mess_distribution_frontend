import { canonicalWingName, isNewMemberBranch } from "@/lib/constants";
import { todayISO } from "@/lib/date";
import {
  absenceFieldForTag,
  categoryIdForRank,
  isDadCategory,
  isManualPresentWing,
  isManpowerCountableMember,
  isOfficerCategory,
} from "@/lib/manpower-report";
import {
  finalizePritibhojRow,
  isPritibhojAdminMainRow,
  pritibhojAdminLookupWings,
  pritibhojLookupWings,
  pritibhojWingDef,
} from "@/lib/pritibhoj-demo";
import { readPritibhojCell } from "@/lib/pritibhoj-roster";
import { isForm1RankColumn } from "@/lib/rank-labels";
import { canAssignOnDate } from "@/lib/store/daily";
import { listAuthorized, memberMatchesWingFilter } from "@/lib/store/org-options";
import { registerCountedTag } from "@/lib/store/register-totals";
import { getState } from "@/lib/store";
import { strengthCategoryForRank } from "@/lib/strength-report";
import {
  compareUsersByRankSerial,
  isCockpitMember,
} from "@/lib/store/users";
import type { AuthorizedStrength } from "@/lib/types";
import type {
  DailyAssignment,
  DailyTag,
  PritibhojBucket,
  PritibhojColumn,
  PritibhojRoster,
  PritibhojRow,
  PritibhojSheetId,
  User,
} from "@/lib/types";

export type PritibhojCountCtx = {
  users: User[];
  assignments: DailyAssignment[];
  suppressed_carries?: string[];
};

export type PritibhojWingCounts = {
  dad: number;
  others: number;
  civilian: number;
  nonMuslim: number;
};

type FeastBucket = "officer" | "dad" | "others" | "civilian";

function emptyFeastCounts(): Record<FeastBucket, number> {
  return { officer: 0, dad: 0, others: 0, civilian: 0 };
}

function form1Categories(): AuthorizedStrength[] {
  return listAuthorized().filter((cat) => isForm1RankColumn(cat.label));
}

function feastBucketForCategory(cat: AuthorizedStrength): FeastBucket {
  if (isOfficerCategory(cat)) return "officer";
  if (isDadCategory(cat)) return "dad";
  if (strengthCategoryForRank(cat.label) === "civil") return "civilian";
  return "others";
}

function categoryForUser(
  user: User,
  categories: AuthorizedStrength[],
): AuthorizedStrength | null {
  const id = categoryIdForRank(user.rank, categories);
  if (!id) return null;
  return categories.find((cat) => cat.id === id) ?? null;
}

/** Same person the manpower report keeps in উপস্থিত: permanent (or the new-member row), with a cockpit tag that is not an absence column. */
function isPritibhojPresent(
  user: User,
  date: string,
  ctx: PritibhojCountCtx,
  today: string,
): boolean {
  const onNewMemberRow =
    user.member_type === "new" && isNewMemberBranch(user.wing);
  if (!isManpowerCountableMember(user) && !onNewMemberRow) return false;
  if (user.approval_status !== "approved" || user.status !== "1") return false;
  if (!canAssignOnDate(user, date)) return false;
  const tag = projectedCockpitTag(user, date, ctx, today);
  if (!tag) return false;
  return absenceFieldForTag(tag) == null;
}

function storedWingCount(
  day: Record<string, Record<string, number>> | undefined,
  wing: string,
  categoryId: string,
): number | undefined {
  if (!day) return undefined;
  const exact = day[wing]?.[categoryId];
  if (typeof exact === "number" && Number.isFinite(exact)) return exact;
  const key = wing.trim().toLowerCase();
  for (const [name, cats] of Object.entries(day)) {
    if (name.trim().toLowerCase() !== key) continue;
    const n = cats?.[categoryId];
    if (typeof n === "number" && Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Wing key the manpower sheet uses for a typed উপস্থিত / প্রাপ্ত cell. */
function manpowerWingKey(user: User, sheetWing: string): string {
  if (isPritibhojAdminMainRow(sheetWing)) return "Admin";
  const targets = pritibhojWingDef(sheetWing)?.wings ?? [];
  const own = canonicalWingName(user.wing).toLowerCase();
  const exact = targets.find(
    (target) => canonicalWingName(target).toLowerCase() === own,
  );
  if (exact) return exact;
  for (const target of targets) {
    if (memberMatchesWingFilter(user.wing, target)) return target;
  }
  return targets[0] ?? sheetWing;
}

function storedOrStrength(
  day: Record<string, Record<string, number>> | undefined,
  wing: string,
  categoryId: string,
  strengthId: string | null,
): number | undefined {
  return (
    storedWingCount(day, wing, categoryId) ??
    (strengthId ? storedWingCount(day, wing, strengthId) : undefined)
  );
}

/**
 * Difference between the manpower sheet's উপস্থিত (after typed cells) and
 * the cockpit present count. Zero when nobody has typed over that wing.
 */
function presentCountDelta(
  date: string,
  sheetWing: string,
  ctx: PritibhojCountCtx,
  today: string,
  categories: AuthorizedStrength[],
): Record<FeastBucket, number> {
  const delta = emptyFeastCounts();
  if (!date || pritibhojWingDef(sheetWing)?.tag) return delta;
  const state = getState();
  const byWing = new Map<string, Map<string, { held: number; absent: number }>>();
  for (const user of ctx.users) {
    if (!matchesPritibhojWing(user, date, sheetWing, ctx, today)) continue;
    const onNewMemberRow =
      user.member_type === "new" && isNewMemberBranch(user.wing);
    if (!isManpowerCountableMember(user) && !onNewMemberRow) continue;
    if (user.approval_status !== "approved" || user.status !== "1") continue;
    if (!canAssignOnDate(user, date)) continue;
    const tag = projectedCockpitTag(user, date, ctx, today);
    if (!tag) continue;
    const cat = categoryForUser(user, categories);
    if (!cat) continue;
    const wing = manpowerWingKey(user, sheetWing);
    let cats = byWing.get(wing);
    if (!cats) {
      cats = new Map();
      byWing.set(wing, cats);
    }
    const row = cats.get(cat.id) ?? { held: 0, absent: 0 };
    row.held += 1;
    if (absenceFieldForTag(tag)) row.absent += 1;
    cats.set(cat.id, row);
  }

  const wings = new Set<string>(byWing.keys());
  for (const wing of pritibhojWingDef(sheetWing)?.wings ?? []) wings.add(wing);
  if (isPritibhojAdminMainRow(sheetWing)) wings.add("Admin");

  const report = emptyFeastCounts();
  const cockpit = emptyFeastCounts();
  for (const wing of wings) {
    const manual = isManualPresentWing(wing);
    const cats = byWing.get(wing) ?? new Map();
    for (const cat of categories) {
      const bucket = feastBucketForCategory(cat);
      const member = cats.get(cat.id) ?? { held: 0, absent: 0 };
      const strengthId = strengthCategoryForRank(cat.label);
      const allow = manual || bucket === "officer" || bucket === "dad";
      let held = member.held;
      let absent = member.absent;
      if (allow) {
        const heldO = storedOrStrength(
          state.manpower_held?.[date],
          wing,
          cat.id,
          strengthId,
        );
        const absentO = storedOrStrength(
          state.manpower_absent?.[date],
          wing,
          cat.id,
          strengthId,
        );
        if (heldO != null) held = heldO;
        if (absentO != null) absent = absentO;
      }
      let present = Math.max(0, held - absent);
      cockpit[bucket] += Math.max(0, member.held - member.absent);
      if (allow) {
        const presentO = storedOrStrength(
          state.manpower_present?.[date],
          wing,
          cat.id,
          strengthId,
        );
        if (presentO != null) present = presentO;
      }
      report[bucket] += present;
    }
  }
  for (const bucket of Object.keys(delta) as FeastBucket[]) {
    delta[bucket] = report[bucket] - cockpit[bucket];
  }
  return delta;
}

function sheetWingLabels(sheetWing: string): string[] {
  return isPritibhojAdminMainRow(sheetWing)
    ? pritibhojAdminLookupWings()
    : pritibhojLookupWings(sheetWing);
}

/** Member wing belongs to this sheet row, including child / related catalog wings. */
function matchesRelatedWing(userWing: string, sheetWing: string): boolean {
  const key = `${userWing}\0${sheetWing}`;
  const hit = wingMatchCache.get(key);
  if (hit !== undefined) return hit;
  const ok = sheetWingLabels(sheetWing).some((label) =>
    memberMatchesWingFilter(userWing, label),
  );
  wingMatchCache.set(key, ok);
  return ok;
}

type DayScan = {
  assignByUser: Map<string, DailyAssignment>;
  suppressed: Set<string>;
};

const dayScans = new WeakMap<PritibhojCountCtx, Map<string, DayScan>>();
const wingMatchCache = new Map<string, boolean>();

function dayScan(ctx: PritibhojCountCtx, date: string): DayScan {
  let byDate = dayScans.get(ctx);
  if (!byDate) {
    byDate = new Map();
    dayScans.set(ctx, byDate);
  }
  const cached = byDate.get(date);
  if (cached) return cached;
  const assignByUser = new Map<string, DailyAssignment>();
  for (const row of ctx.assignments) {
    if (row.date === date) assignByUser.set(row.user_id, row);
  }
  const suppressed = new Set<string>();
  const suffix = `|${date}`;
  for (const key of ctx.suppressed_carries ?? []) {
    if (key.endsWith(suffix)) suppressed.add(key.slice(0, -suffix.length));
  }
  const scan = { assignByUser, suppressed };
  byDate.set(date, scan);
  return scan;
}

function assignmentOnDate(
  ctx: PritibhojCountCtx,
  userId: string,
  date: string,
): DailyAssignment | null {
  return dayScan(ctx, date).assignByUser.get(userId) ?? null;
}

function isCarrySuppressed(
  ctx: PritibhojCountCtx,
  userId: string,
  date: string,
): boolean {
  return dayScan(ctx, date).suppressed.has(userId);
}

/** Same tag Daily RR totals use for a member on `date`. */
export function projectedCockpitTag(
  user: User,
  date: string,
  ctx: PritibhojCountCtx,
  today = todayISO(),
): DailyTag | "" {
  return registerCountedTag(
    user,
    date,
    assignmentOnDate(ctx, user.id, date)?.tag,
    isCarrySuppressed(ctx, user.id, date),
    today,
  );
}

/** Same people Daily RR lists: approved, active, cockpit, assignable that day. */
function isOnDailyRr(user: User, date: string): boolean {
  return (
    user.approval_status === "approved" &&
    user.status === "1" &&
    isCockpitMember(user) &&
    canAssignOnDate(user, date)
  );
}

function isIslam(religion: string): boolean {
  return religion.trim().toLowerCase() === "islam";
}

function matchesPritibhojWing(
  user: User,
  date: string,
  sheetWing: string,
  ctx: PritibhojCountCtx,
  today: string,
) {
  const def = pritibhojWingDef(sheetWing);
  if (def?.tag) {
    return projectedCockpitTag(user, date, ctx, today) === def.tag;
  }
  return matchesRelatedWing(user.wing, sheetWing);
}

type AutoBuckets = {
  officer: User[];
  dad: User[];
  others: User[];
  civilian: User[];
  nonMuslim: User[];
};

function pushFeastBucket(
  buckets: AutoBuckets,
  cat: AuthorizedStrength,
  user: User,
) {
  const bucket = feastBucketForCategory(cat);
  buckets[bucket].push(user);
}

function autoBucketUsers(
  date: string,
  wing: string,
  ctx: PritibhojCountCtx,
  today: string,
): AutoBuckets {
  const key = wing.trim();
  const empty: AutoBuckets = {
    officer: [],
    dad: [],
    others: [],
    civilian: [],
    nonMuslim: [],
  };
  if (!key) return empty;
  const specialTag = pritibhojWingDef(key)?.tag;
  const categories = form1Categories();

  for (const user of ctx.users) {
    if (!matchesPritibhojWing(user, date, key, ctx, today)) continue;
    if (specialTag) {
      if (!isOnDailyRr(user, date)) continue;
    } else if (!isPritibhojPresent(user, date, ctx, today)) {
      continue;
    }
    const cat = categoryForUser(user, categories);
    if (!cat) continue;
    pushFeastBucket(empty, cat, user);
  }

  return empty;
}

function applyCellList(
  auto: User[],
  removed: string[],
  added: string[],
  byId: Map<string, User>,
): User[] {
  const drop = new Set(removed);
  const seen = new Set<string>();
  const out: User[] = [];
  for (const user of auto) {
    if (drop.has(user.id) || seen.has(user.id)) continue;
    seen.add(user.id);
    out.push(user);
  }
  for (const id of added) {
    if (drop.has(id) || seen.has(id)) continue;
    const user = byId.get(id);
    if (!user) continue;
    seen.add(id);
    out.push(user);
  }
  out.sort(compareUsersByRankSerial);
  return out;
}

export type PritibhojWingLists = Record<PritibhojBucket, User[]> & {
  officerManaged: boolean;
  azadHallManaged: boolean;
  azadHallDistManaged: boolean;
};

export function pritibhojWingMemberLists(
  date: string,
  wing: string,
  ctx: PritibhojCountCtx,
  roster: PritibhojRoster | undefined,
  sheet: PritibhojSheetId,
  today = todayISO(),
): PritibhojWingLists {
  const byId = new Map(ctx.users.map((user) => [user.id, user]));
  const auto = autoBucketUsers(date, wing, ctx, today);
  const cell = (bucket: PritibhojBucket) =>
    readPritibhojCell(roster, sheet, wing, bucket);
  const officer = cell("officer");
  const azadHall = cell("azadHall");
  const azadHallDist = cell("azadHallDist");
  const dad = cell("dad");
  const others = cell("others");
  const civilian = cell("civilian");
  const nonMuslim = cell("nonMuslim");
  const officerList = applyCellList(
    auto.officer,
    officer.removed,
    officer.added,
    byId,
  );
  const dadList = applyCellList(auto.dad, dad.removed, dad.added, byId);
  const othersList = applyCellList(auto.others, others.removed, others.added, byId);
  const nonMuslimAuto = [...dadList, ...othersList].filter((user) => {
    const religion = user.religion?.trim() ?? "";
    return Boolean(religion) && !isIslam(religion);
  });
  return {
    officer: officerList,
    dad: dadList,
    azadHall: applyCellList([], azadHall.removed, azadHall.added, byId),
    others: othersList,
    civilian: applyCellList(auto.civilian, civilian.removed, civilian.added, byId),
    nonMuslim: applyCellList(
      nonMuslimAuto,
      nonMuslim.removed,
      nonMuslim.added,
      byId,
    ),
    azadHallDist: applyCellList(
      [],
      azadHallDist.removed,
      azadHallDist.added,
      byId,
    ),
    officerManaged: officer.managed === true,
    azadHallManaged: azadHall.managed === true,
    azadHallDistManaged: azadHallDist.managed === true,
  };
}

function uniqueUsers(groups: User[][]): User[] {
  const seen = new Set<string>();
  const out: User[] = [];
  for (const group of groups) {
    for (const user of group) {
      if (seen.has(user.id)) continue;
      seen.add(user.id);
      out.push(user);
    }
  }
  return out;
}

export function pritibhojColumnMembersFromLists(
  column: PritibhojColumn,
  lists: PritibhojWingLists,
): User[] {
  const azadIds = new Set(lists.azadHall.map((user) => user.id));
  const distribution = lists.azadHallManaged
    ? lists.dad.filter((user) => !azadIds.has(user.id))
    : lists.dad;
  const totalPeople = uniqueUsers([lists.others, lists.civilian, lists.nonMuslim]);
  const distIds = new Set(lists.azadHallDist.map((user) => user.id));
  const distribution2 = lists.azadHallDistManaged
    ? totalPeople.filter((user) => !distIds.has(user.id))
    : totalPeople;
  switch (column) {
    case "officer":
      return lists.officer;
    case "dad":
      return lists.dad;
    case "azadHall":
      return lists.azadHall;
    case "distribution":
      return distribution;
    case "others":
      return lists.others;
    case "civilian":
      return lists.civilian;
    case "nonMuslim":
      return lists.nonMuslim;
    case "total":
      return totalPeople;
    case "azadHallDist":
      return lists.azadHallDist;
    case "distribution2":
      return distribution2;
    case "totalDistribution":
      return uniqueUsers([distribution, distribution2]);
  }
}

export function pritibhojColumnMembers(
  date: string,
  wing: string,
  column: PritibhojColumn,
  ctx: PritibhojCountCtx,
  roster: PritibhojRoster | undefined,
  sheet: PritibhojSheetId,
): User[] {
  return pritibhojColumnMembersFromLists(
    column,
    pritibhojWingMemberLists(date, wing, ctx, roster, sheet),
  );
}

export function pritibhojSheetColumnMembers(
  date: string,
  rows: PritibhojRow[],
  column: PritibhojColumn,
  ctx: PritibhojCountCtx,
  roster: PritibhojRoster | undefined,
  sheet: PritibhojSheetId,
): User[] {
  return uniqueUsers(
    rows.map((row) =>
      pritibhojColumnMembers(date, row.wing, column, ctx, roster, sheet),
    ),
  );
}

export function pritibhojBucketsHolding(
  date: string,
  wing: string,
  ctx: PritibhojCountCtx,
  roster: PritibhojRoster | undefined,
  sheet: PritibhojSheetId,
  memberId: string,
  buckets: PritibhojBucket[],
): PritibhojBucket[] {
  const lists = pritibhojWingMemberLists(date, wing, ctx, roster, sheet);
  return buckets.filter((bucket) =>
    lists[bucket].some((user) => user.id === memberId),
  );
}

export function memberFitsPritibhojBucket(
  user: User,
  bucket: PritibhojBucket,
): boolean {
  if (user.approval_status !== "approved") return false;
  const cat = categoryForUser(user, form1Categories());
  const feast = cat ? feastBucketForCategory(cat) : null;
  switch (bucket) {
    case "dad":
    case "azadHall":
      return feast === "dad";
    case "others":
      return feast === "others";
    case "civilian":
      return feast === "civilian";
    case "officer":
      return feast === "officer";
    case "nonMuslim": {
      const religion = user.religion?.trim() ?? "";
      return Boolean(religion) && !isIslam(religion);
    }
    case "azadHallDist":
      return true;
  }
}

function withTypedPresent(count: number, delta: number): number {
  return Math.max(0, count + delta);
}

export function pritibhojWingCounts(
  date: string,
  wing: string,
  ctx: PritibhojCountCtx,
  today = todayISO(),
): PritibhojWingCounts {
  const lists = pritibhojWingMemberLists(date, wing, ctx, undefined, "main", today);
  const delta = presentCountDelta(date, wing, ctx, today, form1Categories());
  return {
    dad: withTypedPresent(lists.dad.length, delta.dad),
    others: withTypedPresent(lists.others.length, delta.others),
    civilian: withTypedPresent(lists.civilian.length, delta.civilian),
    nonMuslim: lists.nonMuslim.length,
  };
}

export function applyPritibhojLookups(
  rows: PritibhojRow[],
  date: string,
  ctx: PritibhojCountCtx,
  roster?: PritibhojRoster,
  sheet: PritibhojSheetId = "main",
): PritibhojRow[] {
  return rows.map((row) => {
    const lists = pritibhojWingMemberLists(date, row.wing, ctx, roster, sheet);
    const delta = presentCountDelta(
      date,
      row.wing,
      ctx,
      todayISO(),
      form1Categories(),
    );
    return finalizePritibhojRow({
      ...row,
      dad: withTypedPresent(lists.dad.length, delta.dad),
      others: withTypedPresent(lists.others.length, delta.others),
      civilian: withTypedPresent(lists.civilian.length, delta.civilian),
      nonMuslim: lists.nonMuslim.length,
      officer: lists.officerManaged
        ? lists.officer.length
        : withTypedPresent(lists.officer.length, delta.officer),
      azadHall: lists.azadHallManaged ? lists.azadHall.length : row.azadHall,
      azadHallDist: lists.azadHallDistManaged
        ? lists.azadHallDist.length
        : row.azadHallDist,
    });
  });
}

export function applyPritibhojInputLookups<
  T extends {
    date: string;
    main_rows: PritibhojRow[];
    admin_rows: PritibhojRow[];
    roster?: PritibhojRoster;
  },
>(input: T, ctx: PritibhojCountCtx): T {
  return {
    ...input,
    main_rows: applyPritibhojLookups(
      input.main_rows,
      input.date,
      ctx,
      input.roster,
      "main",
    ),
    admin_rows: applyPritibhojLookups(
      input.admin_rows,
      input.date,
      ctx,
      input.roster,
      "admin",
    ),
  };
}
