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
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import {
  evaluatePouchCountInput,
  resolvePouchCutoffTargets,
  type PouchCutoff,
} from "@/lib/pouch-verify";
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
  allSummaries: Record<string, DaySummary>;
  cashBoxMode: CashBoxMode;
  onChangeCashBoxMode: (mode: CashBoxMode) => void;
  onSetOpeningOverride: (value: number | null) => void;
  onSetCashAdded: (value: number) => void;
  onSetCashAddedSource: (source: CashAddedSource) => void;
  onSetCashDeposited: (value: number) => void;
  onSetCashDepositedTarget: (target: CashDepositedTarget) => void;
  onSetActualCashCountForDate: (date: string, value: number | null) => void;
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
  allSummaries,
  cashBoxMode,
  onChangeCashBoxMode,
  onSetOpeningOverride,
  onSetCashAdded,
  onSetCashAddedSource,
  onSetCashDeposited,
  onSetCashDepositedTarget,
  onSetActualCashCountForDate,
  onSetDayNote,
}: ReconcileSheetProps) {
  const [openingDraft, setOpeningDraft] = React.useState<string | null>(null);
  const [cashAddedDraft, setCashAddedDraft] = React.useState<string | null>(null);
  const [cashDepositedDraft, setCashDepositedDraft] = React.useState<string | null>(null);
  const [countDraft, setCountDraft] = React.useState<string | null>(null);
  const [countCutoff, setCountCutoff] = React.useState<PouchCutoff>("today");
  const [noteDraft, setNoteDraft] = React.useState<string | null>(null);

  const pouchTargets = resolvePouchCutoffTargets(
    summary,
    allSummaries,
    cashBoxMode
  );
  const activeCutoff: PouchCutoff =
    countCutoff === "prior" && pouchTargets.priorDate !== null
      ? "prior"
      : "today";
  const activeTargetDate =
    activeCutoff === "prior" && pouchTargets.priorDate !== null
      ? pouchTargets.priorDate
      : pouchTargets.todayDate;
  const activeExpectedCash =
    activeCutoff === "prior" && pouchTargets.priorExpectedCash !== null
      ? pouchTargets.priorExpectedCash
      : pouchTargets.todayExpectedCash;
  const activeExistingCount =
    activeCutoff === "prior"
      ? pouchTargets.priorExistingCount
      : pouchTargets.todayExistingCount;
  const countEvaluation =
    countDraft !== null
      ? evaluatePouchCountInput({
          rawInput: countDraft,
          cutoff: activeCutoff,
          targets: pouchTargets,
        })
      : null;
  const countDraftInvalid =
    countDraft !== null && countDraft.trim() !== "" && countEvaluation === null;
  const countAlreadySaved =
    countEvaluation !== null && activeExistingCount === countEvaluation.parsed;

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
  const countValue =
    countDraft ??
    (activeExistingCount !== null ? String(activeExistingCount) : "");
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

  /**
   * Exact matches can save on Enter / the Save button. Non-zero variances
   * never auto-save on blur or sheet close — they need an explicit click.
   */
  const commitExactCount = () => {
    if (countDraft === null) return;
    const result = evaluatePouchCountInput({
      rawInput: countDraft,
      cutoff: activeCutoff,
      targets: pouchTargets,
    });
    if (!result || result.variance !== 0) return;
    if (activeExistingCount !== result.parsed) {
      onSetActualCashCountForDate(result.targetDate, result.parsed);
    }
    setCountDraft(null);
  };

  const handleSaveCountWithVariance = () => {
    if (!countEvaluation || countEvaluation.variance === 0) return;
    onSetActualCashCountForDate(
      countEvaluation.targetDate,
      countEvaluation.parsed
    );
    setCountDraft(null);
  };

  const handleSavePriorCheckpoint = () => {
    if (
      !countEvaluation ||
      !countEvaluation.matchesPriorInstead ||
      pouchTargets.priorDate === null
    ) {
      return;
    }
    onSetActualCashCountForDate(
      pouchTargets.priorDate,
      countEvaluation.parsed
    );
    setCountCutoff("prior");
    setCountDraft(null);
  };

  const handleMatchExpectedCash = () => {
    setCountDraft(null);
    if (activeExistingCount !== activeExpectedCash) {
      onSetActualCashCountForDate(activeTargetDate, activeExpectedCash);
    }
  };

  const handleClearCount = () => {
    setCountDraft(null);
    if (activeExistingCount !== null) {
      onSetActualCashCountForDate(activeTargetDate, null);
    }
  };

  const handleSelectCountCutoff = (next: PouchCutoff) => {
    setCountCutoff(next);
    setCountDraft(null);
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
      // A pouch count (especially a variance) must never silently save on close.
      setCountDraft(null);
      setCountCutoff("today");
      commitNote();
    }
    onOpenChange(nextOpen);
  };

  const savedCountVariance =
    activeExistingCount !== null
      ? (() => {
          const variance =
            Math.round((activeExistingCount - activeExpectedCash) * 100) / 100;
          return Object.is(variance, -0) ? 0 : variance;
        })()
      : null;

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 sm:max-w-[440px]"
        >
          <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4">
            <SheetTitle className="text-base font-semibold tracking-[-0.015em] text-foreground">
              Drawer Adjustments
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              {formatDisplayDate(summary.date)} · Opening float &amp; drawer transfers
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain bg-card px-5 py-5">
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
                    next === "continuous" ||
                    next === "monthly-reset" ||
                    next === "daily-zero"
                  ) {
                    onChangeCashBoxMode(next);
                  }
                }}
                spacing={0}
                className="rounded-lg bg-muted p-0.5 dark:bg-background"
                aria-label="Cash box mode"
              >
                <ToggleGroupItem
                  value="continuous"
                  className="h-7 rounded-md border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Continuous
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="monthly-reset"
                  className="h-7 rounded-md border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Monthly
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
              {cashBoxMode === "continuous"
                ? "Today’s Net resets to ₹0 daily, while yesterday’s Closing Cash carries forward continuously across months."
                : cashBoxMode === "monthly-reset"
                  ? "Carries Closing Cash day-to-day within the month, and resets Opening Cash to ₹0 on the 1st of every month."
                  : "Both Today’s Net and Opening Cash start fresh from ₹0 every morning."}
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
                  className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold sm:h-9 sm:text-sm"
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
                  className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold sm:h-9 sm:text-sm"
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
                className="w-full rounded-lg bg-muted p-0.5 dark:bg-background"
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
                  Deposit to Bank / Safe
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
                  className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold sm:h-9 sm:text-sm"
                />
              </div>
              <ToggleGroup
                value={[summary.cashDepositedTarget]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "bank" ||
                    next === "owner" ||
                    next === "reimburse"
                  ) {
                    onSetCashDepositedTarget(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5 dark:bg-background"
                aria-label="Cash deposited target"
              >
                <ToggleGroupItem
                  value="bank"
                  className="h-6.5 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Bank / Safe
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="owner"
                  className="h-6.5 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Owner Draw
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

          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-warm p-4 text-xs">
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
                  − Deposit (
                  {summary.cashDepositedTarget === "bank"
                    ? "Bank / Safe"
                    : summary.cashDepositedTarget === "reimburse"
                      ? "Reimburse Me"
                      : "Owner Draw"}
                  )
                </span>
                <CurrencyAmount
                  value={summary.cashDeposited}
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

          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-warm/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sheet-actual-cash-count"
                className="text-xs font-medium text-foreground"
              >
                Verified Pouch Count
              </label>
              {activeExistingCount !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleClearCount}
                  className="h-6 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  Clear
                </Button>
              )}
            </div>

            {pouchTargets.showCutoffToggle && pouchTargets.priorDate !== null && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Which pouch did you count?
                </span>
                <ToggleGroup
                  value={[activeCutoff]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (next === "prior" || next === "today") {
                      handleSelectCountCutoff(next);
                    }
                  }}
                  spacing={0}
                  className="w-full rounded-lg bg-muted p-0.5 dark:bg-background"
                  aria-label="Pouch count cutoff"
                >
                  <ToggleGroupItem
                    value="prior"
                    className="min-h-11 flex-1 rounded-md border-0 px-1.5 text-[11px] leading-tight font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs sm:min-h-8"
                  >
                    Before today ({formatShortDate(pouchTargets.priorDate)})
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="today"
                    className="min-h-11 flex-1 rounded-md border-0 px-1.5 text-[11px] leading-tight font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs sm:min-h-8"
                  >
                    Including today ({formatShortDate(pouchTargets.todayDate)})
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px]">
              <span className="text-muted-foreground">
                Book cash ({formatShortDate(activeTargetDate)})
              </span>
              <CurrencyAmount
                value={activeExpectedCash}
                className="font-semibold text-foreground"
              />
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                  ₹
                </span>
                <Input
                  ref={countRef}
                  id="sheet-actual-cash-count"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder={formatINR(activeExpectedCash)}
                  value={countValue}
                  onChange={(e) => setCountDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitExactCount();
                    }
                  }}
                  className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold sm:h-9 sm:text-sm"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleMatchExpectedCash}
                className="min-h-11 shrink-0 px-2.5 text-[11px] font-medium sm:min-h-0 sm:h-8"
              >
                Matches {formatINR(activeExpectedCash)}
              </Button>
            </div>

            {countDraftInvalid && (
              <span className="text-[11px] font-medium text-expense">
                Enter a valid non-negative amount.
              </span>
            )}

            {countDraft === null && savedCountVariance !== null && (
              <span
                className={cn(
                  "num-tabular inline-flex items-center gap-1 text-[11px] font-medium",
                  savedCountVariance === 0
                    ? "text-income"
                    : savedCountVariance > 0
                      ? "text-udhari"
                      : "text-expense"
                )}
              >
                {savedCountVariance === 0
                  ? `Exact match saved on ${formatShortDate(activeTargetDate)}`
                  : `${formatINR(savedCountVariance, { signed: true })} ${
                      savedCountVariance > 0 ? "extra" : "short"
                    } saved on ${formatShortDate(activeTargetDate)}`}
              </span>
            )}

            {countEvaluation && countEvaluation.matchesPriorInstead && (
              <div className="flex flex-col gap-2 rounded-lg border border-udhari/30 bg-udhari-soft/70 p-2.5 dark:bg-udhari-soft/40">
                <p className="text-[11px] leading-snug font-medium text-udhari">
                  Matches {formatShortDate(pouchTargets.priorDate ?? activeTargetDate)}{" "}
                  closing (before today&apos;s cash).
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSavePriorCheckpoint}
                  className="min-h-11 w-full border-udhari/30 bg-card px-3 text-xs font-medium text-udhari hover:bg-udhari-soft sm:min-h-8"
                >
                  Save as {formatShortDate(pouchTargets.priorDate ?? activeTargetDate)}{" "}
                  checkpoint
                </Button>
              </div>
            )}

            {countEvaluation &&
              !countEvaluation.matchesPriorInstead &&
              countEvaluation.variance === 0 && (
                <div className="flex flex-col gap-2">
                  <span className="num-tabular inline-flex items-center gap-1 text-[11px] font-medium text-income">
                    Exact match
                    {countAlreadySaved
                      ? ` · saved on ${formatShortDate(countEvaluation.targetDate)}`
                      : ` · ${formatINR(countEvaluation.expectedCash)} on ${formatShortDate(countEvaluation.targetDate)}`}
                  </span>
                  {!countAlreadySaved && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={commitExactCount}
                      className="min-h-11 w-full border-income/30 bg-card px-3 text-xs font-medium text-income hover:bg-income-soft sm:min-h-8"
                    >
                      Save verified count
                    </Button>
                  )}
                </div>
              )}

            {countEvaluation &&
              !countEvaluation.matchesPriorInstead &&
              countEvaluation.variance !== 0 && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2.5">
                  <span
                    className={cn(
                      "num-tabular inline-flex flex-wrap items-baseline gap-1 text-[11px] font-semibold",
                      countEvaluation.variance > 0
                        ? "text-udhari"
                        : "text-expense"
                    )}
                  >
                    {formatINR(countEvaluation.variance, { signed: true })}{" "}
                    {countEvaluation.variance > 0 ? "extra" : "short"}
                    <span className="font-normal text-muted-foreground">
                      vs {formatShortDate(countEvaluation.targetDate)} book cash
                    </span>
                  </span>
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Saving this adjusts carried Cash in Box by{" "}
                    <span
                      className={cn(
                        "num-tabular font-semibold",
                        countEvaluation.variance > 0
                          ? "text-udhari"
                          : "text-expense"
                      )}
                    >
                      {formatINR(countEvaluation.variance, { signed: true })}
                    </span>
                    . Check for missing entries first.
                  </p>
                  <div className="flex flex-col gap-1.5 sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSaveCountWithVariance}
                      className="min-h-11 w-full border-udhari/30 px-3 text-xs font-medium text-udhari hover:bg-udhari-soft sm:min-h-8 sm:flex-1"
                    >
                      Save with variance
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCountDraft(null)}
                      className="min-h-11 w-full px-3 text-xs font-medium text-muted-foreground hover:text-foreground sm:min-h-8 sm:flex-1"
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              )}

            <p className="text-[11px] leading-snug text-muted-foreground">
              Count &amp; rubber-band your pouch every ~10 days. Choose whether
              the count was taken before or after today&apos;s cash so it lands
              on the matching day. Non-zero variances wait for your confirmation
              and never auto-save.
            </p>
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
              className="h-11 bg-card text-base sm:h-9 sm:text-sm"
            />
          </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border bg-surface-warm px-5 py-3.5">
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
