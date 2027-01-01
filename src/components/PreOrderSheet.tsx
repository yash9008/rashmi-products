"use client";

import * as React from "react";
import { CalendarDays, Check, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChannelToggle } from "@/components/LedgerWorkspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatINR, getTodayISO, shiftDate } from "@/lib/format";
import { resolvePartyChannel } from "@/lib/party-channels";
import { resolvePartyProductRate, sumSaleLineItems } from "@/lib/party-rates";
import { PREORDER_CAMPAIGN_PRESETS } from "@/lib/preorders";
import { partitionDailyProducts } from "@/lib/product-order";
import { normalizeDeliveryCharge } from "@/lib/udhari";
import type {
  CustomerChannel,
  DayRecord,
  PartyRateMap,
  PaymentMode,
  PreOrder,
  ProductItem,
  ProductUnit,
  SaleLineItem,
  UdhariOrder,
} from "@/types/ledger";

const DELIVERY_SLOT_PRESETS = [
  "06:30 AM",
  "07:30 AM",
  "09:00 AM",
  "11:00 AM",
  "04:00 PM",
] as const;

const ALL_UNITS: ProductUnit[] = ["pkt", "pc", "kg"];

const QUICK_KG_WEIGHTS = [
  { label: "250g", value: 0.25 },
  { label: "500g", value: 0.5 },
  { label: "1kg", value: 1 },
] as const;

function formatKgDisplay(qty: number): string {
  const kg = Math.round(qty * 1000) / 1000;
  const grams = Math.round(kg * 1000);
  if (grams > 0 && grams < 1000) return `${kg} kg (${grams}g)`;
  return `${kg} kg`;
}

export interface PreOrderPayload {
  campaign: string;
  deliveryDate: string;
  deliverySlot?: string;
  customer: string;
  phone?: string;
  channel?: CustomerChannel;
  items: SaleLineItem[];
  deliveryCharge?: number;
  totalAmount: number;
  advanceAmount: number;
  advanceMode?: PaymentMode;
  advanceDate?: string;
  note?: string;
}

interface ItemDraft {
  qty: string;
  unit: ProductUnit;
  rate: string;
  rateManual: boolean;
}

interface PreOrderSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  todayISO: string;
  initialCustomer?: string;
  products: ProductItem[];
  knownIncomeParties: string[];
  knownUdhariCustomers: string[];
  partyChannels?: Record<string, CustomerChannel>;
  udhariPartyKeys?: Set<string>;
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  editOrder?: PreOrder | null;
  onAddPreOrder: (payload: PreOrderPayload) => void;
  onUpdatePreOrder?: (id: string, payload: PreOrderPayload) => boolean | void;
  onPreOrderSaved?: (customer: string) => void;
}

function roundMoney(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function roundQty(value: number, unit: ProductUnit): number {
  if (!Number.isFinite(value)) return 0;
  if (unit === "kg") {
    const rounded = Math.round(value * 1000) / 1000;
    return Math.abs(rounded) < 1e-9 ? 0 : rounded;
  }
  return Math.round(value);
}

function computeLineAmount(quantity: number, unitRate: number): number {
  const qtyMilli = Math.round(quantity * 1000);
  const ratePaise = Math.round(unitRate * 100);
  if (
    !Number.isFinite(qtyMilli) ||
    !Number.isFinite(ratePaise) ||
    qtyMilli <= 0 ||
    ratePaise < 0
  ) {
    return 0;
  }
  return Math.round((qtyMilli * ratePaise) / 1000) / 100;
}

function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function findProductForItem(
  item: SaleLineItem,
  products: ProductItem[]
): ProductItem | undefined {
  const id = item.productId?.trim().toLowerCase();
  if (id) {
    const byId = products.find((p) => p.id.trim().toLowerCase() === id);
    if (byId) return byId;
  }
  const name = item.productName.trim().toLowerCase();
  if (!name) return undefined;
  return products.find((p) => p.name.trim().toLowerCase() === name);
}

function parseDeliveryChargeInput(raw: string): number | undefined {
  const parsed = parseNumber(raw);
  if (parsed === null) return undefined;
  return normalizeDeliveryCharge(parsed);
}

function buildInitialDraft(
  editOrder: PreOrder | null,
  products: ProductItem[]
): {
  draft: Record<string, ItemDraft>;
  unmatched: SaleLineItem[];
} {
  const draft: Record<string, ItemDraft> = {};
  const unmatched: SaleLineItem[] = [];
  if (!editOrder) return { draft, unmatched };
  for (const item of editOrder.items) {
    const product = findProductForItem(item, products);
    if (product && !draft[product.id]) {
      draft[product.id] = {
        qty: String(item.quantity),
        unit: item.unit,
        rate: String(item.unitRate),
        rateManual: true,
      };
    } else if (!product) {
      unmatched.push(item);
    }
  }
  return { draft, unmatched };
}

export function PreOrderSheet({
  open,
  onOpenChange,
  todayISO,
  initialCustomer,
  products,
  knownIncomeParties,
  knownUdhariCustomers,
  partyChannels,
  udhariPartyKeys,
  partyRates,
  allDays,
  allUdhariOrders,
  editOrder = null,
  onAddPreOrder,
  onUpdatePreOrder,
  onPreOrderSaved,
}: PreOrderSheetProps) {
  const isEditMode = Boolean(editOrder);
  const advanceLocked = Boolean(editOrder?.advanceLedgerEntryId);
  const resolvedToday = todayISO || getTodayISO();
  const initialTrimmedCustomer = (
    editOrder ? editOrder.customer : initialCustomer ?? ""
  ).trim();
  const initialDeliveryDate =
    editOrder?.deliveryDate || shiftDate(resolvedToday, 1);
  const initialSeed = React.useMemo(
    () => buildInitialDraft(editOrder, products),
    // Seed once on mount — the page remounts the sheet by key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [customer, setCustomer] = React.useState(initialTrimmedCustomer);
  const [customerDropdown, setCustomerDropdown] = React.useState(false);
  const [channelOverride, setChannelOverride] =
    React.useState<CustomerChannel | null>(null);
  const [phone, setPhone] = React.useState(editOrder?.phone ?? "");
  const [campaign, setCampaign] = React.useState(
    editOrder?.campaign ?? PREORDER_CAMPAIGN_PRESETS[0]
  );
  const [deliveryDate, setDeliveryDate] = React.useState(initialDeliveryDate);
  const [deliverySlot, setDeliverySlot] = React.useState(
    editOrder?.deliverySlot ?? ""
  );
  const [draft, setDraft] = React.useState<Record<string, ItemDraft>>(
    initialSeed.draft
  );
  const [unmatched, setUnmatched] = React.useState<SaleLineItem[]>(
    initialSeed.unmatched
  );
  const [deliveryOpen, setDeliveryOpen] = React.useState(
    Boolean(editOrder?.deliveryCharge && editOrder.deliveryCharge > 0)
  );
  const [deliveryRaw, setDeliveryRaw] = React.useState(
    editOrder?.deliveryCharge && editOrder.deliveryCharge > 0
      ? String(editOrder.deliveryCharge)
      : ""
  );
  const [advanceRaw, setAdvanceRaw] = React.useState(
    editOrder ? String(editOrder.advanceAmount || "") : ""
  );
  const [advanceMode, setAdvanceMode] = React.useState<PaymentMode>(
    editOrder?.advanceMode ?? "cash"
  );
  const [advanceDate, setAdvanceDate] = React.useState(
    editOrder?.advanceDate && editOrder.advanceDate <= resolvedToday
      ? editOrder.advanceDate
      : resolvedToday
  );
  const [note, setNote] = React.useState(editOrder?.note ?? "");

  const customerRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    // On phones open calm at the 1-tap chips — never pop the keyboard on open.
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 639px)").matches
    ) {
      return;
    }
    const timer = setTimeout(() => {
      if (!initialTrimmedCustomer) customerRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, [open, initialTrimmedCustomer]);

  const orderedProducts = React.useMemo(() => {
    const { daily, extras } = partitionDailyProducts(products);
    return [...daily, ...extras];
  }, [products]);

  const allCustomerSuggestions = Array.from(
    new Set([
      ...knownIncomeParties,
      ...knownUdhariCustomers,
      ...(editOrder?.customer ? [editOrder.customer] : []),
    ])
  );

  const frequentCustomerChips = React.useMemo(() => {
    const chips: string[] = [];
    const seen = new Set<string>();
    for (const name of allCustomerSuggestions) {
      const trimmed = name.trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen.has(key)) continue;
      seen.add(key);
      chips.push(trimmed);
      if (chips.length >= 4) break;
    }
    return chips;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knownIncomeParties, knownUdhariCustomers, editOrder?.customer]);

  const filteredCustomerOptions = React.useMemo(() => {
    const query = customer.trim().toLowerCase();
    if (!query) return allCustomerSuggestions.slice(0, 6);
    return allCustomerSuggestions
      .filter((name) => name.toLowerCase().includes(query))
      .slice(0, 6);
  }, [allCustomerSuggestions, customer]);

  const resolvedChannel = React.useMemo<CustomerChannel>(() => {
    if (customer.trim()) {
      return resolvePartyChannel(customer, partyChannels, udhariPartyKeys);
    }
    return "direct";
  }, [customer, partyChannels, udhariPartyKeys]);
  const effectiveChannel = channelOverride ?? resolvedChannel;

  const resolveUnitRate = React.useCallback(
    (
      targetCustomer: string,
      product: ProductItem,
      unit: ProductUnit
    ): string => {
      const resolved = resolvePartyProductRate({
        party: targetCustomer,
        product,
        unit,
        channel: resolvePartyChannel(
          targetCustomer,
          partyChannels,
          udhariPartyKeys
        ),
        partyRates,
        days: allDays,
        udhariOrders: allUdhariOrders,
      });
      return resolved.rate !== undefined && resolved.rate > 0
        ? String(resolved.rate)
        : "";
    },
    [partyRates, allDays, allUdhariOrders, partyChannels, udhariPartyKeys]
  );

  const resolvedRates = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const product of orderedProducts) {
      const unit = draft[product.id]?.unit ?? product.defaultUnit;
      map[product.id] = resolveUnitRate(customer, product, unit);
    }
    return map;
  }, [orderedProducts, draft, customer, resolveUnitRate]);

  const activeItems = React.useMemo<SaleLineItem[]>(() => {
    const items: SaleLineItem[] = [];
    for (const product of orderedProducts) {
      const entry = draft[product.id];
      if (!entry) continue;
      const qtyNum = parseNumber(entry.qty);
      if (qtyNum === null || qtyNum <= 0) continue;
      const unit = entry.unit;
      const quantity = roundQty(qtyNum, unit);
      if (!(quantity > 0)) continue;
      const rateRaw = entry.rateManual
        ? entry.rate
        : (resolvedRates[product.id] ?? "");
      const rateNum = parseNumber(rateRaw);
      if (rateNum === null || rateNum <= 0) continue;
      const unitRate = roundMoney(rateNum);
      items.push({
        productId: product.id,
        productName: product.name,
        quantity,
        unit,
        ...(unit === "pkt"
          ? { piecesPerPacket: product.piecesPerPacket ?? 2 }
          : {}),
        unitRate,
        amount: computeLineAmount(quantity, unitRate),
      });
    }
    return [...items, ...unmatched];
  }, [orderedProducts, draft, resolvedRates, unmatched]);

  const hasMissingRate = React.useMemo(() => {
    for (const product of orderedProducts) {
      const entry = draft[product.id];
      if (!entry) continue;
      const qtyNum = parseNumber(entry.qty);
      if (qtyNum === null || qtyNum <= 0) continue;
      const rateRaw = entry.rateManual
        ? entry.rate
        : (resolvedRates[product.id] ?? "");
      const rateNum = parseNumber(rateRaw);
      if (rateNum === null || rateNum <= 0) return true;
    }
    return false;
  }, [orderedProducts, draft, resolvedRates]);

  const deliveryCharge = deliveryOpen
    ? parseDeliveryChargeInput(deliveryRaw)
    : undefined;
  const itemsTotal = React.useMemo(
    () => sumSaleLineItems(activeItems),
    [activeItems]
  );
  const orderTotal = roundMoney(itemsTotal + (deliveryCharge ?? 0));

  const parsedAdvance = advanceLocked
    ? (editOrder?.advanceAmount ?? 0)
    : (() => {
        const num = parseNumber(advanceRaw);
        if (num === null || num < 0) return 0;
        return roundMoney(num);
      })();
  const clampedAdvance = Math.min(orderTotal, parsedAdvance);
  const balanceOnDelivery = roundMoney(
    Math.max(0, orderTotal - clampedAdvance)
  );

  const updateDraft = (
    product: ProductItem,
    patch: Partial<ItemDraft>
  ): void => {
    setDraft((prev) => {
      const current = prev[product.id] ?? {
        qty: "",
        unit: product.defaultUnit,
        rate: "",
        rateManual: false,
      };
      return {
        ...prev,
        [product.id]: { ...current, ...patch },
      };
    });
  };

  const handleSelectCustomer = (name: string) => {
    setCustomer(name);
    setChannelOverride(null);
    setCustomerDropdown(false);
  };

  const handleSubmit = () => {
    const customerName = customer.trim();
    if (!customerName) {
      toast.error("Enter a customer name");
      customerRef.current?.focus();
      return;
    }
    if (!deliveryDate) {
      toast.error("Choose a delivery date");
      return;
    }
    if (hasMissingRate) {
      toast.error("Enter a rate for every item with a quantity");
      return;
    }
    if (activeItems.length === 0) {
      toast.error("Add at least one product item");
      return;
    }
    if (!(orderTotal > 0)) {
      toast.error("Order total must be greater than zero");
      return;
    }
    if (!advanceLocked && parsedAdvance > orderTotal) {
      toast.error("Advance cannot exceed the order total");
      return;
    }

    const effectiveAdvance = advanceLocked
      ? Math.min(orderTotal, editOrder?.advanceAmount ?? 0)
      : Math.min(orderTotal, parsedAdvance);

    const payload: PreOrderPayload = {
      campaign: campaign.trim() || "General",
      deliveryDate,
      ...(deliverySlot.trim() ? { deliverySlot: deliverySlot.trim() } : {}),
      customer: customerName,
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      channel: effectiveChannel,
      items: activeItems,
      ...(deliveryCharge !== undefined ? { deliveryCharge } : {}),
      totalAmount: orderTotal,
      advanceAmount: effectiveAdvance,
      ...(effectiveAdvance > 0
        ? {
            advanceMode,
            advanceDate:
              advanceLocked && editOrder?.advanceDate
                ? editOrder.advanceDate
                : advanceDate && advanceDate <= resolvedToday
                  ? advanceDate
                  : resolvedToday,
          }
        : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };

    if (editOrder) {
      const saved = onUpdatePreOrder?.(editOrder.id, payload);
      if (saved === false) return;
      onOpenChange(false);
      return;
    }

    onAddPreOrder(payload);
    onPreOrderSaved?.(customerName);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[460px]"
      >
        <SheetHeader className="shrink-0 border-b border-border bg-surface-warm px-5 py-4">
          <SheetTitle className="pr-12 text-base font-semibold tracking-[-0.015em] text-foreground sm:pr-8">
            {isEditMode ? "Edit Pre-Order" : "New Pre-Order"}
          </SheetTitle>
          <SheetDescription className="pr-12 text-xs text-muted-foreground sm:pr-8">
            {isEditMode
              ? "Update the booking. Advance already synced to Cashbook stays locked."
              : "Book festival or bulk orders. Advances post to today's Cashbook."}
          </SheetDescription>
        </SheetHeader>

        <form
          id="preorder-sheet-form"
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain bg-card px-4 py-4 sm:px-5 sm:py-5"
        >
          {/* Recent / 1-tap customers first so regular shops never trigger the keyboard */}
          {frequentCustomerChips.length > 0 && (
            <div
              role="group"
              aria-label="Recent customers"
              className="flex flex-wrap items-center gap-1.5"
            >
              {frequentCustomerChips.map((chip) => {
                const active =
                  customer.trim().toLowerCase() === chip.toLowerCase();
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectCustomer(chip)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-full border border-transparent px-3 py-1.5 text-xs font-medium transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none sm:min-h-0 sm:px-2.5 sm:py-1",
                      active
                        ? "bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                        : "bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                    )}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          )}

          {/* Customer, phone & channel */}
          <div className="space-y-2.5">
            <div className="relative space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="preorder-sheet-customer"
                  className="block text-xs font-medium text-foreground"
                >
                  Customer
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                    Channel
                  </span>
                  <ChannelToggle
                    channel={effectiveChannel}
                    onChange={setChannelOverride}
                    ariaLabel="Pre-order customer channel"
                    itemClassName="h-11 min-w-[44px] px-3 text-[13px] sm:h-6 sm:min-w-0 sm:px-1.5 sm:text-[11px]"
                  />
                </div>
              </div>
              <Input
                id="preorder-sheet-customer"
                ref={customerRef}
                value={customer}
                onClick={() => setCustomerDropdown(true)}
                onBlur={() =>
                  setTimeout(() => setCustomerDropdown(false), 120)
                }
                onChange={(e) => {
                  setCustomer(e.target.value);
                  setChannelOverride(null);
                  setCustomerDropdown(true);
                }}
                placeholder="Customer or shop..."
                className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
              />
              {customerDropdown && filteredCustomerOptions.length > 0 && (
                <div
                  role="listbox"
                  className="absolute top-full left-0 z-20 mt-1 max-h-44 w-full overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 shadow-md"
                >
                  {filteredCustomerOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectCustomer(opt);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-body-ink transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-muted hover:text-foreground active:scale-[0.97] motion-reduce:transition-none sm:min-h-0"
                    >
                      <span>{opt}</span>
                      <span className="text-[11px] text-muted-foreground">
                        Select
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="preorder-sheet-phone"
                className="block text-xs font-medium text-foreground"
              >
                Phone{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </label>
              <Input
                id="preorder-sheet-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="98200 12345"
                className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
              />
            </div>
          </div>

          {/* Campaign */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-foreground">
              Campaign
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PREORDER_CAMPAIGN_PRESETS.map((preset) => {
                const active = campaign.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCampaign(preset)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-full border px-3 py-1.5 text-xs font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1",
                      active
                        ? "border-transparent bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                        : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <Input
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
              placeholder="Or type a custom campaign..."
              aria-label="Custom campaign name"
              className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
            />
          </div>

          {/* Delivery date & slot */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <label
                htmlFor="preorder-sheet-date"
                className="flex items-center gap-1 text-xs font-medium text-foreground"
              >
                <CalendarDays
                  className="size-3.5 text-muted-foreground"
                  strokeWidth={1.6}
                />
                Delivery Date
              </label>
              <Input
                id="preorder-sheet-date"
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="num-tabular h-11 bg-card text-base sm:h-9 sm:text-[13px]"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="preorder-sheet-slot"
                className="block text-xs font-medium text-foreground"
              >
                Time Slot{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </label>
              <Input
                id="preorder-sheet-slot"
                value={deliverySlot}
                onChange={(e) => setDeliverySlot(e.target.value)}
                placeholder="e.g. 06:30 AM"
                className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
              />
            </div>
          </div>
          <div className="-mt-2 flex flex-wrap gap-1.5">
            {DELIVERY_SLOT_PRESETS.map((slot) => {
              const active = deliverySlot.trim() === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDeliverySlot(slot)}
                  className={cn(
                    "num-tabular inline-flex min-h-11 items-center rounded-full border px-2.5 py-1 text-[11px] font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:min-h-0",
                    active
                      ? "border-transparent bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                      : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                  )}
                >
                  {slot}
                </button>
              );
            })}
          </div>

          {/* Multi-product items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-medium text-foreground">
                Order Items
              </span>
              <span className="text-[11px] text-muted-foreground">
                Rates auto-fill from shop card
              </span>
            </div>

            <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
              {orderedProducts.map((product) => {
                const entry = draft[product.id];
                const unit = entry?.unit ?? product.defaultUnit;
                const rateValue = entry?.rateManual
                  ? entry.rate
                  : (resolvedRates[product.id] ?? "");
                const qtyValue = entry?.qty ?? "";
                const qtyNum = parseNumber(qtyValue);
                const rateNum = parseNumber(rateValue);
                const roundedQty =
                  qtyNum !== null ? roundQty(qtyNum, unit) : 0;
                const isActive = roundedQty > 0;
                const lineAmount =
                  isActive && rateNum !== null && rateNum > 0
                    ? computeLineAmount(roundedQty, rateNum)
                    : null;

                return (
                  <li
                    key={product.id}
                    className={cn(
                      "px-3 py-2.5 transition-colors",
                      isActive
                        ? "bg-primary-soft/35 dark:bg-primary-soft/20"
                        : "bg-card"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <span
                          title={product.name}
                          className={cn(
                            "truncate text-xs",
                            isActive
                              ? "font-semibold text-foreground"
                              : "font-normal text-body-ink"
                          )}
                        >
                          {product.name}
                        </span>
                        {product.marathiName && (
                          <span className="marathi-cue shrink-0 truncate text-[10px] text-muted-foreground">
                            {product.marathiName}
                          </span>
                        )}
                      </div>
                      {lineAmount !== null ? (
                        <CurrencyAmount
                          value={lineAmount}
                          className="shrink-0 text-xs font-semibold text-income"
                        />
                      ) : (
                        <span className="num-tabular shrink-0 text-[11px] text-muted-foreground">
                          —
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <div
                        role="group"
                        aria-label={`${product.name} unit`}
                        className="inline-flex shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background"
                      >
                        {ALL_UNITS.map((option) => (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={unit === option}
                            onClick={() =>
                              updateDraft(product, {
                                unit: option,
                                rateManual: false,
                                rate: "",
                              })
                            }
                            className={cn(
                              "h-11 min-w-11 rounded-[6px] px-2.5 text-[11px] font-medium transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none sm:h-9 sm:min-w-9 sm:px-2",
                              unit === option
                                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {option}
                          </button>
                        ))}
                      </div>

                      <label className="flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 sm:h-10">
                        <span className="shrink-0 pl-2.5 text-[10px] font-medium text-muted-foreground">
                          Qty
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={qtyValue}
                          onChange={(e) =>
                            updateDraft(product, { qty: e.target.value })
                          }
                          placeholder="0"
                          aria-label={`${product.name} quantity`}
                          className="num-tabular h-full min-w-0 flex-1 bg-transparent px-2 text-right text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-[13px]"
                        />
                      </label>

                      <label className="flex h-11 w-[118px] shrink-0 items-center overflow-hidden rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 sm:h-10">
                        <span className="shrink-0 pl-2.5 text-[10px] font-medium text-muted-foreground">
                          @₹
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={rateValue}
                          onChange={(e) =>
                            updateDraft(product, {
                              rate: e.target.value,
                              rateManual: true,
                            })
                          }
                          placeholder="0"
                          aria-label={`${product.name} rate per ${unit}`}
                          className="num-tabular h-full min-w-0 flex-1 bg-transparent px-2 text-right text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-[13px]"
                        />
                      </label>
                    </div>

                    {unit === "kg" && (
                      <div
                        role="group"
                        aria-label={`${product.name} quick weight`}
                        className="mt-1.5 flex flex-wrap items-center gap-1.5"
                      >
                        {QUICK_KG_WEIGHTS.map((weight) => {
                          const active =
                            Math.abs(roundedQty - weight.value) < 1e-9;
                          return (
                            <button
                              key={weight.label}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                updateDraft(product, {
                                  qty: String(weight.value),
                                })
                              }
                              className={cn(
                                "num-tabular inline-flex min-h-[38px] items-center justify-center rounded-full border px-3.5 text-[11px] font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
                                active
                                  ? "border-primary bg-primary-soft text-primary"
                                  : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                              )}
                            >
                              {weight.label}
                            </button>
                          );
                        })}
                        {roundedQty > 0 && (
                          <span className="num-tabular ml-auto text-[11px] text-muted-foreground">
                            {formatKgDisplay(roundedQty)}
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}

              {unmatched.map((item, idx) => (
                <li
                  key={`${item.productName}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <span className="min-w-0 truncate text-body-ink">
                    {item.quantity} {item.unit} {item.productName}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <CurrencyAmount
                      value={item.amount}
                      className="text-xs text-body-ink"
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${item.productName}`}
                      onClick={() =>
                        setUnmatched((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:size-8"
                    >
                      <X className="size-3.5" strokeWidth={1.6} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-start gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (deliveryOpen) {
                    setDeliveryOpen(false);
                    setDeliveryRaw("");
                  } else {
                    setDeliveryOpen(true);
                  }
                }}
                aria-expanded={deliveryOpen}
                className={cn(
                  "h-11 shrink-0 rounded-full border px-3 text-xs font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none sm:h-8 sm:px-2.5",
                  deliveryOpen
                    ? "border-primary/40 bg-primary-soft text-primary"
                    : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                )}
              >
                {deliveryOpen ? "− Delivery" : "+ Delivery"}
              </button>
              {deliveryOpen && (
                <div className="min-w-0 flex-1 space-y-1">
                  <label
                    htmlFor="preorder-sheet-delivery"
                    className="block text-[11px] font-medium text-muted-foreground"
                  >
                    Delivery charge
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                      ₹
                    </span>
                    <Input
                      id="preorder-sheet-delivery"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={deliveryRaw}
                      onChange={(e) => setDeliveryRaw(e.target.value)}
                      placeholder="0"
                      className="num-tabular h-11 bg-card pl-6 text-right text-base sm:h-8 sm:text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Advance paid */}
          <div className="space-y-2.5 rounded-lg border border-border bg-surface-warm p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Advance Paid
              </span>
              {advanceLocked ? (
                <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  Locked
                </span>
              ) : (
                <div
                  role="group"
                  aria-label="Advance payment mode"
                  className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                >
                  {(["cash", "upi"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={advanceMode === mode}
                      onClick={() => setAdvanceMode(mode)}
                      className={cn(
                        "h-11 rounded-[6px] px-3 text-[11px] font-medium transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] sm:h-8 sm:px-2.5",
                        advanceMode === mode
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {mode === "cash" ? "Cash" : "UPI"}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-2.5">
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                  ₹
                </span>
                <Input
                  id="preorder-sheet-advance"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={advanceLocked ? String(editOrder?.advanceAmount ?? 0) : advanceRaw}
                  onChange={(e) => setAdvanceRaw(e.target.value)}
                  disabled={advanceLocked}
                  placeholder="0"
                  aria-label="Advance paid"
                  className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold disabled:opacity-70 sm:h-9 sm:text-sm"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="preorder-sheet-advance-date"
                  className="block text-[10px] font-medium text-muted-foreground"
                >
                  Advance date
                </label>
                <Input
                  id="preorder-sheet-advance-date"
                  type="date"
                  value={advanceDate}
                  max={resolvedToday}
                  disabled={advanceLocked}
                  onChange={(e) =>
                    setAdvanceDate(
                      e.target.value && e.target.value > resolvedToday
                        ? resolvedToday
                        : e.target.value
                    )
                  }
                  className="num-tabular h-11 bg-card text-base disabled:opacity-70 sm:h-9 sm:text-xs"
                />
              </div>
            </div>

            {advanceLocked && (
              <p className="rounded-md border border-primary-soft-border bg-primary-soft px-2.5 py-1.5 text-[11px] leading-4 text-primary">
                Advance already synced to Cashbook — amount and mode are locked
                so editing never double-logs cash.
              </p>
            )}
          </div>

          {/* Live summary */}
          <div className="space-y-2 rounded-lg border border-border bg-surface-warm px-3.5 py-3 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Order Total</span>
              <CurrencyAmount
                value={orderTotal}
                className="text-[13px] font-semibold text-foreground"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">
                Advance → Cashbook
              </span>
              <CurrencyAmount
                value={clampedAdvance}
                className="text-[13px] font-semibold text-income"
              />
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
              <span className="font-medium text-foreground">
                Balance on Delivery
              </span>
              <CurrencyAmount
                value={balanceOnDelivery}
                className={cn(
                  "text-sm font-semibold",
                  balanceOnDelivery > 0
                    ? "text-udhari"
                    : "text-income"
                )}
              />
            </div>
            <p className="text-[11px] leading-4 text-muted-foreground">
              {clampedAdvance > 0
                ? `${formatINR(clampedAdvance)} advance will be logged as Cashbook income${
                    clampedAdvance >= orderTotal && orderTotal > 0
                      ? " — balance is ₹0 on delivery."
                      : "."
                  }`
                : "No advance logged now — full balance settles on delivery."}
            </p>
          </div>

          {/* Note */}
          <div className="space-y-1.5">
            <label
              htmlFor="preorder-sheet-note"
              className="block text-xs font-medium text-foreground"
            >
              Note{" "}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </label>
            <Input
              id="preorder-sheet-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Batch details, delivery instructions..."
              className="h-11 bg-card text-base sm:h-9 sm:text-xs"
            />
          </div>
        </form>

        <SheetFooter className="shrink-0 gap-2 border-t border-border bg-card/95 px-4 pt-3 pb-3 backdrop-blur-md sm:flex-row sm:items-center sm:justify-end sm:bg-surface-warm sm:px-5 sm:py-3.5 sm:pb-4 sm:backdrop-blur-none">
          {/* Mobile live total / balance due row inside the shrink-0 bar */}
          <div className="flex items-center justify-between gap-3 sm:hidden">
            <div className="min-w-0">
              <span className="metric-label block">
                {clampedAdvance > 0 && orderTotal > 0
                  ? "Balance due"
                  : "Order total"}
              </span>
              <span className="num-tabular mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                Total {formatINR(orderTotal)}
                {clampedAdvance > 0
                  ? ` · Adv ${formatINR(clampedAdvance)}`
                  : ""}
                {deliveryCharge && deliveryCharge > 0
                  ? ` · incl. ${formatINR(deliveryCharge)} delivery`
                  : ""}
              </span>
            </div>
            <CurrencyAmount
              value={
                clampedAdvance > 0 && orderTotal > 0
                  ? balanceOnDelivery
                  : orderTotal
              }
              variant="hero"
              className={cn(
                "shrink-0 text-[24px] leading-none font-semibold tracking-[-0.02em]",
                orderTotal <= 0
                  ? "text-muted-foreground"
                  : clampedAdvance > 0 && balanceOnDelivery > 0
                    ? "text-udhari"
                    : "text-income"
              )}
            />
          </div>

          <div className="flex items-center gap-2 sm:contents">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-11 min-h-[44px] flex-1 px-3 text-[13px] font-medium text-body-ink hover:bg-muted hover:text-foreground sm:h-9 sm:min-h-0 sm:flex-none sm:text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="preorder-sheet-form"
              size="sm"
              className="h-12 min-h-[48px] flex-[1.4] px-3 text-[13px] font-semibold sm:h-9 sm:min-h-0 sm:flex-none sm:px-4 sm:text-xs"
            >
              <Check data-icon="inline-start" />
              <span className="truncate">
                {isEditMode ? "Save Changes" : "Save Pre-Order"}
              </span>
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
