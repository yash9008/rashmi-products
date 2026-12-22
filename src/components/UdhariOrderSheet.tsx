"use client";

import * as React from "react";
import { CalendarDays, Check, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChannelToggle } from "@/components/LedgerWorkspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  formatINR,
  formatShortDate,
  getTodayISO,
  shiftDate,
} from "@/lib/format";
import {
  canEditOrderToAmount,
  computeUdhariOrderAmount,
  formatOrderQtyLabel,
  getRememberedUnitRate,
  normalizeCustomerKey,
  normalizeDeliveryCharge,
} from "@/lib/udhari";
import {
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import { resolvePartyProductRate } from "@/lib/party-rates";
import {
  type CustomerChannel,
  type DayRecord,
  type PartyRateMap,
  type ProductItem,
  type ProductUnit,
  type UdhariOrder,
} from "@/types/ledger";

export interface UdhariOrderPayload {
  date: string;
  customer: string;
  productId?: string;
  productName: string;
  quantity: number;
  unit: ProductUnit;
  piecesPerPacket?: number;
  unitRate: number;
  /** Included in `amount`; omitted when absent or 0. */
  deliveryCharge?: number;
  amount: number;
  note?: string;
  /** Set only when the channel was explicitly toggled in the sheet. */
  channel?: CustomerChannel;
}

function parseDeliveryChargeInput(raw: string): number | undefined {
  const trimmed = raw.replace(/,/g, "").trim();
  if (!trimmed) return undefined;
  return normalizeDeliveryCharge(Number(trimmed));
}

interface UdhariOrderSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDate: string;
  initialCustomer?: string;
  products: ProductItem[];
  knownUdhariCustomers: string[];
  knownIncomeParties: string[];
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised Udhari customer keys — used to tell an existing Khata apart. */
  udhariPartyKeys?: Set<string>;
  /** Saved per-shop rate card (shared with Cashbook & Shop Rates drawer). */
  partyRates?: PartyRateMap;
  /** Day records for historical-rate fallbacks. */
  allDays?: Record<string, DayRecord>;
  allUdhariOrders: UdhariOrder[];
  onAddOrder: (payload: UdhariOrderPayload) => void;
  onOrderSaved?: (customer: string) => void;
  /** When set the sheet edits this order instead of adding a new one. The page
   *  remounts the sheet by key, so fields initialise once from the order. */
  editOrder?: UdhariOrder | null;
  /** Returns false when the page refused the edit (e.g. a blocked rename), so
   *  the sheet can stay open for correction. */
  onUpdateOrder?: (id: string, payload: UdhariOrderPayload) => boolean | void;
  /** Money already allocated to the edited order; it may not be shrunk below. */
  allocatedAmount?: number;
}

export function UdhariOrderSheet({
  open,
  onOpenChange,
  defaultDate,
  initialCustomer,
  products,
  knownUdhariCustomers,
  knownIncomeParties,
  partyChannels,
  udhariPartyKeys,
  partyRates,
  allDays,
  allUdhariOrders,
  onAddOrder,
  onOrderSaved,
  editOrder = null,
  onUpdateOrder,
  allocatedAmount = 0,
}: UdhariOrderSheetProps) {
  const isEditMode = Boolean(editOrder);
  const initialTrimmedCustomer = (
    editOrder ? editOrder.customer : initialCustomer ?? ""
  ).trim();
  const initialDate = editOrder ? editOrder.date : defaultDate;
  const firstProduct = products[0] ?? null;
  const matchedEditProduct = editOrder?.productId
    ? products.find((p) => p.id === editOrder.productId) ?? null
    : null;
  const initialProductId = editOrder
    ? matchedEditProduct
      ? matchedEditProduct.id
      : "custom"
    : firstProduct?.id ?? "custom";
  const resolveUnitRate = React.useCallback(
    (
      targetCustomer: string,
      product: ProductItem | null,
      targetUnit: ProductUnit
    ): number | null => {
      if (!product) return null;
      const resolved = resolvePartyProductRate({
        party: targetCustomer,
        product,
        unit: targetUnit,
        partyRates,
        days: allDays,
        udhariOrders: allUdhariOrders,
      });
      if (resolved.rate !== undefined && resolved.rate > 0) {
        return resolved.rate;
      }
      return getRememberedUnitRate(
        allUdhariOrders,
        products,
        targetCustomer,
        product.id,
        targetUnit
      );
    },
    [partyRates, allDays, allUdhariOrders, products]
  );

  const initialRate = editOrder
    ? editOrder.unitRate
    : firstProduct
      ? resolveUnitRate(
          initialTrimmedCustomer,
          firstProduct,
          firstProduct.defaultUnit
        )
      : null;

  const [customer, setCustomer] = React.useState(initialTrimmedCustomer);
  const [customerDropdown, setCustomerDropdown] = React.useState(false);
  // `null` follows the customer's resolved channel; a value is an explicit tap.
  const [channelOverride, setChannelOverride] =
    React.useState<CustomerChannel | null>(null);
  const [orderDate, setOrderDate] = React.useState(initialDate);
  const [datePopoverOpen, setDatePopoverOpen] = React.useState(false);
  const [productId, setProductId] = React.useState<string>(initialProductId);
  const [customProductName, setCustomProductName] = React.useState(
    editOrder && !matchedEditProduct ? editOrder.productName : ""
  );
  const [qtyRaw, setQtyRaw] = React.useState(
    editOrder ? String(editOrder.quantity) : ""
  );
  const [unit, setUnit] = React.useState<ProductUnit>(
    editOrder?.unit ?? firstProduct?.defaultUnit ?? "pkt"
  );
  const [rateRaw, setRateRaw] = React.useState(() =>
    initialRate !== null && initialRate > 0 ? String(initialRate) : ""
  );
  const [rateManual, setRateManual] = React.useState(isEditMode);
  const [amountRaw, setAmountRaw] = React.useState(
    editOrder ? String(editOrder.amount) : ""
  );
  const initialDelivery = editOrder
    ? normalizeDeliveryCharge(editOrder.deliveryCharge)
    : undefined;
  const [deliveryOpen, setDeliveryOpen] = React.useState(
    initialDelivery !== undefined
  );
  const [deliveryRaw, setDeliveryRaw] = React.useState(
    initialDelivery !== undefined ? String(initialDelivery) : ""
  );
  const [note, setNote] = React.useState(editOrder?.note ?? "");

  const customerRef = React.useRef<HTMLInputElement>(null);
  const qtyRef = React.useRef<HTMLInputElement>(null);
  const customInputRef = React.useRef<HTMLInputElement>(null);
  const deliveryRef = React.useRef<HTMLInputElement>(null);

  const selectedProduct = React.useMemo(
    () =>
      productId === "custom"
        ? null
        : products.find((p) => p.id === productId) ?? products[0] ?? null,
    [products, productId]
  );

  const effectiveUnit = React.useMemo(() => {
    if (selectedProduct && !selectedProduct.allowedUnits.includes(unit)) {
      return selectedProduct.defaultUnit;
    }
    return unit;
  }, [selectedProduct, unit]);

  const allCustomerSuggestions = React.useMemo(
    () => Array.from(new Set([...knownUdhariCustomers, ...knownIncomeParties])),
    [knownUdhariCustomers, knownIncomeParties]
  );

  const filteredCustomerOptions = React.useMemo(() => {
    const q = customer.trim().toLowerCase();
    if (!q) return allCustomerSuggestions.slice(0, 6);
    return allCustomerSuggestions
      .filter((name) => name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [allCustomerSuggestions, customer]);

  const frequentCustomerChips = React.useMemo(() => {
    const recent: string[] = [];
    const seen = new Set<string>();
    const sortedOrders = [...allUdhariOrders].sort((a, b) =>
      `${b.date}T${b.createdAt ?? ""}`.localeCompare(
        `${a.date}T${a.createdAt ?? ""}`
      )
    );
    for (const order of sortedOrders) {
      const name = order.customer.trim();
      const key = normalizeCustomerKey(name);
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      recent.push(name);
      if (recent.length >= 4) break;
    }
    for (const name of allCustomerSuggestions) {
      const key = normalizeCustomerKey(name);
      if (!name.trim() || !key || seen.has(key)) continue;
      seen.add(key);
      recent.push(name);
      if (recent.length >= 4) break;
    }
    return recent;
  }, [allUdhariOrders, allCustomerSuggestions]);

  const lastCustomerOrder = React.useMemo(() => {
    const key = normalizeCustomerKey(customer);
    if (!key || isEditMode) return null;
    return (
      [...allUdhariOrders]
        .filter((o) => normalizeCustomerKey(o.customer) === key)
        .sort((a, b) =>
          `${b.date}T${b.createdAt ?? ""}`.localeCompare(
            `${a.date}T${a.createdAt ?? ""}`
          )
        )[0] ?? null
    );
  }, [allUdhariOrders, customer, isEditMode]);

  // A brand-new Udhari customer is a shop account (`Shop`); an existing Khata
  // follows its saved channel. An explicit tap wins until the name changes.
  const existingUdhariCustomer = Boolean(
    customer.trim() && udhariPartyKeys?.has(normalizePartyKey(customer))
  );
  const resolvedChannel: CustomerChannel = existingUdhariCustomer
    ? resolvePartyChannel(customer, partyChannels, udhariPartyKeys)
    : "wholesale";
  const effectiveChannel = channelOverride ?? resolvedChannel;

  const applyRememberedRate = React.useCallback(
    (
      targetCustomer: string,
      targetProduct: ProductItem | null,
      targetUnit: ProductUnit,
      qtyStr: string
    ) => {
      if (!targetProduct) return;
      const remembered = resolveUnitRate(
        targetCustomer,
        targetProduct,
        targetUnit
      );
      if (remembered !== null && remembered > 0) {
        setRateRaw(String(remembered));
        const q = Number(qtyStr.replace(/,/g, "").trim());
        if (Number.isFinite(q) && q > 0) {
          const delivery = deliveryOpen
            ? parseDeliveryChargeInput(deliveryRaw)
            : undefined;
          setAmountRaw(
            String(computeUdhariOrderAmount(q, remembered, delivery))
          );
        }
      } else {
        setRateRaw("");
      }
    },
    [deliveryOpen, deliveryRaw, resolveUnitRate]
  );

  React.useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      if (initialTrimmedCustomer) {
        qtyRef.current?.focus();
      } else {
        customerRef.current?.focus();
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [open, initialTrimmedCustomer]);

  const handleSelectCustomer = (name: string) => {
    setCustomer(name);
    // Picking a saved customer reflects that Khata's channel, not a stale tap.
    setChannelOverride(null);
    setCustomerDropdown(false);
    if (!rateManual && selectedProduct) {
      applyRememberedRate(name, selectedProduct, effectiveUnit, qtyRaw);
    }
    qtyRef.current?.focus();
  };

  const handleSelectProduct = (prod: ProductItem | "custom") => {
    setRateManual(false);
    if (prod === "custom") {
      setProductId("custom");
      setRateRaw("");
      requestAnimationFrame(() => customInputRef.current?.focus());
      return;
    }
    setProductId(prod.id);
    setUnit(prod.defaultUnit);
    applyRememberedRate(customer, prod, prod.defaultUnit, qtyRaw);
    qtyRef.current?.focus();
  };

  const handleRepeatLastOrder = () => {
    if (!lastCustomerOrder) return;
    const matched = lastCustomerOrder.productId
      ? products.find((p) => p.id === lastCustomerOrder.productId)
      : undefined;
    const byName = matched
      ? matched
      : products.find(
          (p) =>
            p.name.trim().toLowerCase() ===
            lastCustomerOrder.productName.trim().toLowerCase()
        );
    setRateManual(true);
    setDeliveryOpen(false);
    setDeliveryRaw("");
    setQtyRaw(String(lastCustomerOrder.quantity));
    setRateRaw(String(lastCustomerOrder.unitRate));
    setAmountRaw(String(lastCustomerOrder.amount));
    if (byName) {
      setProductId(byName.id);
      setUnit(
        byName.allowedUnits.includes(lastCustomerOrder.unit)
          ? lastCustomerOrder.unit
          : byName.defaultUnit
      );
      setCustomProductName("");
    } else {
      setProductId("custom");
      setCustomProductName(lastCustomerOrder.productName);
    }
    setNote(lastCustomerOrder.note ?? "");
    requestAnimationFrame(() => qtyRef.current?.focus());
  };

  const handleSelectUnit = (nextUnit: ProductUnit) => {
    if (selectedProduct && !selectedProduct.allowedUnits.includes(nextUnit)) return;
    setUnit(nextUnit);
    setRateManual(false);
    if (selectedProduct) {
      applyRememberedRate(customer, selectedProduct, nextUnit, qtyRaw);
    }
  };

  const handleQtyChange = (val: string) => {
    setQtyRaw(val);
    const q = Number(val.replace(/,/g, "").trim());
    const r = Number(rateRaw.replace(/,/g, "").trim());
    const delivery = deliveryOpen
      ? parseDeliveryChargeInput(deliveryRaw)
      : undefined;
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      setAmountRaw(String(computeUdhariOrderAmount(q, r, delivery)));
    }
  };

  const handleRateChange = (val: string) => {
    setRateRaw(val);
    setRateManual(true);
    const q = Number(qtyRaw.replace(/,/g, "").trim());
    const r = Number(val.replace(/,/g, "").trim());
    const delivery = deliveryOpen
      ? parseDeliveryChargeInput(deliveryRaw)
      : undefined;
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      setAmountRaw(String(computeUdhariOrderAmount(q, r, delivery)));
    }
  };

  const handleAmountChange = (val: string) => {
    setAmountRaw(val);
    const q = Number(qtyRaw.replace(/,/g, "").trim());
    const a = Number(val.replace(/,/g, "").trim());
    const delivery = deliveryOpen
      ? (parseDeliveryChargeInput(deliveryRaw) ?? 0)
      : 0;
    if (Number.isFinite(q) && q > 0 && Number.isFinite(a) && a > delivery) {
      setRateRaw(
        String(Math.round(((a - delivery) / q) * 100) / 100)
      );
    }
  };

  const handleDeliveryChange = (val: string) => {
    setDeliveryRaw(val);
    const q = Number(qtyRaw.replace(/,/g, "").trim());
    const r = Number(rateRaw.replace(/,/g, "").trim());
    const delivery = parseDeliveryChargeInput(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      setAmountRaw(String(computeUdhariOrderAmount(q, r, delivery)));
    }
  };

  const handleToggleDelivery = () => {
    if (deliveryOpen) {
      setDeliveryOpen(false);
      setDeliveryRaw("");
      const q = Number(qtyRaw.replace(/,/g, "").trim());
      const r = Number(rateRaw.replace(/,/g, "").trim());
      if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
        setAmountRaw(String(computeUdhariOrderAmount(q, r, undefined)));
      }
    } else {
      setDeliveryOpen(true);
      requestAnimationFrame(() => deliveryRef.current?.focus());
    }
  };

  const commitOrder = (keepOpenForAnother: boolean) => {
    const customerName = customer.trim();
    if (!customerName) {
      toast.error("Enter a customer name");
      customerRef.current?.focus();
      return;
    }

    const productName = selectedProduct
      ? selectedProduct.name
      : customProductName.trim();
    if (!productName) {
      toast.error("Select or enter a product name");
      customInputRef.current?.focus();
      return;
    }

    const q = Number(qtyRaw.replace(/,/g, "").trim());
    if (!Number.isFinite(q) || q <= 0) {
      toast.error("Enter a valid quantity");
      qtyRef.current?.focus();
      return;
    }

    const r = Number(rateRaw.replace(/,/g, "").trim());
    const a = Number(amountRaw.replace(/,/g, "").trim());
    const delivery = deliveryOpen
      ? parseDeliveryChargeInput(deliveryRaw)
      : undefined;
    const resolvedAmount =
      Number.isFinite(a) && a > 0
        ? Math.round(a * 100) / 100
        : Number.isFinite(r) && r > 0
          ? computeUdhariOrderAmount(q, r, delivery)
          : NaN;

    if (!Number.isFinite(resolvedAmount) || resolvedAmount <= 0) {
      toast.error("Enter a unit rate or total amount");
      return;
    }

    const resolvedRate =
      Number.isFinite(r) && r > 0
        ? Math.round(r * 100) / 100
        : Math.max(
            0,
            Math.round(((resolvedAmount - (delivery ?? 0)) / q) * 100) / 100
          );

    const payload: UdhariOrderPayload = {
      date: orderDate || defaultDate,
      customer: customerName,
      productId: selectedProduct?.id,
      productName,
      quantity: q,
      unit: effectiveUnit,
      piecesPerPacket:
        effectiveUnit === "pkt"
          ? selectedProduct?.piecesPerPacket ?? 2
          : undefined,
      unitRate: resolvedRate,
      ...(delivery !== undefined ? { deliveryCharge: delivery } : {}),
      amount: resolvedAmount,
      note: note.trim() || undefined,
      ...(channelOverride ? { channel: effectiveChannel } : {}),
    };

    if (editOrder) {
      // Payments already allocated (oldest-first) cannot outlive their credit.
      const allocated = Math.round(allocatedAmount * 100) / 100;
      if (!canEditOrderToAmount(allocated, resolvedAmount)) {
        toast.error(
          `Amount ${formatINR(resolvedAmount)} is below ${formatINR(allocated)} already paid on this order`
        );
        return;
      }
      const saved = onUpdateOrder?.(editOrder.id, payload);
      // The page can refuse the edit (a customer whose Khata holds payments
      // cannot be renamed) — keep the sheet open so nothing typed is lost.
      if (saved === false) return;
      onOpenChange(false);
      return;
    }

    onAddOrder(payload);

    onOrderSaved?.(customerName);

    if (keepOpenForAnother) {
      setQtyRaw("");
      setAmountRaw("");
      setDeliveryRaw("");
      setDeliveryOpen(false);
      setNote("");
      setCustomProductName("");
      setRateManual(false);
      if (selectedProduct) {
        applyRememberedRate(customerName, selectedProduct, effectiveUnit, "");
      }
      qtyRef.current?.focus();
    } else {
      onOpenChange(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[440px]"
      >
        <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4">
          <SheetTitle className="pr-8 text-base font-semibold tracking-[-0.015em] text-foreground">
            {isEditMode ? "Edit Udhari Order" : "New Udhari Order"}
          </SheetTitle>
          <SheetDescription className="pr-8 text-xs text-muted-foreground">
            {isEditMode
              ? "Correct this credit order — the Khata updates, cash in hand does not."
              : "Logs credit to customer Khata without changing cash in hand."}
          </SheetDescription>
        </SheetHeader>

        <form
          id="udhari-order-form"
          onSubmit={(e) => {
            e.preventDefault();
            commitOrder(false);
          }}
          className="flex-1 space-y-5 overflow-y-auto overscroll-contain bg-card px-4 py-4 sm:px-5 sm:py-5"
        >
          {/* Customer & Date */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_144px]">
              <div className="relative space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="udhari-sheet-customer"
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
                      ariaLabel="Udhari customer channel"
                    />
                  </div>
                </div>
                <Input
                  id="udhari-sheet-customer"
                  ref={customerRef}
                  value={customer}
                  onClick={() => setCustomerDropdown(true)}
                  onBlur={() =>
                    setTimeout(() => setCustomerDropdown(false), 120)
                  }
                  onChange={(e) => {
                    setCustomer(e.target.value);
                    // The channel follows the name until it is tapped again.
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
                        className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-body-ink transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-muted hover:text-foreground active:scale-[0.97]"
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
                <span className="block text-xs font-medium text-foreground">
                  Date
                </span>
                <Popover open={datePopoverOpen} onOpenChange={setDatePopoverOpen}>
                  <PopoverTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 w-full justify-start gap-2 bg-card px-3 text-base font-normal text-foreground sm:h-9 sm:px-2.5 sm:text-[13px]"
                      >
                        <CalendarDays
                          className="size-3.5 text-muted-foreground"
                          strokeWidth={1.6}
                        />
                        <span className="num-tabular truncate">
                          {formatShortDate(orderDate || defaultDate)}
                        </span>
                      </Button>
                    }
                  />
                  <PopoverContent align="end" className="w-60 space-y-2.5 p-3">
                    <PopoverHeader>
                      <PopoverTitle className="text-xs font-semibold">
                        Order Date
                      </PopoverTitle>
                    </PopoverHeader>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setOrderDate(defaultDate);
                          setDatePopoverOpen(false);
                        }}
                      >
                        Selected day
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setOrderDate(shiftDate(defaultDate, -1));
                          setDatePopoverOpen(false);
                        }}
                      >
                        Previous day
                      </Button>
                    </div>
                    <Input
                      type="date"
                      value={orderDate}
                      max={getTodayISO()}
                      onChange={(e) => {
                        if (e.target.value) {
                          // An order dated in the future would count in Billed
                          // this month while being excluded from Outstanding.
                          setOrderDate(
                            e.target.value > getTodayISO()
                              ? getTodayISO()
                              : e.target.value
                          );
                          setDatePopoverOpen(false);
                        }
                      }}
                      aria-label="Choose order date"
                      className="h-11 bg-card text-base sm:h-8 sm:text-xs"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {frequentCustomerChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {frequentCustomerChips.map((chip) => {
                  const active =
                    customer.trim().toLowerCase() === chip.toLowerCase();
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleSelectCustomer(chip)}
                      className={cn(
                        "inline-flex min-h-10 items-center rounded-full border px-3 py-1.5 text-xs font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1",
                        active
                          ? "border-primary bg-primary-soft text-primary"
                          : "border-input bg-card text-body-ink hover:border-muted-foreground/60 hover:bg-surface-warm hover:text-foreground"
                      )}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            )}

            {lastCustomerOrder && (
              <button
                type="button"
                onClick={handleRepeatLastOrder}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-dashed border-primary/40 bg-primary-soft/50 px-3 py-2 text-left transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-soft active:scale-[0.97]"
              >
                <span className="flex min-w-0 items-center gap-2 text-xs text-body-ink">
                  <RotateCcw
                    className="size-4 shrink-0 text-primary"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    Repeat last: {formatOrderQtyLabel(lastCustomerOrder)} ·{" "}
                    {lastCustomerOrder.productName}
                  </span>
                </span>
                <span className="num-tabular shrink-0 text-xs font-semibold text-primary">
                  {formatINR(lastCustomerOrder.amount)}
                </span>
              </button>
            )}
          </div>

          {/* Product Picker */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-foreground">
              Product
            </span>
            <div className="grid grid-cols-2 gap-2">
              {products.map((prod) => {
                const active = productId === prod.id;
                const displayUnit = prod.defaultUnit;
                const rememberedRate = resolveUnitRate(
                  customer,
                  prod,
                  displayUnit
                );
                const unitSummary = prod.allowedUnits.includes("pkt")
                  ? `${prod.piecesPerPacket ?? 2} pcs/pkt`
                  : prod.allowedUnits.includes("pc") &&
                      prod.allowedUnits.includes("kg")
                    ? "Piece / Kg"
                    : prod.allowedUnits.includes("kg")
                      ? "Kg only"
                      : "Piece only";
                const subLabel =
                  rememberedRate !== null && rememberedRate > 0
                    ? `${formatINR(rememberedRate)}/${displayUnit} · ${unitSummary}`
                    : `${unitSummary} · Enter rate`;

                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => handleSelectProduct(prod)}
                    className={cn(
                      "relative flex min-h-[68px] flex-col items-start rounded-xl border px-3 py-3 text-left transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:min-h-0 sm:rounded-lg sm:px-3 sm:py-2.5",
                      active
                        ? "border-primary bg-primary-soft ring-1 ring-primary/20"
                        : "border-border bg-card hover:border-input hover:bg-surface-warm"
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={cn(
                          "text-[13px] leading-snug",
                          active
                            ? "font-medium text-foreground"
                            : "font-normal text-body-ink"
                        )}
                      >
                        {prod.name}
                      </span>
                      {active && (
                        <Check
                          className="size-3.5 shrink-0 text-primary"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <span className="num-tabular mt-0.5 text-xs text-muted-foreground">
                      {subLabel}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => handleSelectProduct("custom")}
                className={cn(
                  "col-span-2 flex items-center justify-between rounded-lg border border-dashed px-3 py-2 text-left transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97]",
                  productId === "custom"
                    ? "border-primary bg-primary-soft ring-1 ring-primary/20"
                    : "border-border bg-card hover:border-input hover:bg-surface-warm"
                )}
              >
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[13px]",
                    productId === "custom"
                      ? "font-medium text-foreground"
                      : "font-normal text-body-ink"
                  )}
                >
                  <Plus className="size-3.5" strokeWidth={1.6} />
                  <span>Custom item</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  Other product
                </span>
              </button>
            </div>

            {productId === "custom" && (
              <Input
                ref={customInputRef}
                value={customProductName}
                onChange={(e) => setCustomProductName(e.target.value)}
                placeholder="Enter custom item name..."
                aria-label="Custom item name"
                className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
              />
            )}
          </div>

          {/* Quantity, Unit & Pricing */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Quantity &amp; Rate
              </span>

              {selectedProduct && selectedProduct.allowedUnits.length === 1 ? (
                <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  Unit:{" "}
                  {effectiveUnit === "pkt"
                    ? "Packet"
                    : effectiveUnit === "kg"
                      ? "Kg"
                      : "Piece"}
                </span>
              ) : (
                <ToggleGroup
                  value={[effectiveUnit]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (next === "pkt" || next === "pc" || next === "kg") {
                      handleSelectUnit(next);
                    }
                  }}
                  spacing={0}
                  className="rounded-lg bg-muted p-0.5 dark:bg-background"
                  aria-label="Unit"
                >
                  {(selectedProduct
                    ? selectedProduct.allowedUnits
                    : (["pkt", "pc", "kg"] as ProductUnit[])
                  ).map((option) => (
                    <ToggleGroupItem
                      key={option}
                      value={option}
                      className="h-11 rounded-[6px] border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs active:scale-[0.98] sm:h-7"
                    >
                      {option === "pkt"
                        ? selectedProduct
                          ? `Packet (${selectedProduct.piecesPerPacket ?? 2} pcs)`
                          : "Pkt"
                        : option === "pc"
                          ? selectedProduct
                            ? "Piece"
                            : "Pc"
                          : "Kg"}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            </div>

            <div className="grid grid-cols-[1fr_1fr_1.15fr] gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="udhari-sheet-qty"
                  className="block text-[11px] font-medium text-muted-foreground"
                >
                  Qty
                </label>
                <Input
                  id="udhari-sheet-qty"
                  ref={qtyRef}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={qtyRaw}
                  onChange={(e) => handleQtyChange(e.target.value)}
                  placeholder="0"
                  className="num-tabular h-11 bg-card text-right text-base font-semibold sm:h-9 sm:text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="udhari-sheet-rate"
                  className="block text-[11px] font-medium text-muted-foreground"
                >
                  Rate
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                    ₹
                  </span>
                  <Input
                    id="udhari-sheet-rate"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={rateRaw}
                    onChange={(e) => handleRateChange(e.target.value)}
                    placeholder="0"
                    className="num-tabular h-11 bg-card pl-6 text-right text-base sm:h-9 sm:text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="udhari-sheet-total"
                  className="block text-[11px] font-medium text-muted-foreground"
                >
                  Total
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-medium text-foreground">
                    ₹
                  </span>
                  <Input
                    id="udhari-sheet-total"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={amountRaw}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    placeholder="0"
                    className="num-tabular h-11 bg-surface-warm pl-6 text-right text-base font-semibold text-foreground sm:h-9 sm:text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-start gap-2.5">
              <button
                type="button"
                onClick={handleToggleDelivery}
                aria-expanded={deliveryOpen}
                aria-controls={
                  deliveryOpen ? "udhari-sheet-delivery-wrap" : undefined
                }
                className={cn(
                  "h-11 shrink-0 rounded-full border px-3 text-xs font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:h-8 sm:px-2.5",
                  deliveryOpen
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-input bg-card text-body-ink hover:border-muted-foreground/60 hover:bg-surface-warm hover:text-foreground"
                )}
              >
                {deliveryOpen ? "− Delivery" : "+ Delivery"}
              </button>
              {deliveryOpen && (
                <div
                  id="udhari-sheet-delivery-wrap"
                  className="min-w-0 flex-1 space-y-1"
                >
                  <label
                    htmlFor="udhari-sheet-delivery"
                    className="block text-[11px] font-medium text-muted-foreground"
                  >
                    Delivery charge
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                      ₹
                    </span>
                    <Input
                      id="udhari-sheet-delivery"
                      ref={deliveryRef}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={deliveryRaw}
                      onChange={(e) => handleDeliveryChange(e.target.value)}
                      placeholder="0"
                      className="num-tabular h-11 bg-card pl-6 text-right text-base sm:h-8 sm:text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Note */}
          <div className="space-y-1.5">
            <label
              htmlFor="udhari-sheet-note"
              className="block text-xs font-medium text-foreground"
            >
              Note <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              id="udhari-sheet-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Morning delivery, crate details..."
              className="h-11 bg-card text-base sm:h-9 sm:text-xs"
            />
          </div>
          {/* Live Order Summary Preview — calm borderless surface */}
          <div className="flex items-center justify-between rounded-lg border border-border bg-surface-warm px-3.5 py-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">
                {selectedProduct
                  ? selectedProduct.name
                  : customProductName.trim() || "Custom item"}
              </span>
              <span className="text-muted-foreground">
                {customer.trim()
                  ? `${isEditMode ? "Editing" : "Adding to"} ${customer.trim()}'s Khata`
                  : "Enter customer name above"}
              </span>
            </div>
            <CurrencyAmount
              value={Number(amountRaw) > 0 ? Number(amountRaw) : 0}
              className="text-base font-semibold text-udhari"
            />
          </div>
        </form>

        <SheetFooter className="flex-row items-center justify-end gap-2 border-t border-border bg-surface-warm px-4 py-3 sm:px-5 sm:py-3.5">
          {!isEditMode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => commitOrder(true)}
              className="h-11 flex-1 px-3 text-[13px] font-medium text-body-ink hover:bg-muted hover:text-foreground sm:h-9 sm:flex-none sm:text-xs"
            >
              Save &amp; Add Another
            </Button>
          )}
          <Button
            type="submit"
            form="udhari-order-form"
            size="sm"
            className="h-11 flex-1 px-4 text-[13px] font-semibold sm:h-9 sm:flex-none sm:text-xs"
          >
            <Check data-icon="inline-start" />
            <span>{isEditMode ? "Save Changes" : "Save Order"}</span>
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
