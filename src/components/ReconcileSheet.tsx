"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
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
import { formatDisplayDate, formatShortDate } from "@/lib/format";
import {
  type CashAddedSource,
  type CashBoxMode,
  type CashDepositedTarget,
  type DaySummary,
} from "@/types/ledger";

interface ReconcileSheetProps {
  open: boolean;
  focusTarget: "opening" | "added" | "deposited" | null;
  onOpenChange: (open: boolean) => void;
  summary: DaySummary;
  cashBoxMode: CashBoxMode;
  onChangeCashBoxMode: (mode: CashBoxMode) => void;
  onSetOpeningOverride: (value: number | null) => void;
  onSetCashAdded: (value: number) => void;
  onSetCashAddedSource: (source: CashAddedSource) => void;
  onSetCashDeposited: (value: number) => void;
  onSetCashDepositedTarget: (target: CashDepositedTarget) => void;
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
  onSetDayNote,
}: ReconcileSheetProps) {
  const [openingDraft, setOpeningDraft] = React.useState<string | null>(null);
  const [cashAddedDraft, setCashAddedDraft] = React.useState<string | null>(null);
  const [cashDepositedDraft, setCashDepositedDraft] = React.useState<string | null>(null);
  const [noteDraft, setNoteDraft] = React.useState<string | null>(null);

  const [openingFocused, setOpeningFocused] = React.useState(false);
  const openingDisplayValue =
    openingDraft !== null
      ? openingDraft
      : openingFocused
        ? String(summary.openingCash)
        : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(
            summary.openingCash
          );
  const cashAddedValue =
    cashAddedDraft ?? (summary.cashAdded > 0 ? String(summary.cashAdded) : "");
  const cashDepositedValue =
    cashDepositedDraft ??
    (summary.cashDeposited > 0 ? String(summary.cashDeposited) : "");
  const noteValue = noteDraft ?? (summary.note ?? "");

  const openingRef = React.useRef<HTMLInputElement>(null);
  const addedRef = React.useRef<HTMLInputElement>(null);
  const depositedRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open || !focusTarget) return;
    const timer = setTimeout(() => {
      const map = {
        opening: openingRef.current,
        added: addedRef.current,
        deposited: depositedRef.current,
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
          ? `Carried from ${formatShortDate(summary.carriedFromDate)}`
          : cashBoxMode === "daily-zero"
            ? "Fresh ₹0"
            : "Start of ledger";

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      commitOpening();
      commitAdded();
      commitDeposited();
      commitNote();
    }
    onOpenChange(nextOpen);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 bg-card p-0 sm:max-w-[440px]"
        >
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle className="text-base font-medium tracking-[-0.015em] text-foreground">
              Drawer Adjustments
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              {formatDisplayDate(summary.date)} · Opening float &amp; drawer transfers
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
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
                  type={openingFocused ? "number" : "text"}
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={openingDisplayValue}
                  onFocus={() => setOpeningFocused(true)}
                  onChange={(e) => setOpeningDraft(e.target.value)}
                  onBlur={() => {
                    setOpeningFocused(false);
                    commitOpening();
                  }}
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

          <div className="flex flex-col gap-2 rounded-xl bg-surface-warm p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Opening cash</span>
              <CurrencyAmount
                value={summary.openingCash}
                className="font-medium text-foreground"
              />
            </div>
            {summary.cashAdded > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  + Cash added ({summary.cashAddedSource === "bank" ? "Bank/ATM" : "My Pocket"})
                </span>
                <CurrencyAmount
                  value={summary.cashAdded}
                  className="font-medium text-foreground"
                />
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                + Cash income <span className="marathi-cue">रोख जमा</span>
              </span>
              <CurrencyAmount
                value={summary.cashIncome}
                className="font-medium text-income"
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                − Cash expenses <span className="marathi-cue">रोख खर्च</span>
              </span>
              <CurrencyAmount
                value={summary.cashExpenses}
                className="font-medium text-foreground"
              />
            </div>
            {summary.cashDeposited > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  − Cash out (
                  {summary.cashDepositedTarget === "bank"
                    ? "Bank"
                    : summary.cashDepositedTarget === "reimburse"
                      ? "Reimburse Me"
                      : "Handed Over"}
                  )
                </span>
                <CurrencyAmount
                  value={summary.cashDeposited}
                  className="font-medium text-foreground"
                />
              </div>
            )}
            {summary.pouchSaved > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  − Auto-swept to Pouch
                </span>
                <CurrencyAmount
                  value={summary.pouchSaved}
                  className="font-medium text-foreground"
                />
              </div>
            )}
            {summary.pouchDrawerAdjustment !== 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  Pouch settlement adj.
                </span>
                <CurrencyAmount
                  value={summary.pouchDrawerAdjustment}
                  signed
                  className="font-medium text-foreground"
                />
              </div>
            )}
            <Separator className="my-0.5" />
            <div className="flex items-center justify-between text-sm font-semibold">
              <span className="text-foreground">Book closing cash</span>
              <CurrencyAmount
                value={summary.closingCash}
                className={cn(
                  summary.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              />
            </div>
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
              className="h-9 text-xs"
            />
          </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border bg-card px-5 py-3.5">
            <span className="text-xs text-muted-foreground">
              Changes save automatically
            </span>
            <Button
              type="button"
              size="sm"
              onClick={() => handleOpenChange(false)}
              className="h-8 px-4 text-xs font-medium"
            >
              Done
            </Button>
          </div>
        </SheetContent>
    </Sheet>
  );
}
