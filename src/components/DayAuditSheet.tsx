"use client";

import * as React from "react";
import { ArrowRight, Receipt } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  formatDisplayDate,
  formatINR,
  formatMonthNameShort,
  formatShortDate,
} from "@/lib/format";
import { normalizeAccrualMonth } from "@/lib/storage";
import {
  formatUdhariPaymentCashbookCue,
  type UdhariPaymentMonthAttribution,
} from "@/lib/udhari";
import {
  type DayRecord,
  type DaySummary,
  type LedgerEntry,
  type UdhariOrder,
} from "@/types/ledger";

interface DayAuditSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  daySummary: DaySummary | null;
  dayRecord: DayRecord | null;
  dayUdhariOrders: UdhariOrder[];
  udhariPaymentAttributions?: Map<string, UdhariPaymentMonthAttribution>;
  onOpenInCashbook: (date: string) => void;
}
function depositTargetLabel(summary: DaySummary): string {
  switch (summary.cashDepositedTarget) {
    case "owner":
      return "Owner Draw";
    case "reimburse":
      return "Reimburse Me";
    default:
      return "Bank / Safe";
  }
}

function addedSourceLabel(summary: DaySummary): string {
  return summary.cashAddedSource === "bank" ? "Bank / ATM" : "Pocket Float";
}

function EntryRow({
  entry,
  tone,
  summaryDate,
  udhariPaymentAttributions,
}: {
  entry: LedgerEntry;
  tone: "income" | "expense";
  summaryDate: string;
  udhariPaymentAttributions?: Map<string, UdhariPaymentMonthAttribution>;
}) {
  const udhariCue =
    entry.type === "income" && entry.udhariPaymentId
      ? formatUdhariPaymentCashbookCue(
          udhariPaymentAttributions?.get(entry.udhariPaymentId),
          summaryDate,
          entry.note
        )
      : null;
  const accrualMonth =
    entry.type === "expense"
      ? normalizeAccrualMonth(entry.accrualMonth, entry.type, summaryDate)
      : undefined;

  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="truncate text-[13px] font-medium text-body-ink">
            {entry.party || (entry.type === "income" ? "Cash sale" : "Expense")}
          </span>
          {entry.udhariPaymentId && (
            <span className="rounded-full bg-udhari-soft px-1.5 py-0.5 text-[10px] font-medium text-udhari">
              Udhari
            </span>
          )}
          {accrualMonth && (
            <span className="inline-flex shrink-0 items-center rounded-md border border-udhari/40 bg-udhari-soft px-1.5 py-0.5 text-[10px] leading-4 font-medium text-udhari">
              For {formatMonthNameShort(accrualMonth)}
            </span>
          )}
        </div>
        {udhariCue ? (
          <span className="truncate text-[11px] text-muted-foreground">
            <span
              className={
                udhariCue.isPriorMonth
                  ? "font-medium text-udhari"
                  : "font-normal text-muted-foreground"
              }
            >
              {udhariCue.label}
            </span>
            {udhariCue.extraNote ? (
              <span className="font-normal text-muted-foreground">
                {" · "}
                {udhariCue.extraNote}
              </span>
            ) : null}
          </span>
        ) : entry.note ? (
          <span className="truncate text-[11px] text-muted-foreground">
            {entry.note}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span
          className={cn(
            "rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium",
            entry.mode === "upi"
              ? "bg-primary-soft text-primary"
              : "bg-muted text-muted-foreground"
          )}
        >
          {entry.mode === "upi" ? "UPI" : "Cash"}
        </span>
        <CurrencyAmount
          value={entry.amount}
          className={cn(
            "text-[13px] font-semibold",
            tone === "income" ? "text-income" : "text-foreground"
          )}
        />
      </div>
    </li>
  );
}

export function DayAuditSheet({
  open,
  onOpenChange,
  daySummary,
  dayRecord,
  dayUdhariOrders,
  udhariPaymentAttributions,
  onOpenInCashbook,
}: DayAuditSheetProps) {
  const summary = daySummary;
  const entries = React.useMemo(() => dayRecord?.entries ?? [], [dayRecord]);

  const incomeEntries = React.useMemo(
    () => entries.filter((entry) => entry.type === "income"),
    [entries]
  );
  const expenseEntries = React.useMemo(
    () => entries.filter((entry) => entry.type === "expense"),
    [entries]
  );

  if (!summary) return null;

  const hasCashAdded = summary.cashAdded > 0;
  const hasCashDeposited = summary.cashDeposited > 0;
  const hasVariance =
    summary.countVariance !== null && summary.countVariance !== 0;
  const udhariBilled = dayUdhariOrders.reduce((sum, order) => sum + order.amount, 0);

  const handleOpenCashbook = () => {
    onOpenChange(false);
    onOpenInCashbook(summary.date);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 sm:max-w-[440px]"
      >
        <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4">
          <SheetTitle className="text-base font-semibold tracking-[-0.015em] text-foreground">
            {formatDisplayDate(summary.date)}
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Day Audit · Cash + UPI Snapshot
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-4">
          {/* 3-column mini KPI strip */}
          <div className="grid grid-cols-3 gap-2">
            <div
              className={cn(
                "metric-card flex min-w-0 flex-col gap-0.5 border-t-[2px] px-2 py-2.5 sm:p-2.5",
                summary.dayNet > 0
                  ? "border-t-income"
                  : summary.dayNet < 0
                    ? "border-t-expense"
                    : "border-t-border"
              )}
            >
              <span className="truncate text-[10px] font-semibold tracking-[0.03em] text-muted-foreground uppercase sm:text-[11px] sm:tracking-[0.06em]">
                Day Net
              </span>
              <CurrencyAmount
                value={summary.dayNet}
                signed
                className={cn(
                  "text-[14px] font-medium tracking-[-0.01em] sm:text-[15px]",
                  summary.dayNet > 0
                    ? "text-income"
                    : summary.dayNet < 0
                      ? "text-expense"
                      : "text-foreground"
                )}
              />
              <span className="num-tabular text-[11px] text-muted-foreground">
                {summary.incomeCount + summary.expenseCount}{" "}
                {summary.incomeCount + summary.expenseCount === 1
                  ? "entry"
                  : "entries"}
              </span>
            </div>

            <div className="metric-card flex min-w-0 flex-col gap-0.5 border-t-[2px] border-t-primary px-2 py-2.5 sm:p-2.5">
              <span className="truncate text-[10px] font-semibold tracking-[0.03em] text-muted-foreground uppercase sm:text-[11px] sm:tracking-[0.06em]">
                Cash Box
              </span>
              <CurrencyAmount
                value={summary.closingCash}
                className={cn(
                  "text-[14px] font-medium tracking-[-0.01em] sm:text-[15px]",
                  summary.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              />
              <span className="num-tabular text-[11px] text-muted-foreground">
                {summary.countVariance === null ? "Book" : "Counted"}
              </span>
            </div>

            <div className="metric-card flex min-w-0 flex-col gap-0.5 border-t-[2px] border-t-income px-2 py-2.5 sm:p-2.5">
              <span className="truncate text-[10px] font-semibold tracking-[0.03em] text-muted-foreground uppercase sm:text-[11px] sm:tracking-[0.06em]">
                UPI Net
              </span>
              <CurrencyAmount
                value={summary.upiNet}
                signed
                className={cn(
                  "text-[14px] font-medium tracking-[-0.01em] sm:text-[15px]",
                  summary.upiNet > 0
                    ? "text-income"
                    : summary.upiNet < 0
                      ? "text-expense"
                      : "text-foreground"
                )}
              />
              <span className="num-tabular text-[11px] text-muted-foreground">
                {summary.upiIncomeCount + summary.upiExpenseCount}{" "}
                {summary.upiIncomeCount + summary.upiExpenseCount === 1
                  ? "entry"
                  : "entries"}
              </span>
            </div>
          </div>

          {/* Cash Drawer adjustments */}
          <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-warm px-3.5 py-3 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="text-body-ink">Opening cash</span>
              <CurrencyAmount
                value={summary.openingCash}
                className="font-medium text-foreground"
              />
            </div>

            {hasCashAdded && (
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 text-body-ink">
                  + Cash added
                  <span className="ml-1 text-[11px] text-muted-foreground">
                    ({addedSourceLabel(summary)})
                  </span>
                </span>
                <span className="num-tabular shrink-0 whitespace-nowrap font-medium text-foreground">
                  +{formatINR(summary.cashAdded)}
                </span>
              </div>
            )}

            {hasCashDeposited && (
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 text-body-ink">
                  − Cash deposited
                  <span className="ml-1 text-[11px] text-muted-foreground">
                    ({depositTargetLabel(summary)})
                  </span>
                </span>
                <span className="num-tabular shrink-0 whitespace-nowrap font-medium text-foreground">
                  −{formatINR(summary.cashDeposited)}
                </span>
              </div>
            )}

            {hasVariance && summary.countVariance !== null && (
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 text-muted-foreground">Nightly count variance</span>
                <span
                  className={cn(
                    "num-tabular shrink-0 whitespace-nowrap font-medium",
                    summary.countVariance > 0 ? "text-income" : "text-expense"
                  )}
                >
                  {formatINR(summary.countVariance, { signed: true })}
                </span>
              </div>
            )}

            {summary.note && (
              <p className="border-t border-border/70 pt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                {summary.note}
              </p>
            )}

            <div className="mt-0.5 flex items-center justify-between gap-3 border-t border-border pt-1.5 text-[13px]">
              <span className="font-semibold text-foreground">
                Closing cash in hand
              </span>
              <CurrencyAmount
                value={summary.effectiveClosingCash}
                className={cn(
                  "font-semibold",
                  summary.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              />
            </div>
          </div>

          {/* Itemized entries */}
          <div className="flex flex-col">
            <div className="flex items-baseline justify-between gap-2 border-b border-border pb-1.5">
              <span className="text-xs font-semibold text-foreground">
                Income <span className="marathi-cue text-muted-foreground">· जमा</span>
              </span>
              <span className="num-tabular text-[11px] text-muted-foreground">
                {incomeEntries.length}{" "}
                {incomeEntries.length === 1 ? "entry" : "entries"}
              </span>
            </div>
            {incomeEntries.length === 0 ? (
              <p className="py-2 text-[11px] text-muted-foreground">
                No income recorded.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {incomeEntries.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    tone="income"
                    summaryDate={summary.date}
                    udhariPaymentAttributions={udhariPaymentAttributions}
                  />
                ))}
              </ul>
            )}

            <div className="mt-3 flex items-baseline justify-between gap-2 border-b border-border pb-1.5">
              <span className="text-xs font-semibold text-foreground">
                Expenses{" "}
                <span className="marathi-cue text-muted-foreground">· खर्च</span>
              </span>
              <span className="num-tabular text-[11px] text-muted-foreground">
                {expenseEntries.length}{" "}
                {expenseEntries.length === 1 ? "entry" : "entries"}
              </span>
            </div>
            {expenseEntries.length === 0 ? (
              <p className="py-2 text-[11px] text-muted-foreground">
                No expenses recorded.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {expenseEntries.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    tone="expense"
                    summaryDate={summary.date}
                    udhariPaymentAttributions={udhariPaymentAttributions}
                  />
                ))}
              </ul>
            )}
          </div>

          {/* Udhari credit billed on this day */}
          {dayUdhariOrders.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-udhari">
                  <Receipt className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                  Udhari Credit Billed
                </span>
                <span className="num-tabular text-xs font-semibold text-udhari">
                  {formatINR(udhariBilled)}
                </span>
              </div>
              <ul className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                {dayUdhariOrders.map((order) => (
                  <li
                    key={order.id}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <span className="truncate text-body-ink">
                      {order.customer} · {order.productName}
                      {order.note ? ` (${order.note})` : ""}
                    </span>
                    <span className="num-tabular shrink-0">
                      {formatINR(order.amount)}
                    </span>
                  </li>
                ))}
              </ul>
              <span className="text-[11px] text-muted-foreground">
                Not counted as cash or UPI inflow.
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-border bg-surface-warm px-5 py-3.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="h-8 px-3 text-xs font-medium text-body-ink hover:bg-muted hover:text-foreground"
          >
            Close
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleOpenCashbook}
            className="h-9 w-full text-xs font-medium"
          >
            <span>Open in Daily Cashbook</span>
            <ArrowRight data-icon="inline-end" strokeWidth={1.6} />
          </Button>

          <span className="text-center text-[11px] text-muted-foreground">
            Audit snapshot as of {formatShortDate(summary.date)} · read-only view
          </span>
        </div>
      </SheetContent>
    </Sheet>
  );
}
