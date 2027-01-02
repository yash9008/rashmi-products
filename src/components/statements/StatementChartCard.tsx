import * as React from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  formatDisplayDate,
  formatINR,
  formatShortDate,
  formatWeekdayShort,
} from "@/lib/format";
import type {
  AvailableMonthSummary,
  DayRecord,
  DaySummary,
  MonthlyStatement,
  UdhariOrder,
} from "@/types/ledger";
import {
  buildBilledByDate,
  buildCumulativeSeries,
  scopedExpenses,
  scopedIncome,
  scopedNet,
  UPI_OUT_SEGMENT_CLASS,
  type ChannelScope,
  type StatementChartMode,
} from "./helpers";

interface StatementChartCardProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  todayISO: string;
  daysByDate: Record<string, DayRecord>;
  udhariOrders: UdhariOrder[];
  periodLabel: string;
  fallbackMonth: AvailableMonthSummary | null;
  showEmptyMonthBanner: boolean;
  onSelectMonth: (yearMonth: string) => void;
  onAuditDate: (date: string) => void;
}

const CHART_MODES: Array<{ value: StatementChartMode; label: string }> = [
  { value: "flow", label: "Daily Flow" },
  { value: "cumulative", label: "Cumulative Profit" },
  { value: "dailyNet", label: "Daily Net" },
];

function roundChartMax(max: number): number {
  if (max <= 0) return 1000;
  if (max >= 1000) {
    return Math.ceil((max * 1.12) / 1000) * 1000;
  }
  return Math.max(100, Math.ceil((max * 1.12) / 100) * 100);
}

export function StatementChartCard({
  statement,
  scope,
  todayISO,
  daysByDate,
  udhariOrders,
  periodLabel,
  fallbackMonth,
  showEmptyMonthBanner,
  onSelectMonth,
  onAuditDate,
}: StatementChartCardProps) {
  const [chartMode, setChartMode] = React.useState<StatementChartMode>("flow");
  const [showFullMonthChart, setShowFullMonthChart] = React.useState(false);
  const [hoveredDate, setHoveredDate] = React.useState<string | null>(null);
  const [selectedChartDate, setSelectedChartDate] = React.useState<string | null>(null);

  const canFocusChartWindow =
    statement.mode === "monthly" &&
    statement.status === "mtd" &&
    statement.days.length > 14 &&
    parseInt(statement.asOfDate.slice(8, 10), 10) <= 14;

  const chartDays = React.useMemo(() => {
    const base =
      !canFocusChartWindow || showFullMonthChart
        ? statement.days
        : statement.days.slice(
            0,
            Math.min(
              statement.days.length,
              Math.max(parseInt(statement.asOfDate.slice(8, 10), 10), 10)
            )
          );
    // MTD views trim trailing zero days after the last active day so empty
    // calendar tail does not dominate the axis (closed/custom keep theirs).
    if (statement.status !== "mtd") return base;
    const billedDates = new Set(udhariOrders.map((o) => o.date));
    let lastActive = -1;
    base.forEach((day, index) => {
      if (
        day.totalIncome > 0 ||
        day.totalExpenses > 0 ||
        billedDates.has(day.date)
      ) {
        lastActive = index;
      }
    });
    return lastActive >= 0 ? base.slice(0, lastActive + 1) : base;
  }, [canFocusChartWindow, showFullMonthChart, statement.days, statement.asOfDate, statement.status, udhariOrders]);

  const billedByDate = React.useMemo(
    () => buildBilledByDate(udhariOrders),
    [udhariOrders]
  );

  // Rendered-range counts for the Days toggle labels (after MTD trim).
  const asOfDayNum = parseInt(statement.asOfDate.slice(8, 10), 10);
  const lastActiveIdx = statement.days.reduce<number>((last, day, index) => {
    const hasActivity =
      day.totalIncome > 0 ||
      day.totalExpenses > 0 ||
      udhariOrders.some((order) => order.date === day.date);
    return hasActivity ? index : last;
  }, -1);
  const fullRenderedCount =
    statement.status === "mtd" && lastActiveIdx >= 0
      ? lastActiveIdx + 1
      : statement.days.length;
  const focusedRenderedCount = Math.min(
    fullRenderedCount,
    Math.max(asOfDayNum, 10)
  );

  const maxBilledInView = React.useMemo(
    () =>
      chartDays.reduce(
        (max, day) => Math.max(max, billedByDate.get(day.date) ?? 0),
        0
      ),
    [chartDays, billedByDate]
  );
  const diamondSizeFor = (amount: number) =>
    maxBilledInView > 0
      ? Math.round(Math.min(17, Math.max(7, 17 * Math.sqrt(amount / maxBilledInView))))
      : 7;

  const cumulativeSeries = React.useMemo(
    () =>
      buildCumulativeSeries(chartDays, daysByDate, udhariOrders, scope, {
        mode: statement.mode,
        yearMonth: statement.yearMonth,
        excludedItems: statement.accrualExcludedItems,
        includedTotal: statement.accrualExpensesIncluded,
      }),
    [
      chartDays,
      daysByDate,
      udhariOrders,
      scope,
      statement.mode,
      statement.yearMonth,
      statement.accrualExcludedItems,
      statement.accrualExpensesIncluded,
    ]
  );

  const maxChartValue = React.useMemo(() => {
    let max = 0;
    for (const day of chartDays) {
      if (chartMode === "dailyNet") {
        max = Math.max(max, Math.abs(scopedNet(day, scope)));
      } else {
        max = Math.max(
          max,
          scopedIncome(day, scope),
          scopedExpenses(day, scope)
        );
      }
    }
    return roundChartMax(max);
  }, [chartDays, chartMode, scope]);

  const avgDailyInflow = React.useMemo(() => {
    let sum = 0;
    let activeCount = 0;
    for (const day of chartDays) {
      const inc = scopedIncome(day, scope);
      const exp = scopedExpenses(day, scope);
      sum += inc;
      if (inc > 0 || exp > 0) activeCount += 1;
    }
    return activeCount > 0 ? sum / activeCount : 0;
  }, [chartDays, scope]);

  // Daily Flow outlier cap: a single day towering >2x over the next-largest
  // day would crush every other bar. The display scale then follows the
  // second-largest day; capped bars keep a hatched overflow extension and an
  // explicit value label (honest, never silent distortion).
  const flowCap = React.useMemo(() => {
    const peaks = chartDays
      .map((day) =>
        Math.max(scopedIncome(day, scope), scopedExpenses(day, scope))
      )
      .sort((a, b) => b - a);
    const largest = peaks[0] ?? 0;
    const second = peaks[1] ?? 0;
    if (peaks.length >= 3 && second > 0 && largest > second * 2) {
      const cappedDay = chartDays.find(
        (day) =>
          Math.max(scopedIncome(day, scope), scopedExpenses(day, scope)) ===
          largest
      );
      let cappedLabel: string | null = null;
      let pillTitle: string | null = null;
      let pillSub: string | null = null;
      let cappedHatch = "var(--expense)";
      if (cappedDay) {
        const inc = scopedIncome(cappedDay, scope);
        const exp = scopedExpenses(cappedDay, scope);
        const dayLabel =
          statement.mode === "monthly"
            ? `Day ${parseInt(cappedDay.date.slice(8, 10), 10)}`
            : formatShortDate(cappedDay.date);
        if (exp >= inc) {
          const upiPart = cappedDay.upiExpenses;
          const cashPart = cappedDay.cashExpenses;
          const kind =
            scope === "cash"
              ? "Cash Out"
              : scope === "upi"
                ? "UPI Out"
                : "Total Out";
          cappedLabel = "Hatched = capped (value above)";
          pillTitle = `${dayLabel} ${kind} ${formatINR(exp)}`;
          pillSub =
            scope === "all" && upiPart > 0 && cashPart > 0
              ? `UPI ${formatINR(upiPart)} + Cash ${formatINR(cashPart)}`
              : scope === "all" && upiPart > 0
                ? `UPI Out ${formatINR(upiPart)}`
                : scope === "all" && cashPart > 0
                  ? `Cash Out ${formatINR(cashPart)}`
                  : null;
        } else {
          const kind =
            scope === "cash"
              ? "Cash In"
              : scope === "upi"
                ? "UPI In"
                : cappedDay.upiIncome >= cappedDay.cashIncome
                  ? "UPI In"
                  : "Cash In";
          cappedHatch = "var(--income)";
          cappedLabel = "Hatched = capped (value above)";
          pillTitle = `${dayLabel} ${kind} ${formatINR(inc)}`;
          pillSub =
            scope === "all" && cappedDay.upiIncome > 0 && cappedDay.cashIncome > 0
              ? `UPI ${formatINR(cappedDay.upiIncome)} + Cash ${formatINR(cappedDay.cashIncome)}`
              : null;
        }
      }
      return {
        // Axis domain: displayMax snapped UP to the next ₹3,000 tick so the
        // hatched segment can rise exactly to the ceiling gridline.
        displayMax: Math.ceil(roundChartMax(second * 1.12) / 3000) * 3000,
        capValue: second,
        capped: true,
        cappedLabel,
        cappedHatch,
        pillTitle,
        pillSub,
      };
    }
    return {
      displayMax: roundChartMax(largest),
      capValue: largest,
      capped: false,
      cappedLabel: null,
      cappedHatch: "var(--expense)",
      pillTitle: null,
      pillSub: null,
    };
    // statement.mode is read for the capped-day label only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartDays, scope]);

  const flowTicks = React.useMemo(() => {
    const axisMax = flowCap.displayMax;
    const ticks: number[] = [];
    for (let v = 0; v <= axisMax; v += 3000) ticks.push(v);
    if (ticks[ticks.length - 1] !== axisMax) ticks.push(axisMax);
    return ticks;
  }, [flowCap.displayMax]);

  const avgLinePercent =
    (chartMode === "flow" ? flowCap.displayMax : maxChartValue) > 0
      ? Math.min(
          100,
          (avgDailyInflow /
            (chartMode === "flow" ? flowCap.displayMax : maxChartValue)) *
            100
        )
      : 0;
  const avgLineBottomPercent = Math.min(96, avgLinePercent);

  // The diamond lane (56px + 24px margin = 80px; the margin also carries
  // the micro amount labels under the lane line) — or, when no lane shows,
  // the capped-day pill headroom (52px) — occupies a band ABOVE the plot
  // wrapper in the right column. The y-gutter is a sibling grid item, so it
  // must be pushed down by the same band height; otherwise every gutter
  // tick label sits laneOffset px too high (₹0 floating above the baseline,
  // ₹9,000 landing inside the lane, the Avg line reading below ₹3,000).
  const pillTierByDay = new Map<number, number>();
  {
    let labelledCount = 0;
    chartDays.forEach((day, index) => {
      if ((billedByDate.get(day.date) ?? 0) > 0) {
        pillTierByDay.set(index, labelledCount % 3);
        labelledCount += 1;
      }
    });
  }
  const laneVisible =
    chartMode === "flow" && scope === "all" && maxBilledInView > 0;
  const topBandHeight = laneVisible
    ? 92
    : chartMode === "flow" && flowCap.capped
      ? 100
      : 0;

  /* Cumulative scale — unclipped, negatives stay below the zero line. */
  const cumulativeScale = React.useMemo(() => {
    let min = 0;
    let max = 0;
    for (const point of cumulativeSeries) {
      min = Math.min(min, point.cashCumulative);
      max = Math.max(max, point.cashCumulative);
      if (point.earnedCumulative !== null) {
        min = Math.min(min, point.earnedCumulative);
        max = Math.max(max, point.earnedCumulative);
      }
    }
    if (max - min <= 0) {
      return { min: -1000, max: 1000, step: 1000 };
    }
    const pad = 0;
    // Snap bounds outward to the gridline step itself, so the top/bottom
    // ticks ARE the domain bounds and endpoint values sit measurably inside.
    const rawSpan = max - min;
    const step =
      rawSpan > 80000 ? 20000 : rawSpan > 40000 ? 10000 : rawSpan > 20000 ? 5000 : rawSpan > 8000 ? 2000 : 1000;
    return {
      min: Math.floor((min - pad) / step) * step,
      max: Math.ceil((max + pad) / step) * step,
      step,
    };
  }, [cumulativeSeries]);

  /* Measure the cumulative plot so the SVG viewBox matches real pixels —
     strokes and dots stay undistorted at every width. */
  const plotRef = React.useRef<HTMLDivElement | null>(null);
  const hatchId = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const [plotSize, setPlotSize] = React.useState({ width: 640, height: 176 });
  // Re-attach whenever cumulative mode mounts its plot container — with
  // empty deps this bailed on first mount (container not yet rendered) and
  // the viewBox stayed frozen at the 640px initial size, letterboxing the
  // lines inside the real container.
  React.useEffect(() => {
    const node = plotRef.current;
    if (!node || chartMode !== "cumulative") return;
    const measure = (width: number) => {
      if (width > 0) {
        setPlotSize({
          width,
          height: Math.max(144, Math.min(208, width * 0.26)),
        });
      }
    };
    measure(node.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) measure(rect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [chartMode]);

  const PLOT_PAD = { top: 34, right: 6, bottom: 10, left: 6 };
  const cumulativePoints = React.useMemo(() => {
    const { width, height } = plotSize;
    const plotW = Math.max(1, width - PLOT_PAD.left - PLOT_PAD.right);
    const plotH = Math.max(1, height - PLOT_PAD.top - PLOT_PAD.bottom);
    // Slot centres (half-day inset at both edges) so endpoints sit inside
    // the plot at their day tick, never on the frame edge.
    const xAt = (index: number) =>
      PLOT_PAD.left +
      ((index + 0.5) / Math.max(1, cumulativeSeries.length)) * plotW;
    const yAt = (value: number) =>
      PLOT_PAD.top +
      (1 -
        (value - cumulativeScale.min) /
          (cumulativeScale.max - cumulativeScale.min)) *
        plotH;
    const toPath = (pick: (p: (typeof cumulativeSeries)[number]) => number | null) =>
      cumulativeSeries
        .map((point, index) => {
          const value = pick(point);
          return value === null ? null : `${xAt(index)},${yAt(value)}`;
        })
        .filter((entry): entry is string => entry !== null)
        .join(" ");
    return {
      xAt,
      yAt,
      zeroY: yAt(0),
      cashPath: toPath((p) => p.cashCumulative),
      earnedPath: toPath((p) => p.earnedCumulative),
      points: cumulativeSeries.map((point, index) => ({
        ...point,
        x: xAt(index),
        cashY: yAt(point.cashCumulative),
        earnedY:
          point.earnedCumulative !== null ? yAt(point.earnedCumulative) : null,
      })),
    };
    // PLOT_PAD is a stable literal; plotSize/scale drive recomputation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cumulativeSeries, cumulativeScale, plotSize]);

  const cumulativeTicks = React.useMemo(() => {
    const { min, max, step } = cumulativeScale;
    const ticks: number[] = [];
    for (
      let v = Math.ceil(min / step) * step;
      v <= max;
      v += step
    ) {
      ticks.push(Math.round(v * 100) / 100);
    }
    return ticks;
  }, [cumulativeScale]);

  const cumFirstPoint = cumulativePoints.points[0] ?? null;
  const cumLastPoint =
    cumulativePoints.points[cumulativePoints.points.length - 1] ?? null;
  const cumLinesCoincide =
    cumFirstPoint !== null &&
    cumLastPoint !== null &&
    cumFirstPoint.earnedCumulative !== null &&
    cumFirstPoint.earnedCumulative === cumFirstPoint.cashCumulative &&
    cumLastPoint.earnedCumulative === cumLastPoint.cashCumulative;

  const cumEarnedChip =
    cumLastPoint !== null &&
    cumLastPoint.earnedY !== null &&
    cumLastPoint.earnedCumulative !== null
      ? (() => {
          const label = `${cumLinesCoincide ? "Earned = Cash" : "Earned"} ${formatINR(cumLastPoint.earnedCumulative, { signed: true })}`;
          const w = label.length * 6.4 + 14;
          return { label, x: cumLastPoint.x - w - 5, y: cumLastPoint.earnedY - 24, w };
        })()
      : null;
  const cumCashChip =
    cumLastPoint !== null && !(scope === "all" && cumLinesCoincide)
      ? (() => {
          const label = `${scope === "cash" ? "Cash net" : scope === "upi" ? "UPI net" : "Cash"} ${formatINR(cumLastPoint.cashCumulative, { signed: true })}`;
          const w = label.length * 6.4 + 14;
          return {
            label,
            x: cumLastPoint.x - w - 5,
            y: scope === "all" ? cumLastPoint.cashY + 13 : cumLastPoint.cashY - 26,
            w,
          };
        })()
      : null;

  const chartAxisTicks = React.useMemo(() => {
    const total = chartDays.length;
    if (total === 0) return [];
    const build = (indices: number[]) =>
      Array.from(new Set(indices.filter((i) => i >= 0 && i < total))).map(
        (index) => ({
          index,
          label:
            statement.mode === "monthly"
              ? String(parseInt(chartDays[index].date.slice(8, 10), 10))
              : formatShortDate(chartDays[index].date),
          hasVariance: Boolean(
            chartDays[index].countVariance !== null &&
              chartDays[index].countVariance !== 0
          ),
        })
      );

    if (statement.mode === "monthly") {
      if (total <= 14) {
        return build(chartDays.map((_, index) => index));
      }
      return build([0, 7, 14, 21, total - 1]);
    }
    if (total === 1) return build([0]);
    const mid = Math.floor((total - 1) / 2);
    return build([0, mid, total - 1]);
  }, [chartDays, statement.mode]);

  const chartTickByIndex = React.useMemo(
    () => new Map(chartAxisTicks.map((tick) => [tick.index, tick])),
    [chartAxisTicks]
  );

  const activeChartDate = selectedChartDate ?? hoveredDate;
  const activeChartIndex = React.useMemo(
    () =>
      activeChartDate
        ? chartDays.findIndex((d) => d.date === activeChartDate)
        : -1,
    [activeChartDate, chartDays]
  );
  const activeChartDay: DaySummary | null =
    activeChartIndex >= 0 ? chartDays[activeChartIndex] : null;
  const activeChartPct =
    activeChartIndex >= 0 && chartDays.length > 0
      ? ((activeChartIndex + 0.5) / chartDays.length) * 100
      : 50;
  const activeChartAlign: "left" | "center" | "right" =
    activeChartPct < 20 ? "left" : activeChartPct > 80 ? "right" : "center";

  const handleBarClick = (date: string) => {
    setSelectedChartDate((prev) => (prev === date ? null : date));
  };

  const scopeLabel =
    scope === "cash" ? "Cash" : scope === "upi" ? "Online / UPI" : "All Business";

  const dayButtonProps = (date: string, label: string) => ({
    type: "button" as const,
    onClick: () => handleBarClick(date),
    onMouseEnter: () => setHoveredDate(date),
    onMouseLeave: () =>
      setHoveredDate((prev) => (prev === date ? null : prev)),
    onFocus: () => setHoveredDate(date),
    onBlur: () => setHoveredDate((prev) => (prev === date ? null : prev)),
    "aria-pressed": activeChartDate === date,
    "aria-label": label,
  });

  const dayPopover = activeChartDay && (
    <div
      role="dialog"
      aria-label={`Day summary for ${formatDisplayDate(activeChartDay.date)}`}
      className={cn(
        "no-print absolute top-1 z-20 w-56 rounded-lg border border-border bg-card p-2.5 text-xs",
        activeChartAlign === "center" && "-translate-x-1/2"
      )}
      style={
        activeChartAlign === "left"
          ? { left: 0 }
          : activeChartAlign === "right"
            ? { right: 0 }
            : { left: `${activeChartPct}%` }
      }
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-border pb-1.5">
        <span className="font-semibold text-foreground">
          {formatWeekdayShort(activeChartDay.date)}
        </span>
        <span
          className={cn(
            "num-tabular font-medium",
            scopedNet(activeChartDay, scope) >= 0
              ? "text-income"
              : "text-expense"
          )}
        >
          {formatINR(scopedNet(activeChartDay, scope), { signed: true })}
        </span>
      </div>
      <dl className="num-tabular flex flex-col gap-1 pt-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">Cash In</dt>
          <dd className="text-body-ink">
            {formatINR(activeChartDay.cashIncome)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">UPI In</dt>
          <dd className="text-body-ink">
            {formatINR(activeChartDay.upiIncome)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">Udhari Billed</dt>
          <dd className="text-udhari">
            {formatINR(billedByDate.get(activeChartDay.date) ?? 0)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">Total Expenses</dt>
          <dd className="text-body-ink">
            {formatINR(activeChartDay.totalExpenses)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">Day Net</dt>
          <dd
            className={cn(
              "font-medium",
              scopedNet(activeChartDay, scope) >= 0
                ? "text-income"
                : "text-expense"
            )}
          >
            {formatINR(scopedNet(activeChartDay, scope), { signed: true })}
          </dd>
        </div>
        {scope !== "upi" && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted-foreground">Closing Cash</dt>
            <dd
              className={cn(
                activeChartDay.hasCashShortfall
                  ? "text-expense"
                  : "text-foreground"
              )}
            >
              {formatINR(activeChartDay.effectiveClosingCash)}
            </dd>
          </div>
        )}
      </dl>
      <button
        type="button"
        onClick={() => onAuditDate(activeChartDay.date)}
        className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md border border-border bg-surface-warm px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
      >
        <span>Inspect day</span>
        <ArrowRight className="size-3" strokeWidth={1.6} />
      </button>
    </div>
  );

  const axisTicksRow = (
    <div className="mt-2 flex h-4 gap-1 text-[11px] text-body-ink sm:gap-1.5">
      {chartDays.map((day, index) => {
        const tick = chartTickByIndex.get(index);
        return (
          <span
            key={day.date}
            className="relative flex min-w-0 flex-1 justify-center"
          >
            {tick && (
              <>
                <span className="num-tabular whitespace-nowrap">
                  {tick.label}
                </span>
                {tick.hasVariance && (
                  <span
                    className="absolute -top-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-udhari/70"
                    aria-hidden="true"
                  />
                )}
              </>
            )}
          </span>
        );
      })}
    </div>
  );

  return (
    <section
      aria-label="Daily cashflow chart"
      className="print-exact scroll-mt-24 overflow-hidden rounded-lg border border-border bg-card print-reset print-avoid-break"
    >
      <div className="flex flex-col gap-2 border-b border-border bg-surface-warm px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="metric-label">Daily Cashflow</h2>
            <span className="text-xs text-muted-foreground">{scopeLabel}</span>
          </div>
<div className={cn("no-print flex flex-wrap items-center gap-2 max-sm:w-full", statement.activeDaysCount === 0 && "hidden")}>
          <div
            role="group"
            aria-label="Chart mode"
            className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5 dark:bg-background text-[11px] max-sm:flex max-sm:flex-1 max-sm:justify-center"
          >
            {CHART_MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                onClick={() => setChartMode(mode.value)}
                aria-pressed={chartMode === mode.value}
                className={cn(
                  "rounded-md px-2 py-1 font-medium transition-colors",
                  chartMode === mode.value
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {canFocusChartWindow && fullRenderedCount > focusedRenderedCount && (
            <div
              role="group"
              aria-label="Chart date range"
              className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5 dark:bg-background text-[11px]"
            >
              <button
                type="button"
                onClick={() => setShowFullMonthChart(false)}
                aria-pressed={!showFullMonthChart}
                className={cn(
                  "num-tabular rounded-md px-2 py-1 font-medium transition-colors",
                  !showFullMonthChart
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Days 1–{focusedRenderedCount}
              </button>
              <button
                type="button"
                onClick={() => setShowFullMonthChart(true)}
                aria-pressed={showFullMonthChart}
                className={cn(
                  "num-tabular rounded-md px-2 py-1 font-medium transition-colors",
                  showFullMonthChart
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                All {fullRenderedCount}d
              </button>
            </div>
          )}
        </div>
        </div>
          <div className={cn("flex flex-wrap items-center gap-3 text-xs text-muted-foreground", statement.activeDaysCount === 0 && "hidden")}>
            {chartMode === "flow" && (
              <>
                {(scope === "all" || scope === "cash") && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-income" aria-hidden="true" />
                    <span>Cash In</span>
                  </span>
                )}
                {(scope === "all" || scope === "upi") && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-primary" aria-hidden="true" />
                    <span>UPI In</span>
                  </span>
                )}
                {(scope === "all" || scope === "cash") && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-expense" aria-hidden="true" />
                    <span>Cash Out</span>
                  </span>
                )}
                {(scope === "all" || scope === "upi") && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className={cn("size-2 rounded-[2px]", UPI_OUT_SEGMENT_CLASS)} aria-hidden="true" />
                    <span>UPI Out</span>
                  </span>
                )}
                <span aria-hidden="true" className="h-0 basis-full" />
                {scope === "all" && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="shrink-0 rotate-45 rounded-[1px] bg-udhari"
                        style={{ width: Math.max(10, diamondSizeFor(1000)), height: Math.max(10, diamondSizeFor(1000)) }}
                      />
                      <span className="num-tabular leading-none">≈ ₹1k</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="shrink-0 rotate-45 rounded-[1px] bg-udhari"
                        style={{
                          width: diamondSizeFor(maxBilledInView),
                          height: diamondSizeFor(maxBilledInView),
                        }}
                      />
                      <span className="num-tabular leading-none">≈ {formatINR(maxBilledInView)}</span>
                    </span>
                    <span>Bigger diamond = more Udhari billed that day</span>
                  </span>
                )}
                {flowCap.cappedLabel && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-4 rounded-[2px] bg-expense-soft"
                      aria-hidden="true"
                      style={{
                        backgroundImage: `repeating-linear-gradient(135deg, ${flowCap.cappedHatch} 0px, ${flowCap.cappedHatch} 3px, transparent 3px, transparent 5px)`,
                      }}
                    />
                    <span className="num-tabular">{flowCap.cappedLabel}</span>
                  </span>
                )}
              </>
            )}
            {chartMode === "cumulative" && (
              <>
                {scope === "all" && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-[2px] w-4 rounded-full bg-income" aria-hidden="true" />
                    <span>Earned Profit</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn(
                      "h-[2px] w-4 rounded-full",
                      scope === "all" ? "bg-muted-foreground" : "bg-primary"
                    )}
                    aria-hidden="true"
                  />
                  <span>
                    {scope === "all"
                      ? "Cash Profit (Received)"
                      : scope === "cash"
                        ? "Cumulative Cash Net"
                        : "Cumulative UPI Net"}
                  </span>
                </span>
                {scope === "all" &&
                  statement.mode === "monthly" &&
                  statement.yearMonth !== null &&
                  statement.accrualExpensesIncluded > 0 && (
                    <span className="num-tabular inline-flex items-center gap-1.5">
                      <span aria-hidden="true">·</span>
                      <span>
                        Includes −{formatINR(statement.accrualExpensesIncluded)}{" "}
                        paid in another month
                      </span>
                    </span>
                  )}
              </>
            )}
            {chartMode === "dailyNet" && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-[2px] bg-income" aria-hidden="true" />
                  <span>Surplus</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-[2px] bg-expense" aria-hidden="true" />
                  <span>Deficit</span>
                </span>
              </>
            )}
          </div>
      </div>

      {statement.activeDaysCount === 0 ? (
        <div className="px-5 pt-4 pb-3.5">
          <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-lg border border-border px-4 text-center sm:h-44">
            <span className="text-sm text-muted-foreground">
              No entries in {periodLabel}
            </span>
            {fallbackMonth && !showEmptyMonthBanner && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectMonth(fallbackMonth.yearMonth)}
                className="no-print h-7 border-border bg-background text-xs font-medium text-foreground"
              >
                <span>View {fallbackMonth.fullLabel}</span>
                <ArrowRight data-icon="inline-end" />
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="px-5 pt-4 pb-3.5">
          <div className="grid grid-cols-[auto_1fr] gap-2.5 sm:gap-3">
            {/* Y axis gutter */}
            <div
              className={cn(
                "num-tabular relative min-w-10 text-right text-[10px] leading-none font-medium text-body-ink",
                // The cumulative plot height is measured (144–208px), so the
                // gutter must follow the same measured height to keep its
                // max/min labels aligned with the SVG plot rect.
                chartMode !== "cumulative" && "h-36 sm:h-44"
              )}
              style={
                chartMode === "cumulative"
                  ? { height: plotSize.height }
                  : topBandHeight > 0
                    ? { marginTop: topBandHeight }
                    : undefined
              }
            >
              {chartMode === "cumulative" ? (
                <>
                  {cumulativeTicks.map((tick) => (
                    <span
                      key={tick}
                      className={cn(
                        "absolute right-0 whitespace-nowrap",
                        tick === 0 && "font-semibold"
                      )}
                      style={{
                        top: cumulativePoints.yAt(tick),
                        transform: "translateY(-50%)",
                      }}
                    >
                      {formatINR(Math.round(tick))}
                    </span>
                  ))}
                </>
              ) : chartMode === "flow" ? (
                <>
                  {flowTicks.map((tick) => (
                    <span
                      key={tick}
                      className="absolute right-0 whitespace-nowrap"
                      style={{
                        bottom: `${(tick / flowCap.displayMax) * 100}%`,
                        transform: "translateY(50%)",
                      }}
                    >
                      {formatINR(tick)}
                    </span>
                  ))}
                </>
              ) : (
                <>
                  <span className="block">+{formatINR(maxChartValue)}</span>
                  <span className="absolute top-1/2 right-0 -translate-y-1/2">
                    ₹0
                  </span>
                  <span className="absolute right-0 bottom-0">
                    −{formatINR(maxChartValue)}
                  </span>
                </>
              )}
            </div>

            <div className="relative min-w-0">
              {chartMode === "cumulative" ? (
                <>
                  <div
                    ref={plotRef}
                    className="relative border-b border-border"
                    style={{ height: plotSize.height }}
                  >
                    <svg
                      viewBox={`0 0 ${plotSize.width} ${plotSize.height}`}
                      className="absolute inset-0 size-full"
                      role="img"
                      aria-label="Cumulative profit across the period"
                    >
                      {/* Zero line */}
                      {cumulativeTicks
                        .filter((tick) => tick !== 0)
                        .map((tick) => (
                          <line
                            key={tick}
                            x1={PLOT_PAD.left}
                            x2={plotSize.width - PLOT_PAD.right}
                            y1={cumulativePoints.yAt(tick)}
                            y2={cumulativePoints.yAt(tick)}
                            strokeDasharray="2 3"
                            strokeWidth="1"
                            className="stroke-border"
                          />
                        ))}
                      <line
                        x1={PLOT_PAD.left}
                        x2={plotSize.width - PLOT_PAD.right}
                        y1={cumulativePoints.zeroY}
                        y2={cumulativePoints.zeroY}
                        strokeWidth="2"
                        opacity="0.7"
                        className="stroke-muted-foreground"
                      />
                      {scope === "all" && cumulativePoints.earnedPath && (
                        <polyline
                          points={cumulativePoints.earnedPath}
                          fill="none"
                          strokeWidth="2"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          className="stroke-income"
                        />
                      )}
                      {cumulativePoints.cashPath && (
                        <polyline
                          points={cumulativePoints.cashPath}
                          fill="none"
                          strokeWidth="2"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          strokeDasharray={scope === "all" ? "5 4" : undefined}
                          className={
                            scope === "all" ? "stroke-muted-foreground" : "stroke-primary"
                          }
                        />
                      )}
                      {cumulativePoints.points.map((point, pointIndex) => (
                        <g key={point.date}>
                          {point.earnedY !== null && (
                            <circle
                              cx={point.x}
                              cy={point.earnedY}
                              r={activeChartDate === point.date || pointIndex === cumulativePoints.points.length - 1 ? 3.5 : 2}
                              className="fill-income"
                            />
                          )}
                          <circle
                            cx={point.x}
                            cy={point.cashY}
                            r={activeChartDate === point.date || pointIndex === cumulativePoints.points.length - 1 ? 3.5 : 2}
                            className={
                              scope === "all"
                                ? "fill-muted-foreground"
                                : "fill-primary"
                            }
                          />
                        </g>
                      ))}
                      {/* Series labels + endpoint values as solid chips at
                          the line ends, offset clear of the paths. */}
                      {cumEarnedChip && cumLastPoint.earnedY !== null && (
                        <g>
                          <line x1={cumEarnedChip.x + cumEarnedChip.w / 2} y1={cumEarnedChip.y + 17} x2={cumLastPoint.x} y2={cumLastPoint.earnedY - 3} strokeWidth="1" className="stroke-border" />
                          <rect x={cumEarnedChip.x} y={cumEarnedChip.y} width={cumEarnedChip.w} height={17} rx={8.5} strokeWidth="1" className="fill-card stroke-border" />
                          <text x={cumEarnedChip.x + cumEarnedChip.w / 2} y={cumEarnedChip.y + 12.5} textAnchor="middle" fontSize="11" fontWeight={600} className="fill-income">
                            {cumEarnedChip.label}
                          </text>
                        </g>
                      )}
                      {cumCashChip && (
                        <g>
                          <line x1={cumCashChip.x + cumCashChip.w / 2} y1={cumCashChip.y} x2={cumLastPoint.x} y2={cumLastPoint.cashY + 3} strokeWidth="1" className="stroke-border" />
                          <rect x={cumCashChip.x} y={cumCashChip.y} width={cumCashChip.w} height={17} rx={8.5} strokeWidth="1" className="fill-card stroke-border" />
                          <text x={cumCashChip.x + cumCashChip.w / 2} y={cumCashChip.y + 12.5} textAnchor="middle" fontSize="11" fontWeight={600} className={scope === "all" ? "fill-body-ink" : "fill-primary"}>
                            {cumCashChip.label}
                          </text>
                        </g>
                      )}
                    </svg>

                    {/* Per-day hit areas aligned to the SVG plot rect */}
                    <div
                      className="absolute flex"
                      style={{
                        left: PLOT_PAD.left,
                        right: PLOT_PAD.right,
                        top: PLOT_PAD.top,
                        bottom: PLOT_PAD.bottom,
                      }}
                    >
                      {cumulativePoints.points.map((point) => (
                        <button
                          key={point.date}
                          {...dayButtonProps(
                            point.date,
                            `${formatDisplayDate(point.date)}: cumulative cash ${formatINR(point.cashCumulative, { signed: true })}${point.earnedCumulative !== null ? `, cumulative earned ${formatINR(point.earnedCumulative, { signed: true })}` : ""}`
                          )}
                          className={cn(
                            "relative h-full min-w-0 flex-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50",
                            activeChartDate === point.date && "bg-primary/[0.06]"
                          )}
                        />
                      ))}
                    </div>

                    {activeChartIndex >= 0 && cumulativePoints.points[activeChartIndex] && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 w-px bg-primary/40"
                        style={{
                          left: cumulativePoints.points[activeChartIndex].x,
                        }}
                      />
                    )}
                  </div>
                  {dayPopover}
                  {axisTicksRow}
                </>
              ) : (
                <>
                  {/* Udhari diamonds live on a dedicated fixed lane above the
                      bars: every diamond shares one baseline y (size carries
                      the amount, position does not encode ₹), on a faint
                      dashed lane line, >=8px clear of the tallest bar top.
                      Cells replicate the bar buttons' own pair layout so
                      each diamond centres over its day's income bar. */}
                  {laneVisible && (
                    <div className="relative mb-9 flex h-[56px] gap-1 sm:gap-1.5">
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 border-t border-dashed border-udhari/30"
                      />
                      {chartDays.map((day, dayIndex) => {
                        const laneBilled = billedByDate.get(day.date) ?? 0;
                        const laneDiamondSize = diamondSizeFor(laneBilled);
                        const prevBilled =
                          dayIndex > 0
                            ? (billedByDate.get(chartDays[dayIndex - 1].date) ?? 0)
                            : 0;
                        const nextBilled =
                          dayIndex < chartDays.length - 1
                            ? (billedByDate.get(chartDays[dayIndex + 1].date) ?? 0)
                            : 0;
                        const pillShiftX =
                          (dayIndex === 0 ? 14 : 0) +
                          (dayIndex === chartDays.length - 1 ? -14 : 0) +
                          (prevBilled > 0 ? 6 : 0) -
                          (nextBilled > 0 ? 6 : 0);
                        return (
                          <div
                            key={day.date}
                            className="flex min-w-0 flex-1 items-stretch justify-center gap-[3px] px-0.5"
                          >
                            <span className="relative w-full max-w-[16px]">
                              {laneBilled > 0 && (
                                <span
                                  className="absolute left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-[3px]"
                                  style={{
                                    // Rotating a square pushes its visual tip
                                    // (size x (sqrt2-1)/2) below the box bottom;
                                    // lift by exactly that so every diamond's
                                    // TIP sits ON the shared amber lane baseline.
                                    bottom: laneDiamondSize * 0.2071,
                                  }}
                                >
                                  {laneBilled > 0 && (
                                    <>
                                      <span
                                        className={`num-tabular rounded-full border border-udhari/30 bg-udhari-soft px-1.5 py-px text-[9px] font-medium whitespace-nowrap text-udhari ${(pillTierByDay.get(dayIndex) ?? 0) === 1 ? "max-sm:-translate-y-[26px]" : (pillTierByDay.get(dayIndex) ?? 0) === 2 ? "max-sm:-translate-y-[52px]" : ""}`}
                                        style={{
                                          transform:
                                            pillShiftX !== 0
                                              ? `translateX(${pillShiftX}px)`
                                              : undefined,
                                        }}
                                      >
                                        {formatINR(laneBilled)}
                                      </span>
                                      <span
                                        aria-hidden="true"
                                        className="size-[3px] rounded-full bg-udhari"
                                      />
                                    </>
                                  )}

                                  <span
                                    aria-hidden="true"
                                    className="rotate-45 rounded-[1px] bg-udhari"
                                    style={{
                                      width: laneDiamondSize,
                                      height: laneDiamondSize,
                                    }}
                                  />
                                </span>
                              )}
                            </span>
                            {laneBilled === 0 && (
                              <span
                                aria-hidden="true"
                                className="absolute -bottom-[1.5px] left-1/2 size-[3px] -translate-x-1/2 rounded-full border border-udhari/40"
                              />
                            )}
                            <span aria-hidden="true" className="w-full max-w-[16px]" />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {chartMode === "flow" && flowCap.capped && !laneVisible && (
                    <div aria-hidden="true" className="h-[100px]" />
                  )}
                  <div className="relative">
                    {chartMode === "flow" ? (
                      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                        {flowTicks
                          .filter((tick) => tick > 0)
                          .map((tick) => (
                            <div
                              key={tick}
                              className="absolute inset-x-0 border-t border-dashed border-border/60"
                              style={{ bottom: `${(tick / flowCap.displayMax) * 100}%` }}
                            />
                          ))}
                      </div>
                    ) : (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-px"
                      >
                        <div className="border-t border-dashed border-border/75" />
                        <div className="border-t border-dashed border-border/60" />
                        <div className="h-px" />
                      </div>
                    )}

                    {chartMode === "dailyNet" && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-primary/30"
                      />
                    )}

                    {chartMode === "flow" && avgDailyInflow > 0 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 z-10"
                        style={{ bottom: `${avgLineBottomPercent}%` }}
                      >
                        <div className="border-t border-dashed border-muted-foreground/60" />
                        <span className="num-tabular absolute top-0 right-3 max-w-[55%] -translate-y-1/2 sm:right-4 rounded-full border border-border bg-card px-1.5 py-px text-center text-[10px] font-semibold whitespace-normal text-body-ink sm:max-w-none sm:whitespace-nowrap">
                          Avg inflow {formatINR(Math.round(avgDailyInflow))}/active day
                        </span>
                      </div>
                    )}

                    <div
                      className={cn(
                        "relative flex h-36 gap-1 border-b border-border pb-px sm:h-44 sm:gap-1.5",
                        chartMode === "flow" ? "items-end" : "items-stretch"
                      )}
                      role="group"
                      aria-label="Daily cashflow bars"
                    >
                      {chartDays.map((day) => {
                        const income = scopedIncome(day, scope);
                        const expense = scopedExpenses(day, scope);
                        const net = scopedNet(day, scope);
                        const isActive = activeChartDate === day.date;
                        const isFuture = Boolean(todayISO) && day.date > todayISO;
                        const billed = billedByDate.get(day.date) ?? 0;
                        const hasActivity =
                          chartMode === "flow"
                            ? income > 0 || expense > 0
                            : net !== 0;

                        const incomeCapped =
                          flowCap.capped && income > flowCap.capValue;
                        const expenseCapped =
                          flowCap.capped && expense > flowCap.capValue;
                        const incomeSolidPct = incomeCapped
                          ? (flowCap.capValue / flowCap.displayMax) * 100
                          : income > 0
                            ? Math.min(
                                100,
                                Math.max(4, (income / flowCap.displayMax) * 100)
                              )
                            : 0;
                        const expenseSolidPct = expenseCapped
                          ? (flowCap.capValue / flowCap.displayMax) * 100
                          : expense > 0
                            ? Math.min(
                                100,
                                Math.max(4, (expense / flowCap.displayMax) * 100)
                              )
                            : 0;
                        // Capped bars always exceed displayMax (the largest
                        // day is >2x the second peak the cap is set from),
                        // so the overflow segment exactly fills the plot to
                        // the ceiling (+1.2% absorbs the 1px line/padding
                        // offsets so the hatch top lands on the gridline).
                        const incomeHatchPct = incomeCapped
                          ? 101.2 - incomeSolidPct
                          : 0;
                        const expenseHatchPct = expenseCapped
                          ? 101.2 - expenseSolidPct
                          : 0;
                        const capLabelValue = Math.max(
                          incomeCapped ? income : 0,
                          expenseCapped ? expense : 0
                        );
                        const capLabelTone =
                          expenseCapped && expense >= income
                            ? "text-expense"
                            : "text-income";
                        const netPct =
                          net !== 0
                            ? Math.max(3, (Math.abs(net) / maxChartValue) * 100)
                            : 0;

                        const cashInPctOfIncome =
                          income > 0 ? (day.cashIncome / income) * 100 : 0;
                        const upiInPctOfIncome =
                          income > 0 ? (day.upiIncome / income) * 100 : 0;
                        const cashOutPctOfExpense =
                          expense > 0 ? (day.cashExpenses / expense) * 100 : 0;
                        const upiOutPctOfExpense =
                          expense > 0 ? (day.upiExpenses / expense) * 100 : 0;
                        // Capped stacks rebuilt at TRUE axis scale inside the
                        // solid (cap-clipped) span: Cash base occupies
                        // scale(cash) px, the other channel fills the solid
                        // span up to the cap threshold; hatch = overflow.
                        // Share-of-total heights would shrink the base to
                        // cap/total of its true axis height.
                        const cashOutSolidPct = expenseCapped
                          ? scope === "cash"
                            ? 100
                            : Math.min(
                                100,
                                (day.cashExpenses / flowCap.capValue) * 100
                              )
                          : cashOutPctOfExpense;
                        const upiOutSolidPct =
                          scope === "cash"
                            ? 0
                            : expenseCapped
                              ? scope === "upi"
                                ? 100
                                : Math.max(0, 100 - cashOutSolidPct)
                              : upiOutPctOfExpense;
                        const cashInSolidPct = incomeCapped
                          ? scope === "upi"
                            ? 100
                            : Math.min(
                                100,
                                (day.cashIncome / flowCap.capValue) * 100
                              )
                          : cashInPctOfIncome;
                        const upiInSolidPct =
                          scope === "upi"
                            ? 0
                            : incomeCapped
                              ? scope === "cash"
                                ? 100
                                : Math.max(0, 100 - cashInSolidPct)
                              : upiInPctOfIncome;

                        const capPillElement =
                          capLabelValue > 0 ? (
                            <span
                              className={cn(
                                "num-tabular absolute bottom-[calc(100%+44px)] z-20 flex -translate-x-1/2 flex-col items-center rounded-xl border border-foreground/30 bg-card px-2 py-1 leading-tight whitespace-nowrap",
                                capLabelTone
                              )}
                              style={{
                                left:
                                  flowCap.cappedHatch === "var(--expense)"
                                    ? "calc(50% + min(8px, (100% - 7px) / 4) + 1.5px)"
                                    : "calc(50% - min(8px, (100% - 7px) / 4) - 1.5px)",
                              }}
                            >
                              <span className="text-[11px] font-semibold">
                                {flowCap.pillTitle ?? formatINR(capLabelValue)}
                              </span>
                              {flowCap.pillSub && (
                                <span className="text-[10px] font-medium text-muted-foreground">
                                  {flowCap.pillSub}
                                </span>
                              )}
                              <span className="text-[9px] font-medium text-muted-foreground">
                                capped at {formatINR(flowCap.displayMax)}
                              </span>
                              <span
                                aria-hidden="true"
                                className="absolute top-full left-1/2 h-[42px] w-px -translate-x-1/2 bg-foreground/50"
                              />
                            </span>
                          ) : null;

                        return (
                          <button
                            key={day.date}
                            {...dayButtonProps(
                              day.date,
                              `${formatDisplayDate(day.date)}: Inflow ${formatINR(income)}, Outflow ${formatINR(expense)}, Net ${formatINR(net, { signed: true })}`
                            )}
                            className={cn(
                              "group relative flex h-full min-w-0 flex-1 justify-center rounded-t-[4px] px-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50",
                              chartMode === "flow"
                                ? "items-end gap-[3px]"
                                : "items-stretch",
                              isActive
                                ? "bg-primary/[0.06]"
                                : "hover:bg-primary/[0.035]"
                            )}
                          >
                            {chartMode === "flow" ? (
                              hasActivity || billed > 0 ? (
                                <>

                                  {income > 0 && (
                                    <span
                                      className="relative flex w-full max-w-[16px] flex-col justify-end overflow-hidden rounded-t-[4px]"
                                      style={{
                                        height: `${incomeSolidPct + incomeHatchPct}%`,
                                      }}
                                    >
                                      {incomeHatchPct > 0 && (
                                        <span
                                          aria-hidden="true"
                                          className="relative -mb-px block w-full shrink-0 overflow-hidden rounded-t-[4px] border-[1.5px] border-income"
                                          style={{
                                            height: `${(incomeHatchPct / (incomeSolidPct + incomeHatchPct)) * 100}%`,
                                          }}
                                        >
                                          <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
                                            <defs>
                                              <pattern id={`${hatchId}-inc`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                                                <rect width="5" height="5" fill="var(--income-soft)" />
                                                <line x1="0" y1="0" x2="0" y2="5" stroke="var(--income)" strokeWidth="3" />
                                              </pattern>
                                            </defs>
                                            <rect width="100%" height="100%" fill={`url(#${hatchId}-inc)`} />
                                          </svg>
                                          <svg
                                            aria-hidden="true"
                                            className="absolute inset-0 h-full w-full"
                                            viewBox="0 0 100 100"
                                            preserveAspectRatio="none"
                                            style={{ clipPath: "inset(0)" }}
                                          >
                                            <line x1="15" y1="100" x2="85" y2="0" stroke="var(--income)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                                          </svg>
                                          <span aria-hidden="true" className="absolute -left-1 bottom-0 h-[2px] w-2 bg-foreground/70" />
                                          <span aria-hidden="true" className="absolute -right-1 bottom-0 h-[2px] w-2 bg-foreground/70" />
                                        </span>
                                      )}
                                      <span
                                        className={cn(
                                          "relative flex w-full flex-col overflow-hidden transition-opacity",
                                          incomeHatchPct === 0 && "rounded-t-[4px]",
                                          !isActive && "opacity-90"
                                        )}
                                        style={{
                                          height:
                                            incomeHatchPct > 0
                                              ? `${(incomeSolidPct / (incomeSolidPct + incomeHatchPct)) * 100}%`
                                              : "100%",
                                        }}
                                      >
                                      {scope !== "cash" && upiInSolidPct > 0 && (
                                        <span
                                          className="w-full bg-primary"
                                          style={{ height: `${upiInSolidPct}%` }}
                                        />
                                      )}
                                      {scope !== "upi" && cashInSolidPct > 0 && (
                                        <span
                                          className="w-full bg-income"
                                          style={{ height: `${cashInSolidPct}%` }}
                                        />
                                      )}
                                      </span>
                                    </span>
                                  )}
                                  {expense > 0 && (
                                    <span
                                      className="relative flex w-full max-w-[16px] flex-col justify-end overflow-hidden rounded-t-[4px]"
                                      style={{
                                        height: `${expenseSolidPct + expenseHatchPct}%`,
                                      }}
                                    >
                                      {expenseHatchPct > 0 && (
                                        <span
                                          aria-hidden="true"
                                          className="relative -mb-px block w-full shrink-0 overflow-hidden rounded-t-[4px] border-[1.5px] border-expense"
                                          style={{
                                            height: `${(expenseHatchPct / (expenseSolidPct + expenseHatchPct)) * 100}%`,
                                          }}
                                        >
                                          <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
                                            <defs>
                                              <pattern id={`${hatchId}-exp`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                                                <rect width="5" height="5" fill="var(--expense-soft)" />
                                                <line x1="0" y1="0" x2="0" y2="5" stroke="var(--expense)" strokeWidth="3" />
                                              </pattern>
                                            </defs>
                                            <rect width="100%" height="100%" fill={`url(#${hatchId}-exp)`} />
                                          </svg>
                                          <svg
                                            aria-hidden="true"
                                            className="absolute inset-0 h-full w-full"
                                            viewBox="0 0 100 100"
                                            preserveAspectRatio="none"
                                            style={{ clipPath: "inset(0)" }}
                                          >
                                            <line x1="15" y1="100" x2="85" y2="0" stroke="var(--expense)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                                          </svg>
                                          <span aria-hidden="true" className="absolute -left-1 bottom-0 h-[2px] w-2 bg-foreground/70" />
                                          <span aria-hidden="true" className="absolute -right-1 bottom-0 h-[2px] w-2 bg-foreground/70" />
                                        </span>
                                      )}
                                      <span
                                        className={cn(
                                          "relative flex w-full flex-col overflow-hidden transition-opacity",
                                          expenseHatchPct === 0 && "rounded-t-[4px]",
                                          expenseHatchPct > 0 && "border-t border-card",
                                          !isActive && "opacity-90"
                                        )}
                                        style={{
                                          height:
                                            expenseHatchPct > 0
                                              ? `${(expenseSolidPct / (expenseSolidPct + expenseHatchPct)) * 100}%`
                                              : "100%",
                                        }}
                                      >
                                      {scope !== "cash" && upiOutSolidPct > 0 && (
                                        <span
                                          className={cn("w-full", UPI_OUT_SEGMENT_CLASS)}
                                          style={{ height: `${upiOutSolidPct}%` }}
                                        />
                                      )}
                                      {scope !== "upi" && cashOutSolidPct > 0 && (
                                        <span
                                          className="w-full border-t border-card bg-expense"
                                          style={{ height: `${cashOutSolidPct}%` }}
                                        />
                                      )}
                                      </span>
                                    </span>
                                  )}
                                  {capPillElement}
                                  {capLabelValue > 0 && (
                                    <>
                                      <span
                                        aria-hidden="true"
                                        className={cn(
                                          "absolute h-px w-[6px]",
                                          flowCap.cappedHatch === "var(--expense)"
                                            ? "bg-expense/60"
                                            : "bg-income/60"
                                        )}
                                        style={{
                                          top: "-2px",
                                          left:
                                            flowCap.cappedHatch === "var(--expense)"
                                              ? "calc(50% + 2 * min(8px, (100% - 7px) / 4) + 1.5px)"
                                              : "calc(50% - 1.5px)",
                                        }}
                                      />
                                      <span
                                        aria-hidden="true"
                                        className={cn(
                                          "num-tabular absolute bottom-[calc(100%+2px)] z-20 flex items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[9px] leading-none font-semibold text-white dark:text-background",
                                          flowCap.cappedHatch === "var(--expense)"
                                            ? "border-expense bg-expense"
                                            : "border-income bg-income"
                                        )}
                                        style={{
                                          left:
                                            flowCap.cappedHatch === "var(--expense)"
                                              ? "calc(50% + 2 * min(8px, (100% - 7px) / 4) + 7.5px)"
                                              : "calc(50% + 4.5px)",
                                        }}
                                      >
                                        +{formatINR(Math.max(0, capLabelValue - flowCap.displayMax))}
                                      </span>
                                    </>
                                  )}
                                </>
                              ) : (
                                <span
                                  className={cn(
                                    "mb-px h-[2px] w-full max-w-[14px] rounded-full",
                                    isFuture ? "bg-border/50" : "bg-border"
                                  )}
                                />
                              )
                            ) : hasActivity ? (
                              <span
                                className={cn(
                                  "absolute left-1/2 w-full max-w-[14px] -translate-x-1/2 rounded-[2px] transition-opacity",
                                  net >= 0 ? "bg-income" : "bg-expense",
                                  !isActive && "opacity-90"
                                )}
                                style={
                                  net >= 0
                                    ? {
                                        bottom: "50%",
                                        height: `${Math.min(50, netPct / 2)}%`,
                                      }
                                    : {
                                        top: "50%",
                                        height: `${Math.min(50, netPct / 2)}%`,
                                      }
                                }
                              />
                            ) : (
                              <span
                                className={cn(
                                  "absolute top-1/2 left-1/2 h-[2px] w-full max-w-[14px] -translate-x-1/2 rounded-full",
                                  isFuture ? "bg-border/50" : "bg-border"
                                )}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {dayPopover}
                  {axisTicksRow}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
