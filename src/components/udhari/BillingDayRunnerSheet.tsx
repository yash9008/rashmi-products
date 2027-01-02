"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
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
  buildBillingDayQueue,
  canRestoreCustomerBillCutoff,
  formatLastBilledAge,
  getCustomerBillCutoff,
  orderBillingDayQueue,
  resolveBillingDayBillScope,
  type BillingDayCustomer,
} from "@/lib/billing-runner";
import { formatINR, formatShortDate } from "@/lib/format";
import {
  buildCustomerWhatsAppBill,
  buildWhatsAppShareUrl,
  getLatestTimelineCutoff,
} from "@/lib/udhari";
import type {
  UdhariBillCutoff,
  UdhariBillingCycle,
  UdhariCustomerSummary,
} from "@/types/ledger";

export interface BillingDayRunnerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summaries: UdhariCustomerSummary[];
  udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  todayISO: string;
  onUpdateUdhariBillCutoff?: (
    customer: string,
    cutoff: UdhariBillCutoff | null
  ) => void;
}

interface BilledSessionEntry {
  previousCutoff: UdhariBillCutoff | null;
  cutoff: UdhariBillCutoff;
}

function previewElementId(key: string): string {
  return `billing-preview-${key.replace(/[^a-z0-9]+/g, "-")}`;
}

export function BillingDayRunnerSheet({
  open,
  onOpenChange,
  summaries,
  udhariBillCutoffs,
  udhariBillingCycles,
  todayISO,
  onUpdateUdhariBillCutoff,
}: BillingDayRunnerSheetProps) {
  const queue = React.useMemo(
    () =>
      buildBillingDayQueue({
        summaries,
        udhariBillCutoffs,
        udhariBillingCycles,
      }),
    [summaries, udhariBillCutoffs, udhariBillingCycles]
  );

  const [previewOpenByKey, setPreviewOpenByKey] = React.useState<
    Record<string, boolean>
  >({});
  // Rows billed during this runner session, with the exact cutoff to restore.
  const [billedByKey, setBilledByKey] = React.useState<
    Record<string, BilledSessionEntry>
  >({});
  // Snapshot of the sorted due keys taken when the sheet opens, so rows never
  // jump mid-tap as their cutoffs advance.
  const [sessionOrder, setSessionOrder] = React.useState<string[] | null>(() =>
    open ? queue.map((row) => row.key) : null
  );
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setBilledByKey({});
    setPreviewOpenByKey({});
    setSessionOrder(open ? queue.map((row) => row.key) : null);
  }

  const orderedQueue = React.useMemo(
    () => orderBillingDayQueue(queue, sessionOrder),
    [queue, sessionOrder]
  );

  const billsByKey = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of orderedQueue) {
      // While a row is marked billed this session, keep previewing/copying the
      // exact bill that was sent (previous cutoff), never the stripped
      // "nothing new since today" bill created by the newly advanced cutoff.
      const billedEntry = billedByKey[row.key];
      const effectiveCutoff = billedEntry
        ? billedEntry.previousCutoff
        : row.cutoff;
      const scope = resolveBillingDayBillScope(row.summary, effectiveCutoff);
      map[row.key] = buildCustomerWhatsAppBill(
        row.summary,
        scope,
        effectiveCutoff
      );
    }
    return map;
  }, [orderedQueue, billedByKey]);

  const billedCount = orderedQueue.reduce(
    (count, row) => count + (billedByKey[row.key] ? 1 : 0),
    0
  );
  const totalPending = orderedQueue.reduce((sum, row) => sum + row.balance, 0);
  const progressPercent =
    orderedQueue.length > 0
      ? Math.round((billedCount / orderedQueue.length) * 100)
      : 0;

  const markBilled = (row: BillingDayCustomer) => {
    const latestCutoff = getLatestTimelineCutoff(row.summary);
    if (!latestCutoff) return;
    const previousCutoff = getCustomerBillCutoff(
      udhariBillCutoffs,
      row.customer
    );
    onUpdateUdhariBillCutoff?.(row.customer, latestCutoff);
    setBilledByKey((prev) => {
      if (prev[row.key]) return prev;
      return {
        ...prev,
        [row.key]: { previousCutoff, cutoff: latestCutoff },
      };
    });
  };

  const handleCopyBill = async (row: BillingDayCustomer) => {
    const billText = billsByKey[row.key] ?? "";
    if (!billText) return;
    try {
      await navigator.clipboard.writeText(billText);
    } catch {
      toast.error("Could not access clipboard");
      return;
    }
    markBilled(row);
    toast.success(`Copied ${row.customer} WhatsApp bill`);
  };

  const handleOpenWhatsApp = (row: BillingDayCustomer) => {
    const billText = billsByKey[row.key] ?? "";
    if (!billText) return;
    window.open(
      buildWhatsAppShareUrl(billText),
      "_blank",
      "noopener,noreferrer"
    );
    markBilled(row);
  };

  const handleUndo = (row: BillingDayCustomer) => {
    const entry = billedByKey[row.key];
    if (!entry) return;
    const canRestore = canRestoreCustomerBillCutoff(
      udhariBillCutoffs,
      row.customer,
      entry.cutoff
    );
    if (canRestore) {
      onUpdateUdhariBillCutoff?.(row.customer, entry.previousCutoff);
      toast.success(`Restored cutoff for ${row.customer}`, {
        description: entry.previousCutoff
          ? `Previous cutoff ${formatShortDate(entry.previousCutoff.date)} is back.`
          : "Removed the cutoff set during this run.",
      });
    } else {
      toast(`Kept newer cutoff for ${row.customer}`, {
        description:
          "The cutoff changed after Copy Bill, so Undo left it untouched.",
      });
    }
    setBilledByKey((prev) => {
      const next = { ...prev };
      delete next[row.key];
      return next;
    });
  };

  const togglePreview = (key: string) => {
    setPreviewOpenByKey((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 bg-card p-0 sm:max-w-xl"
      >
        <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4 pr-14">
          <div className="flex items-center gap-2">
            <span className="metric-label">Billing Day</span>
            <span className="text-[11px] text-muted-foreground">
              1st &amp; 15th run
            </span>
          </div>
          <SheetTitle className="text-[18px] leading-6 font-semibold tracking-[-0.015em] text-foreground">
            Billing Day Runner
          </SheetTitle>
          <SheetDescription className="text-xs leading-5 text-muted-foreground">
            Regular Udhari accounts with a pending balance, oldest-billed first.
            Monthly accounts are handled in Quick Monthly Dispatch.
          </SheetDescription>
        </SheetHeader>

        <div className="border-b border-border/70 px-5 py-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p
              className="text-sm font-medium text-foreground"
              aria-live="polite"
            >
              {billedCount} of {orderedQueue.length} billed
            </p>
            <span className="num-tabular text-[11px] text-muted-foreground">
              {formatINR(totalPending)} pending
            </span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Billing Day progress"
            aria-valuemin={0}
            aria-valuemax={Math.max(orderedQueue.length, 1)}
            aria-valuenow={billedCount}
          >
            <div
              className="h-full rounded-full bg-income transition-[width] duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {orderedQueue.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface-warm/60 px-5 py-10 text-center dark:bg-surface-warm/30">
              <div className="flex size-10 items-center justify-center rounded-full bg-income-soft text-income">
                <Check className="size-5" strokeWidth={1.6} />
              </div>
              <p className="text-sm font-medium text-foreground">
                No Regular bills due
              </p>
              <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                Every Regular Udhari account is settled. Monthly accounts stay
                in Quick Monthly Dispatch.
              </p>
            </div>
          ) : (
            <ul aria-label="Billing Day customers" className="space-y-2.5">
              {orderedQueue.map((row, index) => {
                const isBilled = Boolean(billedByKey[row.key]);
                const isPreviewOpen = Boolean(previewOpenByKey[row.key]);
                const previewId = previewElementId(row.key);
                const billText = billsByKey[row.key] ?? "";
                return (
                  <li
                    key={row.key}
                    data-billing-customer={row.key}
                    className={cn(
                      "rounded-xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.03)] transition-colors dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
                      isBilled && "border-income/30 bg-income-soft/20"
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                          <span className="num-tabular text-[11px] font-medium text-muted-foreground">
                            {index + 1}.
                          </span>
                          <p className="truncate text-sm font-semibold text-foreground">
                            {row.customer}
                          </p>
                          {isBilled && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-income/25 bg-income-soft px-2 py-0.5 text-[10px] leading-none font-medium text-income">
                              <Check
                                className="size-3"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                              <span>Billed ✓</span>
                            </span>
                          )}
                        </div>
                        <p className="num-tabular mt-1 text-[11px] leading-4 text-muted-foreground">
                          {formatLastBilledAge(row.lastBilledDate, todayISO)}
                          {row.lastBilledDate
                            ? ` · ${formatShortDate(row.lastBilledDate)}`
                            : " · First bill"}
                          {" · "}
                          {row.orderCount}{" "}
                          {row.orderCount === 1 ? "order" : "orders"}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="metric-label block">Pending</span>
                        <CurrencyAmount
                          value={row.balance}
                          className="text-[17px] leading-6 font-semibold tracking-[-0.015em] text-udhari"
                        />
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleCopyBill(row)}
                        className="h-11 flex-1 text-[13px] font-medium sm:h-8 sm:flex-none sm:text-xs"
                      >
                        <Copy data-icon="inline-start" strokeWidth={1.6} />
                        <span>Copy Bill</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenWhatsApp(row)}
                        className="h-11 text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:text-xs"
                      >
                        <ExternalLink
                          data-icon="inline-start"
                          strokeWidth={1.6}
                        />
                        <span>WhatsApp</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-expanded={isPreviewOpen}
                        aria-controls={isPreviewOpen ? previewId : undefined}
                        onClick={() => togglePreview(row.key)}
                        className="h-11 text-[13px] font-medium text-body-ink hover:bg-surface-warm hover:text-foreground sm:h-8 sm:text-xs"
                      >
                        <Eye data-icon="inline-start" strokeWidth={1.6} />
                        <span>{isPreviewOpen ? "Hide preview" : "Preview"}</span>
                        {isPreviewOpen ? (
                          <ChevronUp
                            className="size-3.5"
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="size-3.5"
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                        )}
                      </Button>
                      {isBilled && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleUndo(row)}
                          className="ml-auto h-11 border-primary/30 text-[13px] font-medium text-foreground hover:bg-primary-soft sm:h-8 sm:text-xs"
                        >
                          <RotateCcw
                            data-icon="inline-start"
                            strokeWidth={1.6}
                          />
                          <span>Undo</span>
                        </Button>
                      )}
                    </div>

                    {isPreviewOpen && (
                      <pre
                        id={previewId}
                        className="mt-2.5 max-h-44 overflow-y-auto overscroll-contain rounded-lg border border-border bg-muted/50 p-3 font-sans text-xs leading-5 whitespace-pre-wrap text-body-ink"
                      >
                        {billText}
                      </pre>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-border/70 bg-surface-warm/60 px-5 py-3 text-[11px] leading-4 text-muted-foreground dark:bg-surface-warm/30">
          Copying a bill advances that customer&apos;s cutoff to their latest
          order. Undo restores the exact cutoff from before this run.
        </div>
      </SheetContent>
    </Sheet>
  );
}
