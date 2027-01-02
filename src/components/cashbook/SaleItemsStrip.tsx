"use client";

import * as React from "react";
import { Check, ChevronRight, Package, Plus, RotateCcw, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  computeDraftLineAmount,
  findLastSaleItemsForParty,
  findLastUdhariDaySaleItems,
  findProductForItem,
  parseNumericInput,
  roundDraftQuantity,
} from "@/components/mobile-cashbook-helpers";
import { usePartyChannelControls } from "@/components/cashbook/controls";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/format";
import { resolvePartyChannel } from "@/lib/party-channels";
import {
  formatSaleLineItemSummary,
  resolvePartyProductRate,
  sumSaleLineItems,
} from "@/lib/party-rates";
import { partitionDailyProducts } from "@/lib/product-order";
import type {
  DayRecord,
  PartyRateMap,
  ProductItem,
  ProductUnit,
  SaleLineItem,
  UdhariOrder,
} from "@/types/ledger";

interface ComposeItemDraft {
  qty: string;
  unit: ProductUnit;
  /** Once true, the rate input keeps the operator's typed value. */
  rateManual: boolean;
  rate: string;
}

function buildInitialItemDraft(
  initialItems: SaleLineItem[] | undefined,
  products: ProductItem[]
): { draft: Record<string, ComposeItemDraft>; unmatched: SaleLineItem[] } {
  const draft: Record<string, ComposeItemDraft> = {};
  const unmatched: SaleLineItem[] = [];
  for (const item of initialItems ?? []) {
    if (!item) continue;
    const product = findProductForItem(item, products);
    if (product && !draft[product.id]) {
      draft[product.id] = {
        qty: String(item.quantity),
        unit: item.unit,
        rateManual: true,
        rate: String(item.unitRate),
      };
    } else {
      unmatched.push(item);
    }
  }
  return { draft, unmatched };
}

function unitCueLabel(product: ProductItem, unit: ProductUnit): string {
  if (unit === "pkt") return `pkt (${product.piecesPerPacket ?? 2} pcs)`;
  if (unit === "pc") return "pc";
  return "kg";
}

interface SaleItemsStripProps {
  party: string;
  products: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  /** Branch selected in native Udhari mode — makes "Repeat last" branch-aware. */
  udhariBranch?: string | null;
  initialItems?: SaleLineItem[];
  onItemsChange: (items: SaleLineItem[]) => void;
  onOpenShopRates?: (party?: string) => void;
  onEnter?: (items?: SaleLineItem[]) => void;
  /** Focus the first product's quantity when the strip opens from party pick. */
  autoFocusFirstQty?: boolean;
  /** Mobile composer already renders its own Items summary above the strip. */
  hideHeaderOnMobile?: boolean;
  /** Manual amount override in the composer: rendered inside the strip footer. */
  overrideSummary?: {
    itemsTotal: number;
    paid: number;
    onMatch: () => void;
  } | null;
}

export function SaleItemsStrip({
  party,
  products,
  partyRates,
  allDays,
  allUdhariOrders,
  udhariBranch,
  initialItems,
  onItemsChange,
  onOpenShopRates,
  onEnter,
  autoFocusFirstQty = false,
  hideHeaderOnMobile = false,
  overrideSummary,
}: SaleItemsStripProps) {
  const firstQtyRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (autoFocusFirstQty) {
      firstQtyRef.current?.focus();
    }
  }, [autoFocusFirstQty]);
  const initialSeed = React.useMemo(
    () => buildInitialItemDraft(initialItems, products),
    // Seed only on mount; edits flow outward through `onItemsChange`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const { partyChannels, udhariPartyKeys } = usePartyChannelControls();
  const [draft, setDraft] = React.useState<Record<string, ComposeItemDraft>>(
    initialSeed.draft
  );
  const [unmatched, setUnmatched] = React.useState<SaleLineItem[]>(
    initialSeed.unmatched
  );
  const [extraIds, setExtraIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [moreOpen, setMoreOpen] = React.useState(false);

  const lastOrderItems = React.useMemo(() => {
    if (udhariBranch) {
      const branchItems = findLastUdhariDaySaleItems(
        party,
        udhariBranch,
        allUdhariOrders
      );
      if (branchItems.length > 0) return branchItems;
    }
    return findLastSaleItemsForParty(party, allDays, allUdhariOrders);
  }, [party, allDays, allUdhariOrders, udhariBranch]);

  const { daily, extras } = React.useMemo(
    () => partitionDailyProducts(products),
    [products]
  );
  const orderedProducts = React.useMemo(
    () => [...daily, ...extras],
    [daily, extras]
  );
  const shownProducts = React.useMemo(
    () => [...daily, ...extras.filter((p) => extraIds.has(p.id))],
    [daily, extras, extraIds]
  );

  const resolvedRates = React.useMemo(() => {
    const map: Record<string, { rate: string; source: string }> = {};
    const channel = resolvePartyChannel(party, partyChannels, udhariPartyKeys);
    for (const product of orderedProducts) {
      const unit = draft[product.id]?.unit ?? product.defaultUnit;
      const resolved = resolvePartyProductRate({
        party,
        product,
        unit,
        channel,
        partyRates,
        days: allDays,
        udhariOrders: allUdhariOrders,
      });
      map[product.id] = {
        rate:
          resolved.rate !== undefined && resolved.rate > 0
            ? String(resolved.rate)
            : "",
        source: resolved.source,
      };
    }
    return map;
  }, [
    orderedProducts,
    draft,
    party,
    partyRates,
    allDays,
    allUdhariOrders,
    partyChannels,
    udhariPartyKeys,
  ]);

  const activeItems = React.useMemo(() => {
    const items: SaleLineItem[] = [];
    for (const product of orderedProducts) {
      const d = draft[product.id];
      if (!d) continue;
      const qtyNum = parseNumericInput(d.qty);
      if (qtyNum === null || qtyNum <= 0) continue;
      const rateRaw = d.rateManual
        ? d.rate
        : (resolvedRates[product.id]?.rate ?? "");
      const rateNum = parseNumericInput(rateRaw);
      if (rateNum === null || rateNum < 0) continue;
      const unit = product.allowedUnits.includes(d.unit)
        ? d.unit
        : product.defaultUnit;
      const quantity = roundDraftQuantity(qtyNum, unit);
      if (!(quantity > 0)) continue;
      const unitRate = Math.round(rateNum * 100) / 100;
      const amount = computeDraftLineAmount(quantity, unitRate);
      items.push({
        productId: product.id,
        productName: product.name,
        quantity,
        unit,
        ...(unit === "pkt"
          ? { piecesPerPacket: product.piecesPerPacket ?? 2 }
          : {}),
        unitRate,
        amount,
      });
    }
    return [...items, ...unmatched];
  }, [draft, orderedProducts, resolvedRates, unmatched]);

  const itemsSignature = React.useMemo(
    () => JSON.stringify(activeItems),
    [activeItems]
  );
  const onItemsChangeRef = React.useRef(onItemsChange);
  React.useEffect(() => {
    onItemsChangeRef.current = onItemsChange;
  }, [onItemsChange]);
  const lastSignatureRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (lastSignatureRef.current === itemsSignature) return;
    lastSignatureRef.current = itemsSignature;
    onItemsChangeRef.current(activeItems);
  }, [itemsSignature, activeItems]);

  const ensureDraft = (
    prev: Record<string, ComposeItemDraft>,
    product: ProductItem
  ): ComposeItemDraft =>
    prev[product.id] ?? {
      qty: "",
      unit: product.defaultUnit,
      rateManual: false,
      rate: "",
    };

  const updateQty = (product: ProductItem, qty: string) => {
    setDraft((prev) => ({
      ...prev,
      [product.id]: { ...ensureDraft(prev, product), qty },
    }));
  };

  const updateRate = (product: ProductItem, rate: string) => {
    setDraft((prev) => ({
      ...prev,
      [product.id]: {
        ...ensureDraft(prev, product),
        rate,
        rateManual: true,
      },
    }));
  };

  const updateUnit = (product: ProductItem, unit: ProductUnit) => {
    setDraft((prev) => ({
      ...prev,
      [product.id]: {
        ...ensureDraft(prev, product),
        unit,
        rateManual: false,
        rate: "",
      },
    }));
  };

  const addExtra = (productId: string) => {
    setExtraIds((prev) => {
      const next = new Set(prev);
      next.add(productId);
      return next;
    });
    setMoreOpen(false);
  };

  const removeExtraRow = (productId: string) => {
    setExtraIds((prev) => {
      const next = new Set(prev);
      next.delete(productId);
      return next;
    });
    setDraft((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const applyLastOrder = () => {
    if (lastOrderItems.length === 0) return;
    const nextDraft: Record<string, ComposeItemDraft> = {};
    const nextUnmatched: SaleLineItem[] = [];
    const nextExtraIds = new Set<string>();
    for (const item of lastOrderItems) {
      const product = findProductForItem(item, products);
      if (!product || nextDraft[product.id]) {
        if (!product) nextUnmatched.push(item);
        continue;
      }
      const unit = product.allowedUnits.includes(item.unit)
        ? item.unit
        : product.defaultUnit;
      nextDraft[product.id] = {
        qty: String(item.quantity),
        unit,
        rateManual: true,
        rate: String(item.unitRate),
      };
      if (extras.some((p) => p.id === product.id)) {
        nextExtraIds.add(product.id);
      }
    }
    setDraft(nextDraft);
    setUnmatched(nextUnmatched);
    setExtraIds(nextExtraIds);
    setMoreOpen(nextExtraIds.size > 0);
  };

  const clearItems = () => {
    setDraft({});
    setUnmatched([]);
    setExtraIds(new Set());
    setMoreOpen(false);
  };

  const activeTotal = React.useMemo(
    () => sumSaleLineItems(activeItems),
    [activeItems]
  );

  const activeQtySummary = React.useMemo(() => {
    const totals = new Map<ProductUnit, number>();
    for (const item of activeItems) {
      totals.set(item.unit, (totals.get(item.unit) ?? 0) + item.quantity);
    }
    const parts: string[] = [];
    for (const unit of ["pkt", "pc", "kg"] as ProductUnit[]) {
      const qty = totals.get(unit);
      if (qty === undefined) continue;
      const rounded = Math.round(qty * 1000) / 1000;
      if (rounded > 0) parts.push(`${rounded} ${unit}`);
    }
    return parts.join(" · ");
  }, [activeItems]);

  const spinnerlessNumberClass =
    "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div
        className={cn(
          "items-center justify-between gap-2 border-b border-border bg-surface-warm px-2.5 py-1.5 sm:flex sm:px-3",
          hideHeaderOnMobile ? "hidden" : "flex"
        )}
      >
        <span className="text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
          Products
        </span>
        <button
          type="button"
          onClick={() => onOpenShopRates?.(party.trim() || undefined)}
          className="text-[11px] font-medium text-primary underline-offset-2 hover:underline"
        >
          Shop rates
        </button>
      </div>

      {lastOrderItems.length > 0 && (
        <button
          type="button"
          onClick={applyLastOrder}
          className="flex min-h-10 w-full items-center justify-between gap-2 border-b border-border bg-primary-soft/40 px-3 py-2 text-left transition-colors hover:bg-primary-soft/70"
        >
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            <RotateCcw
              className="size-3.5 shrink-0 text-primary"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="truncate">
              Last for {party.trim()}: {formatSaleLineItemSummary(lastOrderItems)}
            </span>
          </span>
          <span className="shrink-0 rounded-full border border-primary/30 bg-card px-2.5 py-1 text-[10px] font-semibold text-primary">
            Repeat
          </span>
        </button>
      )}

      <div className="hidden grid-cols-[minmax(0,1fr)_auto_68px_84px_76px] items-center gap-2 border-b border-border/70 bg-surface-warm/50 px-3 py-1.5 text-[10px] font-medium tracking-[0.04em] text-muted-foreground uppercase sm:grid">
        <span>Product</span>
        <span className="w-[72px]">Unit</span>
        <span className="text-right">Qty</span>
        <span className="text-right">Rate</span>
        <span className="text-right">Total</span>
      </div>

      <ul className="divide-y divide-border">
        {shownProducts.map((product, productIndex) => {
          const d = draft[product.id];
          const unit =
            d?.unit && product.allowedUnits.includes(d.unit)
              ? d.unit
              : product.defaultUnit;
          const resolved = resolvedRates[product.id];
          const rateValue = d?.rateManual ? d.rate : (resolved?.rate ?? "");
          const qtyValue = d?.qty ?? "";
          const qtyNum = parseNumericInput(qtyValue);
          const rateNum = parseNumericInput(rateValue);
          const isExtra = extras.some((p) => p.id === product.id);
          const roundedQty = qtyNum !== null ? roundDraftQuantity(qtyNum, unit) : 0;
          const isActive = roundedQty > 0;

          let lineAmount: number | null = null;
          if (
            qtyNum !== null &&
            qtyNum > 0 &&
            rateNum !== null &&
            rateNum >= 0 &&
            roundedQty > 0
          ) {
            lineAmount = computeDraftLineAmount(roundedQty, rateNum);
          }

          return (
            <li
              key={product.id}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-2.5 transition-colors sm:grid-cols-[minmax(0,1fr)_auto_68px_84px_76px] sm:gap-y-0 sm:py-2",
                isActive
                  ? "bg-primary-soft/45 dark:bg-primary-soft/30"
                  : "bg-card"
              )}
            >
              <div className="flex min-w-0 items-center gap-1.5">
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
                {isExtra && (
                  <button
                    type="button"
                    onClick={() => removeExtraRow(product.id)}
                    aria-label={`Remove ${product.name} from this entry`}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-6 sm:w-6"
                  >
                    <X className="size-3.5" strokeWidth={1.6} />
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center justify-end sm:hidden">
                {lineAmount !== null ? (
                  <CurrencyAmount
                    value={lineAmount}
                    className="text-[13px] font-semibold text-income"
                  />
                ) : isActive ? (
                  <span className="num-tabular text-[11px] text-muted-foreground">
                    —
                  </span>
                ) : (
                  <span className="text-[10px] font-medium text-muted-foreground">
                    {unitCueLabel(product, unit)}
                  </span>
                )}
              </div>

              <div className="col-span-2 flex min-w-0 items-center gap-2 sm:contents">
                {product.allowedUnits.length > 1 ? (
                  <div
                    role="group"
                    aria-label={`${product.name} unit`}
                    className="inline-flex shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background sm:w-[72px]"
                  >
                    {product.allowedUnits.map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={unit === option}
                        onClick={() => updateUnit(product, option)}
                        className={cn(
                          "h-11 min-w-11 flex-1 rounded-sm px-2.5 text-xs font-medium transition-colors sm:h-6 sm:min-w-0 sm:px-0.5 sm:text-[11px]",
                          unit === option
                            ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {option === "pkt"
                          ? "pkt"
                          : option === "pc"
                            ? "pc"
                            : "kg"}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="hidden h-6 w-[72px] shrink-0 items-center justify-center rounded-md bg-muted px-0.5 text-[10px] font-medium whitespace-nowrap text-muted-foreground sm:inline-flex">
                    {unitCueLabel(product, unit)}
                  </span>
                )}

                <div className="flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-input bg-card transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 sm:contents">
                  <input
                    ref={
                      productIndex === 0 && autoFocusFirstQty
                        ? firstQtyRef
                        : undefined
                    }
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={qtyValue}
                    onChange={(e) => updateQty(product, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        onItemsChangeRef.current(activeItems);
                        onEnter?.(activeItems);
                      }
                    }}
                    placeholder="0"
                    aria-label={`${product.name} quantity`}
                    className={cn(
                      "num-tabular h-11 min-w-0 flex-1 bg-transparent px-2.5 text-right text-base text-foreground outline-none placeholder:text-muted-foreground sm:h-8 sm:w-full sm:rounded-lg sm:border sm:border-input sm:bg-card sm:px-2 sm:text-xs sm:focus-visible:border-primary sm:focus-visible:ring-2 sm:focus-visible:ring-primary/15",
                      spinnerlessNumberClass
                    )}
                  />

                  <label className="flex h-11 w-24 shrink-0 items-center gap-0.5 border-l border-border bg-muted/50 pl-1.5 pr-2 focus-within:bg-card sm:h-8 sm:w-full sm:gap-0 sm:rounded-lg sm:border sm:border-transparent sm:bg-muted/60 sm:px-1.5 sm:focus-within:border-primary sm:focus-within:bg-card sm:focus-within:ring-2 sm:focus-within:ring-primary/15 sm:hover:border-input">
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-[10px] font-medium text-muted-foreground"
                    >
                      @₹
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={rateValue}
                      onChange={(e) => updateRate(product, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          onItemsChangeRef.current(activeItems);
                          onEnter?.(activeItems);
                        }
                      }}
                      placeholder="0"
                      aria-label={`${product.name} rate per ${unit}`}
                      className={cn(
                        "num-tabular h-11 w-full min-w-0 bg-transparent text-right text-base text-foreground outline-none placeholder:text-muted-foreground sm:h-full sm:text-xs",
                        spinnerlessNumberClass
                      )}
                    />
                  </label>
                </div>
              </div>

              <div className="hidden items-center justify-end sm:flex">
                {lineAmount !== null && isActive ? (
                  <CurrencyAmount
                    value={lineAmount}
                    className="text-xs font-semibold text-income"
                  />
                ) : (
                  <span className="num-tabular text-xs text-muted-foreground">
                    —
                  </span>
                )}
              </div>
            </li>
          );
        })}

        {unmatched.length > 0 && (
          <li className="flex flex-col gap-1 px-2.5 py-2 sm:px-3">
            {unmatched.map((item, idx) => (
              <div
                key={`${item.productName}-${idx}`}
                className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
              >
                <span className="truncate">
                  {formatSaleLineItemSummary([item])}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <CurrencyAmount
                    value={item.amount}
                    className="text-xs text-muted-foreground"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${item.productName}`}
                    onClick={() =>
                      setUnmatched((prev) =>
                        prev.filter((_, i) => i !== idx)
                      )
                    }
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:h-6 sm:w-6"
                  >
                    <X className="size-3.5" strokeWidth={1.6} />
                  </button>
                </span>
              </div>
            ))}
          </li>
        )}
      </ul>

      {activeItems.length > 0 && (
        <div className="border-t border-border bg-surface-warm px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="num-tabular text-[11px] text-muted-foreground">
              {activeItems.length}{" "}
              {activeItems.length === 1 ? "item" : "items"}
              {activeQtySummary ? ` · ${activeQtySummary}` : ""}
            </span>
            <div className="flex items-center gap-2">
              <span className="flex items-baseline gap-1 text-[11px] font-medium text-foreground">
                <span className="font-normal text-muted-foreground">Total</span>
                <CurrencyAmount
                  value={activeTotal}
                  className="text-xs font-semibold text-income"
                />
              </span>
              <button
                type="button"
                onClick={clearItems}
                className="inline-flex h-11 items-center rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-6"
              >
                Clear
              </button>
            </div>
          </div>
          {overrideSummary && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-1.5">
              <span className="num-tabular truncate text-[11px] text-muted-foreground">
                Items {formatINR(overrideSummary.itemsTotal)} · Paid{" "}
                {formatINR(overrideSummary.paid)}
              </span>
              <button
                type="button"
                onClick={overrideSummary.onMatch}
                className="inline-flex h-11 shrink-0 items-center rounded-full border border-primary/30 bg-primary-soft px-2.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/15 sm:h-6 sm:px-2"
              >
                Match {formatINR(overrideSummary.itemsTotal)}
              </button>
            </div>
          )}
        </div>
      )}

      {extras.length > 0 && (
        <div className="border-t border-border bg-surface-warm/60 px-2.5 py-1.5 sm:px-3">
          {moreOpen && (
            <div className="flex flex-wrap gap-1.5 pb-1.5">
              {extras.map((product) => {
                const shown = extraIds.has(product.id);
                return (
                  <button
                    key={product.id}
                    type="button"
                    aria-pressed={shown}
                    onClick={() => {
                      if (shown) removeExtraRow(product.id);
                      else addExtra(product.id);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      shown
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                    )}
                  >
                    {shown ? (
                      <Check className="size-3" strokeWidth={1.8} />
                    ) : (
                      <Plus className="size-3" strokeWidth={1.6} />
                    )}
                    {product.name}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-body-ink hover:text-foreground"
          >
            + More
            <ChevronRight
              className={cn(
                "size-3 transition-transform",
                moreOpen && "rotate-90"
              )}
              strokeWidth={1.6}
              aria-hidden="true"
            />
          </button>
        </div>
      )}
    </div>
  );
}
