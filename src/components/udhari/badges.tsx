"use client";

import * as React from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  SlidingThumb,
  useSlidingThumb,
} from "@/components/ui/sliding-segmented";
import { formatINR, formatMonthNameShort } from "@/lib/format";
import {
  formatOrderQtyLabel,
  type UdhariBillScope,
  type UdhariCustomerCohort,
  type UdhariMonthCohortSummary,
} from "@/lib/udhari";
import type {
  CustomerChannel,
  LedgerStore,
  PaymentMode,
  ProductItem,
  UdhariBillCutoff,
  UdhariBillingCycle,
  UdhariOrder,
} from "@/types/ledger";

export type CustomerFilter = "pending" | "cleared";
export type BillScope = UdhariBillScope;

export interface UdhariViewProps {
  store: LedgerStore;
  selectedDate: string;
  todayISO: string;
  search: string;
  selectedCustomer: string | null;
  onSelectCustomer: (customer: string | null) => void;
  selectedMonthKey: string | null;
  onSelectMonthKey: (monthKey: string | null) => void;
  onOpenAddOrder: (prefillCustomer?: string) => void;
  onDeleteOrder: (id: string) => void;
  onEditOrder: (order: UdhariOrder) => void;
  onRecordPayment: (payload: {
    customer: string;
    date: string;
    amount: number;
    mode: PaymentMode;
    note?: string;
    orderId?: string;
  }) => void;
  onDeletePayment: (id: string) => void;
  onAddProduct: (product: Omit<ProductItem, "id">) => void;
  onUpdateProduct: (id: string, patch: Partial<ProductItem>) => void;
  onDeleteProduct: (id: string) => void;
  onInspectDate: (date: string) => void;
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Persists one customer's `Shop | Direct` channel (shared with Cashbook). */
  onSetPartyChannel?: (party: string, channel: CustomerChannel) => void;
  /** Per-customer "Bill sent till" cutoffs keyed by `normalizeCustomerKey(name)`. */
  udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
  /** Persists one customer's "Bill sent till" cutoff (or clears with `null`). */
  onUpdateUdhariBillCutoff?: (
    customer: string,
    cutoff: UdhariBillCutoff | null
  ) => void;
  /** Per-customer billing cycle keyed by `normalizeCustomerKey(name)`. */
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  /** Persists one customer's billing cycle (`regular` ↔ `monthly`). */
  onSetUdhariBillingCycle?: (
    customer: string,
    cycle: UdhariBillingCycle
  ) => void;
  /** Reports the Products sheet so global shortcuts stay out of its way. */
  onModalOpenChange?: (open: boolean) => void;
}

export function getCustomerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  // One-word names read as a clean single-letter monogram; multi-word names
  // keep the familiar two-initial mark.
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function MonthlyBillingBadge() {
  return (
    <Badge
      variant="outline"
      className="h-4.5 shrink-0 border-primary/30 bg-primary-soft/70 px-1.5 text-[10px] leading-none font-medium text-primary"
    >
      Monthly
    </Badge>
  );
}

/**
 * Quiet "Billed today / yesterday / Xd ago" cue on Regular Udhari cards.
 * `pointer-events-none` is deliberate: the cue must never intercept row
 * selection or the channel pill hit target.
 */
export function BilledAgoCue({
  cue,
  className,
}: {
  cue: string | null;
  className?: string;
}) {
  if (!cue) return null;
  return (
    <span
      className={cn(
        "num-tabular pointer-events-none inline-flex w-fit items-center self-start rounded-full border border-udhari/20 bg-udhari-soft/70 px-1.5 py-0.5 text-[10px] leading-none font-medium whitespace-nowrap text-udhari",
        className
      )}
    >
      {cue}
    </span>
  );
}

export function BranchPill({ branch }: { branch: string }) {
  return (
    <Badge
      variant="outline"
      className="h-4.5 shrink-0 border-border bg-muted/60 px-1.5 text-[10px] leading-none font-medium text-muted-foreground"
    >
      {branch}
    </Badge>
  );
}

/**
 * Quantity label split into unbreakable segments, so a narrow column wraps between
 * `200 pkt` and `(400 pcs)` instead of breaking inside the parenthetical.
 */
export function OrderQtyLabel({ order }: { order: UdhariOrder }) {
  const label = formatOrderQtyLabel(order);
  const splitAt = label.indexOf(" (");
  if (splitAt === -1) {
    return <span className="whitespace-nowrap">{label}</span>;
  }
  return (
    <>
      <span className="whitespace-nowrap">{label.slice(0, splitAt)}</span>{" "}
      <span className="whitespace-nowrap">{label.slice(splitAt + 1)}</span>
    </>
  );
}

/** Edge mask for the mobile customer rail — only faded where content overflows. */
export function railMaskImage(edges: { left: boolean; right: boolean }): string | undefined {
  if (edges.left && edges.right) {
    return "linear-gradient(to right, transparent, #000 24px, #000 calc(100% - 24px), transparent)";
  }
  if (edges.left) {
    return "linear-gradient(to right, transparent, #000 24px)";
  }
  if (edges.right) {
    return "linear-gradient(to right, #000 calc(100% - 24px), transparent)";
  }
  return undefined;
}

/** Customer-level settlement state, one vocabulary for the roster and header. */
export function CustomerStatusBadge({
  status,
}: {
  status: "pending" | "paid" | "advance";
}) {
  if (status === "advance") {
    return (
      <Badge
        variant="secondary"
        className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
      >
        Advance
      </Badge>
    );
  }
  if (status === "paid") {
    return (
      <Badge
        variant="secondary"
        className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
      >
        Paid
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className="h-4.5 border-transparent bg-udhari-soft px-1.5 text-[10px] font-medium text-udhari"
    >
      Pending
    </Badge>
  );
}

/** Per-order settlement state, derived from the oldest-first allocation. */
export function UdhariOrderStatus({
  paidToward,
  remaining,
}: {
  paidToward: number;
  remaining: number;
}) {
  if (remaining <= 0) {
    return (
      <Badge
        variant="secondary"
        className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
      >
        Paid
      </Badge>
    );
  }
  if (paidToward > 0) {
    return (
      <span className="num-tabular text-[11px] font-medium text-udhari">
        {formatINR(paidToward)} paid · {formatINR(remaining)} left
      </span>
    );
  }
  return (
    <Badge
      variant="secondary"
      className="h-4.5 border-transparent bg-udhari-soft px-1.5 text-[10px] font-medium text-udhari"
    >
      Pending
    </Badge>
  );
}

/** Tonal status pill for the desktop receivables ticker (`X due` / `All settled`). */
export function TickerStatusPill({
  pill,
}: {
  pill: { label: string; tone: "udhari" | "income" };
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-semibold whitespace-nowrap",
        pill.tone === "udhari"
          ? "border-udhari/30 bg-udhari-soft text-udhari"
          : "border-income/30 bg-income-soft text-income"
      )}
    >
      {pill.label}
    </span>
  );
}

export function trimCompact(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

/** Compact rupee label for month pills: `₹40k`, `₹5.8k`, `₹1.2L`. */
export function formatCompactRupees(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_00_00_000) return `₹${trimCompact(abs / 1_00_00_000)}Cr`;
  if (abs >= 1_00_000) return `₹${trimCompact(abs / 1_00_000)}L`;
  if (abs >= 1_000) return `₹${trimCompact(abs / 1_000)}k`;
  return formatINR(abs);
}

/** Compact month chips for a customer's still-unpaid cohort months. */
export function UdhariUnpaidMonthChips({
  cohort,
  currentYearMonth,
  className,
}: {
  cohort: UdhariCustomerCohort | undefined;
  currentYearMonth: string;
  className?: string;
}) {
  if (!cohort) return null;
  const unpaidMonths = cohort.months.filter((month) => month.unpaid > 0);
  if (unpaidMonths.length === 0) return null;
  return (
    <span className={cn("flex flex-wrap items-center gap-1", className)}>
      {unpaidMonths.map((month) => (
        <span
          key={month.yearMonth}
          className={cn(
            "num-tabular inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] leading-none font-medium whitespace-nowrap",
            month.yearMonth < currentYearMonth
              ? "bg-udhari-soft text-udhari"
              : "bg-muted text-muted-foreground"
          )}
        >
          {formatMonthNameShort(month.yearMonth)} {formatINR(month.unpaid)}
        </span>
      ))}
    </span>
  );
}

/** Month cohort pill bar: All Unpaid + every unpaid/current/selected month. */
export function UdhariMonthPillBar({
  cohorts,
  selectedMonthKey,
  onSelectMonth,
}: {
  cohorts: UdhariMonthCohortSummary;
  selectedMonthKey: string | null;
  onSelectMonth: (monthKey: string | null) => void;
}) {
  if (cohorts.visiblePillMonths.length === 0) return null;
  const pillClass =
    "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] leading-none font-medium whitespace-nowrap transition-[scale,background-color,color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none sm:min-h-8 sm:text-[11px]";
  return (
    <div
      role="group"
      aria-label="Month cohorts"
      className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button
        type="button"
        aria-pressed={selectedMonthKey === null}
        onClick={() => onSelectMonth(null)}
        className={cn(
          pillClass,
          selectedMonthKey === null
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-card text-body-ink hover:bg-surface-warm"
        )}
      >
        All Unpaid
      </button>
      {cohorts.visiblePillMonths.map((month) => {
        const active = selectedMonthKey === month.yearMonth;
        const priorUnpaid = month.isPrior && month.unpaid > 0;
        return (
          <button
            key={month.yearMonth}
            type="button"
            aria-pressed={active}
            onClick={() => onSelectMonth(active ? null : month.yearMonth)}
            className={cn(
              pillClass,
              "num-tabular",
              active
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-body-ink hover:bg-surface-warm"
            )}
          >
            {priorUnpaid && (
              <span
                aria-hidden="true"
                className={cn(
                  "inline-block size-1.5 shrink-0 rounded-full",
                  active
                    ? "bg-amber-400 dark:bg-amber-600"
                    : "bg-udhari"
                )}
              />
            )}
            <span>
              {month.label} · {formatCompactRupees(month.unpaid)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Quiet caption explaining that search also surfaced matches from the other tab. */
export function CrossTabSearchCue({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "text-[11px] leading-4 text-muted-foreground",
        className
      )}
    >
      Showing matches across Pending &amp; Cleared
    </p>
  );
}

/** Roster filter — one component so the mobile rail and desktop pane never drift. */
export function CustomerFilterToggle({
  filter,
  onChange,
  counts,
}: {
  filter: CustomerFilter;
  onChange: (next: CustomerFilter) => void;
  counts: { pending: number; cleared: number };
}) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const thumb = useSlidingThumb(trackRef, filter);
  const itemClass =
    "relative z-10 h-10 flex-1 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)] active:scale-[0.98] sm:h-7";
  return (
    <ToggleGroup
      ref={trackRef}
      value={[filter]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "pending" || next === "cleared") {
          onChange(next);
        }
      }}
      spacing={0}
      data-thumb-ready={thumb.ready ? "true" : "false"}
      className="motion-segmented-track relative w-full rounded-lg bg-muted p-0.5 dark:bg-background"
      aria-label="Filter customers"
    >
      <SlidingThumb {...thumb} />
      <ToggleGroupItem value="pending" className={itemClass}>
        Pending ({counts.pending})
      </ToggleGroupItem>
      <ToggleGroupItem value="cleared" className={itemClass}>
        Cleared ({counts.cleared})
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
