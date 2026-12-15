import {
  groupRegisterRowsByWing,
  wingPrintOrder,
} from "@/lib/daily-register-wings";
import { formatMonthLong } from "@/lib/date";
import { downloadExcelSheets, type ExcelSheetSpec } from "@/lib/excel";
import type { LedgerRow } from "@/lib/reports";

export type DailyRegisterExcelArgs = {
  month: string;
  /** Calendar day numbers as column headers (1-based). */
  dayNumbers: number[];
  /** `row.days` length must match `dayNumbers`. */
  rows: LedgerRow[];
  filename?: string;
  sheetTitle?: string;
  signLabel?: string;
  wingSerial?: string[];
};

function sheetName(name: string, index: number, used: Set<string>) {
  const clean = name.replace(/[:\\/?*[\]]/g, " ").trim() || `Wing ${index + 1}`;
  let base = clean.slice(0, 31);
  if (used.has(base)) {
    const suffix = ` ${index + 1}`;
    base = `${clean.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
  }
  used.add(base);
  return base;
}

/** Attendance register workbook in the same grid as the Daily RR PDF. */
export function downloadDailyTagExcel({
  month,
  dayNumbers,
  rows,
  filename,
  sheetTitle,
  signLabel = "Daily SI",
  wingSerial = wingPrintOrder(),
}: DailyRegisterExcelArgs) {
  const monthLabel = formatMonthLong(month);
  const title = sheetTitle ?? `Attendance Register — ${monthLabel}`;
  const headers = [
    "No.",
    "Personal no",
    "Rank",
    "Name",
    ...dayNumbers.map(String),
  ];
  const blocks = groupRegisterRowsByWing(rows, wingSerial);
  const used = new Set<string>();
  const sheets: ExcelSheetSpec[] = (
    blocks.length
      ? blocks
      : [{ key: "register", label: "Attendance Register", rows: [] }]
  ).map((block, index) => ({
    name: sheetName(block.label, index, used),
    titles: [
      { text: block.label, role: "title" as const },
      { text: "SRB Forces Headquarters", role: "meta" as const },
      { text: title, role: "meta" as const },
    ],
    headers,
    rows: [
      ...block.rows.map((row, i) => [
        String(i + 1),
        row.user.personal_id || "—",
        row.user.rank,
        row.user.name,
        ...row.days.map((tag) => String(tag ?? "").trim()),
      ]),
      [],
      ["", signLabel],
      ["", block.label],
    ],
  }));

  downloadExcelSheets(
    filename ?? `attendance-register-${month}.xls`,
    sheets,
  );
}
