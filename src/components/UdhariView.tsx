"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  IndianRupee,
  MessageSquareText,
  Package,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChannelBadge } from "@/components/LedgerWorkspace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  SlidingThumb,
  useSlidingThumb,
} from "@/components/ui/sliding-segmented";
import {
  formatINR,
  formatMonthNameShort,
  formatShortDate,
  getYearMonth,
} from "@/lib/format";
import {
  CHANNEL_LABELS,
  collectUdhariPartyKeys,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  buildCustomerWhatsAppBill,
  buildWhatsAppShareUrl,
  computeUdhariCustomerSummaries,
  computeUdhariMonthCohorts,
  computeUdhariTotals,
  createManualDateCutoff,
  extractOrderBranch,
  filterUdhariCustomersForView,
  formatOrderQtyLabel,
  formatUdhariMonthLabel,
  getLatestTimelineCutoff,
  groupUdhariTimeline,
  groupUdhariTimelineByMonth,
  listCustomerBillingMonths,
  normalizeCustomerKey,
  pickDefaultCustomerBillingMonth,
  resolveBillCutoffBoundary,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
  type UdhariBillScope,
  type UdhariCustomerCohort,
  type UdhariGroupedTimelineEntry,
  type UdhariMonthCohort,
  type UdhariMonthCohortSummary,
  type UdhariMonthGroup,
  type UdhariOrderGroup,
  type UdhariTimelineOrderItem,
} from "@/lib/udhari";
import { buildUdhariTickerModel } from "@/lib/udhari-ticker";
import {
  type CustomerChannel,
  type LedgerStore,
  type PaymentMode,
  type ProductItem,
  type UdhariBillCutoff,
  type UdhariBillingCycle,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";

type CustomerFilter = "pending" | "cleared";
type BillScope = UdhariBillScope;

interface UdhariViewProps {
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

function getCustomerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  // One-word names read as a clean single-letter monogram; multi-word names
  // keep the familiar two-initial mark.
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function MonthlyBillingBadge() {
  return (
    <Badge
      variant="outline"
      className="h-4.5 shrink-0 border-primary/30 bg-primary-soft/70 px-1.5 text-[10px] leading-none font-medium text-primary"
    >
      Monthly
    </Badge>
  );
}

function BranchPill({ branch }: { branch: string }) {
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
function OrderQtyLabel({ order }: { order: UdhariOrder }) {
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
function railMaskImage(edges: { left: boolean; right: boolean }): string | undefined {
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
function CustomerStatusBadge({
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
function UdhariOrderStatus({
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
function TickerStatusPill({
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

function trimCompact(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

/** Compact rupee label for month pills: `₹40k`, `₹5.8k`, `₹1.2L`. */
function formatCompactRupees(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_00_00_000) return `₹${trimCompact(abs / 1_00_00_000)}Cr`;
  if (abs >= 1_00_000) return `₹${trimCompact(abs / 1_00_000)}L`;
  if (abs >= 1_000) return `₹${trimCompact(abs / 1_000)}k`;
  return formatINR(abs);
}

/** Compact month chips for a customer's still-unpaid cohort months. */
function UdhariUnpaidMonthChips({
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
function UdhariMonthPillBar({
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
function CrossTabSearchCue({ className }: { className?: string }) {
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
function CustomerFilterToggle({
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

export function UdhariView({
  store,
  selectedDate,
  todayISO,
  search,
  selectedCustomer,
  onSelectCustomer,
  selectedMonthKey,
  onSelectMonthKey,
  onOpenAddOrder,
  onDeleteOrder,
  onEditOrder,
  onRecordPayment,
  onDeletePayment,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onInspectDate,
  partyChannels,
  onSetPartyChannel,
  udhariBillCutoffs,
  onUpdateUdhariBillCutoff,
  udhariBillingCycles,
  onSetUdhariBillingCycle,
  onModalOpenChange,
}: UdhariViewProps) {
  const summaries = React.useMemo(
    () => computeUdhariCustomerSummaries(store.udhariOrders, store.udhariPayments),
    [store.udhariOrders, store.udhariPayments]
  );

  // Every Udhari account is a shop by default; `partyChannels` flips one to
  // `Direct`, and that same map drives the Cashbook and Statements.
  const udhariPartyKeys = React.useMemo(
    () =>
      collectUdhariPartyKeys({
        udhariOrders: store.udhariOrders,
        udhariPayments: store.udhariPayments,
        knownUdhariCustomers: store.knownUdhariCustomers,
      }),
    [store.udhariOrders, store.udhariPayments, store.knownUdhariCustomers]
  );

  const renderCustomerChannel = (customer: string) => {
    const channel = resolvePartyChannel(
      customer,
      partyChannels,
      udhariPartyKeys
    );
    return (
      <ChannelBadge
        channel={channel}
        onToggle={
          onSetPartyChannel
            ? () =>
                onSetPartyChannel(
                  customer,
                  channel === "wholesale" ? "direct" : "wholesale"
                )
            : undefined
        }
      />
    );
  };

  const totals = React.useMemo(() => computeUdhariTotals(summaries), [summaries]);

  const currentYearMonth = getYearMonth(todayISO || selectedDate);
  const cohorts = React.useMemo(
    () =>
      computeUdhariMonthCohorts(
        summaries,
        currentYearMonth,
        selectedMonthKey
      ),
    [summaries, currentYearMonth, selectedMonthKey]
  );
  const effectiveMonthKey =
    selectedMonthKey &&
    cohorts.months.some((month) => month.yearMonth === selectedMonthKey)
      ? selectedMonthKey
      : null;
  const activeMonthCohort: UdhariMonthCohort | null = effectiveMonthKey
    ? (cohorts.months.find(
        (month) => month.yearMonth === effectiveMonthKey
      ) ?? null)
    : null;

  const tickerModel = React.useMemo(
    () =>
      buildUdhariTickerModel({
        cohorts,
        selectedMonthKey: effectiveMonthKey,
        currentYearMonth,
        totalPending: totals.totalPending,
        totalAdvance: totals.totalAdvance,
        pendingCustomerCount: totals.pendingCustomerCount,
        advanceCustomerCount: totals.advanceCustomerCount,
        orderCount: store.udhariOrders.length,
      }),
    [
      cohorts,
      effectiveMonthKey,
      currentYearMonth,
      totals,
      store.udhariOrders.length,
    ]
  );

  // Roster rows are stretched overlay buttons; carry the financial summary in
  // the accessible name so keyboard/screen-reader users still hear the amount
  // when the visual text sits outside the button element.
  const getCustomerRowLabel = (cust: (typeof summaries)[number]) => {
    const statusText =
      cust.status === "pending"
        ? `${formatINR(cust.balance)} pending`
        : cust.status === "advance"
          ? `${formatINR(Math.abs(cust.balance))} advance`
          : "paid";
    return `View ${cust.customer} khata, ${cust.orderCount} ${
      cust.orderCount === 1 ? "order" : "orders"
    }, ${statusText}`;
  };

  const [filter, setFilter] = React.useState<CustomerFilter>("pending");
  const [productsOpen, setProductsOpen] = React.useState(false);
  // Phone (< sm) master-detail navigation: false lands on the vertical customer
  // list, true shows the selected customer's statement.
  const [mobileDetailOpen, setMobileDetailOpen] = React.useState(() =>
    Boolean(selectedCustomer?.trim())
  );

  // The Products sheet sits inside this view, so the page cannot see it open.
  // Report it (and report closed on unmount) so Alt+1/3/4 cannot unmount the
  // view — and the unsaved form — out from under it.
  React.useEffect(() => {
    if (!productsOpen) return;
    onModalOpenChange?.(true);
    return () => onModalOpenChange?.(false);
  }, [productsOpen, onModalOpenChange]);

  // Payment bar state
  const [paymentOpenForKey, setPaymentOpenForKey] = React.useState<string | null>(
    null
  );
  // Which order the open payment bar is settling, if any. A scoped settlement
  // tags the payment with that orderId (overflow spills oldest-first); clearing
  // the scope records a customer-level lump sum instead.
  const [paymentScope, setPaymentScope] = React.useState<{
    key: string;
    orderId: string;
    groupLabel?: string;
    groupRemaining?: number;
  } | null>(null);
  const [paymentAmount, setPaymentAmount] = React.useState("");
  const [paymentMode, setPaymentMode] = React.useState<PaymentMode>("cash");
  const [paymentDate, setPaymentDate] = React.useState(todayISO || selectedDate);
  const [paymentNote, setPaymentNote] = React.useState("");
  const [overpaymentConfirm, setOverpaymentConfirm] = React.useState<{
    amount: number;
    excess: number;
  } | null>(null);

  // WhatsApp bill scope state
  const [billScopeOverride, setBillScopeOverride] = React.useState<{
    key: string;
    scope: BillScope;
  } | null>(null);
  const [billMonthOverride, setBillMonthOverride] = React.useState<{
    key: string;
    monthKey: string;
  } | null>(null);

  // Collapsible month-section expand/collapse overrides for the active Khata.
  const [monthExpandOverrides, setMonthExpandOverrides] = React.useState<{
    key: string;
    overrides: Record<string, boolean>;
  } | null>(null);

  // New custom product state (inside Products sheet)
  const [newProdName, setNewProdName] = React.useState("");
  const [newProdMarathi, setNewProdMarathi] = React.useState("");
  const [newProdUnitType, setNewProdUnitType] = React.useState<
    "pkt-pc" | "pc-only" | "pc-kg" | "kg-only"
  >("pkt-pc");
  const [newProdPktRate, setNewProdPktRate] = React.useState("");
  const [newProdPcRate, setNewProdPcRate] = React.useState("");
  const [newProdKgRate, setNewProdKgRate] = React.useState("");

  const customerView = React.useMemo(
    () =>
      filterUdhariCustomersForView(summaries, cohorts, {
        monthKey: effectiveMonthKey,
        tab: filter,
        search,
      }),
    [summaries, cohorts, effectiveMonthKey, filter, search]
  );
  const filteredSummaries = customerView.items;
  const filterCounts = React.useMemo(
    () => ({
      pending: customerView.pendingCount,
      cleared: customerView.clearedCount,
    }),
    [customerView.pendingCount, customerView.clearedCount]
  );

  // Pinned Quick Monthly Dispatch chips: every customer explicitly marked
  // monthly, plus Yojak Bhide even before their first monthly order is logged.
  const pinnedMonthlyCustomers = React.useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (name: string) => {
      const trimmed = name.trim();
      const key = normalizeCustomerKey(trimmed);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push(trimmed);
    };
    add("Yojak Bhide");
    for (const [rawKey, cycle] of Object.entries(
      udhariBillingCycles ?? {}
    )) {
      if (cycle !== "monthly") continue;
      const key = normalizeCustomerKey(rawKey);
      const summary = summaries.find((s) => s.key === key);
      add(summary?.customer ?? rawKey);
    }
    return list;
  }, [udhariBillingCycles, summaries]);

  // Mobile customer rail: fade only the edges that actually hide content, so the
  // first chip stays fully legible at rest and a scrolled rail reads as scrollable
  // on both sides instead of showing a hard-cut sliver.
  const railRef = React.useRef<HTMLUListElement | null>(null);
  const [railEdges, setRailEdges] = React.useState({
    left: false,
    right: false,
  });
  const railSignature = filteredSummaries.map((s) => s.key).join("|");

  React.useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const sync = () => {
      const left = el.scrollLeft > 8;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setRailEdges((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right }
      );
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", sync);
      observer.disconnect();
    };
  }, [railSignature]);

  const railMask = railMaskImage(railEdges);

  const selectedKey = selectedCustomer
    ? normalizeCustomerKey(selectedCustomer)
    : "";
  const activeSummary = React.useMemo(() => {
    if (selectedKey) {
      const exact = filteredSummaries.find((s) => s.key === selectedKey);
      if (exact) return exact;
    }
    return filteredSummaries[0] ?? null;
  }, [filteredSummaries, selectedKey]);

  // If the active filter/month hides the selected customer, re-sync cleanly to
  // the first visible row instead of rendering a hidden Khata.
  React.useEffect(() => {
    if (!selectedCustomer) return;
    if (filteredSummaries.some((s) => s.key === selectedKey)) return;
    onSelectCustomer(filteredSummaries[0]?.customer ?? null);
  }, [selectedCustomer, selectedKey, filteredSummaries, onSelectCustomer]);

  const getSmartMonthUnpaid = React.useCallback(
    (cust: (typeof summaries)[number] | null): number => {
      if (!effectiveMonthKey || !cust) return 0;
      const custCohort = cohorts.byCustomer[cust.key];
      const monthEntry = custCohort?.byMonth[effectiveMonthKey] ?? null;
      if (
        !monthEntry ||
        monthEntry.unpaid <= 0 ||
        monthEntry.unpaid >= cust.balance
      ) {
        return 0;
      }
      // On-account FIFO pays strictly older months first — only offer
      // "Clear {Month}" when no earlier month still has unpaid dues.
      const hasEarlierUnpaid = custCohort.months.some(
        (m) => m.yearMonth < effectiveMonthKey && m.unpaid > 0
      );
      return hasEarlierUnpaid ? 0 : monthEntry.unpaid;
    },
    [effectiveMonthKey, cohorts]
  );

  // When deep-linking to or picking a month where every customer is already
  // cleared, land on the Cleared tab instead of an empty Pending (0) list.
  const prevMonthKeyRef = React.useRef<string | null | undefined>(undefined);
  React.useEffect(() => {
    if (prevMonthKeyRef.current === effectiveMonthKey) return;
    prevMonthKeyRef.current = effectiveMonthKey;
    if (
      activeMonthCohort &&
      activeMonthCohort.pendingCustomerCount === 0 &&
      activeMonthCohort.clearedCustomerCount > 0
    ) {
      setFilter("cleared");
    }
  }, [effectiveMonthKey, activeMonthCohort]);

  const smartMonthUnpaid = getSmartMonthUnpaid(activeSummary);

  // Collapse consecutive same-day orders into visual day groups without
  // crossing a payment (so running balance and Settled dividers stay exact).
  const groupedTimeline = React.useMemo(
    () =>
      activeSummary ? groupUdhariTimeline(activeSummary.timeline) : [],
    [activeSummary]
  );

  // Month buckets for monthly-billed customers and long multi-month Khatas.
  const monthBuckets = React.useMemo(
    () => groupUdhariTimelineByMonth(groupedTimeline),
    [groupedTimeline]
  );
  const activeBillingCycle: UdhariBillingCycle = activeSummary
    ? resolveUdhariBillingCycle(
        activeSummary.customer,
        udhariBillingCycles
      )
    : "regular";
  const isMonthlyCustomer = activeBillingCycle === "monthly";
  const activeCustomerBranches = React.useMemo(
    () =>
      activeSummary ? resolveCustomerBranches(activeSummary.customer) : [],
    [activeSummary]
  );
  const useMonthSections = Boolean(
    activeSummary &&
      (isMonthlyCustomer ||
        (monthBuckets.length >= 2 && groupedTimeline.length > 8))
  );
  const activeMonthExpandOverrides =
    activeSummary && monthExpandOverrides?.key === activeSummary.key
      ? monthExpandOverrides.overrides
      : {};
  const isMonthExpanded = (bucket: UdhariMonthGroup, isLatest: boolean) => {
    const override = activeMonthExpandOverrides[bucket.monthKey];
    if (override !== undefined) return override;
    return isLatest || bucket.totalRemaining > 0;
  };
  const toggleMonthExpanded = (monthKey: string, next: boolean) => {
    if (!activeSummary) return;
    setMonthExpandOverrides({
      key: activeSummary.key,
      overrides: { ...activeMonthExpandOverrides, [monthKey]: next },
    });
  };

  // The detail screen is only valid while the selected customer still exists.
  // If they disappear (last order/payment deleted, rename, roster emptied),
  // fall back to the phone customer list without a stale detail screen.
  const mobileDetailVisible =
    mobileDetailOpen &&
    summaries.length > 0 &&
    Boolean(activeSummary) &&
    (!selectedKey || filteredSummaries.some((s) => s.key === selectedKey));

  // A detail screen starts at its own top, never at the list's scroll offset.
  React.useEffect(() => {
    if (!mobileDetailVisible) return;
    window.scrollTo({ top: 0 });
  }, [mobileDetailVisible]);

  const openCustomerDetail = (
    cust: (typeof summaries)[number],
    openPayment = false
  ) => {
    setOverpaymentConfirm(null);
    setPaymentScope(null);
    onSelectCustomer(cust.customer);
    if (openPayment && cust.balance > 0) {
      const smartAmt = getSmartMonthUnpaid(cust);
      setPaymentOpenForKey(cust.key);
      setPaymentAmount(String(smartAmt > 0 ? smartAmt : cust.balance));
      setPaymentMode("cash");
      setPaymentDate(todayISO || selectedDate);
      setPaymentNote("");
    } else {
      setPaymentOpenForKey(null);
    }
    setMobileDetailOpen(true);
  };

  const paymentOpen =
    Boolean(activeSummary) && paymentOpenForKey === activeSummary?.key;

  // A scope from another customer's Khata must never leak into this one.
  const scopedOrderItem = React.useMemo(() => {
    if (!paymentScope || !activeSummary) return null;
    if (paymentScope.key !== activeSummary.key) return null;
    const item = activeSummary.timeline.find(
      (t) => t.kind === "order" && t.order.id === paymentScope.orderId
    );
    return item && item.kind === "order" ? item : null;
  }, [paymentScope, activeSummary]);

  const activeOrderById = React.useMemo(() => {
    const map = new Map<string, UdhariOrder>();
    if (!activeSummary) return map;
    for (const item of activeSummary.timeline) {
      if (item.kind === "order") map.set(item.order.id, item.order);
    }
    return map;
  }, [activeSummary]);

  const renderPaymentOrderTag = (payment: UdhariPayment) => {
    const order = payment.orderId
      ? activeOrderById.get(payment.orderId)
      : undefined;
    const label = order
      ? `For ${order.productName} · ${formatShortDate(order.date)}`
      : "On account";
    return (
      <Badge
        variant="outline"
        title={label}
        className={cn(
          "h-4.5 max-w-[190px] min-w-0 overflow-hidden px-1.5 text-[10px] font-medium",
          order
            ? "border-udhari/25 bg-udhari-soft/60 text-udhari"
            : "border-border bg-muted/60 text-muted-foreground"
        )}
      >
        <span className="block truncate">{label}</span>
      </Badge>
    );
  };
  const activeCutoff: UdhariBillCutoff | null = activeSummary
    ? (udhariBillCutoffs?.[activeSummary.key] ?? null)
    : null;
  const cutoffBoundary = React.useMemo(
    () =>
      activeSummary
        ? resolveBillCutoffBoundary(activeSummary, activeCutoff)
        : {
            isActive: false,
            startIndex: 0,
            previousBalance: 0,
            cutoffDate: null,
          },
    [activeSummary, activeCutoff]
  );
  const billingMonths = React.useMemo(
    () =>
      activeSummary ? listCustomerBillingMonths(activeSummary) : [],
    [activeSummary]
  );
  const defaultBillingMonth = React.useMemo(
    () =>
      activeSummary ? pickDefaultCustomerBillingMonth(activeSummary) : null,
    [activeSummary]
  );
  const activeMonthKey = React.useMemo(() => {
    const override =
      activeSummary &&
      billMonthOverride?.key === activeSummary.key &&
      billingMonths.includes(billMonthOverride.monthKey)
        ? billMonthOverride.monthKey
        : null;
    return override ?? defaultBillingMonth;
  }, [
    activeSummary,
    billMonthOverride,
    billingMonths,
    defaultBillingMonth,
  ]);
  const showCycleScope = Boolean(
    activeSummary &&
      (activeSummary.currentCycleStartIndex > 0 || cutoffBoundary.isActive)
  );
  const showMonthScope = billingMonths.length > 0;
  const defaultBillScope: BillScope = !activeSummary
    ? "all"
    : isMonthlyCustomer && showMonthScope
      ? "month"
      : cutoffBoundary.isActive
        ? "since-cutoff"
        : activeSummary.currentCycleStartIndex > 0
          ? "cycle"
          : "all";
  const billScope: BillScope = (() => {
    const override =
      activeSummary && billScopeOverride?.key === activeSummary.key
        ? billScopeOverride.scope
        : null;
    const requested = override ?? defaultBillScope;
    if (requested === "month") {
      if (showMonthScope && activeMonthKey) return "month";
      return activeSummary && activeSummary.currentCycleStartIndex > 0
        ? "cycle"
        : "all";
    }
    if (requested === "since-cutoff" && !cutoffBoundary.isActive) {
      return activeSummary && activeSummary.currentCycleStartIndex > 0
        ? "cycle"
        : "all";
    }
    if (requested === "cycle" && !showCycleScope) return "all";
    return requested;
  })();

  const handleOpenPaymentBar = () => {
    if (!activeSummary) return;
    setOverpaymentConfirm(null);
    if (paymentOpen) {
      setPaymentOpenForKey(null);
      setPaymentScope(null);
      return;
    }
    setPaymentScope(null);
    setPaymentOpenForKey(activeSummary.key);
    const defaultAmt =
      smartMonthUnpaid > 0
        ? smartMonthUnpaid
        : activeSummary.balance > 0
          ? activeSummary.balance
          : 0;
    setPaymentAmount(defaultAmt > 0 ? String(defaultAmt) : "");
    setPaymentMode("cash");
    setPaymentDate(todayISO || selectedDate);
    setPaymentNote("");
  };

  // Settling one order prefills its own remaining; the recorded payment carries
  // that orderId, and any overflow still spills oldest-first.
  const handleOpenOrderPaymentBar = (orderId: string, remaining: number) => {
    if (!activeSummary) return;
    setOverpaymentConfirm(null);
    setPaymentScope({ key: activeSummary.key, orderId });
    setPaymentOpenForKey(activeSummary.key);
    setPaymentAmount(remaining > 0 ? String(remaining) : "");
    setPaymentMode("cash");
    setPaymentDate(todayISO || selectedDate);
    setPaymentNote("");
  };

  // Settling a multi-item day prefills the day's remaining total and tags the
  // payment with the first unpaid order in the group (overflow spills FIFO).
  const handleOpenDayPaymentBar = (group: UdhariOrderGroup) => {
    if (!activeSummary) return;
    const firstUnpaid = group.items.find((item) => item.remaining > 0);
    if (!firstUnpaid) return;
    const groupRemaining = Math.round(group.totalRemaining * 100) / 100;
    setOverpaymentConfirm(null);
    setPaymentScope({
      key: activeSummary.key,
      orderId: firstUnpaid.order.id,
      groupLabel: `${formatShortDate(group.date)} (${group.items.length} items)`,
      groupRemaining,
    });
    setPaymentOpenForKey(activeSummary.key);
    setPaymentAmount(groupRemaining > 0 ? String(groupRemaining) : "");
    setPaymentMode("cash");
    setPaymentDate(todayISO || selectedDate);
    setPaymentNote("");
  };

  const closePaymentBar = () => {
    setOverpaymentConfirm(null);
    setPaymentOpenForKey(null);
    setPaymentScope(null);
  };

  // Switch an order-scoped bar to a customer-level lump sum (no orderId), so
  // the payment drains the oldest unpaid order first.
  const switchToOnAccountScope = () => {
    if (!activeSummary) return;
    setPaymentScope(null);
    setOverpaymentConfirm(null);
    setPaymentAmount(
      activeSummary.balance > 0 ? String(activeSummary.balance) : ""
    );
  };

  const scopedGroupLabel =
    scopedOrderItem && paymentScope?.groupLabel
      ? paymentScope.groupLabel
      : null;
  const scopedLeftAmount = scopedOrderItem
    ? scopedGroupLabel !== null &&
      typeof paymentScope?.groupRemaining === "number"
      ? paymentScope.groupRemaining
      : scopedOrderItem.remaining
    : 0;
  const scopedScopeLabel = scopedOrderItem
    ? scopedGroupLabel ??
      `${scopedOrderItem.order.productName} · ${formatShortDate(scopedOrderItem.order.date)}`
    : null;

  // The "Full" reset targets the scoped day group or order when one is being
  // settled, otherwise the whole customer balance.
  const fullPaymentTarget = scopedOrderItem
    ? scopedLeftAmount
    : activeSummary?.balance ?? 0;

  const commitPayment = (roundedAmt: number) => {
    if (!activeSummary) return;
    // A settlement cannot be dated ahead: a future day would be counted by an
    // "as of today" MTD statement even though the money has not moved yet.
    const requestedDate = paymentDate || todayISO || selectedDate;
    const scopedOrderId = scopedOrderItem?.order.id;
    onRecordPayment({
      customer: activeSummary.customer,
      date:
        todayISO && requestedDate > todayISO
          ? todayISO
          : requestedDate,
      amount: roundedAmt,
      mode: paymentMode,
      ...(scopedOrderId ? { orderId: scopedOrderId } : {}),
      note: paymentNote.trim() || undefined,
    });
    setOverpaymentConfirm(null);
    setPaymentOpenForKey(null);
    setPaymentAmount("");
    setPaymentNote("");
    setPaymentScope(null);
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSummary) return;
    const amt = Number(paymentAmount.replace(/,/g, "").trim());
    const roundedAmt = Math.round(amt * 100) / 100;
    // Guard the rounded value: a sub-paisa payment persists as ₹0, which the
    // sync server rejects for the whole queued batch.
    if (!Number.isFinite(amt) || roundedAmt < 0.01) {
      toast.error("Enter a valid payment amount");
      return;
    }
    if (
      activeSummary.balance >= 0 &&
      roundedAmt > activeSummary.balance &&
      overpaymentConfirm?.amount !== roundedAmt
    ) {
      const excess = Math.round((roundedAmt - activeSummary.balance) * 100) / 100;
      setOverpaymentConfirm({ amount: roundedAmt, excess });
      return;
    }
    commitPayment(roundedAmt);
  };

  const renderDesktopSettledDivider = () => (
    <TableRow className="border-b border-border/70 bg-surface-warm/70 hover:bg-surface-warm/70">
      <TableCell colSpan={6} className="py-1.5">
        <span className="flex items-center justify-center gap-2 text-[10px] font-medium text-income">
          <span className="h-px w-8 bg-income/25" aria-hidden="true" />
          Settled
          <span className="h-px w-8 bg-income/25" aria-hidden="true" />
        </span>
      </TableCell>
    </TableRow>
  );

  const renderDesktopOrderRow = (
    item: UdhariTimelineOrderItem,
    opts: { indented: boolean; showPay: boolean }
  ) => {
    const o = item.order;
    const isSettled = item.remaining <= 0;
    const { branch, restNote } = extractOrderBranch(
      o.note,
      activeCustomerBranches
    );
    return (
      <TableRow
        key={o.id}
        className={cn(
          "group border-b border-border/70 text-[13px] hover:bg-surface-warm",
          isSettled && "text-muted-foreground"
        )}
      >
        <TableCell className="py-2.5 pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
          {opts.indented ? null : formatShortDate(o.date)}
        </TableCell>
        <TableCell
          className={cn(
            "whitespace-normal",
            opts.indented ? "py-2" : "py-2.5"
          )}
        >
          <div
            className={cn(
              "flex min-w-0 flex-col",
              opts.indented && "ml-1.5 border-l border-border/60 pl-3"
            )}
          >
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "truncate font-medium",
                  isSettled ? "text-body-ink" : "text-foreground"
                )}
              >
                {o.productName}
              </span>
              {branch && <BranchPill branch={branch} />}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
              <OrderQtyLabel order={o} />
              {o.unitRate > 0 && (
                <span className="num-tabular whitespace-nowrap">
                  × {formatINR(o.unitRate)}/{o.unit}
                </span>
              )}
              {o.deliveryCharge !== undefined &&
                o.deliveryCharge > 0 && (
                  <span className="num-tabular whitespace-nowrap">
                    + {formatINR(o.deliveryCharge)} delivery
                  </span>
                )}
              {restNote && (
                <span className="min-w-0">· {restNote}</span>
              )}
              {isSettled && (
                <Badge
                  variant="secondary"
                  className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                >
                  Paid
                </Badge>
              )}
            </span>
          </div>
        </TableCell>
        <TableCell className="py-2.5 text-right">
          <CurrencyAmount
            value={o.amount}
            className="text-[13px] text-body-ink"
          />
        </TableCell>
        <TableCell className="py-2.5 text-right">
          <CurrencyAmount
            value={item.paidToward}
            className={cn(
              "text-[13px]",
              item.paidToward > 0
                ? "font-medium text-income"
                : "text-muted-foreground"
            )}
          />
        </TableCell>
        <TableCell className="py-2.5 text-right">
          <CurrencyAmount
            value={item.remaining}
            className={cn(
              "text-[13px]",
              isSettled
                ? "text-muted-foreground"
                : "font-semibold text-udhari"
            )}
          />
        </TableCell>
        <TableCell className="border-l border-border/70 py-2 pr-3 pl-2 text-right">
          <div className="flex items-center justify-end gap-1">
            {opts.showPay && !isSettled && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() =>
                  handleOpenOrderPaymentBar(o.id, item.remaining)
                }
                aria-label={`Pay ${formatINR(item.remaining)} for ${o.productName}`}
                className="num-tabular h-6.5 border-udhari/35 px-2 text-[11px] font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
              >
                Pay {formatINR(item.remaining)}
              </Button>
            )}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={opts.indented ? `Edit ${o.productName}` : "Edit order"}
              onClick={() => onEditOrder(o)}
              className="text-muted-foreground hover:bg-primary-soft hover:text-primary"
            >
              <Pencil strokeWidth={1.6} />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={
                opts.indented ? `Delete ${o.productName}` : "Delete order"
              }
              onClick={() => onDeleteOrder(o.id)}
              className="text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
            >
              <Trash2 strokeWidth={1.6} />
            </Button>
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const whatsappText = React.useMemo(() => {
    if (!activeSummary) return "";
    return buildCustomerWhatsAppBill(
      activeSummary,
      billScope,
      activeCutoff,
      billScope === "month" ? (activeMonthKey ?? undefined) : undefined
    );
  }, [activeSummary, billScope, activeCutoff, activeMonthKey]);

  const handleChangeBillCutoffDate = (value: string) => {
    if (!activeSummary) return;
    onUpdateUdhariBillCutoff?.(
      activeSummary.customer,
      value ? createManualDateCutoff(value) : null
    );
    // Drop any manual scope pick so the preview follows the new cutoff.
    setBillScopeOverride(null);
  };

  const handleClearBillCutoff = () => {
    if (!activeSummary) return;
    onUpdateUdhariBillCutoff?.(activeSummary.customer, null);
    setBillScopeOverride(null);
  };

  /**
   * After a bill is copied/opened, remember the newest timeline position it
   * included as the customer's "Bill sent till" cutoff. Returns whether it
   * moved (and showed the Undo toast) so a copy handler can avoid double-toast.
   */
  const markBillSentIfNeeded = (successTitle?: string): boolean => {
    if (!activeSummary || !onUpdateUdhariBillCutoff) return false;
    let latestCutoff: UdhariBillCutoff | null = null;
    if (billScope === "month") {
      if (!activeMonthKey) return false;
      const prefix = `${activeMonthKey}-`;
      const inMonth = activeSummary.timeline.filter((item) =>
        (item.kind === "order" ? item.order.date : item.payment.date).startsWith(
          prefix
        )
      );
      const last = inMonth[inMonth.length - 1];
      if (!last) return false;
      latestCutoff =
        last.kind === "order"
          ? { date: last.order.date, createdAt: last.order.createdAt }
          : { date: last.payment.date, createdAt: last.payment.createdAt };
    } else {
      latestCutoff = getLatestTimelineCutoff(activeSummary);
      if (!latestCutoff || activeSummary.balance === 0) return false;
    }
    const isStrictlyNewer =
      !activeCutoff ||
      latestCutoff.date > activeCutoff.date ||
      (latestCutoff.date === activeCutoff.date &&
        latestCutoff.createdAt > activeCutoff.createdAt);
    if (!isStrictlyNewer) return false;

    const customer = activeSummary.customer;
    const previousCutoff = activeCutoff;
    onUpdateUdhariBillCutoff(customer, latestCutoff);
    toast.success(
      successTitle ?? `Bill sent till ${formatShortDate(latestCutoff.date)}`,
      {
        description: `${customer} — next bill carries this as Previous Balance.`,
        action: {
          label: "Undo",
          onClick: () => onUpdateUdhariBillCutoff(customer, previousCutoff),
        },
      }
    );
    return true;
  };

  const handleCopyWhatsApp = async () => {
    if (!whatsappText) return;
    try {
      await navigator.clipboard.writeText(whatsappText);
    } catch {
      toast.error("Could not access clipboard");
      return;
    }
    if (!markBillSentIfNeeded(`Copied ${activeSummary?.customer} WhatsApp bill`)) {
      toast.success(`Copied ${activeSummary?.customer} WhatsApp bill`);
    }
  };

  const handleOpenWhatsApp = () => {
    if (!whatsappText) return;
    window.open(
      buildWhatsAppShareUrl(whatsappText),
      "_blank",
      "noopener,noreferrer"
    );
    markBillSentIfNeeded();
  };

  const handleAddNewProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProdName.trim();
    if (!name) {
      toast.error("Enter product name");
      return;
    }
    const pktRate = Number(newProdPktRate.trim());
    const pcRate = Number(newProdPcRate.trim());
    const kgRate = Number(newProdKgRate.trim());
    const unitConfig: Record<
      typeof newProdUnitType,
      Pick<ProductItem, "defaultUnit" | "allowedUnits" | "piecesPerPacket">
    > = {
      "pkt-pc": {
        defaultUnit: "pkt",
        allowedUnits: ["pkt", "pc"],
        piecesPerPacket: 2,
      },
      "pc-only": { defaultUnit: "pc", allowedUnits: ["pc"] },
      "pc-kg": { defaultUnit: "pc", allowedUnits: ["pc", "kg"] },
      "kg-only": { defaultUnit: "kg", allowedUnits: ["kg"] },
    };
    const config = unitConfig[newProdUnitType];

    onAddProduct({
      name,
      marathiName: newProdMarathi.trim() || undefined,
      defaultUnit: config.defaultUnit,
      allowedUnits: config.allowedUnits,
      piecesPerPacket: config.piecesPerPacket,
      defaultPacketRate:
        config.allowedUnits.includes("pkt") &&
        Number.isFinite(pktRate) &&
        pktRate > 0
          ? pktRate
          : undefined,
      defaultPieceRate:
        config.allowedUnits.includes("pc") &&
        Number.isFinite(pcRate) &&
        pcRate > 0
          ? pcRate
          : undefined,
      defaultKgRate:
        config.allowedUnits.includes("kg") &&
        Number.isFinite(kgRate) &&
        kgRate > 0
          ? kgRate
          : undefined,
    });

    setNewProdName("");
    setNewProdMarathi("");
    setNewProdPktRate("");
    setNewProdPcRate("");
    setNewProdKgRate("");
    setNewProdUnitType("pkt-pc");
  };

  const renderMonthHeaderButton = (
    bucket: UdhariMonthGroup,
    expanded: boolean,
    onToggle: () => void
  ) => (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left transition-colors hover:bg-surface-warm active:bg-muted focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:min-h-8"
    >
      <ChevronDown
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
          !expanded && "-rotate-90"
        )}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      <span className="text-[12px] font-semibold text-foreground">
        {formatUdhariMonthLabel(bucket.monthKey)}
      </span>
      <span className="num-tabular min-w-0 truncate text-[11px] text-muted-foreground">
        {bucket.orderDaysCount}{" "}
        {bucket.orderDaysCount === 1 ? "day" : "days"} ·{" "}
        {formatINR(bucket.totalBilled)} billed
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {bucket.isFullySettled ? (
          <Badge
            variant="secondary"
            className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
          >
            Paid
          </Badge>
        ) : bucket.totalRemaining > 0 ? (
          <span className="num-tabular text-[11px] font-semibold text-udhari">
            {formatINR(bucket.totalRemaining)} due
          </span>
        ) : null}
      </span>
    </button>
  );

  const renderMobileMonthHeader = (
    bucket: UdhariMonthGroup,
    expanded: boolean,
    onToggle: () => void
  ) => (
    <div className="rounded-xl border border-border/70 bg-surface-warm/80 px-2.5 py-1.5">
      {renderMonthHeaderButton(bucket, expanded, onToggle)}
    </div>
  );

  const renderDesktopMonthHeader = (
    bucket: UdhariMonthGroup,
    expanded: boolean,
    onToggle: () => void
  ) => (
    <TableRow className="border-b border-border/70 bg-surface-warm/70 hover:bg-surface-warm/70">
      <TableCell colSpan={6} className="px-3 py-1.5">
        {renderMonthHeaderButton(bucket, expanded, onToggle)}
      </TableCell>
    </TableRow>
  );

  const advancesChip =
    totals.totalAdvance > 0 ? (
      <span className="num-tabular inline-flex items-center rounded-full border border-income/25 bg-income-soft px-2.5 py-1 text-[11px] leading-none font-medium text-income whitespace-nowrap">
        Advances held {formatINR(totals.totalAdvance)} (
        {totals.advanceCustomerCount})
      </span>
    ) : null;

  const agingSplitLine = (() => {
    const currentShort = formatMonthNameShort(currentYearMonth);
    const parts: string[] = [];
    if (cohorts.priorMonthsUnpaid > 0) {
      const priorLabel =
        cohorts.priorMonthLabels.length === 1
          ? formatMonthNameShort(cohorts.priorMonthLabels[0])
          : "Prior months";
      parts.push(`${priorLabel} ${formatINR(cohorts.priorMonthsUnpaid)}`);
    }
    parts.push(`${currentShort} ${formatINR(cohorts.currentMonthUnpaid)}`);
    return parts.join(" · ");
  })();

  const countsLine =
    totals.advanceCustomerCount > 0
      ? `${totals.pendingCustomerCount} pending · ${totals.settledCustomerCount} settled · ${totals.advanceCustomerCount} advance`
      : `${totals.pendingCustomerCount} pending · ${totals.settledCustomerCount} cleared`;

  const activeMonthShort = activeMonthCohort
    ? formatMonthNameShort(activeMonthCohort.yearMonth)
    : "";

  const tickerHeroColor =
    tickerModel.heroAmount > 0
      ? "text-udhari"
      : tickerModel.mode === "month"
        ? "text-income"
        : store.udhariOrders.length === 0 && totals.totalPending === 0
          ? "text-muted-foreground"
          : "text-income";

  const renderTickerCells = (compact = false) =>
    tickerModel.cells.map((cell) => (
      <div
        key={cell.label}
        className={cn(
          compact
            ? "px-2.5 text-right first:pl-0 last:pr-0"
            : "flex min-w-0 flex-col justify-center gap-1 px-4 py-3"
        )}
      >
        <span
          className={cn(
            "metric-label",
            compact &&
              "block text-[10px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
          )}
        >
          {cell.label}
        </span>
        <CurrencyAmount
          value={cell.amount}
          className={cn(
            compact
              ? "mt-0.5 text-sm font-semibold"
              : "text-[19px] leading-none font-semibold tracking-[-0.02em]",
            cell.tone === "udhari"
              ? "text-udhari"
              : cell.tone === "income"
                ? "text-income"
                : compact
                  ? "text-foreground"
                  : "text-foreground"
          )}
        />
        <span
          className={cn(
            "num-tabular leading-tight text-muted-foreground",
            compact ? "mt-0.5 block text-[10px] leading-3" : "text-[10.5px]"
          )}
        >
          {cell.sublabel}
        </span>
      </div>
    ));

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col bg-background sm:pb-0",
        mobileDetailVisible ? "max-sm:pb-8" : "pb-36"
      )}
    >
      {/* Top Header + Receivables KPI Cards */}
      <section
        aria-label="Udhari overview"
        className={cn(
          "px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4",
          mobileDetailVisible && "max-sm:hidden"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[24px]">
              Udhari
            </h1>
            <span className="text-[11px] font-medium text-muted-foreground">
              Credit Khata
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setProductsOpen(true)}
              className="h-11 text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:text-xs"
            >
              <Package data-icon="inline-start" strokeWidth={1.6} />
              <span>Products ({store.products.length})</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={summaries.length > 0 ? "default" : "outline"}
              onClick={() => onOpenAddOrder()}
              className="hidden h-10 text-[13px] font-medium sm:inline-flex sm:h-8 sm:text-xs lg:hidden"
            >
              <Plus data-icon="inline-start" strokeWidth={1.6} />
              <span>New Udhari</span>
            </Button>
          </div>
        </div>

        {/* Month cohort pill bar — directly above the mobile hero so 3–4
            customer cards stay above the fold. */}
        <div className="mt-3">
          <UdhariMonthPillBar
            cohorts={cohorts}
            selectedMonthKey={effectiveMonthKey}
            onSelectMonth={(next) => onSelectMonthKey(next)}
          />
        </div>

        {/* Calm Slice-style mobile hero (< sm): month cohort or live aging */}
        <div className="mt-3 sm:hidden">
          <div className="rounded-2xl border border-border bg-card px-4 py-4 text-center shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            {activeMonthCohort ? (
              <>
                <span className="metric-label">
                  {activeMonthCohort.label.toUpperCase()} STILL UNPAID TODAY
                </span>
                <div className="mt-1.5 flex items-center justify-center">
                  {activeMonthCohort.unpaid > 0 ? (
                    <CurrencyAmount
                      value={activeMonthCohort.unpaid}
                      variant="hero"
                      className="text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-udhari"
                    />
                  ) : (
                    <span className="flex items-baseline gap-1.5 text-income">
                      <CurrencyAmount
                        value={0}
                        variant="hero"
                        className="text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-income"
                      />
                      <span className="text-[14px] font-medium">
                        · All cleared ✓
                      </span>
                    </span>
                  )}
                </div>
                <div
                  className="mx-auto mt-2.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={`${activeMonthCohort.clearedPercent}% cleared`}
                >
                  <div
                    className="h-full rounded-full bg-income transition-[width] duration-300"
                    style={{ width: `${activeMonthCohort.clearedPercent}%` }}
                  />
                </div>
                <p className="num-tabular mt-2 text-[11px] leading-4 text-muted-foreground">
                  Billed {formatINR(activeMonthCohort.billed)} · Cleared{" "}
                  {formatINR(activeMonthCohort.cleared)} (
                  {activeMonthCohort.clearedPercent}%)
                </p>
                {advancesChip && (
                  <div className="mt-2 flex justify-center">{advancesChip}</div>
                )}
              </>
            ) : (
              <>
                <span className="metric-label">Pending Udhari</span>
                <div className="mt-1.5 flex justify-center">
                  <CurrencyAmount
                    value={totals.totalPending}
                    variant="hero"
                    className={cn(
                      "text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums",
                      totals.totalPending > 0
                        ? "text-udhari"
                        : store.udhariOrders.length === 0 &&
                            totals.totalPending === 0
                          ? "text-muted-foreground"
                          : "text-income"
                    )}
                  />
                </div>
                <span className="marathi-cue mt-1 block text-[12px] text-muted-foreground">
                  बाकी उधारी
                </span>
                <p className="num-tabular mt-2 text-[11px] leading-4 text-body-ink">
                  {agingSplitLine}
                </p>
                <p className="num-tabular mt-1 text-[11px] leading-4 text-muted-foreground">
                  {countsLine}
                </p>
                {advancesChip && (
                  <div className="mt-2 flex justify-center">{advancesChip}</div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Compact receivables summary for tablet keeps the customer list + New Udhari reachable. */}
        <div className="mt-3 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:block lg:hidden dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-start justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="metric-label">{tickerModel.heroLabel}</span>
                {tickerModel.statusPill && (
                  <TickerStatusPill pill={tickerModel.statusPill} />
                )}
              </div>
              <div className="mt-1.5">
                <CurrencyAmount
                  value={tickerModel.heroAmount}
                  variant="hero"
                  className={cn(
                    "text-[26px] leading-none font-semibold tracking-[-0.025em]",
                    tickerHeroColor
                  )}
                />
              </div>
              {tickerModel.advancesLabel && (
                <span className="num-tabular mt-1.5 inline-flex items-center rounded-full border border-income/25 bg-income-soft px-2 py-0.5 text-[10px] leading-none font-medium text-income whitespace-nowrap">
                  {tickerModel.advancesLabel}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 divide-x divide-border/70 text-right sm:shrink-0">
              {renderTickerCells(true)}
            </div>
          </div>
          <div className="num-tabular flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-border/70 bg-surface-warm/50 px-4 py-2 text-[11px] text-muted-foreground dark:bg-surface-warm/30">
            <span>
              {activeMonthCohort
                ? `${activeMonthCohort.pendingCustomerCount} pending · ${activeMonthCohort.clearedCustomerCount} cleared`
                : countsLine}
            </span>
            <span>
              {store.udhariOrders.length}{" "}
              {store.udhariOrders.length === 1 ? "order" : "orders"} ·{" "}
              {store.udhariPayments.length}{" "}
              {store.udhariPayments.length === 1 ? "payment" : "payments"}
            </span>
          </div>
        </div>

        {/* Desktop Receivables Ticker — one slim hairline bar at lg+: live
            aging or selected-month cohort, advances chip, and order CTA. */}
        <div className="mt-4 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:divide-x lg:divide-border/70">
          <div className="flex min-w-0 flex-col justify-center gap-1 bg-surface-warm/65 px-4 py-3 dark:bg-surface-warm/40">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="metric-label shrink-0 whitespace-nowrap">
                {tickerModel.heroLabel}
              </span>
              {tickerModel.statusPill && (
                <TickerStatusPill pill={tickerModel.statusPill} />
              )}
              {tickerModel.advancesLabel && (
                <span className="num-tabular inline-flex items-center rounded-full border border-income/25 bg-income-soft px-2 py-0.5 text-[10px] leading-none font-medium text-income whitespace-nowrap">
                  {tickerModel.advancesLabel}
                </span>
              )}
            </div>
            <CurrencyAmount
              value={tickerModel.heroAmount}
              variant="hero"
              className={cn(
                "text-[26px] leading-none font-semibold tracking-[-0.025em]",
                tickerHeroColor
              )}
            />
            <span className="num-tabular text-[10.5px] leading-tight text-muted-foreground">
              {activeMonthCohort
                ? `${activeMonthCohort.pendingCustomerCount} pending · ${activeMonthCohort.clearedCustomerCount} cleared`
                : countsLine}
            </span>
          </div>

          {renderTickerCells(false)}

          <div className="flex items-center gap-2 px-4 py-3">
            <Button
              type="button"
              size="sm"
              onClick={() => onOpenAddOrder()}
              className="h-8 text-xs font-medium whitespace-nowrap"
            >
              <Plus data-icon="inline-start" strokeWidth={1.6} />
              <span>New Order</span>
            </Button>
          </div>
        </div>
      </section>

      {/* Pinned Quick Monthly Dispatch — 2-tap entry for monthly customers */}
      {pinnedMonthlyCustomers.length > 0 && (
        <div
          aria-label="Quick Monthly Dispatch"
          className={cn(
            "flex flex-nowrap items-center gap-1.5 overflow-x-auto border-y border-border/60 bg-surface-warm/60 py-2 pr-6 pl-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_90%,transparent)] sm:flex-wrap sm:px-6 sm:[mask-image:none]",
            mobileDetailVisible && "max-sm:hidden"
          )}
        >
          <span className="shrink-0 text-[10px] font-semibold tracking-[0.06em] whitespace-nowrap text-muted-foreground uppercase">
            Quick Monthly
            <span className="hidden sm:inline"> Dispatch</span>
          </span>
          {pinnedMonthlyCustomers.map((name) => (
            <button
              key={normalizeCustomerKey(name)}
              type="button"
              onClick={() => onOpenAddOrder(name)}
              className="inline-flex min-h-8 shrink-0 items-center rounded-full border border-primary/30 bg-primary-soft/70 px-2.5 text-[11px] font-medium whitespace-nowrap text-primary transition-[scale,background-color] duration-150 ease-[var(--ease-out)] hover:bg-primary-soft active:scale-[0.97] motion-reduce:transition-none sm:min-h-7"
            >
              {name} · Monthly +
            </button>
          ))}
        </div>
      )}

      {/* Phone Screen 1 (< sm): calm vertical master list of customers. */}
      {!mobileDetailVisible && summaries.length > 0 && (
        <div className="mx-4 mb-6 flex flex-col gap-3 sm:hidden">
          <div className="rounded-xl border border-border/70 bg-surface-warm p-1.5">
            <CustomerFilterToggle
              filter={filter}
              onChange={setFilter}
              counts={filterCounts}
            />
          </div>

          {customerView.isCrossTabSearch && <CrossTabSearchCue />}

          {filteredSummaries.length === 0 ? (
            <div className="rounded-2xl border border-border/70 bg-card px-4 py-8 text-center">
              <p className="text-[13px] font-medium text-foreground">
                No matching customers
              </p>
              <p className="mx-auto mt-1 max-w-xs text-[11px] leading-4 text-muted-foreground">
                Try switching tabs or clearing the search bar.
              </p>
            </div>
          ) : (
            <ul aria-label="Customers" className="space-y-2.5">
              {filteredSummaries.map((cust) => {
                const channelLabel =
                  CHANNEL_LABELS[
                    resolvePartyChannel(
                      cust.customer,
                      partyChannels,
                      udhariPartyKeys
                    )
                  ];
                const isMonthly =
                  resolveUdhariBillingCycle(
                    cust.customer,
                    udhariBillingCycles
                  ) === "monthly";
                const monthEntry = effectiveMonthKey
                  ? (cohorts.byCustomer[cust.key]?.byMonth[effectiveMonthKey] ??
                    null)
                  : null;
                const inMonthView = Boolean(effectiveMonthKey && monthEntry);
                const monthPending =
                  inMonthView && monthEntry !== null && monthEntry.unpaid > 0;
                const otherMonthsUnpaid =
                  inMonthView && monthEntry
                    ? Math.max(0, cust.balance - monthEntry.unpaid)
                    : 0;
                const showPay = effectiveMonthKey
                  ? monthPending
                  : cust.status === "pending";
                return (
                  <li key={cust.key}>
                    <div className="relative rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(22,22,20,0.025)] transition-colors hover:border-border active:bg-surface-warm dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                      {/* Full-card tap target; the Pay pill sits above it so
                          it stays independently tappable. */}
                      <button
                        type="button"
                        onClick={() => openCustomerDetail(cust)}
                        aria-label={getCustomerRowLabel(cust)}
                        title={cust.customer}
                        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                      />
                      <div className="pointer-events-none relative z-[1] flex items-center gap-3 px-3.5 py-3">
                        <span
                          aria-hidden="true"
                          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold tracking-wide text-muted-foreground ring-1 ring-border/70"
                        >
                          {getCustomerInitials(cust.customer)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] leading-5 font-semibold break-words text-foreground">
                            {cust.customer}
                          </p>
                          <p className="num-tabular mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] leading-4 text-muted-foreground">
                            <span>
                              {cust.orderCount}{" "}
                              {cust.orderCount === 1 ? "order" : "orders"}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatShortDate(cust.lastActivityDate)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{channelLabel}</span>
                            {isMonthly && <MonthlyBillingBadge />}
                          </p>
                          {inMonthView && monthEntry ? (
                            monthPending ? (
                              <p className="num-tabular mt-1 text-[11px] leading-4 font-medium text-udhari">
                                {activeMonthShort} left{" "}
                                {formatINR(monthEntry.unpaid)}
                                {otherMonthsUnpaid > 0 && (
                                  <span className="font-normal text-muted-foreground">
                                    {" "}
                                    (+ {formatINR(otherMonthsUnpaid)} other
                                    months)
                                  </span>
                                )}
                              </p>
                            ) : (
                              <p className="num-tabular mt-1 text-[11px] leading-4 font-medium text-income">
                                {activeMonthShort} cleared ✓ ·{" "}
                                {formatINR(monthEntry.cleared)}
                              </p>
                            )
                          ) : (
                            cust.status === "pending" && (
                              <UdhariUnpaidMonthChips
                                cohort={cohorts.byCustomer[cust.key]}
                                currentYearMonth={currentYearMonth}
                                className="mt-1"
                              />
                            )
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1">
                            {inMonthView && monthEntry ? (
                              monthPending ? (
                                <CurrencyAmount
                                  value={monthEntry.unpaid}
                                  className="text-[15px] leading-none font-semibold text-udhari"
                                />
                              ) : (
                                <CurrencyAmount
                                  value={0}
                                  className="text-[15px] leading-none font-semibold text-income"
                                />
                              )
                            ) : cust.status === "pending" ? (
                              <CurrencyAmount
                                value={cust.balance}
                                className="text-[15px] leading-none font-semibold text-udhari"
                              />
                            ) : cust.status === "advance" ? (
                              <span className="num-tabular text-[12px] font-semibold whitespace-nowrap text-income">
                                {formatINR(Math.abs(cust.balance))} adv
                              </span>
                            ) : (
                              <span className="flex flex-col items-end leading-tight text-income">
                                <span className="text-[11px] font-medium">
                                  Settled
                                </span>
                                <CurrencyAmount
                                  value={0}
                                  className="text-[12px] font-semibold"
                                />
                              </span>
                            )}
                            <ChevronRight
                              className="size-4 shrink-0 text-muted-foreground/70"
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                          </div>
                          {showPay && (
                            <button
                              type="button"
                              onClick={() => openCustomerDetail(cust, true)}
                              aria-label={`Pay ${
                                inMonthView && monthEntry
                                  ? formatINR(monthEntry.unpaid)
                                  : formatINR(cust.balance)
                              } for ${cust.customer}`}
                              className="pointer-events-auto relative z-10 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-primary px-3.5 text-[12px] font-semibold text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] motion-reduce:transition-none"
                            >
                              Pay
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {summaries.length === 0 ? (
        /* Empty state teaches the workflow instead of stating absence */
        <div className="mx-4 mb-6 rounded-xl border border-border bg-card px-6 py-10 text-center shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:mx-6 sm:py-14 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <ReceiptText className="size-5" strokeWidth={1.6} />
          </div>
          <h2 className="mt-4 text-base font-medium text-foreground">
            No Udhari accounts yet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
            Log credit orders per customer and record payments whenever they
            settle.
          </p>
          <Button
            type="button"
            size="sm"
            onClick={() => onOpenAddOrder()}
            className="mt-5 hidden h-9 text-xs font-medium sm:inline-flex"
          >
            <Plus data-icon="inline-start" strokeWidth={1.6} />
            <span>New Udhari Order</span>
          </Button>
        </div>
      ) : (
        /* Khata workspace: customer rail/pane + selected-customer statement.
           Tablet keeps the horizontal rail; desktop from `lg` uses the vertical
           roster (268px at lg, 296px at xl); phone (< sm) uses Screen 1 list /
           Screen 2 detail master-detail. */
        <div
          className={cn(
            "mx-4 mb-6 grid grid-cols-1 max-sm:overflow-visible sm:overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:mx-6 lg:grid-cols-[268px_minmax(0,1fr)] lg:divide-x lg:divide-border/70 xl:grid-cols-[296px_minmax(0,1fr)]",
            !mobileDetailVisible && "max-sm:hidden"
          )}
        >
          {/* Tablet: filter + horizontal customer rail (phone uses Screen 1 list) */}
          <div className="hidden overflow-hidden border-b border-border/70 sm:block lg:hidden">
            <div className="border-b border-border/70 bg-surface-warm px-4 py-2.5">
              <CustomerFilterToggle
                filter={filter}
                onChange={setFilter}
                counts={filterCounts}
              />
            </div>

            {customerView.isCrossTabSearch && (
              <CrossTabSearchCue className="px-4 pt-2" />
            )}

            {filteredSummaries.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-[13px] font-medium text-foreground">
                  No matching customers
                </p>
                <p className="mx-auto mt-1 max-w-xs text-[11px] leading-4 text-muted-foreground">
                  Try switching tabs or clearing the search bar.
                </p>
              </div>
            ) : (
              <ul
                ref={railRef}
                aria-label="Customers"
                style={{
                  maskImage: railMask,
                  WebkitMaskImage: railMask,
                }}
                className="flex snap-x scroll-pl-4 gap-2.5 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {filteredSummaries.map((cust) => {
                  const isSelected = activeSummary?.key === cust.key;
                  const isMonthly =
                    resolveUdhariBillingCycle(
                      cust.customer,
                      udhariBillingCycles
                    ) === "monthly";
                  const monthEntry = effectiveMonthKey
                    ? (cohorts.byCustomer[cust.key]?.byMonth[
                        effectiveMonthKey
                      ] ?? null)
                    : null;
                  const inMonthView = Boolean(effectiveMonthKey && monthEntry);
                  const monthPending =
                    inMonthView && monthEntry !== null && monthEntry.unpaid > 0;
                  const otherMonthsUnpaid =
                    inMonthView && monthEntry
                      ? Math.max(0, cust.balance - monthEntry.unpaid)
                      : 0;
                  const showPay = effectiveMonthKey
                    ? monthPending
                    : cust.status === "pending";
                  return (
                    <li key={cust.key} className="snap-start">
                      <div
                        className={cn(
                          "relative flex w-[200px] flex-col rounded-2xl border transition-colors",
                          isSelected
                            ? "border-primary-soft-border bg-primary-soft/80"
                            : "border-border/80 bg-card hover:border-border hover:bg-surface-warm"
                        )}
                      >
                        {/* Full-card selection target; the channel tag below
                            sits above it so it stays independently tappable. */}
                        <button
                          type="button"
                          onClick={() => {
                            setOverpaymentConfirm(null);
                            setPaymentScope(null);
                            onSelectCustomer(cust.customer);
                          }}
                          aria-current={isSelected ? "true" : undefined}
                          aria-label={getCustomerRowLabel(cust)}
                          title={cust.customer}
                          className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                        />
                        <div className="pointer-events-none relative z-[1] flex flex-1 flex-col gap-2 px-3.5 py-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-wide transition-colors",
                                isSelected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground ring-1 ring-border/70"
                              )}
                            >
                              {getCustomerInitials(cust.customer)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[13px] leading-4",
                                  isSelected
                                    ? "font-semibold text-foreground"
                                    : "font-medium text-body-ink"
                                )}
                              >
                                {cust.customer}
                              </span>
                              <span className="num-tabular mt-0.5 block truncate text-[10px] leading-4 text-muted-foreground">
                                {cust.orderCount}{" "}
                                {cust.orderCount === 1 ? "order" : "orders"} ·{" "}
                                {formatShortDate(cust.lastActivityDate)}
                              </span>
                            </span>
                            <span className="pointer-events-auto relative z-10 inline-flex shrink-0 items-center gap-1">
                              {isMonthly && <MonthlyBillingBadge />}
                              {renderCustomerChannel(cust.customer)}
                            </span>
                          </div>
                          {inMonthView && monthEntry ? (
                            monthPending ? (
                              <span className="num-tabular text-[10px] leading-4 font-medium text-udhari">
                                {activeMonthShort} left{" "}
                                {formatINR(monthEntry.unpaid)}
                                {otherMonthsUnpaid > 0 && (
                                  <span className="font-normal text-muted-foreground">
                                    {" "}
                                    (+ {formatINR(otherMonthsUnpaid)} other
                                    months)
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="num-tabular text-[10px] leading-4 font-medium text-income">
                                {activeMonthShort} cleared ✓ ·{" "}
                                {formatINR(monthEntry.cleared)}
                              </span>
                            )
                          ) : (
                            cust.status === "pending" && (
                              <UdhariUnpaidMonthChips
                                cohort={cohorts.byCustomer[cust.key]}
                                currentYearMonth={currentYearMonth}
                              />
                            )
                          )}
                          <span className="mt-auto flex items-center justify-between gap-2 pt-0.5">
                            {showPay ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOverpaymentConfirm(null);
                                  setPaymentScope(null);
                                  onSelectCustomer(cust.customer);
                                  const smartAmt = getSmartMonthUnpaid(cust);
                                  setPaymentOpenForKey(cust.key);
                                  setPaymentAmount(
                                    String(
                                      smartAmt > 0 ? smartAmt : cust.balance
                                    )
                                  );
                                  setPaymentMode("cash");
                                  setPaymentDate(todayISO || selectedDate);
                                  setPaymentNote("");
                                  setTimeout(() => {
                                    document
                                      .getElementById("udhari-payment-form")
                                      ?.scrollIntoView({
                                        behavior: "smooth",
                                        block: "center",
                                      });
                                  }, 80);
                                }}
                                className="pointer-events-auto relative z-10 inline-flex h-11 min-w-11 items-center justify-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] motion-reduce:transition-none"
                              >
                                Pay
                              </button>
                            ) : inMonthView ? (
                              <Badge
                                variant="secondary"
                                className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                              >
                                Cleared
                              </Badge>
                            ) : (
                              <CustomerStatusBadge status={cust.status} />
                            )}
                            {inMonthView && monthEntry ? (
                              monthPending ? (
                                <CurrencyAmount
                                  value={monthEntry.unpaid}
                                  className="text-right text-[13px] font-semibold text-udhari"
                                />
                              ) : (
                                <CurrencyAmount
                                  value={0}
                                  className="text-right text-[13px] font-semibold text-income"
                                />
                              )
                            ) : cust.status === "pending" ? (
                              <CurrencyAmount
                                value={cust.balance}
                                className="text-right text-[13px] font-semibold text-udhari"
                              />
                            ) : cust.status === "advance" ? (
                              <span className="num-tabular text-[12px] font-semibold text-income">
                                {formatINR(Math.abs(cust.balance))} adv
                              </span>
                            ) : (
                              <CurrencyAmount
                                value={0}
                                className="text-[12px] font-medium text-muted-foreground"
                              />
                            )}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Desktop: full customer roster */}
          <aside
            aria-label="Udhari customers"
            className="hidden min-h-0 flex-col bg-card lg:flex"
          >
            <div className="border-b border-border/70 bg-surface-warm px-4 py-3">
              <CustomerFilterToggle
                filter={filter}
                onChange={setFilter}
                counts={filterCounts}
              />
            </div>

            {customerView.isCrossTabSearch && (
              <CrossTabSearchCue className="px-4 pt-2 pb-1" />
            )}

            <div className="flex-1 overflow-y-auto">
              {filteredSummaries.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-14 text-center">
                  <p className="text-sm font-medium text-foreground">
                    No matching customers
                  </p>
                  <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                    Try switching tabs or clearing the search bar.
                  </p>
                </div>
              ) : (
                <ul className="flex flex-col divide-y divide-border/70">
                  {filteredSummaries.map((cust) => {
                    const isSelected = activeSummary?.key === cust.key;
                    const isMonthly =
                      resolveUdhariBillingCycle(
                        cust.customer,
                        udhariBillingCycles
                      ) === "monthly";
                    const monthEntry = effectiveMonthKey
                      ? (cohorts.byCustomer[cust.key]?.byMonth[
                          effectiveMonthKey
                        ] ?? null)
                      : null;
                    const inMonthView = Boolean(
                      effectiveMonthKey && monthEntry
                    );
                    const monthPending =
                      inMonthView &&
                      monthEntry !== null &&
                      monthEntry.unpaid > 0;
                    const otherMonthsUnpaid =
                      inMonthView && monthEntry
                        ? Math.max(0, cust.balance - monthEntry.unpaid)
                        : 0;
                    return (
                      <li key={cust.key} className="relative">
                        <div
                          className={cn(
                            "relative flex items-center transition-colors",
                            isSelected
                              ? "bg-primary-soft/80"
                              : "hover:bg-surface-warm"
                          )}
                        >
                          {/* Stretched selection target: the whole row selects
                              the khata, while the channel tag in the metadata
                              row sits above it as its own button. */}
                          <button
                            type="button"
                            onClick={() => {
                              setOverpaymentConfirm(null);
                              setPaymentScope(null);
                              onSelectCustomer(cust.customer);
                            }}
                            aria-current={isSelected ? "true" : undefined}
                            aria-label={getCustomerRowLabel(cust)}
                            title={cust.customer}
                            className="absolute inset-0 z-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                          />
                          <div className="pointer-events-none relative z-[1] flex min-w-0 flex-1 items-center gap-2.5 px-3 py-3 xl:gap-3 xl:px-4">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-wide transition-colors xl:size-9",
                                isSelected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground ring-1 ring-border/70"
                              )}
                            >
                              {getCustomerInitials(cust.customer)}
                            </span>

                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[13px] leading-5",
                                  isSelected
                                    ? "font-semibold text-foreground"
                                    : "font-medium text-body-ink"
                                )}
                              >
                                {cust.customer}
                              </span>
                              <span className="num-tabular mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
                                <span className="whitespace-nowrap">
                                  {cust.orderCount}{" "}
                                  {cust.orderCount === 1 ? "order" : "orders"} ·{" "}
                                  {formatShortDate(cust.lastActivityDate)}
                                </span>
                                <span className="pointer-events-auto relative z-10 inline-flex shrink-0 items-center gap-1">
                                  {isMonthly && <MonthlyBillingBadge />}
                                  {renderCustomerChannel(cust.customer)}
                                </span>
                              </span>
                              {inMonthView && monthEntry ? (
                                monthPending ? (
                                  <span className="num-tabular mt-1 block text-[10px] leading-4 font-medium text-udhari">
                                    {activeMonthShort} left{" "}
                                    {formatINR(monthEntry.unpaid)}
                                    {otherMonthsUnpaid > 0 && (
                                      <span className="font-normal text-muted-foreground">
                                        {" "}
                                        (+ {formatINR(otherMonthsUnpaid)}{" "}
                                        other months)
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="num-tabular mt-1 block whitespace-nowrap text-[10px] leading-4 font-medium text-income">
                                    {activeMonthShort} cleared ✓ ·{" "}
                                    {formatINR(monthEntry.cleared)}
                                  </span>
                                )
                              ) : (
                                cust.status === "pending" && (
                                  <UdhariUnpaidMonthChips
                                    cohort={cohorts.byCustomer[cust.key]}
                                    currentYearMonth={currentYearMonth}
                                    className="mt-1"
                                  />
                                )
                              )}
                            </span>

                            <span className="min-w-[64px] shrink-0 text-right">
                              {inMonthView && monthEntry ? (
                                monthPending ? (
                                  <CurrencyAmount
                                    value={monthEntry.unpaid}
                                    className="text-[13px] font-semibold text-udhari"
                                  />
                                ) : (
                                  <CurrencyAmount
                                    value={0}
                                    className="text-[13px] font-semibold text-income"
                                  />
                                )
                              ) : cust.status === "pending" ? (
                                <CurrencyAmount
                                  value={cust.balance}
                                  className="text-[13px] font-semibold text-udhari"
                                />
                              ) : cust.status === "advance" ? (
                                <span className="num-tabular text-[11px] font-medium text-income">
                                  {formatINR(Math.abs(cust.balance))} adv
                                </span>
                              ) : (
                                <Badge
                                  variant="secondary"
                                  className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                                >
                                  Paid
                                </Badge>
                              )}
                            </span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* Selected customer statement */}
          <section
            key={mobileDetailVisible ? `detail-${activeSummary?.key ?? "none"}` : "list-pane"}
            aria-label="Customer accumulation statement"
            className={cn(
              "flex min-h-0 min-w-0 flex-col max-sm:overflow-visible sm:overflow-hidden lg:min-h-[380px]",
              mobileDetailVisible && "max-sm:motion-detail-enter"
            )}
          >
            {/* Phone Screen 2 top back bar */}
            <div className="chrome-translucent sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-20 flex items-center border-b border-border/70 px-2 py-1 backdrop-blur sm:hidden">
              <button
                type="button"
                onClick={() => {
                  closePaymentBar();
                  setMobileDetailOpen(false);
                }}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-foreground transition-colors hover:bg-surface-warm active:bg-muted focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
              >
                <ChevronLeft
                  className="size-4"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <span>All Customers</span>
              </button>
            </div>
            {!activeSummary ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-16 text-center">
                <p className="text-sm font-medium text-foreground">
                  {filteredSummaries.length === 0
                    ? "No customer to show"
                    : "Select a customer"}
                </p>
                <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                  {filteredSummaries.length === 0
                    ? "Clear the search or switch tabs to see every Khata."
                    : "Choose a customer to view orders, record payments, or send a WhatsApp bill."}
                </p>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Customer header: identity, ledger co-figures, live balance */}
                <div className="border-b border-border/70 bg-surface-warm px-5 py-4">
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                      <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.01em] text-foreground sm:text-lg">
                        {activeSummary.customer}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <CustomerStatusBadge status={activeSummary.status} />
                        {renderCustomerChannel(activeSummary.customer)}
                        {onSetUdhariBillingCycle && (
                          <div
                            role="group"
                            aria-label="Billing cycle"
                            className="inline-flex rounded-md bg-muted p-0.5 dark:bg-background"
                          >
                            {(["regular", "monthly"] as const).map((cycle) => (
                              <button
                                key={cycle}
                                type="button"
                                aria-pressed={activeBillingCycle === cycle}
                                onClick={() =>
                                  onSetUdhariBillingCycle(
                                    activeSummary.customer,
                                    cycle
                                  )
                                }
                                className={cn(
                                  "inline-flex h-6 items-center rounded-sm px-2 text-[10px] font-medium transition-colors",
                                  activeBillingCycle === cycle
                                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                                    : "text-muted-foreground hover:text-foreground"
                                )}
                              >
                                {cycle === "monthly" ? "Monthly" : "Regular"}
                              </button>
                            ))}
                          </div>
                        )}
                        <p className="num-tabular text-[11px] leading-4 text-muted-foreground">
                          {activeSummary.orderCount}{" "}
                          {activeSummary.orderCount === 1 ? "order" : "orders"}{" "}
                          · Billed {formatINR(activeSummary.totalBilled)} · Paid{" "}
                          {formatINR(activeSummary.totalPaid)}
                        </p>
                      </div>
                      <UdhariUnpaidMonthChips
                        cohort={cohorts.byCustomer[activeSummary.key]}
                        currentYearMonth={currentYearMonth}
                        className="mt-1.5"
                      />
                    </div>

                    <div className="ml-auto shrink-0 text-right">
                      <p className="text-[11px] leading-4 font-medium text-muted-foreground">
                        {activeSummary.balance > 0
                          ? "Balance due"
                          : activeSummary.balance < 0
                            ? "Advance credit"
                            : "Settled"}
                      </p>
                      <CurrencyAmount
                        value={Math.abs(activeSummary.balance)}
                        variant="hero"
                        className={cn(
                          "text-[26px] leading-tight font-medium tracking-[-0.025em] sm:text-[28px]",
                          activeSummary.balance > 0
                            ? "text-udhari"
                            : "text-income"
                        )}
                      />
                    </div>
                  </div>

                  {/* Customer actions: collect first, record-keeping second */}
                  <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <Button
                      type="button"
                      size="sm"
                      variant={activeSummary.balance > 0 ? "default" : "outline"}
                      onClick={handleOpenPaymentBar}
                      aria-expanded={paymentOpen}
                      aria-controls={
                        paymentOpen ? "udhari-payment-form" : undefined
                      }
                      className="h-11 w-full text-[13px] font-semibold sm:h-8 sm:w-auto sm:text-xs sm:font-medium"
                    >
                      <IndianRupee data-icon="inline-start" strokeWidth={1.6} />
                      <span>Record Payment</span>
                    </Button>

                    <div className="grid grid-cols-2 gap-2 sm:contents">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenAddOrder(activeSummary.customer)}
                        className="h-11 w-full text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:w-auto sm:text-xs"
                      >
                        <Plus data-icon="inline-start" strokeWidth={1.6} />
                        <span>Add Order</span>
                      </Button>

                      <div className="sm:ml-auto">
                        <Popover>
                        <PopoverTrigger
                          render={
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-11 w-full text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:w-auto sm:text-xs"
                            >
                              <MessageSquareText
                                data-icon="inline-start"
                                strokeWidth={1.6}
                              />
                              <span>WhatsApp Bill</span>
                            </Button>
                          }
                        />
                        <PopoverContent
                          align="end"
                          collisionPadding={16}
                          className="max-h-[min(36rem,var(--available-height,calc(100dvh-2rem)))] w-[min(23rem,calc(100vw-1.5rem))] space-y-2.5 overflow-y-auto overscroll-contain p-3.5 sm:w-[25rem] sm:space-y-3"
                        >
                          <div className="flex flex-col gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              WhatsApp Bill
                            </span>
                            {(showCycleScope ||
                              showMonthScope ||
                              isMonthlyCustomer) && (
                              <ToggleGroup
                                value={[billScope]}
                                onValueChange={(vals) => {
                                  const next = vals[vals.length - 1];
                                  if (
                                    next === "since-cutoff" ||
                                    next === "cycle" ||
                                    next === "all" ||
                                    next === "month"
                                  ) {
                                    setBillScopeOverride({
                                      key: activeSummary.key,
                                      scope: next,
                                    });
                                  }
                                }}
                                spacing={0}
                                className="grid w-full grid-cols-2 gap-0.5 rounded-lg bg-muted p-0.5 sm:flex dark:bg-background"
                                aria-label="WhatsApp bill scope"
                              >
                                {cutoffBoundary.isActive &&
                                  cutoffBoundary.cutoffDate && (
                                    <ToggleGroupItem
                                      value="since-cutoff"
                                      className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                    >
                                      Since{" "}
                                      {formatShortDate(cutoffBoundary.cutoffDate)}
                                    </ToggleGroupItem>
                                  )}
                                {showCycleScope && (
                                  <ToggleGroupItem
                                    value="cycle"
                                    className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                  >
                                    Current Unpaid
                                  </ToggleGroupItem>
                                )}
                                {showMonthScope && (
                                  <ToggleGroupItem
                                    value="month"
                                    className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                  >
                                    Month
                                  </ToggleGroupItem>
                                )}
                                <ToggleGroupItem
                                  value="all"
                                  className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                >
                                  Full History
                                </ToggleGroupItem>
                              </ToggleGroup>
                            )}
                          </div>

                          {billScope === "month" &&
                            showMonthScope &&
                            activeMonthKey && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5">
                                <label
                                  htmlFor="udhari-bill-month"
                                  className="text-[11px] font-medium text-muted-foreground"
                                >
                                  Bill month
                                </label>
                                <select
                                  id="udhari-bill-month"
                                  aria-label="Bill month"
                                  value={activeMonthKey}
                                  onChange={(event) => {
                                    const monthKey = event.target.value;
                                    if (monthKey) {
                                      setBillMonthOverride({
                                        key: activeSummary.key,
                                        monthKey,
                                      });
                                    }
                                  }}
                                  className="h-11 rounded-md border border-border bg-card px-2 text-base text-foreground outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 sm:h-8 sm:text-xs"
                                >
                                  {billingMonths.map((monthKey) => (
                                    <option key={monthKey} value={monthKey}>
                                      {formatUdhariMonthLabel(monthKey)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              Bill sent till
                            </span>
                            <div className="flex items-center gap-1">
                              <input
                                type="date"
                                aria-label="Bill sent till date"
                                value={activeCutoff?.date ?? ""}
                                onChange={(event) =>
                                  handleChangeBillCutoffDate(event.target.value)
                                }
                                disabled={!onUpdateUdhariBillCutoff}
                                className="h-11 rounded-md border border-border bg-card px-2 text-base sm:h-8 sm:text-xs text-foreground outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:opacity-50"
                              />
                              {activeCutoff && onUpdateUdhariBillCutoff && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={handleClearBillCutoff}
                                  className="h-11 px-2 text-xs font-medium text-muted-foreground hover:text-foreground sm:h-8 sm:text-[11px]"
                                >
                                  Clear
                                </Button>
                              )}
                            </div>
                          </div>

                          <pre className="max-h-36 overflow-y-auto overscroll-contain rounded-lg border border-border bg-muted/50 p-3 font-sans text-xs whitespace-pre-wrap text-body-ink sm:max-h-56">
                            {whatsappText}
                          </pre>

                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleCopyWhatsApp}
                              className="h-10 flex-1 text-xs font-medium sm:h-8 sm:flex-none"
                            >
                              <Copy data-icon="inline-start" />
                              <span>Copy Bill</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={handleOpenWhatsApp}
                              className="h-10 flex-1 text-xs font-medium sm:h-8 sm:flex-none"
                            >
                              <ExternalLink data-icon="inline-start" />
                              <span>Open WhatsApp</span>
                            </Button>
                          </div>
                        </PopoverContent>
                        </Popover>
                      </div>
                    </div>
                  </div>

                  {/* Inline Record Payment bar (customer-level or order-scoped) */}
                  {paymentOpen && (
                    <form
                      id="udhari-payment-form"
                      onSubmit={handlePaymentSubmit}
                      className="motion-panel-enter mt-3.5 rounded-lg border border-border/80 bg-surface-warm/70 p-3 sm:p-3.5 dark:bg-background/35"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                        <span className="metric-label">Record payment</span>
                        {scopedOrderItem ? (
                          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-[11px] leading-4 text-muted-foreground">
                            <Badge
                              variant="outline"
                              title={`For: ${scopedScopeLabel ?? ""}`}
                              className="h-5 max-w-full min-w-0 overflow-hidden border-udhari/35 bg-udhari-soft px-1.5 text-[10px] font-medium text-udhari"
                            >
                              <span className="block truncate">
                                For: {scopedScopeLabel}
                              </span>
                            </Badge>
                            <span className="num-tabular whitespace-nowrap">
                              {formatINR(scopedLeftAmount)} left
                            </span>
                            <button
                              type="button"
                              onClick={switchToOnAccountScope}
                              aria-label="Switch to on-account lump sum"
                              className="font-medium whitespace-nowrap text-primary hover:underline hover:underline-offset-2"
                            >
                              On account
                            </button>
                          </div>
                        ) : (
                          <span className="min-w-0 text-[11px] leading-4 text-muted-foreground">
                            On account — settles the oldest unpaid order first.
                          </span>
                        )}
                      </div>

                      {(smartMonthUnpaid > 0 && !scopedOrderItem) ||
                      fullPaymentTarget > 0 ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {smartMonthUnpaid > 0 && !scopedOrderItem && (
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentAmount(String(smartMonthUnpaid));
                                setOverpaymentConfirm(null);
                              }}
                              className={cn(
                                "inline-flex min-h-[44px] items-center rounded-full border px-3 text-[11px] font-semibold whitespace-nowrap transition-colors sm:min-h-7",
                                Number(paymentAmount) === smartMonthUnpaid
                                  ? "border-udhari bg-udhari-soft text-udhari"
                                  : "border-udhari/35 bg-udhari-soft/70 text-udhari hover:bg-udhari-soft"
                              )}
                            >
                              Clear {activeMonthShort} (
                              {formatINR(smartMonthUnpaid)})
                            </button>
                          )}
                          {fullPaymentTarget > 0 &&
                            (smartMonthUnpaid > 0 && !scopedOrderItem ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentAmount(String(fullPaymentTarget));
                                  setOverpaymentConfirm(null);
                                }}
                                className={cn(
                                  "inline-flex min-h-[44px] items-center rounded-full border px-3 text-[11px] font-medium whitespace-nowrap transition-colors sm:min-h-7",
                                  Number(paymentAmount) === fullPaymentTarget
                                    ? "border-primary/30 bg-primary-soft text-primary"
                                    : "border-border bg-card text-primary hover:bg-primary-soft"
                                )}
                              >
                                Full ({formatINR(fullPaymentTarget)})
                              </button>
                            ) : (
                              Number(paymentAmount) !== fullPaymentTarget && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentAmount(String(fullPaymentTarget))
                                  }
                                  className="inline-flex min-h-[44px] items-center px-2 text-[11px] font-medium whitespace-nowrap text-primary hover:underline hover:underline-offset-2 sm:min-h-7"
                                >
                                  Full ({formatINR(fullPaymentTarget)})
                                </button>
                              )
                            ))}
                        </div>
                      ) : null}

                      <div className="mt-2.5 grid grid-cols-2 gap-2.5 lg:grid-cols-[176px_auto_146px_minmax(0,1fr)] lg:items-end">
                        <div className="col-span-2 space-y-1 lg:col-span-1">
                          <label
                            htmlFor="udhari-pay-amount"
                            className="block text-[11px] font-medium text-muted-foreground"
                          >
                            Amount
                          </label>
                          <div className="relative">
                            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                              ₹
                            </span>
                            <Input
                              id="udhari-pay-amount"
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={paymentAmount}
                              onChange={(e) => {
                                setPaymentAmount(e.target.value);
                                setOverpaymentConfirm(null);
                              }}
                              placeholder="0"
                              className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold sm:h-9 sm:text-[15px]"
                              autoFocus
                            />
                          </div>
                        </div>

                        <div className="col-span-1 space-y-1">
                          <span className="block text-[11px] font-medium text-muted-foreground">
                            Mode
                          </span>
                          <ToggleGroup
                            value={[paymentMode]}
                            onValueChange={(vals) => {
                              const next = vals[vals.length - 1];
                              if (next === "cash" || next === "upi")
                                setPaymentMode(next);
                            }}
                            spacing={0}
                            className="rounded-lg bg-muted p-0.5 dark:bg-background"
                            aria-label="Payment mode"
                          >
                            <ToggleGroupItem
                              value="cash"
                              className="h-11 rounded-md border-0 px-2.5 text-[13px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-8 sm:text-xs"
                            >
                              Cash
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="upi"
                              className="h-11 rounded-md border-0 px-2.5 text-[13px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-8 sm:text-xs"
                            >
                              UPI / GPay
                            </ToggleGroupItem>
                          </ToggleGroup>
                        </div>

                        <div className="col-span-1 space-y-1 lg:w-[146px]">
                          <label
                            htmlFor="udhari-pay-date"
                            className="block text-[11px] font-medium text-muted-foreground"
                          >
                            Date
                          </label>
                          <Input
                            id="udhari-pay-date"
                            type="date"
                            value={paymentDate}
                            max={todayISO || undefined}
                            onChange={(e) =>
                              setPaymentDate(
                                todayISO && e.target.value > todayISO
                                  ? todayISO
                                  : e.target.value
                              )
                            }
                            className="h-11 bg-card text-base sm:h-9 sm:text-xs"
                          />
                        </div>

                        <div className="col-span-2 space-y-1 lg:col-span-1">
                          <label
                            htmlFor="udhari-pay-note"
                            className="block text-[11px] font-medium text-muted-foreground"
                          >
                            Note
                          </label>
                          <Input
                            id="udhari-pay-note"
                            value={paymentNote}
                            onChange={(e) => setPaymentNote(e.target.value)}
                            placeholder="Optional note..."
                            className="h-11 bg-card text-base sm:h-9 sm:text-xs"
                          />
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={closePaymentBar}
                          className="h-11 text-xs font-medium text-muted-foreground sm:h-8"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          className="h-11 flex-1 px-3 text-[13px] font-semibold sm:h-8 sm:flex-none sm:text-xs sm:font-medium"
                        >
                          <Check data-icon="inline-start" />
                          <span>Save Payment</span>
                        </Button>
                      </div>

                      {overpaymentConfirm && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-udhari/35 bg-udhari-soft px-3 py-2.5">
                          <span className="num-tabular min-w-0 flex-1 text-[11px] leading-4 text-foreground">
                            {formatINR(overpaymentConfirm.amount)} exceeds
                            balance due ({formatINR(activeSummary.balance)}) by{" "}
                            {formatINR(overpaymentConfirm.excess)} advance.
                          </span>
                          <div className="flex items-center gap-1.5">
                            {activeSummary.balance > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-11 border-udhari/35 bg-card px-3 text-xs sm:h-7 sm:px-2.5 sm:text-[11px]"
                                onClick={() => {
                                  setPaymentAmount(
                                    String(activeSummary.balance)
                                  );
                                  setOverpaymentConfirm(null);
                                }}
                              >
                                Use Exact ({formatINR(activeSummary.balance)})
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              className="h-11 px-3 text-xs sm:h-7 sm:px-2.5 sm:text-[11px]"
                              onClick={() =>
                                commitPayment(overpaymentConfirm.amount)
                              }
                            >
                              Confirm Advance
                            </Button>
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </div>

                {/* Stacked statement cards (< lg — calm, airy, zero horizontal clipping) */}
                <div className="flex flex-col gap-2.5 bg-surface-warm/30 p-3 sm:p-4 lg:hidden">
                  {(() => {
                    const renderEntry = (
                      entry: UdhariGroupedTimelineEntry,
                      idx: number,
                      list: UdhariGroupedTimelineEntry[]
                    ) => {
                    const entryRunningBalance =
                      entry.kind === "order-group"
                        ? entry.runningBalance
                        : entry.item.runningBalance;
                    const showSettledDivider =
                      entryRunningBalance === 0 &&
                      idx < list.length - 1;

                    if (entry.kind === "order-group") {
                      if (entry.items.length === 1) {
                        const item = entry.items[0];
                        const o = item.order;
                        const isSettled = item.remaining <= 0;
                        const { branch, restNote } = extractOrderBranch(
                          o.note,
                          activeCustomerBranches
                        );
                        return (
                          <React.Fragment key={o.id}>
                            <div className="rounded-2xl border border-border/80 bg-card px-3.5 py-3 shadow-[0_1px_2px_rgba(22,22,20,0.025)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <p
                                      className={cn(
                                        "truncate text-[13px] leading-5 font-medium",
                                        isSettled
                                          ? "text-body-ink"
                                          : "text-foreground"
                                      )}
                                    >
                                      {o.productName}
                                    </p>
                                    {branch && <BranchPill branch={branch} />}
                                  </div>
                                  <p className="num-tabular mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                    {formatShortDate(o.date)} ·{" "}
                                    <OrderQtyLabel order={o} />
                                    {o.unitRate > 0 ? (
                                      <>
                                        {" "}
                                        <span className="whitespace-nowrap">
                                          × {formatINR(o.unitRate)}/{o.unit}
                                        </span>
                                      </>
                                    ) : null}
                                    {o.deliveryCharge && o.deliveryCharge > 0 ? (
                                      <>
                                        {" "}
                                        <span className="whitespace-nowrap">
                                          · + {formatINR(o.deliveryCharge)} delivery
                                        </span>
                                      </>
                                    ) : null}
                                  </p>
                                  {restNote && (
                                    <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                      {restNote}
                                    </p>
                                  )}
                                </div>
                                <CurrencyAmount
                                  value={o.amount}
                                  className={cn(
                                    "shrink-0 text-[13px] font-medium",
                                    isSettled
                                      ? "text-muted-foreground"
                                      : "text-body-ink"
                                  )}
                                />
                              </div>

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
                                <UdhariOrderStatus
                                  paidToward={item.paidToward}
                                  remaining={item.remaining}
                                />
                                <div className="flex shrink-0 items-center gap-1">
                                  {item.remaining > 0 && (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        handleOpenOrderPaymentBar(
                                          o.id,
                                          item.remaining
                                        )
                                      }
                                      aria-label={`Pay ${formatINR(item.remaining)} for ${o.productName}`}
                                      className="num-tabular h-11 border-udhari/35 px-3 text-xs font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
                                    >
                                      Pay {formatINR(item.remaining)}
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label="Edit order"
                                    onClick={() => onEditOrder(o)}
                                    className="size-11 text-muted-foreground hover:bg-primary-soft hover:text-primary"
                                  >
                                    <Pencil className="size-4" strokeWidth={1.6} />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label="Delete order"
                                    onClick={() => onDeleteOrder(o.id)}
                                    className="size-11 text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                                  >
                                    <Trash2 className="size-4" strokeWidth={1.6} />
                                  </Button>
                                </div>
                              </div>
                            </div>
                            {showSettledDivider && (
                              <div className="flex items-center gap-2 px-2 py-0.5">
                                <span
                                  className="h-px flex-1 bg-income/25"
                                  aria-hidden="true"
                                />
                                <span className="text-[10px] font-medium text-income">
                                  Settled
                                </span>
                                <span
                                  className="h-px flex-1 bg-income/25"
                                  aria-hidden="true"
                                />
                              </div>
                            )}
                          </React.Fragment>
                        );
                      }

                      const group = entry;
                      const isDaySettled = group.totalRemaining <= 0;
                      const isDayPartial = group.totalRemaining > 0;
                      return (
                        <React.Fragment
                          key={`day-${group.date}-${group.items[0].order.id}`}
                        >
                          <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(22,22,20,0.025)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                            <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-surface-warm/50 px-3.5 py-2">
                              <span className="num-tabular text-[11px] font-medium text-muted-foreground">
                                {formatShortDate(group.date)} ·{" "}
                                {group.items.length} items
                              </span>
                              <CurrencyAmount
                                value={group.totalAmount}
                                className={cn(
                                  "text-[13px] font-semibold",
                                  isDaySettled
                                    ? "text-muted-foreground"
                                    : "text-foreground"
                                )}
                              />
                            </div>
                            <div className="divide-y divide-border/50 px-3.5">
                              {group.items.map((item) => {
                                const o = item.order;
                                const isItemSettled = item.remaining <= 0;
                                const { branch, restNote } = extractOrderBranch(
                                  o.note,
                                  activeCustomerBranches
                                );
                                return (
                                  <div
                                    key={o.id}
                                    className="flex items-start justify-between gap-3 py-2.5"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <p
                                          className={cn(
                                            "truncate text-[13px] leading-5 font-medium",
                                            isItemSettled
                                              ? "text-body-ink"
                                              : "text-foreground"
                                          )}
                                        >
                                          {o.productName}
                                        </p>
                                        {branch && <BranchPill branch={branch} />}
                                        {isItemSettled && isDayPartial && (
                                          <Badge
                                            variant="secondary"
                                            className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                                          >
                                            Paid
                                          </Badge>
                                        )}
                                      </div>
                                      <p className="num-tabular mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                        <OrderQtyLabel order={o} />
                                        {o.unitRate > 0 ? (
                                          <>
                                            {" "}
                                            <span className="whitespace-nowrap">
                                              × {formatINR(o.unitRate)}/{o.unit}
                                            </span>
                                          </>
                                        ) : null}
                                        {o.deliveryCharge &&
                                        o.deliveryCharge > 0 ? (
                                          <>
                                            {" "}
                                            <span className="whitespace-nowrap">
                                              · + {formatINR(o.deliveryCharge)}{" "}
                                              delivery
                                            </span>
                                          </>
                                        ) : null}
                                      </p>
                                      {restNote && (
                                        <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                          {restNote}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-0.5">
                                      <CurrencyAmount
                                        value={o.amount}
                                        className={cn(
                                          "mr-0.5 text-[13px] font-medium",
                                          isItemSettled
                                            ? "text-muted-foreground"
                                            : "text-body-ink"
                                        )}
                                      />
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        aria-label={`Edit ${o.productName}`}
                                        onClick={() => onEditOrder(o)}
                                        className="size-11 text-muted-foreground hover:bg-primary-soft hover:text-primary"
                                      >
                                        <Pencil
                                          className="size-4"
                                          strokeWidth={1.6}
                                        />
                                      </Button>
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        aria-label={`Delete ${o.productName}`}
                                        onClick={() => onDeleteOrder(o.id)}
                                        className="size-11 text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                                      >
                                        <Trash2
                                          className="size-4"
                                          strokeWidth={1.6}
                                        />
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3.5 py-2.5">
                              <UdhariOrderStatus
                                paidToward={group.totalPaidToward}
                                remaining={group.totalRemaining}
                              />
                              {isDayPartial && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  onClick={() => handleOpenDayPaymentBar(group)}
                                  aria-label={`Pay ${formatINR(group.totalRemaining)} for ${formatShortDate(group.date)} (${group.items.length} items)`}
                                  className="num-tabular h-11 border-udhari/35 px-3 text-xs font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
                                >
                                  Pay {formatINR(group.totalRemaining)}
                                </Button>
                              )}
                            </div>
                          </div>
                          {showSettledDivider && (
                            <div className="flex items-center gap-2 px-2 py-0.5">
                              <span
                                className="h-px flex-1 bg-income/25"
                                aria-hidden="true"
                              />
                              <span className="text-[10px] font-medium text-income">
                                Settled
                              </span>
                              <span
                                className="h-px flex-1 bg-income/25"
                                aria-hidden="true"
                              />
                            </div>
                          )}
                        </React.Fragment>
                      );
                    }

                    const p = entry.item.payment;
                    return (
                      <React.Fragment key={p.id}>
                        <div className="rounded-2xl border border-income/20 bg-income-soft/45 px-3.5 py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] leading-5 font-medium text-income">
                                  Payment Received
                                </span>
                                <Badge
                                  variant="outline"
                                  className="h-4.5 bg-card px-1.5 text-[10px] font-medium text-muted-foreground"
                                >
                                  {p.mode === "upi" ? "UPI / GPay" : "Cash"}
                                </Badge>
                                {renderPaymentOrderTag(p)}
                              </div>
                              {p.note && (
                                <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                  {p.note}
                                </p>
                              )}
                            </div>
                            <CurrencyAmount
                              value={p.amount}
                              forceMinus
                              className="shrink-0 text-[13px] font-semibold text-income"
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onInspectDate(p.date)}
                              aria-label={`Open ${formatShortDate(p.date)} in Cashbook`}
                              className="inline-flex min-h-11 items-center text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            >
                              {formatShortDate(p.date)} Cashbook →
                            </button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label="Delete payment"
                              onClick={() => onDeletePayment(p.id)}
                              className="size-11 text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                            >
                              <Trash2 strokeWidth={1.6} />
                            </Button>
                          </div>
                        </div>
                        {showSettledDivider && (
                          <div className="flex items-center gap-2 px-2 py-0.5">
                            <span
                              className="h-px flex-1 bg-income/25"
                              aria-hidden="true"
                            />
                            <span className="text-[10px] font-medium text-income">
                              Settled
                            </span>
                            <span
                              className="h-px flex-1 bg-income/25"
                              aria-hidden="true"
                            />
                          </div>
                        )}
                      </React.Fragment>
                    );
                    };
                    return useMonthSections ? (
                      monthBuckets.map((bucket, bIdx) => {
                        const isLatest = bIdx === monthBuckets.length - 1;
                        const expanded = isMonthExpanded(bucket, isLatest);
                        return (
                          <div
                            key={`month-${bucket.monthKey}`}
                            className="flex flex-col gap-2.5"
                          >
                            {renderMobileMonthHeader(
                              bucket,
                              expanded,
                              () =>
                                toggleMonthExpanded(
                                  bucket.monthKey,
                                  !expanded
                                )
                            )}
                            {expanded &&
                              bucket.entries.map((entry, idx) =>
                                renderEntry(entry, idx, bucket.entries)
                              )}
                          </div>
                        );
                      })
                    ) : (
                      groupedTimeline.map((entry, idx) =>
                        renderEntry(entry, idx, groupedTimeline)
                      )
                    );
                  })()}
                </div>

                {/* Ledger table (>= lg) */}
                <div className="hidden min-w-0 flex-1 overflow-x-auto lg:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-border/70 bg-surface-warm hover:bg-surface-warm">
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[68px] pl-4"
                        >
                          Date
                        </TableHead>
                        <TableHead scope="col" className="metric-label h-9">
                          Particulars
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[84px] text-right"
                        >
                          Billed
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[80px] text-right"
                        >
                          Paid
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[84px] text-right"
                        >
                          Left
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="h-9 w-[168px] border-l border-border/70 pr-3 pl-2 text-right"
                        >
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(() => {
                        const renderEntry = (
                          entry: UdhariGroupedTimelineEntry,
                          idx: number,
                          list: UdhariGroupedTimelineEntry[]
                        ) => {
                        const entryRunningBalance =
                          entry.kind === "order-group"
                            ? entry.runningBalance
                            : entry.item.runningBalance;
                        const showSettledDivider =
                          entryRunningBalance === 0 &&
                          idx < list.length - 1;

                        if (entry.kind === "order-group") {
                          if (entry.items.length === 1) {
                            return (
                              <React.Fragment
                                key={entry.items[0].order.id}
                              >
                                {renderDesktopOrderRow(entry.items[0], {
                                  indented: false,
                                  showPay: true,
                                })}
                                {showSettledDivider &&
                                  renderDesktopSettledDivider()}
                              </React.Fragment>
                            );
                          }

                          const group = entry;
                          return (
                            <React.Fragment
                              key={`day-${group.date}-${group.items[0].order.id}`}
                            >
                              <TableRow className="border-b border-border/70 bg-surface-warm/60 text-[13px] hover:bg-surface-warm/60">
                                <TableCell className="py-2 pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
                                  {formatShortDate(group.date)}
                                </TableCell>
                                <TableCell className="py-2 whitespace-normal">
                                  <div className="flex flex-col">
                                    <span className="font-medium text-foreground">
                                      {group.items.length} items
                                    </span>
                                    <span className="text-[11px] leading-4 text-muted-foreground">
                                      Day total
                                    </span>
                                  </div>
                                </TableCell>
                                <TableCell className="py-2 text-right">
                                  <CurrencyAmount
                                    value={group.totalAmount}
                                    className="text-[13px] font-semibold text-foreground"
                                  />
                                </TableCell>
                                <TableCell className="py-2 text-right">
                                  <CurrencyAmount
                                    value={group.totalPaidToward}
                                    className={cn(
                                      "text-[13px]",
                                      group.totalPaidToward > 0
                                        ? "font-medium text-income"
                                        : "text-muted-foreground"
                                    )}
                                  />
                                </TableCell>
                                <TableCell className="py-2 text-right">
                                  <CurrencyAmount
                                    value={group.totalRemaining}
                                    className={cn(
                                      "text-[13px]",
                                      group.totalRemaining <= 0
                                        ? "text-muted-foreground"
                                        : "font-semibold text-udhari"
                                    )}
                                  />
                                </TableCell>
                                <TableCell className="border-l border-border/70 py-2 pr-3 pl-2 text-right">
                                  {group.totalRemaining > 0 && (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        handleOpenDayPaymentBar(group)
                                      }
                                      aria-label={`Pay ${formatINR(group.totalRemaining)} for ${formatShortDate(group.date)} (${group.items.length} items)`}
                                      className="num-tabular h-6.5 border-udhari/35 px-2 text-[11px] font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
                                    >
                                      Pay {formatINR(group.totalRemaining)}
                                    </Button>
                                  )}
                                </TableCell>
                              </TableRow>
                              {group.items.map((item) =>
                                renderDesktopOrderRow(item, {
                                  indented: true,
                                  showPay: false,
                                })
                              )}
                              {showSettledDivider &&
                                renderDesktopSettledDivider()}
                            </React.Fragment>
                          );
                        }

                        const p = entry.item.payment;
                        return (
                          <React.Fragment key={p.id}>
                            <TableRow className="group border-b border-border/70 bg-income-soft/50 text-[13px] hover:bg-income-soft/80">
                              <TableCell className="py-2.5 pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
                                {formatShortDate(p.date)}
                              </TableCell>
                              <TableCell className="py-2.5 whitespace-normal">
                                <div className="flex flex-col">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-income">
                                      Payment Received
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="h-4.5 bg-card px-1.5 text-[10px] font-medium text-muted-foreground"
                                    >
                                      {p.mode === "upi" ? "UPI / GPay" : "Cash"}
                                    </Badge>
                                    {renderPaymentOrderTag(p)}
                                    <button
                                      type="button"
                                      onClick={() => onInspectDate(p.date)}
                                      aria-label={`Open ${formatShortDate(p.date)} in Cashbook`}
                                      className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                    >
                                      Cashbook →
                                    </button>
                                  </div>
                                  {p.note && (
                                    <span className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                      {p.note}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="py-2.5 text-right text-muted-foreground">
                                —
                              </TableCell>
                              <TableCell className="py-2.5 text-right">
                                <CurrencyAmount
                                  value={p.amount}
                                  forceMinus
                                  className="text-[13px] font-semibold text-income"
                                />
                              </TableCell>
                              <TableCell className="py-2.5 text-right text-muted-foreground">
                                —
                              </TableCell>
                              <TableCell className="border-l border-border/70 py-2 pr-3 pl-2 text-right">
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="Delete payment"
                                  onClick={() => onDeletePayment(p.id)}
                                  className="text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                                >
                                  <Trash2 strokeWidth={1.6} />
                                </Button>
                              </TableCell>
                            </TableRow>
                            {showSettledDivider && (
                              <TableRow className="border-b border-border/70 bg-surface-warm/70 hover:bg-surface-warm/70">
                                <TableCell colSpan={6} className="py-1.5">
                                  <span className="flex items-center justify-center gap-2 text-[10px] font-medium text-income">
                                    <span
                                      className="h-px w-8 bg-income/25"
                                      aria-hidden="true"
                                    />
                                    Settled
                                    <span
                                      className="h-px w-8 bg-income/25"
                                      aria-hidden="true"
                                    />
                                  </span>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                        };
                        return useMonthSections ? (
                          monthBuckets.map((bucket, bIdx) => {
                            const isLatest =
                              bIdx === monthBuckets.length - 1;
                            const expanded = isMonthExpanded(
                              bucket,
                              isLatest
                            );
                            return (
                              <React.Fragment
                                key={`month-${bucket.monthKey}`}
                              >
                                {renderDesktopMonthHeader(
                                  bucket,
                                  expanded,
                                  () =>
                                    toggleMonthExpanded(
                                      bucket.monthKey,
                                      !expanded
                                    )
                                )}
                                {expanded &&
                                  bucket.entries.map((entry, idx) =>
                                    renderEntry(entry, idx, bucket.entries)
                                  )}
                              </React.Fragment>
                            );
                          })
                        ) : (
                          groupedTimeline.map((entry, idx) =>
                            renderEntry(entry, idx, groupedTimeline)
                          )
                        );
                      })()}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Floating primary CTA pinned above the mobile bottom tab bar (< sm).
          Only on Screen 1 (customer list) — never over the statement detail. */}
      {!mobileDetailVisible && (
        <div
          className="pointer-events-none fixed inset-x-0 z-30 px-4 sm:hidden"
          style={{
            bottom: "calc(3.5rem + env(safe-area-inset-bottom, 0px) + 0.75rem)",
          }}
        >
          <Button
            type="button"
            onClick={() => onOpenAddOrder()}
            className="pointer-events-auto h-12 min-h-[48px] w-full rounded-2xl text-sm font-semibold shadow-[0_10px_28px_-10px_rgba(22,22,20,0.45)] motion-reduce:transition-none"
          >
            <Plus data-icon="inline-start" strokeWidth={1.8} />
            <span>New Order</span>
          </Button>
        </div>
      )}

      {/* Products Catalog Sheet */}
      <Sheet open={productsOpen} onOpenChange={setProductsOpen}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto bg-card p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4">
            <SheetTitle className="text-base font-semibold text-foreground">
              Products &amp; Rates
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Packet items default to 2 pcs per packet; Kg items accept decimal
              weights. Customer-specific rates are remembered automatically.
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-col gap-5 p-5">
            <div className="flex flex-col gap-3">
              {store.products.map((prod) => {
                const allowsPkt = prod.allowedUnits.includes("pkt");
                const allowsPc = prod.allowedUnits.includes("pc");
                const allowsKg = prod.allowedUnits.includes("kg");
                const unitDescription = allowsPkt
                  ? `Packet (${prod.piecesPerPacket ?? 2} pcs/pkt)${allowsPc ? " or Piece" : ""}${allowsKg ? " or Kg" : ""}`
                  : allowsPc && allowsKg
                    ? "Piece or Kg"
                    : allowsKg
                      ? "Kg only"
                      : "Piece only";
                return (
                  <div
                    key={prod.id}
                    className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface-warm p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[13px] font-semibold text-foreground">
                          {prod.name}
                          {prod.marathiName && (
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              {prod.marathiName}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {unitDescription}
                        </div>
                      </div>

                      {store.products.length > 1 && (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Remove ${prod.name}`}
                          onClick={() => onDeleteProduct(prod.id)}
                          className="size-11 text-muted-foreground hover:bg-expense-soft hover:text-expense sm:size-7"
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {allowsPkt && (
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Packet Rate (₹)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Optional"
                            value={
                              prod.defaultPacketRate !== undefined
                                ? String(prod.defaultPacketRate)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateProduct(prod.id, {
                                  defaultPacketRate: undefined,
                                });
                                return;
                              }
                              const num = Number(raw);
                              if (Number.isFinite(num) && num >= 0) {
                                onUpdateProduct(prod.id, {
                                  defaultPacketRate: num,
                                });
                              }
                            }}
                            className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                          />
                        </div>
                      )}

                      {allowsPc && (
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Piece Rate (₹)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Optional"
                            value={
                              prod.defaultPieceRate !== undefined
                                ? String(prod.defaultPieceRate)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateProduct(prod.id, {
                                  defaultPieceRate: undefined,
                                });
                                return;
                              }
                              const num = Number(raw);
                              if (Number.isFinite(num) && num >= 0) {
                                onUpdateProduct(prod.id, {
                                  defaultPieceRate: num,
                                });
                              }
                            }}
                            className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                          />
                        </div>
                      )}

                      {allowsKg && (
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Kg Rate (₹)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Optional"
                            value={
                              prod.defaultKgRate !== undefined
                                ? String(prod.defaultKgRate)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateProduct(prod.id, {
                                  defaultKgRate: undefined,
                                });
                                return;
                              }
                              const num = Number(raw);
                              if (Number.isFinite(num) && num >= 0) {
                                onUpdateProduct(prod.id, {
                                  defaultKgRate: num,
                                });
                              }
                            }}
                            className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <Separator />

            <form
              onSubmit={handleAddNewProduct}
              className="flex flex-col gap-3"
            >
              <h3 className="text-xs font-semibold text-foreground">
                Add Product
              </h3>

              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="English name (e.g., Gulpoli)"
                  className="h-11 bg-card text-base sm:h-8 sm:text-sm"
                />
                <Input
                  value={newProdMarathi}
                  onChange={(e) => setNewProdMarathi(e.target.value)}
                  placeholder="Marathi (optional)"
                  className="h-11 bg-card text-base sm:h-8 sm:text-sm"
                />
              </div>

              <ToggleGroup
                value={[newProdUnitType]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "pkt-pc" ||
                    next === "pc-only" ||
                    next === "pc-kg" ||
                    next === "kg-only"
                  ) {
                    setNewProdUnitType(next);
                  }
                }}
                spacing={0}
                className="grid w-full grid-cols-2 gap-1 rounded-lg bg-muted p-0.5 dark:bg-background"
                aria-label="Unit type"
              >
                <ToggleGroupItem
                  value="pkt-pc"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Packet &amp; Piece
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pc-only"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Piece only
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pc-kg"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Piece &amp; Kg
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="kg-only"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Kg only
                </ToggleGroupItem>
              </ToggleGroup>

              <div className="grid grid-cols-2 gap-2">
                {newProdUnitType === "pkt-pc" && (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={newProdPktRate}
                    onChange={(e) => setNewProdPktRate(e.target.value)}
                    placeholder="Packet ₹ (optional)"
                    className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                  />
                )}
                {(newProdUnitType === "pkt-pc" ||
                  newProdUnitType === "pc-only" ||
                  newProdUnitType === "pc-kg") && (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={newProdPcRate}
                    onChange={(e) => setNewProdPcRate(e.target.value)}
                    placeholder="Piece ₹ (optional)"
                    className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                  />
                )}
                {(newProdUnitType === "pc-kg" ||
                  newProdUnitType === "kg-only") && (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={newProdKgRate}
                    onChange={(e) => setNewProdKgRate(e.target.value)}
                    placeholder="Kg ₹ (optional)"
                    className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                  />
                )}
              </div>

              <Button type="submit" size="sm" className="h-11 text-xs font-medium sm:h-8.5">
                <Plus data-icon="inline-start" />
                <span>Add Product</span>
              </Button>
            </form>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
