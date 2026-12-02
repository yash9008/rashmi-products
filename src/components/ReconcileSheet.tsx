"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import {
  type CashAddedSource,
  type CashBoxMode,
  type CashDepositedTarget,
  type DaySummary,
} from "@/types/ledger";

interface ReconcileSheetProps {
  open: boolean;
  focusTarget: "opening" | "added" | "deposited" | "count" | null;
  onOpenChange: (open: boolean) => void;
  summary: DaySummary;
  cashBoxMode: CashBoxMode;
  onChangeCashBoxMode: (mode: CashBoxMode) => void;
  onSetOpeningOverride: (value: number | null) => void;
  onSetCashAdded: (value: number) => void;
  onSetCashAddedSource: (source: CashAddedSource) => void;
  onSetCashDeposited: (value: number) => void;
  onSetCashDepositedTarget: (target: CashDepositedTarget) => void;
  onSetActualCashCount: (value: number | null) => void;
  onSetDayNote: (note: string) => void;
}

export function ReconcileSheet(props: ReconcileSheetProps) {
  return <ReconcileSheetInner key={props.summary.date} {...props} />;
}

function ReconcileSheetInner({
  open,
  focusTarget,
  onOpenChange,
  summary,
  cashBoxMode,
  onChangeCashBoxMode,
  onSetOpeningOverride,
  onSetCashAdded,
  onSetCashAddedSource,
  onSetCashDeposited,
  onSetCashDepositedTarget,
  onSetActualCashCount,
  onSetDayNote,
}: ReconcileSheetProps) {
  const [openingDraft, setOpeningDraft] = React.useState<string | null>(null);
  const [cashAddedDraft, setCashAddedDraft] = React.useState<string | null>(null);
  const [cashDepositedDraft, setCashDepositedDraft] = React.useState<string | null>(null);
  const [actualCountDraft, setActualCountDraft] = React.useState<string | null>(null);
  const [noteDraft, setNoteDraft] = React.useState<string | null>(null);

  const openingValue = openingDraft ?? String(summary.openingCash);
  const cashAddedValue =
    cashAddedDraft ?? (summary.cashAdded > 0 ? String(summary.cashAdded) : "");
  const cashDepositedValue =
    cashDepositedDraft ??
    (summary.cashDeposited > 0 ? String(summary.cashDeposited) : "");
  const actualCountValue =
    actualCountDraft ??
    (summary.actualCashCount !== null ? String(summary.actualCashCount) : "");
  const noteValue = noteDraft ?? (summary.note ?? "");

  const openingRef = React.useRef<HTMLInputElement>(null);
  const addedRef = React.useRef<HTMLInputElement>(null);
  const depositedRef = React.useRef<HTMLInputElement>(null);
  const countRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open || !focusTarget) return;
    const timer = setTimeout(() => {
      const map = {
        opening: openingRef.current,
        added: addedRef.current,
        deposited: depositedRef.current,
        count: countRef.current,
      };
      const el = map[focusTarget];
      el?.focus();
      el?.select();
    }, 120);
    return () => clearTimeout(timer);
  }, [open, focusTarget]);

  const commitOpening = () => {
    if (openingDraft === null) return;
    const trimmed = openingDraft.trim();
    setOpeningDraft(null);
    if (trimmed === "") {
      if (summary.openingSource === "manual") {
        onSetOpeningOverride(null);
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (rounded === summary.openingCash && summary.openingSource !== "manual") {
      return;
    }
    onSetOpeningOverride(rounded);
  };

  const commitAdded = () => {
    if (cashAddedDraft === null) return;
    const trimmed = cashAddedDraft.trim();
    setCashAddedDraft(null);
    if (trimmed === "") {
      if (summary.cashAdded !== 0) {
        onSetCashAdded(0);
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (rounded !== summary.cashAdded) {
      onSetCashAdded(rounded);
    }
  };

  const commitDeposited = () => {
    if (cashDepositedDraft === null) return;
    const trimmed = cashDepositedDraft.trim();
    setCashDepositedDraft(null);
    if (trimmed === "") {
      if (summary.cashDeposited !== 0) {
        onSetCashDeposited(0);
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (rounded !== summary.cashDeposited) {
      onSetCashDeposited(rounded);
    }
  };

  const commitActualCount = () => {
    if (actualCountDraft === null) return;
    const trimmed = actualCountDraft.trim();
    setActualCountDraft(null);
    if (trimmed === "") {
      if (summary.actualCashCount !== null) {
        onSetActualCashCount(null);
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (rounded !== summary.actualCashCount) {
      onSetActualCashCount(rounded);
    }
  };

  const commitNote = () => {
    if (noteDraft === null) return;
    const nextNote = noteDraft.trim();
    setNoteDraft(null);
    if (nextNote !== (summary.note ?? "")) {
      onSetDayNote(nextNote);
    }
  };

  const openingOrigin =
    summary.openingSource === "manual"
      ? "Manual override"
      : summary.openingSource === "month-reset"
        ? "New month reset (₹0)"
        : summary.openingSource === "carried" && summary.carriedFromDate
          ? summary.carriedFromActualCount
            ? `From counted cash · ${formatShortDate(summary.carriedFromDate)}`
            : `Carried from ${formatShortDate(summary.carriedFromDate)}`
          : cashBoxMode === "daily-zero"
            ? "Fresh ₹0"
            : "Start of ledger";

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      commitOpening();
      commitAdded();
      commitDeposited();
      commitActualCount();
      commitNote();
    }
    onOpenChange(nextOpen);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto bg-card p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-border px-5 py-4">
          <SheetTitle className="text-base font-semibold text-foreground">
            Reconcile Cash
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {formatDisplayDate(summary.date)} · Physical drawer adjustments &amp;
            nightly count
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 p-5">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Cash Box Mode
              </span>
              <ToggleGroup
                value={[cashBoxMode]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "monthly-reset" ||
                    next === "continuous" ||
                    next === "daily-zero"
                  ) {
                    onChangeCashBoxMode(next);
                  }
                }}
                spacing={0}
                className="rounded-lg bg-muted p-0.5"
                aria-label="Cash box mode"
              >
                <ToggleGroupItem
                  value="monthly-reset"
                  className="h-7 rounded-md border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Monthly
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="continuous"
                  className="h-7 rounded-md border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Continuous
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="daily-zero"
                  className="h-7 rounded-md border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Fresh ₹0
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <p className="text-xs text-muted-foreground">
              {cashBoxMode === "monthly-reset"
                ? "Carries Closing Cash day-to-day within the month, and resets Opening Cash to ₹0 on the 1st of every month."
                : cashBoxMode === "continuous"
                  ? "Today's Net resets to ₹0 daily, while yesterday's Closing Cash carries forward across months."
                  : "Both Today's Net and Opening Cash start fresh from ₹0 every morning."}
            </p>
          </div>

          <Separator />

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="sheet-opening-cash"
                  className="text-xs font-medium text-foreground"
                >
                  Opening Cash
                </label>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground">
                    {openingOrigin}
                  </span>
                  {summary.openingSource === "manual" && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Reset opening cash to automatic"
                      onClick={() => {
                        setOpeningDraft(null);
                        onSetOpeningOverride(null);
                      }}
                    >
                      <RotateCcw />
                    </Button>
                  )}
                </div>
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                  ₹
                </span>
                <Input
                  ref={openingRef}
                  id="sheet-opening-cash"
                  type="number"
                  min="0"
                  step="any"
                  value={openingValue}
                  onChange={(e) => setOpeningDraft(e.target.value)}
                  onBlur={commitOpening}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitOpening();
                    }
                  }}
                  className="num-tabular pl-6 text-right font-semibold"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="sheet-cash-added"
                  className="text-xs font-medium text-foreground"
                >
                  Cash Added
                </label>
                <span className="text-[11px] text-muted-foreground">
                  Excluded from business income
                </span>
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                  ₹
                </span>
                <Input
                  ref={addedRef}
                  id="sheet-cash-added"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={cashAddedValue}
                  onChange={(e) => setCashAddedDraft(e.target.value)}
                  onBlur={commitAdded}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitAdded();
                    }
                  }}
                  className="num-tabular pl-6 text-right font-semibold"
                />
              </div>
              <ToggleGroup
                value={[summary.cashAddedSource]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (next === "pocket" || next === "bank") {
                    onSetCashAddedSource(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5"
                aria-label="Cash added source"
              >
                <ToggleGroupItem
                  value="pocket"
                  className="h-6.5 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  My Pocket (Reimburse)
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="bank"
                  className="h-6.5 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Bank / ATM
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="sheet-cash-deposited"
                  className="text-xs font-medium text-foreground"
                >
                  Cash Out / Deposited
                </label>
                <span className="text-[11px] text-muted-foreground">
                  Excluded from business expenses
                </span>
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                  ₹
                </span>
                <Input
                  ref={depositedRef}
                  id="sheet-cash-deposited"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={cashDepositedValue}
                  onChange={(e) => setCashDepositedDraft(e.target.value)}
                  onBlur={commitDeposited}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitDeposited();
                    }
                  }}
                  className="num-tabular pl-6 text-right font-semibold"
                />
              </div>
              <ToggleGroup
                value={[summary.cashDepositedTarget]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "owner" ||
                    next === "bank" ||
                    next === "reimburse"
                  ) {
                    onSetCashDepositedTarget(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5"
                aria-label="Cash deposited target"
              >
                <ToggleGroupItem
                  value="owner"
                  className="h-6.5 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Handed Over
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="bank"
                  className="h-6.5 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Bank
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="reimburse"
                  className="h-6.5 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Reimburse Me
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          <Separator />

          <div className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Opening Cash</span>
              <span className="num-tabular font-medium">
                {formatINR(summary.openingCash)}
              </span>
            </div>
            {summary.cashAdded > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  + Cash Added ({summary.cashAddedSource === "bank" ? "Bank/ATM" : "My Pocket"})
                </span>
                <span className="num-tabular font-medium">
                  {formatINR(summary.cashAdded)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">+ Cash Income (जमा)</span>
              <span className="num-tabular font-medium text-income">
                {formatINR(summary.cashIncome)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">− Cash Expenses (नावे)</span>
              <span className="num-tabular font-medium">
                {formatINR(summary.cashExpenses)}
              </span>
            </div>
            {summary.cashDeposited > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  − Cash Out (
                  {summary.cashDepositedTarget === "bank"
                    ? "Bank"
                    : summary.cashDepositedTarget === "reimburse"
                      ? "Reimburse Me"
                      : "Handed Over"}
                  )
                </span>
                <span className="num-tabular font-medium">
                  {formatINR(summary.cashDeposited)}
                </span>
              </div>
            )}
            <Separator />
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Book Closing Cash</span>
              <span
                className={cn(
                  "num-tabular",
                  summary.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              >
                {formatINR(summary.closingCash)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="sheet-actual-count"
                className="text-xs font-medium text-foreground"
              >
                Nightly Cash Count
              </label>
              {summary.countVariance !== null && (
                <Badge
                  variant="secondary"
                  className={cn(
                    "num-tabular text-[11px] font-semibold",
                    summary.countVariance === 0
                      ? "bg-income-soft text-income"
                      : "bg-expense-soft text-expense"
                  )}
                >
                  {summary.countVariance === 0
                    ? "Matched"
                    : summary.countVariance > 0
                      ? `Excess ${formatINR(summary.countVariance)}`
                      : `Short ${formatINR(Math.abs(summary.countVariance))}`}
                </Badge>
              )}
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                ₹
              </span>
              <Input
                ref={countRef}
                id="sheet-actual-count"
                type="number"
                min="0"
                step="any"
                placeholder="Actual cash counted in pocket..."
                value={actualCountValue}
                onChange={(e) => setActualCountDraft(e.target.value)}
                onBlur={commitActualCount}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitActualCount();
                  }
                }}
                className="num-tabular pl-6 text-right font-semibold"
              />
            </div>
            {summary.countVariance !== null && summary.countVariance !== 0 && (
              <p className="text-[11px] text-muted-foreground">
                Tomorrow opens with counted cash ({formatINR(summary.effectiveClosingCash)}); this variance is logged in Monthly Statements.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="sheet-day-note"
              className="text-xs font-medium text-foreground"
            >
              Day Note <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              id="sheet-day-note"
              value={noteValue}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={commitNote}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitNote();
                }
              }}
              placeholder="e.g., Handed ₹5,000 to Mom, took ₹500 float..."
              className="h-8.5 text-xs"
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
