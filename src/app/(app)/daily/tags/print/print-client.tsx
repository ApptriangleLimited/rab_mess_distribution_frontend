"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  IconArrowLeft,
  IconDownload,
  IconPrinter,
  IconTableExport,
} from "@tabler/icons-react";
import { PageHeader } from "@/components/shared/page-header";
import { PagePane } from "@/components/shared/page-pane";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadingScreen } from "@/components/shared/loading-screen";
import { MonthRegisterPrint } from "@/components/daily/month-register-print";
import { Button } from "@/components/ui/button";
import { useDailyCockpit } from "@/hooks/use-daily-cockpit";
import { useStore } from "@/hooks/use-store";
import { isDailyApiEnabled } from "@/lib/api/mode";
import {
  dateInMonth,
  daysInMonth,
  eachISODate,
  formatMonthLong,
  parseMonthInput,
} from "@/lib/date";
import { wingPrintOrder } from "@/lib/daily-register-wings";
import { downloadDailyRegisterPdf } from "@/lib/download-daily-register-pdf";
import { downloadDailyTagExcel } from "@/lib/download-daily-tag-excel";
import { printLetterElement } from "@/lib/print-letter-pdf";
import { buildDailyRegisterFromCells } from "@/lib/reports";
import { projectRangeCarry } from "@/lib/store/assignments";
import { dailyRosterVisible } from "@/lib/store/daily";
import { compareUsers, isCockpitMember } from "@/lib/store/users";
import { memberMatchesWingFilter } from "@/lib/store/org-options";
import type { MemberType, UserStatus } from "@/lib/types";
import { useT } from "@/i18n/provider";

export default function DailyRegisterPrintClient() {
  const t = useT();
  const apiOn = isDailyApiEnabled();
  const state = useStore();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const printRef = useRef<HTMLDivElement>(null);
  const tagPrintRef = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(false);
  const [tagPrinting, setTagPrinting] = useState(false);

  const month = parseMonthInput(searchParams.get("month") ?? "");
  const dateFrom = searchParams.get("from") ?? "";
  const dateTo = searchParams.get("to") ?? "";
  const excelTag = (searchParams.get("tag") ?? "").trim().toUpperCase();
  const q = searchParams.get("q") ?? "";
  const rank = searchParams.get("rank") ?? "all";
  const wing = searchParams.get("wing") ?? "all";
  const statusParam = searchParams.get("status");
  const memberStatus: UserStatus = statusParam === "0" ? "0" : "1";
  const typeParam = searchParams.get("member_type") ?? "all";
  const memberType: MemberType | "all" =
    typeParam === "new" ||
    typeParam === "attached" ||
    typeParam === "permanent" ||
    typeParam === "guest" ||
    typeParam === "civilian"
      ? typeParam
      : "all";
  const dayCount = daysInMonth(month);
  const loadFrom = dateFrom.trim() || dateInMonth(month, 1);
  const loadTo = dateTo.trim() || dateInMonth(month, dayCount);

  const cockpit = useDailyCockpit({
    dateFrom: loadFrom,
    dateTo: loadTo,
    q,
    rank,
    wing,
    memberType,
    status: memberStatus,
  });

  /** Active switch lists status=1 only. Inactive switch lists tagged status=0. */
  const demoUsers = useMemo(() => {
    const query = q.trim().toLowerCase();
    const dates = eachISODate(loadFrom, loadTo);
    const tagged = new Set(
      state.assignments
        .filter((row) => row.tag && row.date >= loadFrom && row.date <= loadTo)
        .map((row) => row.user_id),
    );
    return state.users
      .filter((u) => {
        if (u.approval_status !== "approved") return false;
        if (!isCockpitMember(u)) return false;
        if (!dailyRosterVisible(u, dates, tagged.has(u.id), memberStatus))
          return false;
        if (memberType !== "all" && u.member_type !== memberType) return false;
        if (rank !== "all" && u.rank !== rank) return false;
        if (wing !== "all" && !memberMatchesWingFilter(u.wing, wing))
          return false;
        if (!query) return true;
        return [u.name, u.personal_id, u.rab_id, u.rfid, u.phone, u.wing, u.rank]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort(compareUsers);
  }, [
    state.users,
    state.assignments,
    q,
    rank,
    wing,
    memberType,
    memberStatus,
    loadFrom,
    loadTo,
  ]);

  const users = apiOn ? cockpit.users : demoUsers;
  const loading = apiOn && cockpit.loading;

  const columnDates = useMemo(() => {
    const from = dateFrom.trim();
    const to = dateTo.trim();
    if (from && to) return eachISODate(from, to);
    if (from) return [from];
    if (to) return [to];
    return Array.from({ length: dayCount }, (_, i) =>
      dateInMonth(month, i + 1),
    );
  }, [month, dayCount, dateFrom, dateTo]);

  const dayNumbers = useMemo(
    () => columnDates.map((d) => Number(d.slice(8, 10))),
    [columnDates],
  );

  const printRows = useMemo(() => {
    if (apiOn) {
      return buildDailyRegisterFromCells(columnDates, users, cockpit.cells).rows;
    }
    const projected = projectRangeCarry(
      users,
      columnDates,
      state.assignments,
      state.suppressed_carries ?? [],
    );
    return buildDailyRegisterFromCells(
      columnDates,
      users,
      projected.map((row) => ({
        member_id: row.user_id,
        date: row.date,
        tag: row.tag,
        source: row.id.startsWith("carry|") ? "carry" : "stored",
        trg_tone: row.trg_tone,
        wr_code: row.wr_code,
      })),
    ).rows;
  }, [
    apiOn,
    columnDates,
    users,
    cockpit.cells,
    state.assignments,
    state.suppressed_carries,
  ]);

  const tagRows = useMemo(() => {
    if (!excelTag) return [];
    return printRows.filter((row) =>
      row.days.some((day) => String(day).toUpperCase() === excelTag),
    );
  }, [printRows, excelTag]);

  const backHref = useMemo(() => {
    const params = new URLSearchParams();
    params.set("month", month);
    if (dateFrom) params.set("from", dateFrom);
    if (dateTo) params.set("to", dateTo);
    if (q.trim()) params.set("q", q.trim());
    if (rank !== "all") params.set("rank", rank);
    if (wing !== "all") params.set("wing", wing);
    const board = pathname.startsWith("/admin/")
      ? "/admin/daily-rr"
      : "/daily/tags";
    return `${board}?${params.toString()}`;
  }, [pathname, month, dateFrom, dateTo, q, rank, wing]);

  const monthLabel = formatMonthLong(month);
  const canAct = printRows.length > 0 && dayNumbers.length > 0;
  const pdfFilename = `attendance-register-${month}.pdf`;

  const pdfArgs = {
    month,
    dayNumbers,
    rows: printRows,
    filename: pdfFilename,
    coverTitle: "Attendance Register",
    sheetTitle: `Attendance Register — ${monthLabel}`,
    pageOf: (page: number, total: number) => `Page ${page} of ${total}`,
    signLabel: "Daily SI",
    wingSerial: wingPrintOrder(),
  };

  function onDownload() {
    if (!canAct) return;
    downloadDailyRegisterPdf(pdfArgs);
  }

  function onDownloadExcel() {
    if (!canAct) return;
    downloadDailyTagExcel({
      month,
      dayNumbers,
      rows: printRows,
      filename: `attendance-register-${month}.xls`,
      sheetTitle: `Attendance Register — ${monthLabel}`,
      signLabel: "Daily SI",
      wingSerial: wingPrintOrder(),
    });
  }

  async function onPrint() {
    const el = printRef.current;
    if (!el || !canAct) return;
    setPrinting(true);
    try {
      await printLetterElement(
        el,
        pdfFilename,
        "landscape",
        { skipInlineStyles: true, preserveColors: true },
      );
    } finally {
      setPrinting(false);
    }
  }

  async function onPrintTagMembers() {
    const el = tagPrintRef.current;
    if (!el || !excelTag || tagRows.length === 0) return;
    setTagPrinting(true);
    try {
      await printLetterElement(el, `${excelTag} member print.pdf`, "landscape", {
        skipInlineStyles: true,
        preserveColors: true,
      });
    } finally {
      setTagPrinting(false);
    }
  }

  return (
    <PagePane className="gap-4">
      <div className="no-print">
        <PageHeader
          title={t("pages.dailyRegisterPrint.title")}
          subtitle={t("pages.dailyRegisterPrint.subtitle", {
            month: monthLabel,
            count: printRows.length,
          })}
          leading={
            <Button asChild variant="outline" size="sm" className="rounded-xl">
              <Link href={backHref}>
                <IconArrowLeft className="h-4 w-4" />
                {t("common.back")}
              </Link>
            </Button>
          }
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-lg"
                disabled={!canAct}
                onClick={onDownloadExcel}
              >
                <IconTableExport className="h-3.5 w-3.5" />
                {t("daily.exportExcel")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-lg"
                disabled={!canAct}
                onClick={onDownload}
              >
                <IconDownload className="h-3.5 w-3.5" />
                {t("daily.exportPdf")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="cta"
                className="rounded-xl"
                disabled={!canAct || printing}
                onClick={() => void onPrint()}
              >
                <IconPrinter className="h-4 w-4" />
                {printing ? t("common.loading") : t("mess.print")}
              </Button>
              {excelTag ? (
                <Button
                  type="button"
                  size="sm"
                  variant="cta"
                  className="rounded-xl"
                  disabled={tagRows.length === 0 || tagPrinting}
                  onClick={() => void onPrintTagMembers()}
                >
                  <IconPrinter className="h-4 w-4" />
                  {tagPrinting
                    ? t("common.loading")
                    : t("daily.tagMemberPrint", { tag: excelTag })}
                </Button>
              ) : null}
            </>
          }
        />
      </div>

      {loading ? (
        <LoadingScreen />
      ) : !users.length ? (
        <EmptyState title={t("daily.emptyTags")} />
      ) : !dayNumbers.length ? (
        <EmptyState title={t("common.noResults")} />
      ) : (
        <div className="overflow-x-auto">
          <MonthRegisterPrint
            ref={printRef}
            month={month}
            dayNumbers={dayNumbers}
            rows={printRows}
            preview
          />
          {excelTag && tagRows.length > 0 ? (
            <div className="pointer-events-none absolute left-[-10000px] top-0 w-[1400px]">
              <MonthRegisterPrint
                ref={tagPrintRef}
                month={month}
                dayNumbers={dayNumbers}
                rows={tagRows}
              />
            </div>
          ) : null}
        </div>
      )}
    </PagePane>
  );
}
