"use client";

import * as React from "react";
import { Check, Settings2, Wallet } from "lucide-react";
import { cn } from "cn";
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
  onUpdatePouchSettings: (patch: { dailyTarget: number; startDate: string }) => void;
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

  const catchUpExtra = Math.max(0, pouchStatus.dueToday - pouchStatus.dailyTarget);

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

  return (
    <section
      aria-label="Rent and Labour Pouch"
      className="px-4 pb-3 sm:px-6"
    >
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)]">
        {/* Pending Previous-Month Settlement Banner(s) */}
        {pendingSettlements.map((item) => (
          <div
            key={item.yearMonth}
            className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-udhari-soft/65 px-4 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2 text-foreground">
              <span className="size-1.5 rounded-full bg-udhari" aria-hidden="true" />
              <span className="font-semibold">
                {formatMonthShort(item.yearMonth)} Pouch:
              </span>
              <span className="num-tabular font-semibold text-udhari">
                {formatINR(item.savedTotal)}
              </span>
              <span className="text-muted-foreground">
                ready to settle into Rent &amp; Labour
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={() => onOpenSettlePouch(item.yearMonth)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              Settle {formatMonthNameShort(item.yearMonth)} Pouch
            </Button>
          </div>
        ))}

        {/* Main Slim Pouch Row */}
        {(pouchStatus.isEligibleDate || pouchStatus.savedToday > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            {/* Left: Label + Progress Bar + Balance Through Date */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="flex items-center gap-2">
                <Wallet
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-foreground">
                  Rent &amp; Labour Pouch · {monthShortName}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <div
                  className="h-1.5 w-24 overflow-hidden rounded-full bg-muted sm:w-32"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${monthShortName} pouch progress`}
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      progressPct >= 100 ? "bg-income" : "bg-foreground"
                    )}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="num-tabular text-xs font-medium text-body-ink">
                  {formatINR(pouchStatus.savedThroughDate)}
                  {pouchStatus.monthTarget > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      / {formatINR(pouchStatus.monthTarget)}
                    </span>
                  )}
                </span>
              </div>

              {pouchStatus.isMonthSettled && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Settled
                </span>
              )}
            </div>

            {/* Right: Automatic Cash Sweep Status / Settings */}
            <div className="flex flex-wrap items-center gap-2">
              {pouchStatus.savedToday > 0 ? (
                <span
                  className={cn(
                    "num-tabular inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
                    pouchStatus.remainingDueToday === 0
                      ? "bg-income-soft text-income"
                      : "bg-udhari-soft text-udhari"
                  )}
                >
                  {pouchStatus.remainingDueToday === 0 && (
                    <Check className="size-3" aria-hidden="true" />
                  )}
                  <span>
                    {pouchStatus.remainingDueToday === 0
                      ? `${formatINR(pouchStatus.savedToday)} auto-swept today`
                      : `${formatINR(pouchStatus.savedToday)} auto-swept · ${formatINR(pouchStatus.remainingDueToday)} rolls over`}
                  </span>
                </span>
              ) : (
                <span className="num-tabular text-xs text-muted-foreground">
                  {pouchStatus.dueToday > 0 ? (
                    <>
                      Due today:{" "}
                      <strong className="font-semibold text-foreground">
                        {formatINR(pouchStatus.dueToday)}
                      </strong>
                      {catchUpExtra > 0 && (
                        <span className="hidden sm:inline">
                          {" "}
                          (+{formatINR(catchUpExtra)} catch-up)
                        </span>
                      )}
                      <span> · Auto from cash</span>
                    </>
                  ) : (
                    <span>Ahead of target</span>
                  )}
                </span>
              )}

              <Popover
                open={settingsOpen}
                onOpenChange={handleSettingsOpenChange}
              >
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Pouch settings"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <Settings2 className="size-3.5" />
                    </Button>
                  }
                />
                <PopoverContent align="end" className="w-72 p-3">
                  <PopoverHeader>
                    <PopoverTitle className="text-xs font-semibold">
                      Pouch Settings
                    </PopoverTitle>
                  </PopoverHeader>
                  <form
                    onSubmit={handleSaveSettings}
                    className="flex flex-col gap-3 pt-1"
                  >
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
                        className="num-tabular h-8 text-right text-xs font-semibold"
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
                    <Button type="submit" size="sm" className="h-7 w-full text-xs">
                      Save settings
                    </Button>
                  </form>

                  {(pouchStatus.savedTotalThisMonth > 0 ||
                    pouchStatus.isMonthSettled) && (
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
                        className="h-7 w-full text-xs"
                      >
                        {pouchStatus.isMonthSettled
                          ? `Edit ${monthShortName} settlement`
                          : `Settle ${monthShortName} pouch`}
                      </Button>
                    </>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
