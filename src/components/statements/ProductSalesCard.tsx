"use client";

import { CurrencyAmount } from "@/components/CurrencyAmount";
import { formatINR } from "@/lib/format";
import type { ProductSalesBreakdown } from "@/lib/product-analytics";

interface ProductSalesCardProps {
  breakdown: ProductSalesBreakdown;
}

function scopeSubtitle(scope: ProductSalesBreakdown["scope"]): string {
  if (scope === "cash") return "Cash only";
  if (scope === "upi") return "UPI only";
  return "Cashbook + Udhari";
}

export function ProductSalesCard({ breakdown }: ProductSalesCardProps) {
  if (breakdown.rows.length === 0) return null;

  const totalProductRevenue =
    Math.round(
      breakdown.rows.reduce((sum, row) => sum + row.totalRevenue, 0) * 100
    ) / 100;

  return (
    <section
      aria-label="Products sold"
      className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] print-exact print-reset print-avoid-break"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border/70 bg-surface-warm px-4 py-3 sm:items-center sm:px-5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="metric-label">Products Sold</h2>
            <span className="text-[10px] text-muted-foreground">
              {scopeSubtitle(breakdown.scope)}
            </span>
          </div>
          <span className="num-tabular text-[10px] text-muted-foreground">
            Share of product sales
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="num-tabular rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            {breakdown.rows.length}{" "}
            {breakdown.rows.length === 1 ? "product" : "products"}
          </span>
          <CurrencyAmount
            value={totalProductRevenue}
            className="text-sm font-semibold text-income"
          />
        </div>
      </div>

      <ul className="divide-y divide-border/70">
        {breakdown.rows.map((row) => {
          const showSplit =
            row.cashUpiRevenue > 0 && row.udhariRevenue > 0;
          const barWidth = Math.min(100, Math.max(0, row.sharePercent));
          const amount = (
            <CurrencyAmount
              value={row.totalRevenue}
              className="w-24 justify-end text-[13px] font-semibold text-income"
            />
          );
          const splitLabel = showSplit
            ? `Cash/UPI ${formatINR(row.cashUpiRevenue)} · Udhari ${formatINR(row.udhariRevenue)}`
            : "";

          return (
            <li
              key={row.productKey}
              className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5"
            >
              <div className="flex min-w-0 items-start justify-between gap-3 sm:contents">
                <div className="flex min-w-0 flex-col gap-1 lg:w-[200px] lg:shrink-0">
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <span
                      className="truncate text-[13px] font-medium text-body-ink"
                      title={row.productName}
                    >
                      {row.productName}
                    </span>
                    {row.marathiName && (
                      <span className="marathi-cue shrink-0 truncate text-[11px] text-muted-foreground">
                        {row.marathiName}
                      </span>
                    )}
                  </span>
                  <span className="num-tabular inline-flex w-fit items-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground">
                    {row.quantityLabel || "—"}
                  </span>
                </div>
                <span aria-hidden="true" className="shrink-0 sm:hidden">
                  {amount}
                </span>
              </div>

              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div
                  role="img"
                  aria-label={`${row.productName}: ${row.sharePercent.toFixed(1)}% of product sales`}
                  className="flex h-1.5 min-w-[72px] flex-1 overflow-hidden rounded-full bg-muted"
                >
                  {barWidth > 0 && (
                    <div
                      className="h-full min-w-[3px] rounded-full bg-income transition-[width] duration-300"
                      style={{ width: `${barWidth}%` }}
                    />
                  )}
                </div>
                <span className="num-tabular w-10 shrink-0 text-right text-[11px] text-muted-foreground">
                  {row.sharePercent.toFixed(1)}%
                </span>
                <div className="hidden shrink-0 flex-col items-end gap-0.5 sm:flex sm:w-48">
                  {amount}
                  {showSplit && (
                    <span className="num-tabular text-[10px] whitespace-nowrap text-muted-foreground">
                      {splitLabel}
                    </span>
                  )}
                </div>
              </div>

              {showSplit && (
                <span className="num-tabular text-[10px] text-muted-foreground sm:hidden">
                  {splitLabel}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {breakdown.untrackedSalesAmount > 0 && (
        <div className="border-t border-border/70 bg-surface-warm/50 px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
          Product details recorded on{" "}
          <span className="num-tabular font-medium text-body-ink">
            {breakdown.coveragePercent ?? 0}%
          </span>{" "}
          of eligible sales ({formatINR(breakdown.trackedSalesAmount)} of{" "}
          {formatINR(breakdown.totalEligibleSales)})
        </div>
      )}
    </section>
  );
}
