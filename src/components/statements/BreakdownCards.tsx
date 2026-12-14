import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import type {
  GroupedTotal,
  MonthlyStatement,
} from "@/types/ledger";
import {
  BREAKDOWN_LIMIT,
  buildDualToneShares,
  channelLabel,
  scopedBreakdown,
  scopedTotals,
  UPI_OUT_SEGMENT_CLASS,
  type ChannelScope,
} from "./helpers";

interface BreakdownCardsProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  expanded: boolean;
  onToggleExpanded: () => void;
}

function MoMDeltaBadge({
  row,
  invert = false,
}: {
  row: GroupedTotal;
  invert?: boolean;
}) {
  if (row.deltaPercent == null) return null;
  const favorable = invert
    ? row.deltaAmount !== undefined && row.deltaAmount <= 0
    : row.deltaPercent >= 0;
  return (
    <span
      className={cn(
        "num-tabular inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-medium",
        favorable ? "bg-income-soft text-income" : "bg-muted text-muted-foreground"
      )}
    >
      {row.deltaPercent >= 0 ? (
        <ArrowUp className="size-2.5" strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <ArrowDown className="size-2.5" strokeWidth={1.6} aria-hidden="true" />
      )}
      <span>
        {row.deltaPercent >= 0 ? "+" : ""}
        {row.deltaPercent.toFixed(0)}%
      </span>
    </span>
  );
}

function BreakdownRowItem({
  row,
  scope,
  momLabel,
  kind,
}: {
  row: GroupedTotal;
  scope: ChannelScope;
  momLabel: string | null;
  kind: "income" | "expense";
}) {
  const dual = buildDualToneShares(row);
  const barWidth = Math.min(100, Math.max(0, row.sharePercent));
  // In a single-channel scope the row total is already that channel's —
  // a dual-tone bar would claim the other channel's share, so stay single.
  const cashWidth =
    scope === "all" ? (barWidth * dual.cashPercent) / 100 : barWidth;
  const upiWidth =
    scope === "all" ? (barWidth * dual.upiPercent) / 100 : 0;

  const cashSegmentClass = kind === "income" ? "bg-income" : "bg-expense";
  const upiSegmentClass =
    kind === "income" ? "bg-primary" : UPI_OUT_SEGMENT_CLASS;

  const amount = (
    <CurrencyAmount
      value={row.total}
      className={cn(
        "w-20 justify-end text-[13px] font-semibold",
        kind === "income" ? "text-income" : "text-expense"
      )}
    />
  );

  return (
    <li className="flex flex-col gap-1.5 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      {/* Mobile: name + amount share line 1 (bar/% go full-width below);
          sm+ contents makes the amount join the right-hand cluster. */}
      <div className="flex min-w-0 items-start justify-between gap-3 sm:contents">
        <div className="flex min-w-0 flex-col gap-0.5 lg:w-[168px] lg:shrink-0">
        <span className="truncate text-[13px] font-medium text-body-ink" title={row.name}>
          {row.name}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
          <span>{channelLabel(row, scope)}</span>
          {momLabel && row.deltaPercent != null && (
            <>
              <span aria-hidden="true">·</span>
              <MoMDeltaBadge row={row} invert={kind === "expense"} />
              <span className="num-tabular">vs {momLabel}</span>
            </>
          )}
          </span>
        </div>
        <span aria-hidden="true" className="shrink-0 sm:hidden">
          {amount}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div
          className="flex h-1.5 min-w-[72px] flex-1 gap-[2px] overflow-hidden rounded-full bg-muted lg:min-w-[140px]"
          role="img"
          aria-label={
            scope === "all" && row.cashTotal + row.upiTotal > 0
              ? `${row.name} split: Cash ${dual.cashPercent.toFixed(0)}%, UPI ${dual.upiPercent.toFixed(0)}%`
              : undefined
          }
        >
          {scope === "all" ? (
            <>
              {cashWidth > 0 && (
                <div
                  className={cn("h-full min-w-[3px]", cashSegmentClass)}
                  style={{ width: `${cashWidth}%` }}
                />
              )}
              {upiWidth > 0 && (
                <div
                  className={cn("h-full min-w-[3px]", upiSegmentClass)}
                  style={{ width: `${upiWidth}%` }}
                />
              )}
            </>
          ) : (
            barWidth > 0 && (
              <div
                className={cn(
                  "h-full min-w-[3px]",
                  scope === "cash" ? cashSegmentClass : upiSegmentClass
                )}
                style={{ width: `${barWidth}%` }}
              />
            )
          )}
        </div>
        <span className="num-tabular w-10 text-right text-[11px] text-muted-foreground">
          {row.sharePercent.toFixed(1)}%
        </span>
        <span className="max-sm:hidden">{amount}</span>
      </div>
    </li>
  );
}

export function BreakdownCards({
  statement,
  scope,
  expanded,
  onToggleExpanded,
}: BreakdownCardsProps) {
  const mom = statement.momComparison;
  const scoped = scopedTotals(statement, scope);

  const incomeRows = scopedBreakdown(
    statement.incomeByParty,
    scope,
    scoped.inflow
  );
  const expenseRows = scopedBreakdown(
    statement.expensesByLabel,
    scope,
    scoped.outflow
  );

  const visibleIncomeRows = expanded
    ? incomeRows
    : incomeRows.slice(0, BREAKDOWN_LIMIT);
  const visibleExpenseRows = expanded
    ? expenseRows
    : expenseRows.slice(0, BREAKDOWN_LIMIT);

  const topThreeShare = (rows: GroupedTotal[]) =>
    rows.slice(0, 3).reduce((sum, row) => sum + row.sharePercent, 0);

  const momLabel = mom && scope === "all" ? mom.comparisonRangeLabel : null;

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      {/* Income by party */}
      <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-card print-exact print-reset print-avoid-break">
        <div className="flex items-start justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 sm:items-center sm:px-5">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-2">
              <h2 className="metric-label">
                {scope === "upi" ? "UPI Inflow by Party" : "Income by Party"}
              </h2>
              <span
                className="hidden shrink-0 text-[10px] text-muted-foreground min-[420px]:inline"
                title="Cash/UPI actually received in this period (incl. Udhari collections received). Earned income (₹ totals in the bridge/KPIs) also counts Udhari billed."
              >
                Received only · Share of panel
              </span>
              {incomeRows.length >= 3 && (
                <span className="num-tabular shrink-0 rounded-full bg-income-soft px-1.5 py-0.5 text-[10px] font-medium text-income">
                  Top 3 = {topThreeShare(incomeRows).toFixed(0)}%
                </span>
              )}
            </div>
            <span className="text-[10px] text-muted-foreground min-[420px]:hidden">
              Received only · Share of panel
            </span>
          </div>
          <CurrencyAmount
            value={scoped.inflow}
            className={cn(
              "shrink-0 text-sm font-semibold",
              scoped.inflow > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
        </div>

        {incomeRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            No income entries in this period.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {visibleIncomeRows.map((row) => (
              <BreakdownRowItem
                key={row.name}
                row={row}
                scope={scope}
                momLabel={momLabel}
                kind="income"
              />
            ))}
          </ul>
        )}

        {incomeRows.length > BREAKDOWN_LIMIT && (
          <div className="mt-auto border-t border-border px-4 py-2">
            <button
              type="button"
              onClick={onToggleExpanded}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-body-ink hover:text-foreground"
            >
              {expanded
                ? `Show top ${BREAKDOWN_LIMIT}`
                : `Show all ${incomeRows.length}`}
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className={cn(
                    "size-3.5 transition-transform",
                    expanded && "rotate-180"
                  )}
                />
            </button>
          </div>
        )}
      </section>

      {/* Expenses by category */}
      <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-card print-exact print-reset print-avoid-break">
        <div className="flex items-start justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 sm:items-center sm:px-5">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="metric-label">Expenses by Category</h2>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              Share of panel
            </span>
            {expenseRows.length >= 3 && (
              <span className="num-tabular shrink-0 rounded-full bg-expense-soft px-1.5 py-0.5 text-[10px] font-medium text-expense">
                Top 3 = {topThreeShare(expenseRows).toFixed(0)}%
              </span>
            )}
          </div>
          <CurrencyAmount
            value={scoped.outflow}
            className={cn(
              "shrink-0 text-sm font-semibold",
              scoped.outflow > 0 ? "text-expense" : "text-muted-foreground"
            )}
          />
        </div>

        {expenseRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            No expense entries in this period.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {visibleExpenseRows.map((row) => (
              <BreakdownRowItem
                key={row.name}
                row={row}
                scope={scope}
                momLabel={momLabel}
                kind="expense"
              />
            ))}
          </ul>
        )}

        {expenseRows.length > BREAKDOWN_LIMIT && (
          <div className="mt-auto border-t border-border px-4 py-2">
            <button
              type="button"
              onClick={onToggleExpanded}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-body-ink hover:text-foreground"
            >
              {expanded
                ? `Show top ${BREAKDOWN_LIMIT}`
                : `Show all ${expenseRows.length}`}
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className={cn(
                    "size-3.5 transition-transform",
                    expanded && "rotate-180"
                  )}
                />
          </button>
          </div>
        )}
      </section>
    </div>
  );
}
