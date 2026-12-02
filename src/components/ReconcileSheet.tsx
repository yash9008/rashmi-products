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
import { type CashBoxMode, type DaySummary } from "@/types/ledger";

interface ReconcileSheetProps {
  open: boolean;
  focusTarget: "opening" | "added" | "deposited" | "count" | null;
  onOpenChange: (open: boolean) => void;
  summary: DaySummary;
  cashBoxMode: CashBoxMode;
  onChangeCashBoxMode: (mode: CashBoxMode) => void;
  onSetOpeningOverride: (value: number | null) => void;
  onSetCashAdded: (value: number) => void;
  onSetCashDeposited: (value: number) => void;
  onSetActualCashCount: (value: number | null) => void;
}

export function ReconcileSheet({
  open,
  focusTarget,
  onOpenChange,
  summary,
  cashBoxMode,
  onChangeCashBoxMode,
  onSetOpeningOverride,
  onSetCashAdded,
  onSetCashDeposited,
  onSetActualCashCount,
}: ReconcileSheetProps) {
  const syncKey = `${summary.date}:${summary.openingCash}:${summary.cashAdded}:${summary.cashDeposited}:${summary.actualCashCount ?? "null"}`;

  return (
    <ReconcileSheetInner
      key={syncKey}
      open={open}
      focusTarget={focusTarget}
      onOpenChange={onOpenChange}
      summary={summary}
      cashBoxMode={cashBoxMode}
      onChangeCashBoxMode={onChangeCashBoxMode}
      onSetOpeningOverride={onSetOpeningOverride}
      onSetCashAdded={onSetCashAdded}
      onSetCashDeposited={onSetCashDeposited}
      onSetActualCashCount={onSetActualCashCount}
    />
  );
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
  onSetCashDeposited,
  onSetActualCashCount,
}: ReconcileSheetProps) {
  const [openingDraft, setOpeningDraft] = React.useState(String(summary.openingCash));
  const [cashAddedDraft, setCashAddedDraft] = React.useState(
    summary.cashAdded > 0 ? String(summary.cashAdded) : ""
  );
  const [cashDepositedDraft, setCashDepositedDraft] = React.useState(
    summary.cashDeposited > 0 ? String(summary.cashDeposited) : ""
  );
  const [actualCountDraft, setActualCountDraft] = React.useState(
    summary.actualCashCount !== null ? String(summary.actualCashCount) : ""
  );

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
    const trimmed = openingDraft.trim();
    if (trimmed === "") {
      onSetOpeningOverride(null);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setOpeningDraft(String(summary.openingCash));
      return;
    }
    onSetOpeningOverride(Math.round(parsed * 100) / 100);
  };

  const commitAdded = () => {
    const trimmed = cashAddedDraft.trim();
    if (trimmed === "") {
      onSetCashAdded(0);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setCashAddedDraft(summary.cashAdded > 0 ? String(summary.cashAdded) : "");
      return;
    }
    onSetCashAdded(Math.round(parsed * 100) / 100);
  };

  const commitDeposited = () => {
    const trimmed = cashDepositedDraft.trim();
    if (trimmed === "") {
      onSetCashDeposited(0);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setCashDepositedDraft(
        summary.cashDeposited > 0 ? String(summary.cashDeposited) : ""
      );
      return;
    }
    onSetCashDeposited(Math.round(parsed * 100) / 100);
  };

  const commitActualCount = () => {
    const trimmed = actualCountDraft.trim();
    if (trimmed === "") {
      onSetActualCashCount(null);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setActualCountDraft(
        summary.actualCashCount !== null ? String(summary.actualCashCount) : ""
      );
      return;
    }
    onSetActualCashCount(Math.round(parsed * 100) / 100);
  };

  const openingOrigin =
    summary.openingSource === "manual"
      ? "Manual override"
      : summary.openingSource === "carried" && summary.carriedFromDate
        ? `Carried from ${formatShortDate(summary.carriedFromDate)}`
        : cashBoxMode === "continuous"
          ? "Start of ledger"
          : "Fresh ₹0";

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (openingDraft.trim() !== String(summary.openingCash)) {
        commitOpening();
      }
      if (
        cashAddedDraft.trim() !==
        (summary.cashAdded > 0 ? String(summary.cashAdded) : "")
      ) {
        commitAdded();
      }
      if (
        cashDepositedDraft.trim() !==
        (summary.cashDeposited > 0 ? String(summary.cashDeposited) : "")
      ) {
        commitDeposited();
      }
      if (
        actualCountDraft.trim() !==
        (summary.actualCashCount !== null ? String(summary.actualCashCount) : "")
      ) {
        commitActualCount();
      }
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
                  if (next === "continuous" || next === "daily-zero") {
                    onChangeCashBoxMode(next);
                  }
                }}
                spacing={0}
                className="rounded-lg bg-muted p-0.5"
                aria-label="Cash box mode"
              >
                <ToggleGroupItem
                  value="continuous"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Continuous
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="daily-zero"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Fresh ₹0
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <p className="text-xs text-muted-foreground">
              {cashBoxMode === "continuous"
                ? "Today's Net resets to ₹0 daily, while yesterday's Closing Cash carries forward as Opening Cash."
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
                      onClick={() => onSetOpeningOverride(null)}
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
                  value={openingDraft}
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
                  Cash Added (Pocket / Bank)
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
                  value={cashAddedDraft}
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
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="sheet-cash-deposited"
                  className="text-xs font-medium text-foreground"
                >
                  Cash Deposited / Handed Over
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
                  value={cashDepositedDraft}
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
                <span className="text-muted-foreground">+ Cash Added (Float)</span>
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
                  − Cash Deposited / Handed Over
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
                value={actualCountDraft}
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
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
