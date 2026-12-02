"use client";

import * as React from "react";
import { Check, Plus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatINR } from "@/lib/format";
import { getRememberedUnitRate } from "@/lib/udhari";
import {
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
  amount: number;
  note?: string;
}

interface UdhariOrderSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDate: string;
  initialCustomer?: string;
  products: ProductItem[];
  knownUdhariCustomers: string[];
  knownIncomeParties: string[];
  allUdhariOrders: UdhariOrder[];
  onAddOrder: (payload: UdhariOrderPayload) => void;
  onOrderSaved?: (customer: string) => void;
}

export function UdhariOrderSheet({
  open,
  onOpenChange,
  defaultDate,
  initialCustomer,
  products,
  knownUdhariCustomers,
  knownIncomeParties,
  allUdhariOrders,
  onAddOrder,
  onOrderSaved,
}: UdhariOrderSheetProps) {
  const initialTrimmedCustomer = initialCustomer?.trim() ?? "";
  const firstProduct = products[0] ?? null;
  const initialRate = firstProduct
    ? getRememberedUnitRate(
        allUdhariOrders,
        products,
        initialTrimmedCustomer,
        firstProduct.id,
        firstProduct.defaultUnit
      )
    : null;

  const [customer, setCustomer] = React.useState(initialTrimmedCustomer);
  const [customerDropdown, setCustomerDropdown] = React.useState(false);
  const [orderDate, setOrderDate] = React.useState(defaultDate);
  const [productId, setProductId] = React.useState<string>(
    () => firstProduct?.id ?? "custom"
  );
  const [customProductName, setCustomProductName] = React.useState("");
  const [qtyRaw, setQtyRaw] = React.useState("");
  const [unit, setUnit] = React.useState<ProductUnit>(
    () => firstProduct?.defaultUnit ?? "pkt"
  );
  const [rateRaw, setRateRaw] = React.useState(() =>
    initialRate !== null && initialRate > 0 ? String(initialRate) : ""
  );
  const [rateManual, setRateManual] = React.useState(false);
  const [amountRaw, setAmountRaw] = React.useState("");
  const [note, setNote] = React.useState("");

  const customerRef = React.useRef<HTMLInputElement>(null);
  const qtyRef = React.useRef<HTMLInputElement>(null);
  const customInputRef = React.useRef<HTMLInputElement>(null);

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

  const frequentCustomerChips = React.useMemo(
    () => allCustomerSuggestions.slice(0, 4),
    [allCustomerSuggestions]
  );

  const applyRememberedRate = React.useCallback(
    (
      targetCustomer: string,
      targetProduct: ProductItem | null,
      targetUnit: ProductUnit,
      qtyStr: string
    ) => {
      if (!targetProduct) return;
      const remembered = getRememberedUnitRate(
        allUdhariOrders,
        products,
        targetCustomer,
        targetProduct.id,
        targetUnit
      );
      if (remembered !== null && remembered > 0) {
        setRateRaw(String(remembered));
        const q = Number(qtyStr.replace(/,/g, "").trim());
        if (Number.isFinite(q) && q > 0) {
          setAmountRaw(String(Math.round(q * remembered * 100) / 100));
        }
      } else {
        setRateRaw("");
      }
    },
    [allUdhariOrders, products]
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
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      setAmountRaw(String(Math.round(q * r * 100) / 100));
    }
  };

  const handleRateChange = (val: string) => {
    setRateRaw(val);
    setRateManual(true);
    const q = Number(qtyRaw.replace(/,/g, "").trim());
    const r = Number(val.replace(/,/g, "").trim());
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      setAmountRaw(String(Math.round(q * r * 100) / 100));
    }
  };

  const handleAmountChange = (val: string) => {
    setAmountRaw(val);
    const q = Number(qtyRaw.replace(/,/g, "").trim());
    const a = Number(val.replace(/,/g, "").trim());
    if (Number.isFinite(q) && q > 0 && Number.isFinite(a) && a > 0) {
      setRateRaw(String(Math.round((a / q) * 100) / 100));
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
    const resolvedAmount =
      Number.isFinite(a) && a > 0
        ? Math.round(a * 100) / 100
        : Number.isFinite(r) && r > 0
          ? Math.round(q * r * 100) / 100
          : NaN;

    if (!Number.isFinite(resolvedAmount) || resolvedAmount <= 0) {
      toast.error("Enter a unit rate or total amount");
      return;
    }

    const resolvedRate =
      Number.isFinite(r) && r > 0
        ? Math.round(r * 100) / 100
        : Math.round((resolvedAmount / q) * 100) / 100;

    onAddOrder({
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
      amount: resolvedAmount,
      note: note.trim() || undefined,
    });

    onOrderSaved?.(customerName);

    if (keepOpenForAnother) {
      setQtyRaw("");
      setAmountRaw("");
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
        className="flex h-full w-full flex-col gap-0 p-0 data-[side=right]:sm:max-w-[460px]"
      >
        <SheetHeader className="border-b border-border bg-card px-5 py-4">
          <SheetTitle className="text-base font-semibold text-foreground">
            New Udhari Order
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Logs credit to customer Khata without changing cash in hand.
          </SheetDescription>
        </SheetHeader>

        <form
          id="udhari-order-form"
          onSubmit={(e) => {
            e.preventDefault();
            commitOrder(false);
          }}
          className="flex-1 space-y-5 overflow-y-auto bg-background/60 px-5 py-5"
        >
          {/* Customer & Date */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_144px]">
              <div className="relative space-y-1.5">
                <label
                  htmlFor="udhari-sheet-customer"
                  className="block text-xs font-medium text-foreground"
                >
                  Customer
                </label>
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
                    setCustomerDropdown(true);
                  }}
                  placeholder="Customer or shop..."
                  className="h-9 bg-card text-[13px]"
                />
                {customerDropdown && filteredCustomerOptions.length > 0 && (
                  <div
                    role="listbox"
                    className="absolute top-full left-0 z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md"
                  >
                    {filteredCustomerOptions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectCustomer(opt);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-body-ink hover:bg-muted"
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
                  htmlFor="udhari-sheet-date"
                  className="block text-xs font-medium text-foreground"
                >
                  Date
                </label>
                <Input
                  id="udhari-sheet-date"
                  type="date"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="h-9 bg-card text-xs"
                />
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
                        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-card text-body-ink hover:border-input hover:text-foreground"
                      )}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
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
                const rememberedRate = getRememberedUnitRate(
                  allUdhariOrders,
                  products,
                  customer,
                  prod.id,
                  displayUnit
                );
                const subLabel =
                  rememberedRate !== null && rememberedRate > 0
                    ? `${formatINR(rememberedRate)} / ${displayUnit}`
                    : prod.allowedUnits.includes("pkt")
                      ? `${prod.piecesPerPacket ?? 2} pcs / pkt`
                      : "Piece only";

                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => handleSelectProduct(prod)}
                    className={cn(
                      "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors",
                      active
                        ? "border-foreground bg-card ring-1 ring-foreground/15"
                        : "border-border bg-card/70 hover:border-input hover:bg-card"
                    )}
                  >
                    <span
                      className={cn(
                        "text-[13px] leading-snug",
                        active
                          ? "font-semibold text-foreground"
                          : "font-medium text-body-ink"
                      )}
                    >
                      {prod.name}
                    </span>
                    <span className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                      {subLabel}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => handleSelectProduct("custom")}
                className={cn(
                  "flex flex-col items-start justify-center rounded-lg border border-dashed px-3 py-2 text-left transition-colors",
                  productId === "custom"
                    ? "border-foreground bg-card ring-1 ring-foreground/15"
                    : "border-border bg-card/50 hover:border-input hover:bg-card"
                )}
              >
                <span
                  className={cn(
                    "inline-flex items-center gap-1 text-[13px]",
                    productId === "custom"
                      ? "font-semibold text-foreground"
                      : "font-medium text-body-ink"
                  )}
                >
                  <Plus className="size-3.5" />
                  <span>Custom item</span>
                </span>
                <span className="mt-0.5 text-[11px] text-muted-foreground">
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
                className="h-9 bg-card text-[13px]"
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
                  Unit: Piece
                </span>
              ) : (
                <ToggleGroup
                  value={[effectiveUnit]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (next === "pkt" || next === "pc") {
                      handleSelectUnit(next);
                    }
                  }}
                  spacing={0}
                  className="rounded-lg bg-muted p-0.5"
                  aria-label="Unit"
                >
                  <ToggleGroupItem
                    value="pkt"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                  >
                    Packet ({selectedProduct?.piecesPerPacket ?? 2} pcs)
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="pc"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                  >
                    Piece
                  </ToggleGroupItem>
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
                  className="num-tabular h-9 bg-card text-right text-sm font-semibold"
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
                    className="num-tabular h-9 bg-card pl-6 text-right text-sm"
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
                    className="num-tabular h-9 bg-muted/40 pl-6 text-right text-sm font-semibold text-foreground"
                  />
                </div>
              </div>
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
              className="h-9 bg-card text-xs"
            />
          </div>
        </form>

        <SheetFooter className="flex-row items-center justify-end gap-2 border-t border-border bg-card px-5 py-3.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => commitOrder(true)}
            className="h-9 px-3 text-xs font-medium"
          >
            Save &amp; Add Another
          </Button>
          <Button
            type="submit"
            form="udhari-order-form"
            size="sm"
            className="h-9 px-4 text-xs font-medium"
          >
            <Check data-icon="inline-start" />
            <span>Save Order</span>
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
