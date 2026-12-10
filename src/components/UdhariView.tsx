"use client";

import * as React from "react";
import {
  Check,
  Copy,
  ExternalLink,
  IndianRupee,
  MessageSquareText,
  Package,
  Plus,
  ReceiptText,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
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
import { formatINR, formatShortDate } from "@/lib/format";
import {
  buildCustomerWhatsAppBill,
  buildWhatsAppShareUrl,
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
  formatOrderQtyLabel,
  normalizeCustomerKey,
} from "@/lib/udhari";
import {
  type LedgerStore,
  type PaymentMode,
  type ProductItem,
} from "@/types/ledger";

type CustomerFilter = "pending" | "all" | "paid";
type BillScope = "cycle" | "all";

interface UdhariViewProps {
  store: LedgerStore;
  selectedDate: string;
  todayISO: string;
  search: string;
  selectedCustomer: string | null;
  onSelectCustomer: (customer: string | null) => void;
  onOpenAddOrder: (prefillCustomer?: string) => void;
  onDeleteOrder: (id: string) => void;
  onRecordPayment: (payload: {
    customer: string;
    date: string;
    amount: number;
    mode: PaymentMode;
    note?: string;
  }) => void;
  onDeletePayment: (id: string) => void;
  onAddProduct: (product: Omit<ProductItem, "id">) => void;
  onUpdateProduct: (id: string, patch: Partial<ProductItem>) => void;
  onDeleteProduct: (id: string) => void;
  onInspectDate: (date: string) => void;
  /** Reports the Products sheet so global shortcuts stay out of its way. */
  onModalOpenChange?: (open: boolean) => void;
}

function getCustomerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function UdhariView({
  store,
  selectedDate,
  todayISO,
  search,
  selectedCustomer,
  onSelectCustomer,
  onOpenAddOrder,
  onDeleteOrder,
  onRecordPayment,
  onDeletePayment,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onInspectDate,
  onModalOpenChange,
}: UdhariViewProps) {
  const summaries = React.useMemo(
    () => computeUdhariCustomerSummaries(store.udhariOrders, store.udhariPayments),
    [store.udhariOrders, store.udhariPayments]
  );

  const totals = React.useMemo(() => computeUdhariTotals(summaries), [summaries]);

  const [filter, setFilter] = React.useState<CustomerFilter>("all");
  const [productsOpen, setProductsOpen] = React.useState(false);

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

  // New custom product state (inside Products sheet)
  const [newProdName, setNewProdName] = React.useState("");
  const [newProdMarathi, setNewProdMarathi] = React.useState("");
  const [newProdUnitType, setNewProdUnitType] = React.useState<
    "pkt-pc" | "pc-only"
  >("pkt-pc");
  const [newProdPktRate, setNewProdPktRate] = React.useState("");
  const [newProdPcRate, setNewProdPcRate] = React.useState("");

  const filteredSummaries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaries.filter((s) => {
      if (filter === "pending" && s.balance <= 0) return false;
      if (filter === "paid" && s.balance > 0) return false;
      if (!q) return true;
      if (s.customer.toLowerCase().includes(q)) return true;
      return s.timeline.some(
        (item) =>
          item.kind === "order" &&
          item.order.productName.toLowerCase().includes(q)
      );
    });
  }, [summaries, filter, search]);

  const selectedKey = selectedCustomer
    ? normalizeCustomerKey(selectedCustomer)
    : "";
  const activeSummary = React.useMemo(() => {
    if (selectedKey) {
      const exact =
        filteredSummaries.find((s) => s.key === selectedKey) ??
        summaries.find((s) => s.key === selectedKey);
      if (exact) return exact;
    }
    return filteredSummaries[0] ?? null;
  }, [summaries, filteredSummaries, selectedKey]);

  const paymentOpen =
    Boolean(activeSummary) && paymentOpenForKey === activeSummary?.key;
  const billScope: BillScope =
    activeSummary && billScopeOverride?.key === activeSummary.key
      ? billScopeOverride.scope
      : activeSummary && activeSummary.currentCycleStartIndex > 0
        ? "cycle"
        : "all";

  const handleOpenPaymentBar = () => {
    if (!activeSummary) return;
    setOverpaymentConfirm(null);
    if (paymentOpen) {
      setPaymentOpenForKey(null);
      return;
    }
    setPaymentOpenForKey(activeSummary.key);
    setPaymentAmount(
      activeSummary.balance > 0 ? String(activeSummary.balance) : ""
    );
    setPaymentMode("cash");
    setPaymentDate(todayISO || selectedDate);
    setPaymentNote("");
  };

  const commitPayment = (roundedAmt: number) => {
    if (!activeSummary) return;
    // A settlement cannot be dated ahead: a future day would be counted by an
    // "as of today" MTD statement even though the money has not moved yet.
    const requestedDate = paymentDate || todayISO || selectedDate;
    onRecordPayment({
      customer: activeSummary.customer,
      date:
        todayISO && requestedDate > todayISO
          ? todayISO
          : requestedDate,
      amount: roundedAmt,
      mode: paymentMode,
      note: paymentNote.trim() || undefined,
    });
    setOverpaymentConfirm(null);
    setPaymentOpenForKey(null);
    setPaymentAmount("");
    setPaymentNote("");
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
    return buildCustomerWhatsAppBill(activeSummary, billScope);
  }, [activeSummary, billScope]);

  const handleCopyWhatsApp = async () => {
    if (!whatsappText) return;
    try {
      await navigator.clipboard.writeText(whatsappText);
      toast.success(`Copied ${activeSummary?.customer} WhatsApp bill`);
    } catch {
      toast.error("Could not access clipboard");
    }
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
    const isPcOnly = newProdUnitType === "pc-only";

    onAddProduct({
      name,
      marathiName: newProdMarathi.trim() || undefined,
      defaultUnit: isPcOnly ? "pc" : "pkt",
      allowedUnits: isPcOnly ? ["pc"] : ["pkt", "pc"],
      piecesPerPacket: isPcOnly ? undefined : 2,
      defaultPacketRate:
        !isPcOnly && Number.isFinite(pktRate) && pktRate > 0 ? pktRate : undefined,
      defaultPieceRate:
        Number.isFinite(pcRate) && pcRate > 0 ? pcRate : undefined,
    });

    setNewProdName("");
    setNewProdMarathi("");
    setNewProdPktRate("");
    setNewProdPcRate("");
    setNewProdUnitType("pkt-pc");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Top Header + Receivables KPI Cards */}
      <section aria-label="Udhari overview" className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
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
              className="h-8 text-xs font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary"
            >
              <Package data-icon="inline-start" strokeWidth={1.6} />
              <span>Products ({store.products.length})</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={summaries.length > 0 ? "outline" : "default"}
              onClick={() => onOpenAddOrder()}
              className="h-8 text-xs font-medium"
            >
              <Plus data-icon="inline-start" strokeWidth={1.6} />
              <span>New Udhari</span>
            </Button>
          </div>
        </div>

        {/* Zoho Books receivables KPI cards — mobile: hero + 2-up, sm+: 3-up */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
          <div className="metric-card relative col-span-2 overflow-hidden px-4 py-3.5 sm:col-span-1">
            <span
              className="absolute inset-y-0 left-0 w-[3px] bg-[#D97706]"
              aria-hidden="true"
            />
            <span className="metric-label">
              Pending Receivables
            </span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={totals.totalPending}
                variant="hero"
                className={cn(
                  "text-[26px] leading-none font-semibold tracking-[-0.02em]",
                  totals.totalPending > 0 ? "text-udhari" : "text-income"
                )}
              />
            </div>
            <span className="num-tabular mt-2 block text-[11px] text-muted-foreground">
              {totals.pendingCustomerCount} pending ·{" "}
              {totals.settledCustomerCount} settled
              {totals.advanceCustomerCount > 0
                ? ` · ${totals.advanceCustomerCount} advance`
                : ""}
            </span>
          </div>

          <div className="metric-card relative overflow-hidden px-3.5 py-3 sm:px-4 sm:py-3.5">
            <span
              className="absolute inset-y-0 left-0 w-[3px] bg-primary"
              aria-hidden="true"
            />
            <span className="metric-label">
              Total Billed
            </span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={totals.totalBilled}
                className="text-[20px] leading-none font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]"
              />
            </div>
            <span className="num-tabular mt-2 block text-[11px] text-muted-foreground">
              {store.udhariOrders.length}{" "}
              {store.udhariOrders.length === 1 ? "order" : "orders"}
            </span>
          </div>

          <div className="metric-card relative overflow-hidden px-3.5 py-3 sm:px-4 sm:py-3.5">
            <span
              className="absolute inset-y-0 left-0 w-[3px] bg-[#059669]"
              aria-hidden="true"
            />
            <span className="metric-label">
              Collected
            </span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={totals.totalPaid}
                className={cn(
                  "text-[20px] leading-none font-semibold tracking-[-0.02em] sm:text-[22px]",
                  totals.totalPaid > 0 ? "text-income" : "text-muted-foreground"
                )}
              />
            </div>
            <span
              className={cn(
                "num-tabular mt-2 block text-[11px]",
                totals.totalAdvance > 0 ? "text-income" : "text-muted-foreground"
              )}
            >
              {totals.totalAdvance > 0
                ? `Advance held: ${formatINR(totals.totalAdvance)}`
                : `${store.udhariPayments.length} ${store.udhariPayments.length === 1 ? "payment" : "payments"}`}
            </span>
          </div>
        </div>
      </section>

      {summaries.length === 0 ? (
        /* Single Clean Empty State */
        <div className="mx-4 mb-6 flex flex-col items-center justify-center rounded-lg border border-border bg-card px-6 py-14 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:mx-6">
          <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <ReceiptText className="size-5" strokeWidth={1.6} />
          </div>
          <h2 className="mt-4 text-base font-medium text-foreground">
            No Udhari accounts yet
          </h2>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Log credit orders per customer and record payments whenever they
            settle.
          </p>
          <Button
            type="button"
            size="sm"
            onClick={() => onOpenAddOrder()}
            className="mt-5 h-8.5 text-xs font-medium"
          >
            <Plus data-icon="inline-start" strokeWidth={1.8} />
            <span>New Udhari Order</span>
          </Button>
        </div>
      ) : (
        /* 2-Pane Master-Detail Khata Workspace (336px roster prevents name truncation) */
        <div className="mx-4 mb-6 grid min-h-[340px] grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:mx-6 lg:grid-cols-[336px_1fr] lg:divide-x lg:divide-y-0">
          {/* Left Pane: Customer Roster */}
          <aside
            aria-label="Udhari customers"
            className="flex min-h-0 flex-col bg-card"
          >
            <div className="border-b border-border bg-surface-warm px-3.5 py-2.5">
              <ToggleGroup
                value={[filter]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (next === "pending" || next === "all" || next === "paid") {
                    setFilter(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5 dark:bg-background"
                aria-label="Filter customers"
              >
                <ToggleGroupItem
                  value="all"
                  className="h-8 flex-1 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground sm:h-7"
                >
                  All ({summaries.length})
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pending"
                  className="h-8 flex-1 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground sm:h-7"
                >
                  Pending ({totals.pendingCustomerCount})
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="paid"
                  className="h-8 flex-1 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground sm:h-7"
                >
                  Paid ({totals.paidCustomerCount})
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="flex-1 overflow-y-auto p-1.5">
              {filteredSummaries.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-12 text-center">
                  <p className="text-sm font-medium text-foreground">
                    No matching customers
                  </p>
                  <p className="max-w-xs text-xs text-muted-foreground">
                    Try switching the filter to All or clearing the search bar.
                  </p>
                </div>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {filteredSummaries.map((cust) => {
                    const isSelected = activeSummary?.key === cust.key;
                    return (
                      <li key={cust.key}>
                        <button
                          type="button"
                          onClick={() => {
                            setOverpaymentConfirm(null);
                            onSelectCustomer(cust.customer);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-md border-l-2 px-3 py-2.5 text-left transition-colors",
                            isSelected
                              ? "border-l-primary bg-primary-soft"
                              : "border-l-transparent hover:bg-surface-warm"
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium",
                                isSelected
                                  ? "bg-primary-soft text-primary"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {getCustomerInitials(cust.customer)}
                            </span>
                            <div className="min-w-0">
                              <div
                                className={cn(
                                  "truncate text-sm text-foreground",
                                  isSelected && "font-semibold"
                                )}
                              >
                                {cust.customer}
                              </div>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                {cust.orderCount}{" "}
                                {cust.orderCount === 1 ? "order" : "orders"} ·{" "}
                                {formatShortDate(cust.lastActivityDate)}
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            {cust.status === "pending" ? (
                              <CurrencyAmount
                                value={cust.balance}
                                className="text-sm font-medium text-udhari"
                              />
                            ) : cust.status === "advance" ? (
                              <span className="num-tabular text-xs font-medium text-income">
                                {formatINR(Math.abs(cust.balance))} adv
                              </span>
                            ) : (
                              <Badge
                                variant="secondary"
                                className="border-transparent bg-income-soft text-xs font-medium text-income"
                              >
                                Paid
                              </Badge>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* Right Pane: Selected Customer Statement & Actions */}
          <section
            aria-label="Customer accumulation statement"
            className="flex min-h-0 flex-1 flex-col bg-card"
          >
            {!activeSummary ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-16 text-center">
                <p className="text-sm font-medium text-foreground">
                  Select a customer
                </p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  Choose a customer on the left to view orders, record payments,
                  or send a WhatsApp bill.
                </p>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Customer Header */}
                <div className="border-b border-border bg-surface-warm px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <h2 className="text-lg font-semibold tracking-tight text-foreground">
                          {activeSummary.customer}
                        </h2>
                        {activeSummary.status === "pending" ? (
                          <Badge
                            variant="secondary"
                            className="border-transparent bg-udhari-soft text-[11px] font-medium text-udhari"
                          >
                            Pending
                          </Badge>
                        ) : activeSummary.status === "advance" ? (
                          <Badge
                            variant="secondary"
                            className="border-transparent bg-income-soft text-[11px] font-medium text-income"
                          >
                            Advance
                          </Badge>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="border-transparent bg-income-soft text-[11px] font-medium text-income"
                          >
                            Paid
                          </Badge>
                        )}
                      </div>
                      <p className="num-tabular text-xs text-muted-foreground">
                        Billed {formatINR(activeSummary.totalBilled)} · Paid{" "}
                        {formatINR(activeSummary.totalPaid)}
                      </p>
                    </div>

                    <div className="text-left sm:text-right">
                      <div className="text-xs font-normal text-muted-foreground">
                        {activeSummary.balance > 0
                          ? "Balance due"
                          : activeSummary.balance < 0
                            ? "Advance credit"
                            : "Settled"}
                      </div>
                      <CurrencyAmount
                        value={Math.abs(activeSummary.balance)}
                        variant="hero"
                        className={cn(
                          "text-[28px] leading-tight font-medium tracking-[-0.025em]",
                          activeSummary.balance > 0
                            ? "text-udhari"
                            : "text-income"
                        )}
                      />
                    </div>
                  </div>

                  {/* Clean Responsive 3-Control Action Bar */}
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleOpenPaymentBar}
                      className="h-9 w-full text-xs font-medium sm:h-8 sm:w-auto"
                    >
                      <IndianRupee data-icon="inline-start" strokeWidth={1.7} />
                      <span>Record Payment</span>
                    </Button>

                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-1 sm:items-center sm:justify-between">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenAddOrder(activeSummary.customer)}
                        className="h-9 w-full text-xs font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:w-auto"
                      >
                        <Plus data-icon="inline-start" strokeWidth={1.7} />
                        <span>Add Order</span>
                      </Button>

                      <div>
                        <Popover>
                          <PopoverTrigger
                            render={
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-9 w-full text-xs font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:w-auto"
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
                          className="w-88 space-y-3 p-3.5 sm:w-96"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              WhatsApp Bill
                            </span>
                            {activeSummary.currentCycleStartIndex > 0 && (
                              <ToggleGroup
                                value={[billScope]}
                                onValueChange={(vals) => {
                                  const next = vals[vals.length - 1];
                                  if (next === "cycle" || next === "all") {
                                    setBillScopeOverride({
                                      key: activeSummary.key,
                                      scope: next,
                                    });
                                  }
                                }}
                                spacing={0}
                                className="rounded-lg bg-muted p-0.5 dark:bg-background"
                                aria-label="WhatsApp bill scope"
                              >
                                <ToggleGroupItem
                                  value="cycle"
                                  className="h-6.5 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                                >
                                  Current Unpaid
                                </ToggleGroupItem>
                                <ToggleGroupItem
                                  value="all"
                                  className="h-6.5 rounded-md border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                                >
                                  Full History
                                </ToggleGroupItem>
                              </ToggleGroup>
                            )}
                          </div>

                          <pre className="max-h-56 overflow-y-auto rounded-lg border border-border bg-muted/50 p-3 font-sans text-xs whitespace-pre-wrap text-body-ink">
                            {whatsappText}
                          </pre>

                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleCopyWhatsApp}
                              className="h-8 text-xs font-medium"
                            >
                              <Copy data-icon="inline-start" />
                              <span>Copy Bill</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                window.open(
                                  buildWhatsAppShareUrl(whatsappText),
                                  "_blank",
                                  "noopener,noreferrer"
                                )
                              }
                              className="h-8 text-xs font-medium"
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

                  {/* Inline Record Payment Card */}
                  {paymentOpen && (
                    <form
                      onSubmit={handlePaymentSubmit}
                      className="mt-4 space-y-3 rounded-lg border border-border bg-surface-warm p-3.5"
                    >
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto_140px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="udhari-pay-amount"
                              className="text-[11px] font-medium text-muted-foreground"
                            >
                              Amount
                            </label>
                            {activeSummary.balance > 0 &&
                              Number(paymentAmount) !== activeSummary.balance && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentAmount(
                                      String(activeSummary.balance)
                                    )
                                  }
                                  className="text-[11px] font-medium text-foreground hover:underline"
                                >
                                  Full ({formatINR(activeSummary.balance)})
                                </button>
                              )}
                          </div>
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
                              className="num-tabular h-8.5 pl-6 text-right text-[13px] font-semibold"
                              autoFocus
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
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
                              className="h-7.5 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                            >
                              Cash
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="upi"
                              className="h-7.5 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                            >
                              UPI / GPay
                            </ToggleGroupItem>
                          </ToggleGroup>
                        </div>

                        <div className="space-y-1">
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
                            className="h-8.5 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          value={paymentNote}
                          onChange={(e) => setPaymentNote(e.target.value)}
                          placeholder="Optional note..."
                          aria-label="Payment note"
                          className="h-8 min-w-40 flex-1 bg-card text-xs"
                        />
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setOverpaymentConfirm(null);
                              setPaymentOpenForKey(null);
                            }}
                            className="h-8 text-xs font-medium text-muted-foreground"
                          >
                            Cancel
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            className="h-8 text-xs font-medium"
                          >
                            <Check data-icon="inline-start" />
                            <span>Save Payment</span>
                          </Button>
                        </div>
                      </div>

                      {overpaymentConfirm && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-udhari/30 bg-udhari-soft/70 px-3 py-2 text-xs">
                          <span className="num-tabular font-medium text-foreground">
                            {formatINR(overpaymentConfirm.amount)} exceeds balance due (
                            {formatINR(activeSummary.balance)}) by{" "}
                            {formatINR(overpaymentConfirm.excess)} advance.
                          </span>
                          <div className="flex items-center gap-1.5">
                            {activeSummary.balance > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={() => {
                                  setPaymentAmount(String(activeSummary.balance));
                                  setOverpaymentConfirm(null);
                                }}
                              >
                                Use Exact ({formatINR(activeSummary.balance)})
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => commitPayment(overpaymentConfirm.amount)}
                            >
                              Confirm Advance
                            </Button>
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </div>

                {/* Mobile Stacked Statement List (< 640px — zero horizontal clipping!) */}
                <div className="divide-y divide-muted sm:hidden">
                  {activeSummary.timeline.map((item, idx) => {
                    const showSettledDivider =
                      item.runningBalance === 0 &&
                      idx < activeSummary.timeline.length - 1;

                    if (item.kind === "order") {
                      const o = item.order;
                      return (
                        <React.Fragment key={o.id}>
                          <div className="flex flex-col gap-1.5 px-4 py-3">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-sm font-medium text-foreground">
                                {o.productName}
                              </span>
                              <CurrencyAmount
                                value={o.amount}
                                className="shrink-0 text-sm font-medium text-foreground"
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              <span className="num-tabular truncate">
                                {formatShortDate(o.date)} · {formatOrderQtyLabel(o)}
                                {o.unitRate > 0
                                  ? ` × ${formatINR(o.unitRate)}/${o.unit}`
                                  : ""}
                              </span>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="num-tabular font-medium text-udhari">
                                  Bal {formatINR(item.runningBalance)}
                                </span>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="Delete order"
                                  onClick={() => onDeleteOrder(o.id)}
                                  className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
                                >
                                  <Trash2 strokeWidth={1.6} />
                                </Button>
                              </div>
                            </div>
                          </div>
                          {showSettledDivider && (
                            <div className="bg-surface-warm py-1.5 text-center text-xs font-medium text-income">
                              — Settled ₹0 —
                            </div>
                          )}
                        </React.Fragment>
                      );
                    }

                    const p = item.payment;
                    return (
                      <React.Fragment key={p.id}>
                        <div className="flex flex-col gap-1.5 bg-income-soft/30 px-4 py-3">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-sm font-medium text-income">
                              Payment Received ·{" "}
                              {p.mode === "upi" ? "UPI" : "Cash"}
                            </span>
                            <CurrencyAmount
                              value={p.amount}
                              forceMinus
                              className="shrink-0 text-sm font-medium text-income"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <button
                              type="button"
                              onClick={() => onInspectDate(p.date)}
                              className="font-medium text-foreground underline underline-offset-2"
                            >
                              {formatShortDate(p.date)} Cashbook →
                            </button>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="num-tabular font-medium text-foreground">
                                Bal {formatINR(item.runningBalance)}
                              </span>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label="Delete payment"
                                onClick={() => onDeletePayment(p.id)}
                                className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
                              >
                                <Trash2 strokeWidth={1.6} />
                              </Button>
                            </div>
                          </div>
                        </div>
                        {showSettledDivider && (
                          <div className="bg-surface-warm py-1.5 text-center text-xs font-medium text-income">
                            — Settled ₹0 —
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Desktop Accumulated Statement Table (>= 640px) */}
                <div className="hidden flex-1 overflow-x-auto overflow-y-auto sm:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                        <TableHead className="px-5 metric-label">
                          Date
                        </TableHead>
                        <TableHead className="metric-label">
                          Particulars
                        </TableHead>
                        <TableHead className="text-right metric-label">
                          Billed
                        </TableHead>
                        <TableHead className="text-right metric-label">
                          Paid
                        </TableHead>
                        <TableHead className="text-right metric-label">
                          Balance
                        </TableHead>
                        <TableHead className="w-12 pr-5 text-right">
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeSummary.timeline.map((item, idx) => {
                        const showSettledDivider =
                          item.runningBalance === 0 &&
                          idx < activeSummary.timeline.length - 1;

                        if (item.kind === "order") {
                          const o = item.order;
                          return (
                            <React.Fragment key={o.id}>
                              <TableRow className="group text-[13px] hover:bg-surface-warm">
                                <TableCell className="px-5 whitespace-nowrap text-xs text-muted-foreground">
                                  {formatShortDate(o.date)}
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-col">
                                    <span className="font-medium text-foreground">
                                      {o.productName}
                                    </span>
                                    <span className="num-tabular text-[11px] text-muted-foreground">
                                      {formatOrderQtyLabel(o)}
                                      {o.unitRate > 0
                                        ? ` × ${formatINR(o.unitRate)}/${o.unit}`
                                        : ""}
                                      {o.note ? ` · ${o.note}` : ""}
                                    </span>
                                  </div>
                                </TableCell>
                                <TableCell className="text-right">
                                  <CurrencyAmount
                                    value={o.amount}
                                    className="font-medium text-foreground"
                                  />
                                </TableCell>
                                <TableCell className="num-tabular text-right text-muted-foreground">
                                  —
                                </TableCell>
                                <TableCell className="text-right">
                                  <CurrencyAmount
                                    value={item.runningBalance}
                                    className="font-semibold text-foreground"
                                  />
                                </TableCell>
                                <TableCell className="pr-5 text-right">
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost"
                                    aria-label="Delete order"
                                    onClick={() => onDeleteOrder(o.id)}
                                    className="text-muted-foreground hover:bg-expense-soft hover:text-expense sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                                  >
                                    <Trash2 />
                                  </Button>
                                </TableCell>
                              </TableRow>
                              {showSettledDivider && (
                                <TableRow className="bg-surface-warm hover:bg-surface-warm">
                                  <TableCell
                                    colSpan={6}
                                    className="py-1 text-center text-[11px] font-medium text-income"
                                  >
                                    — Settled ₹0 —
                                  </TableCell>
                                </TableRow>
                              )}
                            </React.Fragment>
                          );
                        }

                        const p = item.payment;
                        return (
                          <React.Fragment key={p.id}>
                            <TableRow className="group bg-income-soft/60 text-[13px] hover:bg-income-soft">
                              <TableCell className="px-5 whitespace-nowrap text-xs text-muted-foreground">
                                {formatShortDate(p.date)}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-income">
                                      Payment Received
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="bg-card text-[10px] font-medium text-muted-foreground"
                                    >
                                      {p.mode === "upi" ? "UPI / GPay" : "Cash"}
                                    </Badge>
                                    <button
                                      type="button"
                                      onClick={() => onInspectDate(p.date)}
                                      className="text-[11px] font-medium text-foreground hover:underline"
                                    >
                                      {formatShortDate(p.date)} Cashbook →
                                    </button>
                                  </div>
                                  {p.note && (
                                    <span className="text-[11px] text-muted-foreground">
                                      {p.note}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="num-tabular text-right text-muted-foreground">
                                —
                              </TableCell>
                              <TableCell className="text-right">
                                <CurrencyAmount
                                  value={p.amount}
                                  forceMinus
                                  className="font-semibold text-income"
                                />
                              </TableCell>
                              <TableCell className="text-right">
                                <CurrencyAmount
                                  value={item.runningBalance}
                                  className="font-semibold text-foreground"
                                />
                              </TableCell>
                              <TableCell className="pr-5 text-right">
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="Delete payment"
                                  onClick={() => onDeletePayment(p.id)}
                                  className="text-muted-foreground hover:bg-expense-soft hover:text-expense sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                                >
                                  <Trash2 />
                                </Button>
                              </TableCell>
                            </TableRow>
                            {showSettledDivider && (
                              <TableRow className="bg-surface-warm hover:bg-surface-warm">
                                <TableCell
                                  colSpan={6}
                                  className="py-1 text-center text-[11px] font-medium text-income"
                                >
                                  — Settled ₹0 —
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </section>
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
              Packet items default to 2 pcs per packet. Customer-specific rates
              are remembered automatically.
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-col gap-5 p-5">
            <div className="flex flex-col gap-3">
              {store.products.map((prod) => {
                const allowsPkt = prod.allowedUnits.includes("pkt");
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
                          {allowsPkt
                            ? `Packet (${prod.piecesPerPacket ?? 2} pcs/pkt) or Piece`
                            : "Piece only"}
                        </div>
                      </div>

                      {store.products.length > 1 && (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Remove ${prod.name}`}
                          onClick={() => onDeleteProduct(prod.id)}
                          className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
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
                            className="num-tabular h-8 bg-card text-right text-xs"
                          />
                        </div>
                      )}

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
                          className="num-tabular h-8 bg-card text-right text-xs"
                        />
                      </div>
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
                  className="h-8 bg-card text-xs"
                />
                <Input
                  value={newProdMarathi}
                  onChange={(e) => setNewProdMarathi(e.target.value)}
                  placeholder="Marathi (optional)"
                  className="h-8 bg-card text-xs"
                />
              </div>

              <ToggleGroup
                value={[newProdUnitType]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (next === "pkt-pc" || next === "pc-only") {
                    setNewProdUnitType(next);
                  }
                }}
                spacing={0}
                className="w-full rounded-lg bg-muted p-0.5 dark:bg-background"
                aria-label="Unit type"
              >
                <ToggleGroupItem
                  value="pkt-pc"
                  className="h-7.5 flex-1 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                >
                  Packet (2 pcs) &amp; Piece
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pc-only"
                  className="h-7.5 flex-1 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                >
                  Piece only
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
                    className="num-tabular h-8 bg-card text-right text-xs"
                  />
                )}
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={newProdPcRate}
                  onChange={(e) => setNewProdPcRate(e.target.value)}
                  placeholder="Piece ₹ (optional)"
                  className="num-tabular h-8 bg-card text-right text-xs"
                />
              </div>

              <Button type="submit" size="sm" className="h-8.5 text-xs font-medium">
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
