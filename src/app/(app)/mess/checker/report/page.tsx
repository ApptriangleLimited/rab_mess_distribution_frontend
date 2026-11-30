"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  IconAlertTriangle,
  IconChartBar,
  IconCircleCheck,
  IconRefresh,
  IconToolsKitchen2,
} from "@tabler/icons-react";
import { MessTabs } from "@/components/layout/mess-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { PagePane } from "@/components/shared/page-pane";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ListPagination } from "@/components/shared/list-pagination";
import { usePagination } from "@/hooks/use-pagination";
import { useT } from "@/i18n/provider";
import { ApiClientError } from "@/lib/api/client";
import {
  fetchCheckerReport,
  type CheckerMealBar,
  type CheckerReport,
} from "@/lib/api/mess-checker";
import { cn } from "@/lib/utils";

const ALL = "all";

const TONE = {
  breakfast: { bar: "bg-rose-300", fill: "#fda4af", pill: "bg-rose-100 text-rose-700" },
  lunch: { bar: "bg-emerald-300", fill: "#6ee7b7", pill: "bg-emerald-100 text-emerald-700" },
  dinner: { bar: "bg-sky-300", fill: "#7dd3fc", pill: "bg-sky-100 text-sky-700" },
  other: { bar: "bg-violet-300", fill: "#c4b5fd", pill: "bg-violet-100 text-violet-700" },
} as const;

function niceTop(max: number) {
  if (max <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  const fraction = max / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

function shares(bars: CheckerMealBar[]) {
  const used = bars.filter((bar) => bar.meals > 0);
  const total = used.reduce((sum, bar) => sum + bar.meals, 0);
  if (!total) return [];
  const raw = used.map((bar) => (bar.meals / total) * 100);
  const whole = raw.map((value) => Math.floor(value));
  let left = 100 - whole.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - whole[index]! }))
    .sort((a, b) => b.fraction - a.fraction);
  const percents = [...whole];
  for (let step = 0; step < left; step += 1) {
    const slot = order[step % order.length]!;
    percents[slot.index] = (percents[slot.index] ?? 0) + 1;
  }
  return used.map((bar, index) => ({
    ...bar,
    percent: percents[index] ?? 0,
  }));
}

function polar(cx: number, cy: number, radius: number, degrees: number) {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)];
}

function slicePath(start: number, end: number) {
  const span = end - start;
  if (span >= 359.9) return "";
  const [x1, y1] = polar(100, 100, 78, start);
  const [x2, y2] = polar(100, 100, 78, end);
  const large = span > 180 ? 1 : 0;
  return `M 100 100 L ${x1} ${y1} A 78 78 0 ${large} 1 ${x2} ${y2} Z`;
}

export default function CheckerReportPage() {
  const t = useT();
  const [shiftId, setShiftId] = useState("");
  const [report, setReport] = useState<CheckerReport | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (selected: string) => {
    try {
      const next = await fetchCheckerReport(selected);
      setReport(next);
      setError("");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.detail : t("common.loading"));
    }
  }, [t]);

  async function refresh() {
    setRefreshing(true);
    try {
      await load(shiftId);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load(shiftId);
    const poll = window.setInterval(() => void load(shiftId), 20000);
    return () => window.clearInterval(poll);
  }, [load, shiftId]);

  const selected = shiftId || report?.shift_id || "";
  const bars = useMemo(() => {
    const all = report?.meals_per_shift ?? [];
    if (!selected || selected === ALL) return all;
    return all.filter((bar) => bar.id === selected);
  }, [report, selected]);
  const top = niceTop(Math.max(0, ...bars.map((bar) => bar.meals)));
  const ticks = [top, Math.round(top * 0.75), Math.round(top * 0.5), Math.round(top * 0.25), 0];
  const pie = useMemo(() => shares(bars), [bars]);
  const stats = report?.stats;
  const activity = report?.activity ?? [];
  const activityPages = usePagination(activity, selected, 8);

  return (
    <PagePane>
      <PageHeader title={t("mess.checker.reportTitle")} center={<MessTabs />} />
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4 px-1 pb-8">
        <div className="flex items-end gap-2">
          <label className="block min-w-0 flex-1">
            <span className="mb-1.5 block text-sm font-medium text-neutral-700 dark:text-neutral-200">
              {t("mess.checker.colShift")}
            </span>
            <Select value={selected || undefined} onValueChange={setShiftId}>
              <SelectTrigger className="h-12 rounded-2xl bg-white">
                <SelectValue placeholder={t("mess.checker.selectShift")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t("mess.checker.allShifts")}</SelectItem>
                {(report?.shifts ?? []).map((shift) => (
                  <SelectItem key={shift.id} value={shift.id}>
                    {shift.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <Button
            type="button"
            variant="outline"
            className="h-12 shrink-0 rounded-2xl px-4"
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <IconRefresh className={cn("h-4 w-4", refreshing && "animate-spin")} />
            {t("common.refresh")}
          </Button>
        </div>

        {error ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <StatCard
            icon={<IconToolsKitchen2 className="h-5 w-5" />}
            iconClass="bg-emerald-500 text-white"
            value={stats?.planned ?? 0}
            label={t("mess.checker.planned")}
          />
          <StatCard
            icon={<IconChartBar className="h-5 w-5" />}
            iconClass="bg-blue-500 text-white"
            value={stats?.consumptions ?? 0}
            label={t("mess.checker.consumptions")}
          />
          <StatCard
            icon={<IconAlertTriangle className="h-5 w-5" />}
            iconClass="bg-orange-500 text-white"
            value={stats?.duplicates ?? 0}
            label={t("mess.checker.duplicates")}
          />
          <StatCard
            icon={<IconCircleCheck className="h-5 w-5" />}
            iconClass="bg-violet-600 text-white"
            value={stats?.guests ?? 0}
            label={t("mess.checker.guests")}
          />
        </div>

        <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
          <h2 className="text-lg font-bold text-neutral-950 dark:text-white">
            {t("mess.checker.mealsPerShift")}
          </h2>
          {bars.length === 0 ? (
            <p className="py-8 text-center text-sm text-neutral-500">{t("mess.checker.noMeals")}</p>
          ) : (
            <div className="mt-4">
              <div className="flex h-52 gap-2">
                <div className="flex h-full flex-col justify-between text-[11px] tabular-nums text-neutral-400">
                  {ticks.map((tick, index) => (
                    <span key={`${tick}-${index}`}>{tick}</span>
                  ))}
                </div>
                <div
                  className="grid h-full flex-1 items-end gap-3 border-b border-l border-neutral-200 pl-2 dark:border-neutral-800"
                  style={{ gridTemplateColumns: `repeat(${Math.max(bars.length, 1)}, minmax(0, 1fr))` }}
                >
                  {bars.map((bar) => (
                    <div key={bar.id} className="flex h-full items-end">
                      <div
                        className={cn("w-full rounded-t-md", TONE[bar.tone].bar)}
                        style={{
                          height: `${top > 0 ? Math.max(bar.meals > 0 ? 4 : 0, (bar.meals / top) * 100) : 0}%`,
                        }}
                        title={`${bar.name}: ${bar.meals}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div
                className="mt-1 grid gap-3 pl-8"
                style={{ gridTemplateColumns: `repeat(${Math.max(bars.length, 1)}, minmax(0, 1fr))` }}
              >
                {bars.map((bar) => (
                  <p key={`${bar.id}-label`} className="truncate text-center text-[11px] text-neutral-500">
                    {bar.name}
                    <span className="block font-semibold text-neutral-800 dark:text-neutral-200">{bar.meals}</span>
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
          <h2 className="text-lg font-bold text-neutral-950 dark:text-white">
            {t("mess.checker.shiftDistribution")}
          </h2>
          {pie.length === 0 ? (
            <p className="py-8 text-center text-sm text-neutral-500">{t("mess.checker.noMeals")}</p>
          ) : (
            <div className="mx-auto mt-2 max-w-[280px]">
              <svg viewBox="0 0 200 200" className="h-auto w-full" role="img">
                {pie.length === 1 ? (
                  <circle cx="100" cy="100" r="78" fill={TONE[pie[0]!.tone].fill} />
                ) : (
                  pie.map((slice, index) => {
                    const start = pie
                      .slice(0, index)
                      .reduce((sum, item) => sum + item.percent * 3.6, 0);
                    const end = start + slice.percent * 3.6;
                    const path = slicePath(start, end);
                    return path ? (
                      <path key={slice.id} d={path} fill={TONE[slice.tone].fill} />
                    ) : null;
                  })
                )}
                {pie.map((slice, index) => {
                  const start = pie
                    .slice(0, index)
                    .reduce((sum, item) => sum + item.percent * 3.6, 0);
                  const mid = start + (slice.percent * 3.6) / 2;
                  const [x, y] = polar(100, 100, pie.length === 1 ? 0 : 42, mid);
                  return (
                    <g key={`${slice.id}-label`}>
                      <rect x={x - 22} y={y - 16} width="44" height="14" rx="7" fill={TONE[slice.tone].fill} />
                      <text x={x} y={y - 6} textAnchor="middle" fontSize="8" fontWeight="700" fill="#14532d">
                        {slice.percent}%
                      </text>
                      <text x={x} y={y + 10} textAnchor="middle" fontSize="9" fontWeight="700" fill="#111827">
                        {slice.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-base font-semibold text-neutral-800 dark:text-neutral-100">
            {t("mess.checker.recentActivity")}
          </h2>
          {activity.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-neutral-200 px-3 py-6 text-center text-sm text-neutral-500">
              {t("mess.checker.noActivity")}
            </p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {activityPages.pageItems.map((row, index) => (
                  <li
                    key={`${row.at}-${row.name}-${index}`}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-950"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-neutral-950 dark:text-white">{row.name}</p>
                      <p className="text-xs text-neutral-500">{row.at}</p>
                    </div>
                    {row.shift_name ? (
                      <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", TONE[row.tone].pill)}>
                        {row.shift_name}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              <ListPagination
                page={activityPages.page}
                totalPages={activityPages.totalPages}
                total={activityPages.total}
                from={activityPages.from}
                to={activityPages.to}
                onPageChange={activityPages.setPage}
                className="mt-2 rounded-2xl border border-neutral-200 bg-white px-3 dark:border-neutral-800 dark:bg-neutral-950"
              />
            </>
          )}
        </section>
      </div>
    </PagePane>
  );
}

function StatCard({
  icon,
  iconClass,
  value,
  label,
}: {
  icon: ReactNode;
  iconClass: string;
  value: number;
  label: string;
}) {
  return (
    <div className="rounded-2xl bg-sky-50 px-3 py-4 dark:bg-sky-950/40">
      <div className="flex items-start justify-between gap-2">
        <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", iconClass)}>{icon}</span>
        <p className="text-2xl font-bold tabular-nums text-neutral-950 dark:text-white">{value}</p>
      </div>
      <p className="mt-3 text-center text-sm text-neutral-600 dark:text-neutral-300">{label}</p>
    </div>
  );
}
