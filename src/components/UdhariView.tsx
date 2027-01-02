"use client";

import * as React from "react";
import {
  ChevronLeft,
  IndianRupee,
  Plus,
  ReceiptText,
} from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChannelBadge } from "@/components/LedgerWorkspace";
import { Button } from "@/components/ui/button";
import {
  type CustomerFilter,
  type BillScope,
  type UdhariViewProps,
  CustomerStatusBadge,
  UdhariUnpaidMonthChips,
  railMaskImage,
} from "@/components/udhari/badges";
import {
  DesktopCustomerRoster,
  MobileCustomerList,
  TabletCustomerRail,
  type CustomerRosterSharedProps,
} from "@/components/udhari/CustomerRoster";
import { BillingDayRunnerSheet } from "@/components/udhari/BillingDayRunnerSheet";
import { PaymentBar } from "@/components/udhari/PaymentBar";
import { ProductsCatalogSheet } from "@/components/udhari/ProductsCatalogSheet";
import { StatementTimeline } from "@/components/udhari/StatementTimeline";
import { UdhariTicker } from "@/components/udhari/UdhariTicker";
import { WhatsAppBillPopover } from "@/components/udhari/WhatsAppBillPopover";
import {
  formatINR,
  formatMonthNameShort,
  formatShortDate,
  getYearMonth,
} from "@/lib/format";
import {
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
  filterUdhariCustomersForView,
  getLatestTimelineCutoff,
  groupUdhariTimeline,
  groupUdhariTimelineByMonth,
  listCustomerBillingMonths,
  normalizeCustomerKey,
  pickDefaultCustomerBillingMonth,
  resolveBillCutoffBoundary,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
  type UdhariMonthCohort,
  type UdhariMonthGroup,
  type UdhariOrderGroup,
} from "@/lib/udhari";
import { buildBillingDayQueue } from "@/lib/billing-runner";
import { buildUdhariTickerModel } from "@/lib/udhari-ticker";
import type {
  PaymentMode,
  UdhariBillCutoff,
  UdhariBillingCycle,
  UdhariOrder,
} from "@/types/ledger";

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

  const renderCustomerChannel = (
    customer: string,
    options?: { tightHitArea?: boolean }
  ) => {
    const channel = resolvePartyChannel(
      customer,
      partyChannels,
      udhariPartyKeys
    );
    return (
      <ChannelBadge
        channel={channel}
        tightHitArea={options?.tightHitArea}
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
  const [billingRunnerOpen, setBillingRunnerOpen] = React.useState(false);
  // Phone (< sm) master-detail navigation: false lands on the vertical customer
  // list, true shows the selected customer's statement.
  const [mobileDetailOpen, setMobileDetailOpen] = React.useState(() =>
    Boolean(selectedCustomer?.trim())
  );

  const billingDayQueue = React.useMemo(
    () =>
      buildBillingDayQueue({
        summaries,
        udhariBillCutoffs,
        udhariBillingCycles,
      }),
    [summaries, udhariBillCutoffs, udhariBillingCycles]
  );

  // The Products and Billing Day sheets sit inside this view, so the page
  // cannot see them open. Report them (and report closed on unmount) so
  // Alt+1/3/4 cannot unmount the view — and the unsaved form — out from under it.
  const anySheetOpen = productsOpen || billingRunnerOpen;
  React.useEffect(() => {
    if (!anySheetOpen) return;
    onModalOpenChange?.(true);
    return () => onModalOpenChange?.(false);
  }, [anySheetOpen, onModalOpenChange]);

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
  const [lastCohortMonthKey, setLastCohortMonthKey] = React.useState<
    string | null | undefined
  >(effectiveMonthKey);
  if (lastCohortMonthKey !== effectiveMonthKey) {
    setLastCohortMonthKey(effectiveMonthKey);
    if (
      activeMonthCohort &&
      activeMonthCohort.pendingCustomerCount === 0 &&
      activeMonthCohort.clearedCustomerCount > 0
    ) {
      setFilter("cleared");
    }
  }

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



  const rosterProps: CustomerRosterSharedProps = {
    filter,
    onFilterChange: setFilter,
    filterCounts,
    customerView,
    filteredSummaries,
    activeSummaryKey: activeSummary?.key ?? null,
    cohorts,
    activeMonthCohort,
    effectiveMonthKey,
    currentYearMonth,
    todayISO,
    selectedDate,
    partyChannels,
    udhariPartyKeys,
    udhariBillCutoffs,
    udhariBillingCycles,
    getCustomerRowLabel,
    getSmartMonthUnpaid,
    renderCustomerChannel,
    onOpenCustomerDetail: openCustomerDetail,
    onSelectCustomer,
    onSetPaymentScope: setPaymentScope,
    onSetOverpaymentConfirm: setOverpaymentConfirm,
    onSetPaymentOpenForKey: setPaymentOpenForKey,
    onSetPaymentAmount: setPaymentAmount,
    onSetPaymentMode: setPaymentMode,
    onSetPaymentDate: setPaymentDate,
    onSetPaymentNote: setPaymentNote,
    railRef,
    railMask,
  };

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col bg-background sm:pb-0",
        mobileDetailVisible ? "max-sm:pb-8" : "pb-36"
      )}
    >
      <UdhariTicker
        mobileDetailVisible={mobileDetailVisible}
        cohorts={cohorts}
        currentYearMonth={currentYearMonth}
        effectiveMonthKey={effectiveMonthKey}
        onSelectMonthKey={onSelectMonthKey}
        activeMonthCohort={activeMonthCohort}
        activeMonthShort={activeMonthShort}
        tickerModel={tickerModel}
        tickerHeroColor={tickerHeroColor}
        agingSplitLine={agingSplitLine}
        countsLine={countsLine}
        advancesChip={advancesChip}
        productsCount={store.products.length}
        summariesCount={summaries.length}
        totalOrdersCount={store.udhariOrders.length}
        totalPaymentsCount={store.udhariPayments.length}
        totalPending={totals.totalPending}
        pinnedMonthlyCustomers={pinnedMonthlyCustomers}
        billingDueCount={billingDayQueue.length}
        onOpenProducts={() => setProductsOpen(true)}
        onOpenBillingDay={() => setBillingRunnerOpen(true)}
        onOpenAddOrder={onOpenAddOrder}
      />

      {/* Phone Screen 1 (< sm): calm vertical master list of customers. */}
      {!mobileDetailVisible && summaries.length > 0 && (
        <MobileCustomerList {...rosterProps} />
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
          <TabletCustomerRail {...rosterProps} />
          <DesktopCustomerRoster {...rosterProps} />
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
                        <WhatsAppBillPopover
                          billScope={billScope}
                          onSetBillScopeOverride={setBillScopeOverride}
                          showCycleScope={showCycleScope}
                          isMonthlyCustomer={isMonthlyCustomer}
                          showMonthScope={showMonthScope}
                          cutoffBoundary={cutoffBoundary}
                          activeCutoff={activeCutoff}
                          activeMonthKey={activeMonthKey}
                          billingMonths={billingMonths}
                          activeSummaryKey={activeSummary.key}
                          whatsappText={whatsappText}
                          onSetBillMonthOverride={setBillMonthOverride}
                          onChangeBillCutoffDate={handleChangeBillCutoffDate}
                          onClearBillCutoff={handleClearBillCutoff}
                          onCopyWhatsApp={handleCopyWhatsApp}
                          onOpenWhatsApp={handleOpenWhatsApp}
                          hasUpdateCutoffHandler={Boolean(onUpdateUdhariBillCutoff)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Inline Record Payment bar (customer-level or order-scoped) */}
                  {paymentOpen && (
                    <PaymentBar
                      activeSummary={activeSummary}
                      scopedOrderItem={scopedOrderItem}
                      scopedScopeLabel={scopedScopeLabel}
                      scopedLeftAmount={scopedLeftAmount}
                      smartMonthUnpaid={smartMonthUnpaid}
                      fullPaymentTarget={fullPaymentTarget}
                      activeMonthShort={activeMonthShort}
                      todayISO={todayISO}
                      paymentAmount={paymentAmount}
                      onChangePaymentAmount={setPaymentAmount}
                      paymentMode={paymentMode}
                      onChangePaymentMode={setPaymentMode}
                      paymentDate={paymentDate}
                      onChangePaymentDate={setPaymentDate}
                      paymentNote={paymentNote}
                      onChangePaymentNote={setPaymentNote}
                      overpaymentConfirm={overpaymentConfirm}
                      onSetOverpaymentConfirm={setOverpaymentConfirm}
                      onCommitPayment={commitPayment}
                      onSwitchToOnAccountScope={switchToOnAccountScope}
                      onClose={closePaymentBar}
                      onSubmit={handlePaymentSubmit}
                    />
                  )}
                </div>

                <StatementTimeline
                  activeSummary={activeSummary}
                  activeOrderById={activeOrderById}
                  groupedTimeline={groupedTimeline}
                  monthBuckets={monthBuckets}
                  useMonthSections={useMonthSections}
                  isMonthExpanded={isMonthExpanded}
                  onToggleMonthExpanded={toggleMonthExpanded}
                  activeCustomerBranches={activeCustomerBranches}
                  onOpenOrderPaymentBar={handleOpenOrderPaymentBar}
                  onOpenDayPaymentBar={handleOpenDayPaymentBar}
                  onEditOrder={onEditOrder}
                  onDeleteOrder={onDeleteOrder}
                  onDeletePayment={onDeletePayment}
                  onInspectDate={onInspectDate}
                />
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

      <ProductsCatalogSheet
        open={productsOpen}
        onOpenChange={setProductsOpen}
        products={store.products}
        onAddProduct={onAddProduct}
        onUpdateProduct={onUpdateProduct}
        onDeleteProduct={onDeleteProduct}
      />

      <BillingDayRunnerSheet
        open={billingRunnerOpen}
        onOpenChange={setBillingRunnerOpen}
        summaries={summaries}
        udhariBillCutoffs={udhariBillCutoffs}
        udhariBillingCycles={udhariBillingCycles}
        todayISO={todayISO || selectedDate}
        onUpdateUdhariBillCutoff={onUpdateUdhariBillCutoff}
      />
    </div>
  );
}
