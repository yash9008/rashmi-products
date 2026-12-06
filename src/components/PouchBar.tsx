"use client";

import * as React from "react";
import { Check, Settings2, Wallet } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  formatINR,
  formatMonthNameShort,
  formatMonthShort,
} from "@/lib/format";
import {
  type PendingPouchSettlement,
  type PouchDayStatus,
} from "@/types/ledger";

interface PouchBarProps {
  selectedDate: string;
  pouchStatus: PouchDayStatus;
  pendingSettlements: PendingPouchSettlement[];
  onUpdatePouchSettings: (patch: {
    dailyTarget: number;
    startDate: string;
  }) => void;
  onOpenSettlePouch: (yearMonth: string) => void;
}

export function PouchBar({
  selectedDate,
  pouchStatus,
  pendingSettlements,
  onUpdatePouchSettings,
  onOpenSettlePouch,
}: PouchBarProps) {
  return (
    <PouchBarInner
      key={`${selectedDate}:${pouchStatus.dailyTarget}:${pouchStatus.startDate}`}
      pouchStatus={pouchStatus}
      pendingSettlements={pendingSettlements}
      onUpdatePouchSettings={onUpdatePouchSettings}
      onOpenSettlePouch={onOpenSettlePouch}
    />
  );
}

function PouchBarInner({
  pouchStatus,
  pendingSettlements,
  onUpdatePouchSettings,
  onOpenSettlePouch,
}: Omit<PouchBarProps, "selectedDate">) {
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [targetDraft, setTargetDraft] = React.useState(
    String(pouchStatus.dailyTarget)
  );
  const [startDateDraft, setStartDateDraft] = React.useState(
    pouchStatus.startDate
  );

  const showBar =
    pouchStatus.isEligibleDate ||
    pouchStatus.savedToday > 0 ||
    pendingSettlements.length > 0;

  if (!showBar) {
    return null;
  }

  const progressPct =
    pouchStatus.monthTarget > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              (pouchStatus.savedThroughDate / pouchStatus.monthTarget) * 100
            )
          )
        )
      : 0;

  const catchUpExtra = Math.max(
    0,
    pouchStatus.dueToday - pouchStatus.dailyTarget
  );

  const handleSettingsOpenChange = (open: boolean) => {
    if (open) {
      setTargetDraft(String(pouchStatus.dailyTarget));
      setStartDateDraft(pouchStatus.startDate);
    }
    setSettingsOpen(open);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTarget = Number(targetDraft.trim());
    const nextTarget =
      Number.isFinite(parsedTarget) && parsedTarget >= 0
        ? Math.round(parsedTarget * 100) / 100
        : pouchStatus.dailyTarget;
    const nextStartDate = /^\d{4}-\d{2}-\d{2}$/.test(startDateDraft.trim())
      ? startDateDraft.trim()
      : pouchStatus.startDate;
    onUpdatePouchSettings({
      dailyTarget: nextTarget,
      startDate: nextStartDate,
    });
    setSettingsOpen(false);
  };

  const monthShortName = formatMonthNameShort(pouchStatus.yearMonth);

  const renderSettingsPopover = (compact = false) => (
    <Popover open={settingsOpen} onOpenChange={handleSettingsOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size={compact ? "icon-xs" : "xs"}
            variant="ghost"
            aria-label="Pouch target and start date"
            title="Pouch target & start date (daily sweep is automatic)"
            className="text-muted-foreground hover:text-foreground"
          >
            <Settings2 strokeWidth={1.6} />
            {!compact && <span className="hidden lg:inline">Target</span>}
          </Button>
        }
      />
      <PopoverContent align="end" className="w-72 p-3">
        <PopoverHeader>
          <PopoverTitle className="text-xs font-semibold">
            Pouch Settings
          </PopoverTitle>
        </PopoverHeader>
        <p className="pb-2 text-xs text-muted-foreground">
          Sweeps automatically from physical cash each day ({formatINR(pouchStatus.dailyTarget)}/day).
        </p>
        <form onSubmit={handleSaveSettings} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-foreground">
              Daily target (₹/day)
            </span>
            <Input
              type="number"
              min="0"
              step="any"
              value={targetDraft}
              onChange={(e) => setTargetDraft(e.target.value)}
              className="num-tabular h-8 text-right text-xs font-medium"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-foreground">
              Active from date
            </span>
            <Input
              type="date"
              value={startDateDraft}
              onChange={(e) => setStartDateDraft(e.target.value)}
              className="h-8 text-xs"
            />
          </label>
          <Button type="submit" size="sm" className="h-8 w-full text-xs">
            Save settings
          </Button>
        </form>

        {(pouchStatus.savedTotalThisMonth > 0 || pouchStatus.isMonthSettled) && (
          <>
            <Separator className="my-2.5" />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setSettingsOpen(false);
                onOpenSettlePouch(pouchStatus.yearMonth);
              }}
              className="h-8 w-full text-xs"
            >
              {pouchStatus.isMonthSettled
                ? `Edit ${monthShortName} settlement`
                : `Settle ${monthShortName} pouch`}
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );

  return (
    <section
      aria-label="Rent and Labour Pouch"
      className="px-4 pb-3 sm:px-6"
    >
      <div className="flex flex-col gap-2">
        {/* Pending Previous-Month Settlement Banner(s) */}
        {pendingSettlements.map((item) => (
          <div
            key={item.yearMonth}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface-warm px-4 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2 text-foreground">
              <span className="font-medium">
                {formatMonthShort(item.yearMonth)} Pouch:
              </span>
              <span className="num-tabular font-semibold text-foreground">
                {formatINR(item.savedTotal)}
              </span>
              <span className="text-muted-foreground">
                ready to settle into Rent &amp; Labour
              </span>
            </div>

            <Button
              type="button"
              size="xs"
              onClick={() => onOpenSettlePouch(item.yearMonth)}
            >
              Settle {formatMonthNameShort(item.yearMonth)} Pouch
            </Button>
          </div>
        ))}

        {/* Slim Architectural Pouch Bar — no heavy outer card, clean progress geometry */}
        {(pouchStatus.isEligibleDate || pouchStatus.savedToday > 0) && (
          <div className="flex flex-col gap-1.5 rounded-xl bg-foreground/[0.032] px-3.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-4">
            {/* Row 1 mobile / Left desktop */}
            <div className="flex items-center justify-between gap-2 sm:min-w-0 sm:flex-1 sm:justify-start sm:gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Wallet
                  className="size-3.5 shrink-0 text-muted-foreground"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span className="truncate text-xs font-medium text-foreground">
                  Rent &amp; Labour Pouch · {monthShortName}
                </span>
                {pouchStatus.isMonthSettled && (
                  <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    Settled
                  </span>
                )}
              </div>

              {/* Desktop inline progress bar (sleek 4px linear track, min 18px fill so low % never looks like a dot) */}
              <div className="hidden min-w-[160px] flex-1 items-center gap-2.5 sm:flex sm:max-w-[280px]">
                <div
                  className="h-1 min-w-24 flex-1 overflow-hidden rounded-full bg-border"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${monthShortName} pouch progress`}
                >
                  {pouchStatus.savedThroughDate > 0 && (
                    <div
                      className={cn(
                        "h-full min-w-[18px] rounded-full transition-all",
                        progressPct >= 100 ? "bg-income" : "bg-foreground/75"
                      )}
                      style={{
                        width: `${progressPct}%`,
                      }}
                    />
                  )}
                </div>
                <span className="num-tabular shrink-0 text-xs font-medium text-foreground">
                  <CurrencyAmount value={pouchStatus.savedThroughDate} />
                  {pouchStatus.monthTarget > 0 && (
                    <span className="font-normal text-muted-foreground">
                      {" / "}
                      <CurrencyAmount value={pouchStatus.monthTarget} />
                    </span>
                  )}
                </span>
              </div>

              {/* Mobile settings icon */}
              <div className="sm:hidden">{renderSettingsPopover(true)}</div>
            </div>

            {/* Mobile compact row 2: progress + status in one crisp line */}
            <div className="flex items-center justify-between gap-3 sm:hidden">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div
                  className="h-1 flex-1 overflow-hidden rounded-full bg-border"
                  aria-hidden="true"
                >
                  {pouchStatus.savedThroughDate > 0 && (
                    <div
                      className={cn(
                        "h-full min-w-[16px] rounded-full transition-all",
                        progressPct >= 100 ? "bg-income" : "bg-foreground/75"
                      )}
                      style={{ width: `${progressPct}%` }}
                    />
                  )}
                </div>
                <span className="num-tabular shrink-0 text-xs font-medium text-foreground">
                  <CurrencyAmount value={pouchStatus.savedThroughDate} />
                  <span className="font-normal text-muted-foreground">
                    {" / "}
                    <CurrencyAmount value={pouchStatus.monthTarget} />
                  </span>
                </span>
              </div>
              <span className="num-tabular shrink-0 text-xs text-muted-foreground">
                {pouchStatus.savedToday > 0
                  ? `${formatINR(pouchStatus.savedToday)} swept`
                  : `Swept ₹0 · ${formatINR(pouchStatus.dueToday)} due`}
              </span>
            </div>

            {/* Desktop right: Sweep Status + Settings */}
            <div className="hidden items-center justify-end gap-2 sm:flex">
              {pouchStatus.savedToday > 0 ? (
                <span
                  className={cn(
                    "num-tabular inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
                    pouchStatus.remainingDueToday === 0
                      ? "bg-income-soft text-income"
                      : "bg-card text-body-ink"
                  )}
                >
                  {pouchStatus.remainingDueToday === 0 && (
                    <Check className="size-3" strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>
                    {pouchStatus.remainingDueToday === 0
                      ? `${formatINR(pouchStatus.savedToday)} auto-swept`
                      : `${formatINR(pouchStatus.savedToday)} swept · ${formatINR(pouchStatus.remainingDueToday)} rolls over`}
                  </span>
                </span>
              ) : (
                <span className="num-tabular text-xs text-muted-foreground">
                  {pouchStatus.dueToday > 0 ? (
                    <>
                      Swept today: <span className="font-medium text-foreground">₹0</span> ·{" "}
                      {formatINR(pouchStatus.dueToday)} due
                      {catchUpExtra > 0 && (
                        <span className="hidden xl:inline">
                          {" "}
                          (+{formatINR(catchUpExtra)} catch-up)
                        </span>
                      )}
                    </>
                  ) : (
                    <span>Ahead of target</span>
                  )}
                </span>
              )}

              {renderSettingsPopover(false)}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
