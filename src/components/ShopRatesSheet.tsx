"use client";

import * as React from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { normalizePartyKey } from "@/lib/party-channels";
import {
  normalizePartyRates,
  normalizeProductKey,
  resolvePartyProductRate,
  setPartyProductRate,
} from "@/lib/party-rates";
import { orderProductsDailyFirst } from "@/lib/product-order";
import type {
  DayRecord,
  PartyRateMap,
  ProductItem,
  ProductUnit,
  UdhariOrder,
} from "@/types/ledger";

const CATALOG_DEFAULTS_KEY = "__catalog_defaults__";

export interface CatalogDefaultUpdate {
  id: string;
  patch: Partial<ProductItem>;
}

interface ShopRatesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-selects this shop / customer when the drawer opens. */
  initialParty?: string;
  products: ProductItem[];
  knownIncomeParties: string[];
  knownUdhariCustomers: string[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  /** Atomic save of the complete next `partyRates` map. */
  onSavePartyRates: (nextPartyRates: PartyRateMap) => void;
  /** Batch update of product catalog default rates. */
  onSaveCatalogDefaults?: (updates: CatalogDefaultUpdate[]) => void;
}

function getRateKey(productId: string, unit: ProductUnit): string {
  return `${productId}|${unit}`;
}

function unitShortLabel(unit: ProductUnit): string {
  if (unit === "pkt") return "pkt";
  if (unit === "pc") return "pc";
  return "kg";
}

function unitSummaryLabel(product: ProductItem, unit: ProductUnit): string {
  if (unit === "pkt") {
    return `pkt (${product.piecesPerPacket ?? 2} pcs)`;
  }
  if (unit === "pc") return "pc";
  return "kg";
}

function productKeyCandidates(product: ProductItem): string[] {
  const candidates = [
    normalizeProductKey(product.id, product.name),
    normalizeProductKey(undefined, product.name),
    normalizeProductKey(product.id, undefined),
  ];
  return Array.from(new Set(candidates.filter((key) => key.length > 0)));
}

function findSavedPartyRate(
  partyRates: PartyRateMap | undefined,
  party: string,
  product: ProductItem,
  unit: ProductUnit
): number | undefined {
  const partyKey = normalizePartyKey(party);
  if (!partyKey) return undefined;
  const normalized = normalizePartyRates(partyRates);
  const savedProducts = normalized[partyKey];
  if (!savedProducts) return undefined;
  for (const candidate of productKeyCandidates(product)) {
    const value = savedProducts[candidate]?.[unit];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return undefined;
}

function countSavedPartyRates(
  partyRates: PartyRateMap | undefined,
  party: string
): number {
  const partyKey = normalizePartyKey(party);
  if (!partyKey) return 0;
  const savedProducts = normalizePartyRates(partyRates)[partyKey];
  if (!savedProducts) return 0;
  let count = 0;
  for (const unitRates of Object.values(savedProducts)) {
    if (!unitRates) continue;
    for (const rate of Object.values(unitRates)) {
      if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
        count += 1;
      }
    }
  }
  return count;
}

function getProductDefaultRate(
  product: ProductItem,
  unit: ProductUnit
): number | undefined {
  const value =
    unit === "pkt"
      ? product.defaultPacketRate
      : unit === "pc"
        ? product.defaultPieceRate
        : product.defaultKgRate;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function defaultRateField(
  unit: ProductUnit
): "defaultPacketRate" | "defaultPieceRate" | "defaultKgRate" {
  if (unit === "pkt") return "defaultPacketRate";
  if (unit === "pc") return "defaultPieceRate";
  return "defaultKgRate";
}

function buildPartyOptions(
  initialParty: string | undefined,
  knownIncomeParties: string[],
  knownUdhariCustomers: string[],
  partyRates: PartyRateMap | undefined
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  const add = (raw: string | undefined) => {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return;
    const key = normalizePartyKey(trimmed);
    if (!key || seen.has(key)) return;
    seen.add(key);
    list.push(trimmed);
  };
  add(initialParty);
  for (const party of knownIncomeParties) add(party);
  for (const customer of knownUdhariCustomers) add(customer);
  for (const key of Object.keys(normalizePartyRates(partyRates))) add(key);
  add("Counter");
  return list;
}

function sourceHintLabel(
  source: "saved" | "history" | "default" | "none"
): string {
  if (source === "saved") return "Saved";
  if (source === "history") return "Last used";
  if (source === "default") return "Default";
  return "";
}

export function ShopRatesSheet({
  open,
  onOpenChange,
  initialParty,
  products,
  knownIncomeParties,
  knownUdhariCustomers,
  partyRates,
  allDays,
  allUdhariOrders,
  onSavePartyRates,
  onSaveCatalogDefaults,
}: ShopRatesSheetProps) {
  const initialPartyTrimmed = initialParty?.trim() ?? "";
  const partyOptions = React.useMemo(
    () =>
      buildPartyOptions(
        initialPartyTrimmed,
        knownIncomeParties,
        knownUdhariCustomers,
        partyRates
      ),
    [
      initialPartyTrimmed,
      knownIncomeParties,
      knownUdhariCustomers,
      partyRates,
    ]
  );

  const [selected, setSelected] = React.useState<string>(() => {
    if (initialPartyTrimmed) return initialPartyTrimmed;
    return partyOptions[0] ?? CATALOG_DEFAULTS_KEY;
  });
  const [partyQuery, setPartyQuery] = React.useState("");
  const [unitByProduct, setUnitByProduct] = React.useState<
    Record<string, ProductUnit>
  >({});
  // Draft values keyed `${productId}|${unit}`; absent key = show resolved rate.
  const [rateDrafts, setRateDrafts] = React.useState<Record<string, string>>(
    {}
  );
  const [catalogDrafts, setCatalogDrafts] = React.useState<
    Record<string, string>
  >({});

  const orderedProducts = React.useMemo(
    () => orderProductsDailyFirst(products),
    [products]
  );

  const isCatalogMode = selected === CATALOG_DEFAULTS_KEY;

  const savedRateCount = React.useMemo(
    () =>
      isCatalogMode ? 0 : countSavedPartyRates(partyRates, selected),
    [isCatalogMode, partyRates, selected]
  );

  const spinnerlessNumberClass =
    "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

  const filteredParties = React.useMemo(() => {
    const q = partyQuery.trim().toLowerCase();
    if (!q) return partyOptions;
    return partyOptions.filter((party) => party.toLowerCase().includes(q));
  }, [partyOptions, partyQuery]);

  const handleSelectParty = (next: string) => {
    if (next !== selected) {
      setSelected(next);
      setRateDrafts({});
    }
  };

  const handleUnitChange = (product: ProductItem, unit: ProductUnit) => {
    setUnitByProduct((prev) => ({ ...prev, [product.id]: unit }));
  };

  const handleClearOverride = (product: ProductItem, unit: ProductUnit) => {
    if (isCatalogMode) return;
    let next = normalizePartyRates(partyRates);
    for (const key of productKeyCandidates(product)) {
      next = setPartyProductRate(next, selected, key, unit, undefined);
    }
    onSavePartyRates(next);
    setRateDrafts((prev) => {
      const copy = { ...prev };
      delete copy[getRateKey(product.id, unit)];
      return copy;
    });
    toast.success(`Custom rate removed for ${product.name}`);
  };

  const handleSave = () => {
    if (isCatalogMode) {
      const updates: CatalogDefaultUpdate[] = [];
      for (const product of orderedProducts) {
        const patch: Partial<ProductItem> = {};
        let touched = false;
        for (const unit of product.allowedUnits) {
          const key = getRateKey(product.id, unit);
          if (!(key in catalogDrafts)) continue;
          const raw = catalogDrafts[key].replace(/,/g, "").trim();
          const field = defaultRateField(unit);
          const currentValue = getProductDefaultRate(product, unit);
          if (raw === "") {
            if (currentValue !== undefined) {
              patch[field] = undefined;
              touched = true;
            }
            continue;
          }
          const parsed = Number(raw);
          if (!Number.isFinite(parsed) || parsed <= 0) {
            toast.error(`Enter a valid rate for ${product.name}`);
            return;
          }
          const rounded = Math.round(parsed * 100) / 100;
          if (currentValue !== rounded) {
            patch[field] = rounded;
            touched = true;
          }
        }
        if (touched) updates.push({ id: product.id, patch });
      }
      if (updates.length === 0) {
        toast("No changes to save");
        return;
      }
      if (!onSaveCatalogDefaults) {
        toast.error("Catalog defaults cannot be saved right now");
        return;
      }
      onSaveCatalogDefaults(updates);
      setCatalogDrafts({});
      toast.success("Catalog defaults saved");
      return;
    }

    if (!selected.trim()) {
      toast.error("Choose a shop or Counter first");
      return;
    }

    let next = normalizePartyRates(partyRates);
    const entries = Object.entries(rateDrafts);
    if (entries.length === 0) {
      toast("No changes to save");
      return;
    }
    for (const [key, raw] of entries) {
      const sep = key.indexOf("|");
      if (sep < 0) continue;
      const productId = key.slice(0, sep);
      const unitRaw = key.slice(sep + 1);
      if (unitRaw !== "pkt" && unitRaw !== "pc" && unitRaw !== "kg") continue;
      const unit: ProductUnit = unitRaw;
      const product = products.find((p) => p.id === productId);
      if (!product) continue;
      const trimmed = raw.replace(/,/g, "").trim();
      if (trimmed === "") continue;
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        toast.error(`Enter a valid rate for ${product.name}`);
        return;
      }
      const rounded = Math.round(parsed * 100) / 100;
      const existing = findSavedPartyRate(partyRates, selected, product, unit);
      if (existing === rounded) continue;
      const canonicalKey = normalizeProductKey(product.id, product.name);
      // Drop any legacy name-keyed duplicate before writing the canonical key.
      for (const candidate of productKeyCandidates(product)) {
        if (candidate !== canonicalKey) {
          next = setPartyProductRate(next, selected, candidate, unit, undefined);
        }
      }
      next = setPartyProductRate(
        next,
        selected,
        canonicalKey,
        unit,
        rounded
      );
    }
    onSavePartyRates(next);
    setRateDrafts({});
    toast.success(`Rates saved for ${selected}`);
  };

  const hasDirty = isCatalogMode
    ? Object.keys(catalogDrafts).length > 0
    : Object.keys(rateDrafts).length > 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[460px]"
      >
        <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4">
          <SheetTitle className="text-base font-semibold tracking-[-0.015em] text-foreground">
            Shop Rates
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Saved per-shop rates and catalog defaults — pre-filled in Cashbook
            &amp; Udhari.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain bg-card px-5 py-4">
          {/* Party picker */}
          <div className="flex flex-col gap-2">
            <label
              htmlFor="shop-rates-party-search"
              className="text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase"
            >
              Rate card for
            </label>
            <Input
              id="shop-rates-party-search"
              value={partyQuery}
              onChange={(e) => setPartyQuery(e.target.value)}
              placeholder="Search shops, customers, or Counter..."
              className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
            />
            <div className="flex max-h-36 flex-wrap items-center gap-1.5 overflow-y-auto rounded-lg bg-surface-warm p-1.5">
              {filteredParties.map((party) => {
                const active = !isCatalogMode && party === selected;
                return (
                  <button
                    key={party}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectParty(party)}
                    className={cn(
                      "inline-flex h-11 items-center rounded-full border px-3 text-xs font-medium transition-colors sm:h-7 sm:px-2.5",
                      active
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border bg-card text-body-ink hover:border-input hover:bg-card hover:text-foreground"
                    )}
                  >
                    {party}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={isCatalogMode}
                onClick={() => handleSelectParty(CATALOG_DEFAULTS_KEY)}
                className={cn(
                  "inline-flex h-11 items-center gap-1 rounded-full border border-dashed px-3 text-xs font-medium transition-colors sm:h-7 sm:px-2.5",
                  isCatalogMode
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-surface-warm text-muted-foreground hover:border-input hover:bg-muted hover:text-foreground"
                )}
              >
                {isCatalogMode && (
                  <Check className="size-3" strokeWidth={1.8} aria-hidden="true" />
                )}
                Catalog Defaults
              </button>
            </div>
            {filteredParties.length === 0 && partyQuery.trim() && (
              <p className="text-[11px] text-muted-foreground">
                No matching party — pick Catalog Defaults or type a saved shop
                name.
              </p>
            )}
          </div>

          {/* Selected rate card summary */}
          <div className="flex flex-col gap-1 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground"
                title={isCatalogMode ? "Catalog Defaults" : selected}
              >
                {isCatalogMode ? "Default rate card" : selected}
              </span>
              <span className="num-tabular shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                {isCatalogMode
                  ? "Catalog defaults"
                  : `${savedRateCount} saved ${savedRateCount === 1 ? "rate" : "rates"}`}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {isCatalogMode
                ? "Default rates pre-filled for every shop."
                : selected === "Counter"
                  ? "Counter (direct walk-in) rates."
                  : `Saved rates for ${selected} override last used rates & catalog defaults.`}
            </p>
          </div>

          {/* Product rows */}
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {orderedProducts.map((product) => {
              const unit =
                unitByProduct[product.id] ?? product.defaultUnit;
              const key = getRateKey(product.id, unit);
              const resolved = isCatalogMode
                ? { rate: getProductDefaultRate(product, unit), source: "default" as const }
                : resolvePartyProductRate({
                    party: selected,
                    product,
                    unit,
                    partyRates,
                    days: allDays,
                    udhariOrders: allUdhariOrders,
                  });
              const savedRate = isCatalogMode
                ? undefined
                : findSavedPartyRate(partyRates, selected, product, unit);
              const defaultVal = getProductDefaultRate(product, unit);
              const draftValue = isCatalogMode
                ? catalogDrafts[key]
                : rateDrafts[key];
              const displayValue =
                draftValue !== undefined
                  ? draftValue
                  : isCatalogMode
                    ? defaultVal !== undefined
                      ? String(defaultVal)
                      : ""
                    : resolved.rate !== undefined && resolved.rate > 0
                      ? String(resolved.rate)
                      : "";
              const sourceHint = isCatalogMode
                ? defaultVal !== undefined
                  ? "Default"
                  : ""
                : sourceHintLabel(resolved.source);
              const hasSavedOverride =
                !isCatalogMode && savedRate !== undefined;

              return (
                <li
                  key={product.id}
                  className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-2 sm:py-2"
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span
                      className="truncate text-[13px] font-medium text-foreground"
                      title={product.name}
                    >
                      {product.name}
                    </span>
                    {product.marathiName && (
                      <span className="marathi-cue shrink-0 truncate text-[11px] text-muted-foreground">
                        {product.marathiName}
                      </span>
                    )}
                    {sourceHint && (
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[10px] leading-none font-medium",
                          sourceHint === "Saved"
                            ? "bg-primary-soft text-primary"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {sourceHint}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {product.allowedUnits.length > 1 ? (
                      <div
                        role="group"
                        aria-label={`${product.name} unit`}
                        className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                      >
                        {product.allowedUnits.map((option) => (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={unit === option}
                            onClick={() => handleUnitChange(product, option)}
                            className={cn(
                              "h-11 rounded-sm px-3 text-xs font-medium transition-colors sm:h-6 sm:px-2 sm:text-[11px]",
                              unit === option
                                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {unitShortLabel(option)}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="inline-flex h-11 shrink-0 items-center rounded-md bg-muted px-2.5 text-[11px] font-medium text-muted-foreground sm:h-7 sm:px-2">
                        {unitSummaryLabel(product, unit)}
                      </span>
                    )}

                    <div className="relative ml-auto flex items-center sm:ml-0">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-2 text-[11px] text-muted-foreground"
                      >
                        ₹
                      </span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={displayValue}
                        onChange={(e) => {
                          const value = e.target.value;
                          if (isCatalogMode) {
                            setCatalogDrafts((prev) => ({
                              ...prev,
                              [key]: value,
                            }));
                          } else {
                            setRateDrafts((prev) => ({
                              ...prev,
                              [key]: value,
                            }));
                          }
                        }}
                        placeholder="—"
                        aria-label={`${product.name} rate per ${unit}${isCatalogMode ? " catalog default" : ` for ${selected}`}`}
                        className={cn(
                          "num-tabular h-11 w-24 bg-card pr-2 pl-6 text-right text-base sm:h-8 sm:text-sm",
                          spinnerlessNumberClass
                        )}
                      />
                    </div>

                    <div className="flex w-11 shrink-0 items-center justify-end sm:w-8">
                      {hasSavedOverride && !isCatalogMode && (
                        <button
                          type="button"
                          onClick={() => handleClearOverride(product, unit)}
                          aria-label={`Remove saved rate for ${product.name}`}
                          title="Remove saved rate"
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-8 sm:w-8"
                        >
                          <X className="size-3.5" strokeWidth={1.6} />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-surface-warm px-5 py-3">
          <span className="truncate text-[11px] text-muted-foreground">
            {hasDirty
              ? "Unsaved changes"
              : isCatalogMode
                ? "Editing catalog defaults"
                : `Editing ${selected === CATALOG_DEFAULTS_KEY ? "" : selected}`}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 bg-card text-xs sm:h-9"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-11 text-xs sm:h-9"
              disabled={!hasDirty}
              onClick={handleSave}
            >
              Save changes
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
