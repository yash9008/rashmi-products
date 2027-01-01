"use client";

import * as React from "react";
import { CalendarDays, Check, Plus, RotateCcw, X } from "lucide-react";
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
  composeOrderNoteWithBranch,
  computeUdhariOrderAmount,
  extractOrderBranch,
  formatOrderQtyLabel,
  getCustomerLastDayOrders,
  getRememberedUnitRate,
  normalizeCustomerKey,
  normalizeDeliveryCharge,
  resolveCustomerBranches,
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

function formatQueuedItemSummary(payload: UdhariOrderPayload): string {
  const qtyLabel = formatOrderQtyLabel(payload);
  const ratePart =
    payload.unitRate > 0 ? ` × ${formatINR(payload.unitRate)}` : "";
  const deliveryPart =
    payload.deliveryCharge && payload.deliveryCharge > 0
      ? ` + ${formatINR(payload.deliveryCharge)} delivery`
      : "";
  return `${payload.productName} · ${qtyLabel}${ratePart}${deliveryPart} = ${formatINR(payload.amount)}`;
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
  /** Batch add-mode save. Falls back to calling `onAddOrder` per payload. */
  onAddOrders?: (payloads: UdhariOrderPayload[]) => void;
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
  onAddOrders,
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
  const initialEditNote = editOrder
    ? extractOrderBranch(
        editOrder.note,
        resolveCustomerBranches(editOrder.customer)
      )
    : { branch: null as string | null, restNote: "" };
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
        channel: resolvePartyChannel(
          targetCustomer,
          partyChannels,
          udhariPartyKeys
        ),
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
    [
      partyRates,
      allDays,
      allUdhariOrders,
      products,
      partyChannels,
      udhariPartyKeys,
    ]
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
  const [note, setNote] = React.useState(initialEditNote.restNote);
  const [selectedBranch, setSelectedBranch] = React.useState<string | null>(
    initialEditNote.branch
  );
  const [queuedItems, setQueuedItems] = React.useState<UdhariOrderPayload[]>([]);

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

  const effectiveUnit = unit;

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

  const customerBranches = React.useMemo(
    () => resolveCustomerBranches(customer),
    [customer]
  );

  const lastDayOrders = React.useMemo(() => {
    if (!customer.trim() || isEditMode) return [];
    return getCustomerLastDayOrders(allUdhariOrders, customer);
  }, [allUdhariOrders, customer, isEditMode]);
  const lastDayTotal = React.useMemo(
    () =>
      Math.round(lastDayOrders.reduce((sum, o) => sum + o.amount, 0) * 100) /
      100,
    [lastDayOrders]
  );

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
        setAmountRaw("");
      }
    },
    [deliveryOpen, deliveryRaw, resolveUnitRate]
  );

  React.useEffect(() => {
    if (!open) return;
    // On phones the sheet opens calm at the 1-tap recent-customer chips — never
    // auto-focus a text field (and pop the iOS keyboard) just because it opened.
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 639px)").matches
    ) {
      return;
    }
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
    setSelectedBranch(null);
    setCustomerDropdown(false);
    if (!rateManual && selectedProduct) {
      applyRememberedRate(name, selectedProduct, effectiveUnit, qtyRaw);
    }
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(max-width: 639px)").matches
    ) {
      qtyRef.current?.focus();
    }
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

  const buildPayloadFromOrder = (order: UdhariOrder): UdhariOrderPayload => {
    const matched = order.productId
      ? products.find((p) => p.id === order.productId)
      : undefined;
    const byName =
      matched ??
      products.find(
        (p) =>
          p.name.trim().toLowerCase() ===
          order.productName.trim().toLowerCase()
      );
    const resolvedRate =
      order.unitRate > 0
        ? order.unitRate
        : (resolveUnitRate(customer, byName ?? null, order.unit) ?? 0);
    const deliveryCharge = normalizeDeliveryCharge(order.deliveryCharge);
    const amount =
      order.amount > 0
        ? order.amount
        : computeUdhariOrderAmount(
            order.quantity,
            resolvedRate,
            deliveryCharge
          );
    return {
      date: orderDate || defaultDate,
      customer: customer.trim(),
      ...(order.productId || byName?.id
        ? { productId: order.productId ?? byName?.id }
        : {}),
      productName: order.productName,
      quantity: order.quantity,
      unit: order.unit,
      ...(order.unit === "pkt"
        ? {
            piecesPerPacket:
              order.piecesPerPacket ?? byName?.piecesPerPacket ?? 2,
          }
        : {}),
      unitRate: resolvedRate,
      ...(deliveryCharge !== undefined ? { deliveryCharge } : {}),
      amount,
      ...(order.note ? { note: order.note } : {}),
    };
  };

  const handleRepeatLastOrder = () => {
    if (lastDayOrders.length === 0) return;

    if (lastDayOrders.length >= 2) {
      const payloads = lastDayOrders.map((order) =>
        buildPayloadFromOrder(order)
      );
      setQueuedItems(payloads);
      resetItemFields(customer.trim());
      setSelectedBranch(null);
      requestAnimationFrame(() => qtyRef.current?.focus());
      return;
    }

    const lastCustomerOrder = lastDayOrders[0];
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
      setUnit(lastCustomerOrder.unit);
      setCustomProductName("");
    } else {
      setProductId("custom");
      setCustomProductName(lastCustomerOrder.productName);
    }
    const parsed = extractOrderBranch(
      lastCustomerOrder.note,
      resolveCustomerBranches(lastCustomerOrder.customer)
    );
    setSelectedBranch(parsed.branch);
    setNote(parsed.restNote);
    requestAnimationFrame(() => qtyRef.current?.focus());
  };

  const handleSelectUnit = (nextUnit: ProductUnit) => {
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
    setRateManual(true);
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

  const liveDelivery = deliveryOpen
    ? parseDeliveryChargeInput(deliveryRaw)
    : undefined;
  const liveOrderTotal = (() => {
    const q = Number(qtyRaw.replace(/,/g, "").trim());
    const r = Number(rateRaw.replace(/,/g, "").trim());
    const a = Number(amountRaw.replace(/,/g, "").trim());
    if (Number.isFinite(a) && a > 0) return Math.round(a * 100) / 100;
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      return computeUdhariOrderAmount(q, r, liveDelivery);
    }
    return 0;
  })();
  const liveDeliveryCharge = liveDelivery ?? 0;
  const qtyNumber = Number(qtyRaw.replace(/,/g, "").trim());
  const kgQty =
    effectiveUnit === "kg" && Number.isFinite(qtyNumber) && qtyNumber > 0
      ? Math.round(qtyNumber * 1000) / 1000
      : 0;

  const resolveCurrentPayload = ():
    | { ok: true; payload: UdhariOrderPayload }
    | { ok: false; error: string; focus?: "customer" | "custom" | "qty" } => {
    const customerName = customer.trim();
    if (!customerName) {
      return { ok: false, error: "Enter a customer name", focus: "customer" };
    }

    const productName = selectedProduct
      ? selectedProduct.name
      : customProductName.trim();
    if (!productName) {
      return {
        ok: false,
        error: "Select or enter a product name",
        focus: "custom",
      };
    }

    const q = Number(qtyRaw.replace(/,/g, "").trim());
    if (!Number.isFinite(q) || q <= 0) {
      return { ok: false, error: "Enter a valid quantity", focus: "qty" };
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
      return { ok: false, error: "Enter a unit rate or total amount" };
    }

    const resolvedRate =
      Number.isFinite(r) && r > 0
        ? Math.round(r * 100) / 100
        : Math.max(
            0,
            Math.round(((resolvedAmount - (delivery ?? 0)) / q) * 100) / 100
          );

    const branchForNote =
      selectedBranch && customerBranches.includes(selectedBranch)
        ? selectedBranch
        : null;

    return {
      ok: true,
      payload: {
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
        note: composeOrderNoteWithBranch(branchForNote, note),
        ...(channelOverride ? { channel: effectiveChannel } : {}),
      },
    };
  };

  const focusValidationTarget = (target?: "customer" | "custom" | "qty") => {
    if (target === "customer") customerRef.current?.focus();
    else if (target === "custom") customInputRef.current?.focus();
    else if (target === "qty") qtyRef.current?.focus();
  };

  const resetItemFields = (targetCustomer: string) => {
    const nextProduct = products[0] ?? null;
    setProductId(nextProduct?.id ?? "custom");
    setUnit(nextProduct?.defaultUnit ?? "pkt");
    setCustomProductName("");
    setQtyRaw("");
    setAmountRaw("");
    setDeliveryRaw("");
    setDeliveryOpen(false);
    setNote("");
    setRateManual(false);
    if (nextProduct) {
      const remembered = resolveUnitRate(
        targetCustomer,
        nextProduct,
        nextProduct.defaultUnit
      );
      setRateRaw(
        remembered !== null && remembered > 0 ? String(remembered) : ""
      );
    } else {
      setRateRaw("");
    }
  };

  const applySheetIdentity = (
    payload: UdhariOrderPayload,
    customerName: string
  ): UdhariOrderPayload => ({
    date: orderDate || defaultDate,
    customer: customerName,
    ...(payload.productId ? { productId: payload.productId } : {}),
    productName: payload.productName,
    quantity: payload.quantity,
    unit: payload.unit,
    ...(payload.piecesPerPacket !== undefined
      ? { piecesPerPacket: payload.piecesPerPacket }
      : {}),
    unitRate: payload.unitRate,
    ...(payload.deliveryCharge !== undefined
      ? { deliveryCharge: payload.deliveryCharge }
      : {}),
    amount: payload.amount,
    ...(payload.note ? { note: payload.note } : {}),
    ...(channelOverride ? { channel: effectiveChannel } : {}),
  });

  const handleQueueItem = () => {
    const customerName = customer.trim();
    if (!customerName) {
      toast.error("Enter a customer name");
      customerRef.current?.focus();
      return;
    }
    const resolution = resolveCurrentPayload();
    if (!resolution.ok) {
      toast.error(resolution.error);
      focusValidationTarget(resolution.focus);
      return;
    }
    setQueuedItems((prev) => [...prev, resolution.payload]);
    // Keep Customer, Date, and Channel intact; clear only item fields.
    resetItemFields(customerName);
  };

  const handleRemoveQueuedItem = (index: number) => {
    setQueuedItems((prev) => prev.filter((_, i) => i !== index));
  };

  const commitOrder = (keepOpenForAnother: boolean) => {
    const customerName = customer.trim();
    if (!customerName) {
      toast.error("Enter a customer name");
      customerRef.current?.focus();
      return;
    }

    const resolution = resolveCurrentPayload();
    const resolvedCurrent = resolution.ok ? resolution.payload : null;

    if (editOrder) {
      if (!resolvedCurrent) {
        if (!resolution.ok) {
          toast.error(resolution.error);
          focusValidationTarget(resolution.focus);
        }
        return;
      }
      const payload = resolvedCurrent;
      // Payments already allocated (oldest-first) cannot outlive their credit.
      const allocated = Math.round(allocatedAmount * 100) / 100;
      if (!canEditOrderToAmount(allocated, payload.amount)) {
        toast.error(
          `Amount ${formatINR(payload.amount)} is below ${formatINR(allocated)} already paid on this order`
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

    // Add mode: queued items plus the current item when it is valid. An
    // empty/incomplete composer is ignored when a queue already exists.
    const payloads = queuedItems.map((queued) =>
      applySheetIdentity(queued, customerName)
    );
    if (resolvedCurrent) {
      payloads.push(applySheetIdentity(resolvedCurrent, customerName));
    } else if (payloads.length === 0) {
      if (!resolution.ok) {
        toast.error(resolution.error);
        focusValidationTarget(resolution.focus);
      }
      return;
    }

    if (onAddOrders) {
      onAddOrders(payloads);
    } else {
      for (const payload of payloads) onAddOrder(payload);
    }
    onOrderSaved?.(customerName);

    if (keepOpenForAnother) {
      setQueuedItems([]);
      resetItemFields(customerName);
      qtyRef.current?.focus();
    } else {
      setQueuedItems([]);
      onOpenChange(false);
    }
  };

  const currentResolution = resolveCurrentPayload();
  const liveCurrentPayload = currentResolution.ok
    ? currentResolution.payload
    : null;
  const pendingCount = queuedItems.length + (liveCurrentPayload ? 1 : 0);
  const combinedTotal =
    Math.round(
      [...queuedItems, ...(liveCurrentPayload ? [liveCurrentPayload] : [])].reduce(
        (sum, item) => sum + item.amount,
        0
      ) * 100
    ) / 100;
  const ctaLabel = isEditMode
    ? `Save Changes${liveOrderTotal > 0 ? ` ${formatINR(liveOrderTotal)}` : ""}`
    : queuedItems.length === 0
      ? `Save Order${liveOrderTotal > 0 ? ` ${formatINR(liveOrderTotal)}` : ""}`
      : pendingCount >= 2
        ? `Save ${pendingCount} items · ${formatINR(combinedTotal)}`
        : `Save Order${combinedTotal > 0 ? ` ${formatINR(combinedTotal)}` : ""}`;
  const footerTotal = queuedItems.length > 0 ? combinedTotal : liveOrderTotal;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[440px]"
      >
        <SheetHeader className="shrink-0 border-b border-border bg-surface-warm px-5 py-4">
          <SheetTitle className="pr-12 text-base font-semibold tracking-[-0.015em] text-foreground sm:pr-8">
            {isEditMode ? "Edit Udhari Order" : "New Udhari Order"}
          </SheetTitle>
          {customerBranches.length > 0 && (
            <span className="mt-1 inline-flex w-fit items-center rounded-full border border-udhari/30 bg-udhari-soft px-2.5 py-0.5 text-[11px] leading-tight font-semibold text-udhari">
              {"Monthly Udhari · Won't add to Cash Box"}
            </span>
          )}
          <SheetDescription className="pr-12 text-xs text-muted-foreground sm:pr-8">
            {isEditMode
              ? "Correct this credit order — the Khata updates, cash in hand does not."
              : "Adds credit to Khata — cash in box unchanged."}
          </SheetDescription>
        </SheetHeader>

        <form
          id="udhari-order-form"
          onSubmit={(e) => {
            e.preventDefault();
            commitOrder(false);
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
                      itemClassName="h-11 min-w-[44px] px-3 text-[13px] sm:h-6 sm:min-w-0 sm:px-1.5 sm:text-[11px]"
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
                    setSelectedBranch(null);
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
                        className="min-h-[44px] text-base sm:min-h-0 sm:text-xs"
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
                        className="min-h-[44px] text-base sm:min-h-0 sm:text-xs"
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

            {lastDayOrders.length > 0 && (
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
                    {lastDayOrders.length >= 2
                      ? `Repeat last day (${lastDayOrders.length} items · ${formatINR(lastDayTotal)})`
                      : `Repeat last: ${formatOrderQtyLabel(lastDayOrders[0])} · ${lastDayOrders[0].productName}`}
                  </span>
                </span>
                {lastDayOrders.length === 1 && (
                  <span className="num-tabular shrink-0 text-xs font-semibold text-primary">
                    {formatINR(lastDayOrders[0].amount)}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Branch chips for customers with configured branches (e.g. Yojak Bhide) */}
          {customerBranches.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-medium text-foreground">
                  Branch
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Tap again to clear
                </span>
              </div>
              <div
                role="group"
                aria-label="Branch"
                className="flex flex-wrap items-center gap-1.5"
              >
                {customerBranches.map((branch) => {
                  const active = selectedBranch === branch;
                  return (
                    <button
                      key={branch}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setSelectedBranch((prev) =>
                          prev === branch ? null : branch
                        )
                      }
                      className={cn(
                        "inline-flex min-h-10 items-center rounded-full border px-3 py-1.5 text-xs font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none sm:min-h-0 sm:px-2.5 sm:py-1",
                        active
                          ? "border-primary bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                          : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {branch}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Queued items for this customer & date (add mode only) */}
          {!isEditMode && queuedItems.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  Queued items ({queuedItems.length})
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Same customer &amp; date
                </span>
              </div>
              <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-surface-warm/50">
                {queuedItems.map((queued, index) => {
                  const parsed = extractOrderBranch(
                    queued.note,
                    customerBranches
                  );
                  return (
                    <li
                      key={`${queued.productName}-${index}`}
                      className="flex items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                          {parsed.branch && (
                            <span className="inline-flex shrink-0 items-center rounded-full border border-primary/25 bg-primary-soft/70 px-1.5 py-0.5 text-[10px] leading-none font-medium text-primary">
                              {parsed.branch}
                            </span>
                          )}
                          <span className="num-tabular min-w-0 truncate text-[12px] leading-5 text-body-ink">
                            {formatQueuedItemSummary(queued)}
                          </span>
                        </span>
                        {parsed.restNote && (
                          <span className="truncate text-[11px] leading-4 text-muted-foreground">
                            {parsed.restNote}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveQueuedItem(index)}
                        aria-label={`Remove ${queued.productName}`}
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-expense-soft hover:text-expense active:scale-[0.97] motion-reduce:transition-none sm:size-7"
                      >
                        <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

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
                const unitSummary = "Pkt · Pc · Kg";
                const subLabel =
                  rememberedRate !== null && rememberedRate > 0
                    ? `${formatINR(rememberedRate)}/${displayUnit} · ${unitSummary}`
                    : `${unitSummary} · Enter rate`;

                return (
                  <button
                    key={prod.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectProduct(prod)}
                    className={cn(
                      "relative flex min-h-[68px] flex-col items-start rounded-lg border px-3 py-3 text-left transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:min-h-0 sm:px-3 sm:py-2.5",
                      active
                        ? "border-primary bg-primary-soft/60"
                        : "border-border/80 bg-surface-warm/60 hover:bg-surface-warm"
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
                aria-pressed={productId === "custom"}
                onClick={() => handleSelectProduct("custom")}
                className={cn(
                  "col-span-2 flex min-h-[44px] items-center justify-between rounded-lg border border-dashed px-3 py-2 text-left transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none sm:min-h-0",
                  productId === "custom"
                    ? "border-primary bg-primary-soft/60"
                    : "border-border/80 bg-surface-warm/60 hover:bg-surface-warm"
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
                {ALL_UNITS.map((option) => (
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

            {effectiveUnit === "kg" && (
              <div
                role="group"
                aria-label="Quick weight"
                className="flex flex-wrap items-center gap-1.5"
              >
                {QUICK_KG_WEIGHTS.map((weight) => {
                  const active = Math.abs(kgQty - weight.value) < 1e-9;
                  return (
                    <button
                      key={weight.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleQtyChange(String(weight.value))}
                      className={cn(
                        "num-tabular inline-flex min-h-[38px] items-center justify-center rounded-full border px-3.5 text-xs font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
                        active
                          ? "border-primary bg-primary-soft text-primary"
                          : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {weight.label}
                    </button>
                  );
                })}
                {kgQty > 0 && (
                  <span className="num-tabular ml-auto text-[11px] text-muted-foreground">
                    {formatKgDisplay(kgQty)}
                  </span>
                )}
              </div>
            )}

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
                    ? "border-primary/40 bg-primary-soft text-primary"
                    : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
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

          {!isEditMode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleQueueItem}
              className="h-11 min-h-[44px] w-full border-border bg-card text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-9 sm:min-h-0 sm:text-xs"
            >
              <Plus data-icon="inline-start" strokeWidth={1.6} />
              <span>Add another item</span>
            </Button>
          )}

          {/* Live Order Summary Preview — calm borderless surface */}
          <div className="hidden items-center justify-between rounded-lg border border-border bg-surface-warm px-3.5 py-3 text-xs sm:flex">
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

        <SheetFooter className="shrink-0 gap-2 border-t border-border bg-card/95 px-4 pt-3 pb-3 backdrop-blur-md sm:flex-row sm:items-center sm:justify-end sm:bg-surface-warm sm:px-5 sm:py-3.5 sm:pb-4 sm:backdrop-blur-none">
          {/* Mobile live total row sits inside the shrink-0 bar so iOS keyboard never buries it */}
          <div className="flex items-center justify-between gap-3 sm:hidden">
            <div className="min-w-0">
              <span className="metric-label block">Order total</span>
              <span className="num-tabular mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                {queuedItems.length > 0
                  ? `${queuedItems.length} queued${liveCurrentPayload ? " + current item" : ""}`
                  : liveDeliveryCharge > 0
                    ? `Includes ${formatINR(liveDeliveryCharge)} delivery`
                    : customer.trim()
                      ? `${isEditMode ? "Editing" : "Adding to"} ${customer.trim()}'s Khata`
                      : "Enter customer above"}
              </span>
            </div>
            <CurrencyAmount
              value={footerTotal}
              variant="hero"
              className="shrink-0 text-[24px] leading-none font-semibold tracking-[-0.02em] text-udhari"
            />
          </div>

          <div className="flex items-center gap-2 sm:contents">
            {!isEditMode && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => commitOrder(true)}
                aria-label="Save and add another order"
                className="h-11 min-h-[44px] flex-1 px-2.5 text-xs font-medium text-body-ink hover:bg-muted hover:text-foreground sm:h-9 sm:min-h-0 sm:flex-none sm:px-3 sm:text-xs"
              >
                <span className="sm:hidden">Save &amp; Add</span>
                <span className="hidden sm:inline">Save &amp; Add Another</span>
              </Button>
            )}
            <Button
              type="submit"
              form="udhari-order-form"
              size="sm"
              className="h-12 min-h-[48px] flex-[1.4] px-3 text-[13px] font-semibold sm:h-9 sm:min-h-0 sm:flex-none sm:px-4 sm:text-xs"
            >
              <Check data-icon="inline-start" />
              <span className="truncate">{ctaLabel}</span>
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
