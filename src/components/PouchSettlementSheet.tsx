"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { cn } from "cn";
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
import {
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
} from "@/lib/format";
import {
  type PouchLeftoverAction,
  type PouchSettlement,
  type PouchShortfallSource,
} from "@/types/ledger";

interface PouchSettlementSheetProps {
  yearMonth: string | null;
  onClose: () => void;
  savedTotal: number;
  rolledInFromPrevMonth: number;
  existingSettlement: PouchSettlement | null;
  defaultSettledDate: string;
  onSaveSettlement: (settlement: PouchSettlement) => void;
  onDeleteSettlement: (yearMonth: string) => void;
}

export function PouchSettlementSheet(props: PouchSettlementSheetProps) {
  return (
    <PouchSettlementSheetInner
      key={props.yearMonth ?? "closed"}
      {...props}
    />
  );
}

function parseAmount(raw: string): number {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function PouchSettlementSheetInner({
  yearMonth,
  onClose,
  savedTotal,
  rolledInFromPrevMonth,
  existingSettlement,
  defaultSettledDate,
  onSaveSettlement,
  onDeleteSettlement,
}: PouchSettlementSheetProps) {
  const [settledDate, setSettledDate] = React.useState(
    existingSettlement?.settledDate ?? defaultSettledDate
  );
  const [rentDraft, setRentDraft] = React.useState(
    existingSettlement && existingSettlement.rentAmount > 0
      ? String(existingSettlement.rentAmount)
      : ""
  );
  const [labourDraft, setLabourDraft] = React.useState(
    existingSettlement && existingSettlement.labourAmount > 0
      ? String(existingSettlement.labourAmount)
      : ""
  );
  const [otherDraft, setOtherDraft] = React.useState(
    existingSettlement && existingSettlement.otherAmount > 0
      ? String(existingSettlement.otherAmount)
      : ""
  );
  const [leftoverAction, setLeftoverAction] =
    React.useState<PouchLeftoverAction>(
      existingSettlement?.leftoverAction ?? "owner"
    );
  const [shortfallSource, setShortfallSource] =
    React.useState<PouchShortfallSource>(
      existingSettlement?.shortfallSource ?? "owner"
    );
  const [note, setNote] = React.useState(existingSettlement?.note ?? "");

  const rentAmount = parseAmount(rentDraft);
  const labourAmount = parseAmount(labourDraft);
  const otherAmount = parseAmount(otherDraft);
  const totalPaid = Math.round((rentAmount + labourAmount + otherAmount) * 100) / 100;
  const diff = Math.round((savedTotal - totalPaid) * 100) / 100;
  const leftover = diff > 0 ? diff : 0;
  const shortfall = diff < 0 ? Math.abs(diff) : 0;

  const monthFullLabel = yearMonth ? formatMonthYear(yearMonth) : "";
  const monthShortName = yearMonth ? formatMonthNameShort(yearMonth) : "";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!yearMonth) return;
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(settledDate.trim())
      ? settledDate.trim()
      : defaultSettledDate;
    onSaveSettlement({
      yearMonth,
      settledDate: cleanDate,
      rentAmount,
      labourAmount,
      otherAmount,
      ...(leftover > 0 ? { leftoverAction } : {}),
      ...(shortfall > 0 ? { shortfallSource } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      createdAt: existingSettlement?.createdAt ?? new Date().toISOString(),
    });
    onClose();
  };

  return (
    <Sheet
      open={yearMonth !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-full overflow-y-auto bg-card p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-border px-5 py-4">
          <SheetTitle className="text-base font-semibold text-foreground">
            Settle {monthFullLabel} Pouch
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Actual Rent &amp; Labour payouts are recorded in{" "}
            {monthFullLabel}&apos;s Monthly Statement (replacing the daily
            ₹3,000/day reserve).
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5 p-5">
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/60 px-3.5 py-2.5 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">
                Saved in {monthShortName} Pouch
              </span>
              {rolledInFromPrevMonth > 0 && (
                <span className="num-tabular text-[11px] text-muted-foreground">
                  Includes {formatINR(rolledInFromPrevMonth)} rolled in from prior
                  month
                </span>
              )}
            </div>
            <span className="num-tabular text-base font-semibold text-foreground">
              {formatINR(savedTotal)}
            </span>
          </div>

          <div className="flex flex-col gap-3.5">
            <label className="flex flex-col gap-1.5 text-xs">
              <span className="font-medium text-foreground">
                Payout Date
              </span>
              <Input
                type="date"
                value={settledDate}
                onChange={(e) => setSettledDate(e.target.value)}
                required
                className="h-9 text-xs"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-foreground">Rent Paid</span>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                    ₹
                  </span>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={rentDraft}
                    onChange={(e) => setRentDraft(e.target.value)}
                    className="num-tabular pl-6 text-right font-semibold"
                  />
                </div>
              </label>

              <label className="flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-foreground">Labour Paid</span>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                    ₹
                  </span>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={labourDraft}
                    onChange={(e) => setLabourDraft(e.target.value)}
                    className="num-tabular pl-6 text-right font-semibold"
                  />
                </div>
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-xs">
              <span className="font-medium text-foreground">
                Other Fixed{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                  ₹
                </span>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={otherDraft}
                  onChange={(e) => setOtherDraft(e.target.value)}
                  className="num-tabular pl-6 text-right font-semibold"
                />
              </div>
            </label>
          </div>

          <Separator />

          <div className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Pouch available</span>
              <span className="num-tabular font-medium">
                {formatINR(savedTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                Actual Rent &amp; Labour ({monthShortName})
              </span>
              <span className="num-tabular font-semibold text-foreground">
                {formatINR(totalPaid)}
              </span>
            </div>
            <Separator />
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>
                {leftover > 0
                  ? "Leftover cash"
                  : shortfall > 0
                    ? "Shortfall above pouch"
                    : "Exact match"}
              </span>
              <span
                className={cn(
                  "num-tabular",
                  leftover > 0
                    ? "text-income"
                    : shortfall > 0
                      ? "text-udhari"
                      : "text-foreground"
                )}
              >
                {leftover > 0
                  ? formatINR(leftover)
                  : shortfall > 0
                    ? formatINR(shortfall)
                    : "₹0"}
              </span>
            </div>
          </div>

          {leftover > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  What happened to leftover {formatINR(leftover)}?
                </span>
              </div>
              <ToggleGroup
                value={[leftoverAction]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "owner" ||
                    next === "drawer" ||
                    next === "next-pouch"
                  ) {
                    setLeftoverAction(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5"
                aria-label="Leftover pouch cash handling"
              >
                <ToggleGroupItem
                  value="owner"
                  className="h-7 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Keep as Profit
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="drawer"
                  className="h-7 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  To Drawer
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="next-pouch"
                  className="h-7 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Next Pouch
                </ToggleGroupItem>
              </ToggleGroup>
              <p className="text-[11px] text-muted-foreground">
                {leftoverAction === "owner"
                  ? `Already counted in ${monthShortName} profit; leaves next month's drawer and pouch untouched.`
                  : leftoverAction === "drawer"
                    ? `Adds ${formatINR(leftover)} to your Cash Drawer on ${settledDate}.`
                    : `Carries ${formatINR(leftover)} forward into next month's pouch progress.`}
              </p>
            </div>
          )}

          {shortfall > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-foreground">
                Where did the extra {formatINR(shortfall)} come from?
              </span>
              <ToggleGroup
                value={[shortfallSource]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (next === "owner" || next === "drawer" || next === "upi") {
                    setShortfallSource(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5"
                aria-label="Shortfall funding source"
              >
                <ToggleGroupItem
                  value="owner"
                  className="h-7 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Owner Pocket
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="drawer"
                  className="h-7 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Cash Drawer
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="upi"
                  className="h-7 flex-1 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  UPI / Bank
                </ToggleGroupItem>
              </ToggleGroup>
              <p className="text-[11px] text-muted-foreground">
                {shortfallSource === "drawer"
                  ? `Deducts ${formatINR(shortfall)} from your Cash Drawer on ${settledDate}.`
                  : shortfallSource === "upi"
                    ? "Paid from Bank/UPI without affecting physical cash in drawer."
                    : "Covered from owner pocket without touching the daily cash drawer."}
              </p>
            </div>
          )}

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="font-medium text-foreground">
              Note{" "}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </span>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Paid rent & 3 workers on 3rd Jan"
              className="h-8.5 text-xs"
            />
          </label>

          <div className="flex flex-col gap-2 pt-1">
            <Button type="submit" className="h-9 w-full text-xs font-semibold">
              Save Settlement
            </Button>
            {existingSettlement && yearMonth && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  onDeleteSettlement(yearMonth);
                  onClose();
                }}
                className="h-8 w-full text-xs text-muted-foreground hover:text-expense"
              >
                <Trash2 data-icon="inline-start" className="size-3.5" />
                <span>Undo Settlement</span>
              </Button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
