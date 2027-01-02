"use client";

import * as React from "react";
import { Check, Plus, X } from "lucide-react";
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
import {
  collectUdhariPartyKeys,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  normalizePartyRates,
  normalizeProductKey,
  resolvePartyProductRate,
  setPartyProductRate,
} from "@/lib/party-rates";
import { orderProductsDailyFirst } from "@/lib/product-order";
import type {
  CustomerChannel,
  DayRecord,
  PartyRateMap,
  ProductItem,
  ProductUnit,
  UdhariOrder,
} from "@/types/ledger";

const CATALOG_DEFAULTS_KEY = "__catalog_defaults__";

const ALL_UNITS: ProductUnit[] = ["pkt", "pc", "kg"];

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
  partyChannels?: Record<string, CustomerChannel>;
  udhariPartyKeys?: Set<string>;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  /** Atomic save of the complete next `partyRates` map. */
  onSavePartyRates: (nextPartyRates: PartyRateMap) => void;
  /** Batch update of product catalog default rates. */
  onSaveCatalogDefaults?: (updates: CatalogDefaultUpdate[]) => void;
  /** Adds a new product to the shared catalog. */
  onAddProduct?: (
    product: Omit<ProductItem, "id">
  ) => ProductItem | null | void;
}

function getRateKey(productId: string, unit: ProductUnit): string {
  return `${productId}|${unit}`;
}

function getCatalogRateKey(
  productId: string,
  unit: ProductUnit,
  tier: "shop" | "direct"
): string {
  return `${productId}|${unit}|${tier}`;
}

function unitShortLabel(unit: ProductUnit): string {
  if (unit === "pkt") return "pkt";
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

function directRateField(
  unit: ProductUnit
): "directPacketRate" | "directPieceRate" | "directKgRate" {
  if (unit === "pkt") return "directPacketRate";
  if (unit === "pc") return "directPieceRate";
  return "directKgRate";
}

function getProductDirectRate(
  product: ProductItem,
  unit: ProductUnit
): number | undefined {
  const value =
    unit === "pkt"
      ? product.directPacketRate
      : unit === "pc"
        ? product.directPieceRate
        : product.directKgRate;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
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
  partyChannels,
  udhariPartyKeys,
  allDays,
  allUdhariOrders,
  onSavePartyRates,
  onSaveCatalogDefaults,
  onAddProduct,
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
  const [addOpen, setAddOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newMarathiName, setNewMarathiName] = React.useState("");
  const [newDefaultUnit, setNewDefaultUnit] =
    React.useState<ProductUnit>("pkt");
  const [newDefaultRate, setNewDefaultRate] = React.useState("");
  const [newPiecesPerPacket, setNewPiecesPerPacket] = React.useState("2");

  const orderedProducts = React.useMemo(
    () => orderProductsDailyFirst(products),
    [products]
  );

  const isCatalogMode = selected === CATALOG_DEFAULTS_KEY;

  const selectedChannel = React.useMemo<CustomerChannel>(() => {
    if (isCatalogMode) return "wholesale";
    const keys =
      udhariPartyKeys ??
      collectUdhariPartyKeys({
        udhariOrders: allUdhariOrders,
        knownUdhariCustomers,
      });
    return resolvePartyChannel(selected, partyChannels, keys);
  }, [
    isCatalogMode,
    selected,
    partyChannels,
    udhariPartyKeys,
    allUdhariOrders,
    knownUdhariCustomers,
  ]);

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

  const resetAddForm = () => {
    setAddOpen(false);
    setNewName("");
    setNewMarathiName("");
    setNewDefaultUnit("pkt");
    setNewDefaultRate("");
    setNewPiecesPerPacket("2");
  };

  const handleAddItem = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      toast.error("Enter an item name");
      return;
    }
    if (
      products.some(
        (p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase()
      )
    ) {
      toast.error("An item with this name already exists");
      return;
    }
    if (!onAddProduct) {
      toast.error("Adding items is unavailable right now");
      return;
    }

    let rate: number | undefined;
    const rawRate = newDefaultRate.replace(/,/g, "").trim();
    if (rawRate !== "") {
      const parsed = Number(rawRate);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        toast.error("Enter a valid default rate");
        return;
      }
      rate = Math.round(parsed * 100) / 100;
    }

    let pieces = 2;
    if (newDefaultUnit === "pkt") {
      const rawPieces = newPiecesPerPacket.trim();
      if (rawPieces !== "") {
        const parsedPieces = Number(rawPieces);
        if (!Number.isFinite(parsedPieces) || parsedPieces <= 0) {
          toast.error("Enter a valid pcs/pkt value");
          return;
        }
        pieces = Math.max(1, Math.round(parsedPieces));
      }
    }

    const trimmedMarathi = newMarathiName.trim();
    const product: Omit<ProductItem, "id"> = {
      name: trimmedName,
      ...(trimmedMarathi ? { marathiName: trimmedMarathi } : {}),
      defaultUnit: newDefaultUnit,
      allowedUnits: [...ALL_UNITS],
      ...(newDefaultUnit === "pkt" ? { piecesPerPacket: pieces } : {}),
    };
    if (rate !== undefined) {
      if (newDefaultUnit === "pkt") product.defaultPacketRate = rate;
      else if (newDefaultUnit === "pc") product.defaultPieceRate = rate;
      else product.defaultKgRate = rate;
    }

    onAddProduct(product);
    resetAddForm();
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
        for (const unit of ALL_UNITS) {
          // Wholesale (Shop) default
          const shopKey = getCatalogRateKey(product.id, unit, "shop");
          if (shopKey in catalogDrafts) {
            const raw = catalogDrafts[shopKey].replace(/,/g, "").trim();
            const field = defaultRateField(unit);
            const currentValue = getProductDefaultRate(product, unit);
            if (raw === "") {
              if (currentValue !== undefined) {
                patch[field] = undefined;
                touched = true;
              }
            } else {
              const parsed = Number(raw);
              if (!Number.isFinite(parsed) || parsed <= 0) {
                toast.error(`Enter a valid Shop rate for ${product.name}`);
                return;
              }
              const rounded = Math.round(parsed * 100) / 100;
              if (currentValue !== rounded) {
                patch[field] = rounded;
                touched = true;
              }
            }
          }
          // Direct default
          const directKey = getCatalogRateKey(product.id, unit, "direct");
          if (directKey in catalogDrafts) {
            const raw = catalogDrafts[directKey].replace(/,/g, "").trim();
            const field = directRateField(unit);
            const currentValue = getProductDirectRate(product, unit);
            if (raw === "") {
              if (currentValue !== undefined) {
                patch[field] = undefined;
                touched = true;
              }
            } else {
              const parsed = Number(raw);
              if (!Number.isFinite(parsed) || parsed <= 0) {
                toast.error(`Enter a valid Direct rate for ${product.name}`);
                return;
              }
              const rounded = Math.round(parsed * 100) / 100;
              if (currentValue !== rounded) {
                patch[field] = rounded;
                touched = true;
              }
            }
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
            Saved per-shop rates and Shop / Direct catalog defaults — pre-filled
            in Cashbook &amp; Udhari.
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
            <div className="flex max-h-28 flex-wrap items-center gap-1.5 overflow-y-auto overscroll-contain rounded-lg border border-border/60 bg-surface-warm px-2 pt-2 pb-4 [mask-image:linear-gradient(to_bottom,black_78%,transparent)] sm:max-h-36 sm:p-1.5 sm:[mask-image:none]">
              <button
                type="button"
                aria-pressed={isCatalogMode}
                onClick={() => handleSelectParty(CATALOG_DEFAULTS_KEY)}
                className={cn(
                  "inline-flex h-9 items-center gap-1 rounded-full border border-dashed px-3 text-xs font-medium transition-colors sm:h-7 sm:px-2.5",
                  isCatalogMode
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-card text-muted-foreground hover:border-input hover:bg-muted hover:text-foreground"
                )}
              >
                {isCatalogMode && (
                  <Check className="size-3" strokeWidth={1.8} aria-hidden="true" />
                )}
                Catalog Defaults
              </button>
              {filteredParties.map((party) => {
                const active = !isCatalogMode && party === selected;
                return (
                  <button
                    key={party}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectParty(party)}
                    className={cn(
                      "inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium transition-colors sm:h-7 sm:px-2.5",
                      active
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border bg-card text-body-ink hover:border-input hover:bg-card hover:text-foreground"
                    )}
                  >
                    {party}
                  </button>
                );
              })}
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
                ? "Shop rates pre-fill for wholesale shops; Direct rates pre-fill for Counter / direct buyers (leave blank to fall back to Shop)."
                : selected === "Counter"
                  ? "Counter uses the Direct catalog defaults unless a saved rate is set."
                  : selectedChannel === "direct"
                    ? `Saved rates for ${selected} override last used rates & Direct / Shop catalog defaults.`
                    : `Saved rates for ${selected} override last used rates & Shop catalog defaults.`}
            </p>
          </div>

          {/* Product rows */}
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {orderedProducts.map((product) => {
              const unit =
                unitByProduct[product.id] ?? product.defaultUnit;
              const key = getRateKey(product.id, unit);
              const shopDraftKey = getCatalogRateKey(product.id, unit, "shop");
              const directDraftKey = getCatalogRateKey(
                product.id,
                unit,
                "direct"
              );
              const resolved = isCatalogMode
                ? { rate: getProductDefaultRate(product, unit), source: "default" as const }
                : resolvePartyProductRate({
                    party: selected,
                    product,
                    unit,
                    channel: selectedChannel,
                    partyRates,
                    days: allDays,
                    udhariOrders: allUdhariOrders,
                  });
              const savedRate = isCatalogMode
                ? undefined
                : findSavedPartyRate(partyRates, selected, product, unit);
              const defaultVal = getProductDefaultRate(product, unit);
              const directVal = getProductDirectRate(product, unit);
              const profileDraftValue = isCatalogMode
                ? undefined
                : rateDrafts[key];
              const shopDraftValue = isCatalogMode
                ? catalogDrafts[shopDraftKey]
                : undefined;
              const directDraftValue = isCatalogMode
                ? catalogDrafts[directDraftKey]
                : undefined;
              const displayValue =
                profileDraftValue !== undefined
                  ? profileDraftValue
                  : resolved.rate !== undefined && resolved.rate > 0
                    ? String(resolved.rate)
                    : "";
              const shopDisplayValue =
                shopDraftValue !== undefined
                  ? shopDraftValue
                  : defaultVal !== undefined
                    ? String(defaultVal)
                    : "";
              const directDisplayValue =
                directDraftValue !== undefined
                  ? directDraftValue
                  : directVal !== undefined
                    ? String(directVal)
                    : "";
              const sourceHint = isCatalogMode
                ? defaultVal !== undefined || directVal !== undefined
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

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="group"
                      aria-label={`${product.name} unit`}
                      className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                    >
                      {ALL_UNITS.map((option) => {
                        const optionSaved =
                          !isCatalogMode &&
                          findSavedPartyRate(
                            partyRates,
                            selected,
                            product,
                            option
                          ) !== undefined;
                        return (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={unit === option}
                            onClick={() => handleUnitChange(product, option)}
                            title={
                              optionSaved ? "Saved rate for this unit" : undefined
                            }
                            className={cn(
                              "inline-flex h-11 items-center justify-center rounded-sm px-2.5 text-xs font-medium transition-colors sm:h-6 sm:px-2 sm:text-[11px]",
                              unit === option
                                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            <span className="inline-flex items-center gap-1">
                              {unitShortLabel(option)}
                              {optionSaved && (
                                <span
                                  className="size-1.5 rounded-full bg-primary"
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {isCatalogMode ? (
                      <div className="ml-auto flex items-end gap-2 sm:ml-0">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[9px] leading-none font-medium tracking-[0.04em] text-muted-foreground uppercase">
                            Shop
                          </span>
                          <span className="relative flex items-center">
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
                              value={shopDisplayValue}
                              onChange={(e) => {
                                const value = e.target.value;
                                setCatalogDrafts((prev) => ({
                                  ...prev,
                                  [shopDraftKey]: value,
                                }));
                              }}
                              placeholder="—"
                              aria-label={`${product.name} Shop rate per ${unit}`}
                              className={cn(
                                "num-tabular h-11 w-[76px] bg-card pr-2 pl-6 text-right text-base sm:h-8 sm:w-[84px] sm:text-sm",
                                spinnerlessNumberClass
                              )}
                            />
                          </span>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[9px] leading-none font-medium tracking-[0.04em] text-muted-foreground uppercase">
                            Direct
                          </span>
                          <span className="relative flex items-center">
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
                              value={directDisplayValue}
                              onChange={(e) => {
                                const value = e.target.value;
                                setCatalogDrafts((prev) => ({
                                  ...prev,
                                  [directDraftKey]: value,
                                }));
                              }}
                              placeholder="—"
                              title="Optional — falls back to Shop rate"
                              aria-label={`${product.name} Direct rate per ${unit}`}
                              className={cn(
                                "num-tabular h-11 w-[76px] bg-card pr-2 pl-6 text-right text-base sm:h-8 sm:w-[84px] sm:text-sm",
                                spinnerlessNumberClass
                              )}
                            />
                          </span>
                        </label>
                      </div>
                    ) : (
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
                            setRateDrafts((prev) => ({
                              ...prev,
                              [key]: value,
                            }));
                          }}
                          placeholder="—"
                          aria-label={`${product.name} rate per ${unit} for ${selected}`}
                          className={cn(
                            "num-tabular h-11 w-20 bg-card pr-2 pl-6 text-right text-base sm:h-8 sm:w-24 sm:text-sm",
                            spinnerlessNumberClass
                          )}
                        />
                      </div>
                    )}

                    {!isCatalogMode && (
                      <div className="flex w-9 shrink-0 items-center justify-end sm:w-8">
                        {hasSavedOverride && (
                          <button
                            type="button"
                            onClick={() => handleClearOverride(product, unit)}
                            aria-label={`Remove saved rate for ${product.name}`}
                            title="Remove saved rate"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-8 sm:w-8"
                          >
                            <X className="size-3.5" strokeWidth={1.6} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}

            {Boolean(onAddProduct) && (
            <li className="bg-surface-warm/50 px-3 py-2.5">
              {!addOpen ? (
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-card px-3 text-xs font-medium text-primary transition-[scale,background-color,border-color] duration-150 ease-[var(--ease-out)] hover:border-primary/40 hover:bg-primary-soft/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none sm:min-h-[36px]"
                >
                  <Plus
                    className="size-3.5"
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                  Add new item
                </button>
              ) : (
                <form
                  onSubmit={handleAddItem}
                  className="flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      New item
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      Syncs to all devices
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Item Name <span aria-hidden="true">*</span>
                      </span>
                      <Input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="e.g. Karanji"
                        aria-label="New item name"
                        autoFocus
                        className="h-11 bg-card text-base sm:h-9 sm:text-sm"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Marathi Name{" "}
                        <span className="font-normal">(optional)</span>
                      </span>
                      <Input
                        value={newMarathiName}
                        onChange={(e) => setNewMarathiName(e.target.value)}
                        placeholder="करंजी"
                        aria-label="New item Marathi name"
                        className="h-11 bg-card text-base sm:h-9 sm:text-sm"
                      />
                    </label>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Default Unit
                    </span>
                    <div
                      role="group"
                      aria-label="New item default unit"
                      className="inline-flex w-fit rounded-lg bg-muted p-0.5 dark:bg-background"
                    >
                      {ALL_UNITS.map((option) => (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={newDefaultUnit === option}
                          onClick={() => setNewDefaultUnit(option)}
                          className={cn(
                            "h-11 rounded-sm px-3 text-xs font-medium transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none sm:h-8",
                            newDefaultUnit === option
                              ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {unitShortLabel(option)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div
                    className={cn(
                      "grid gap-2",
                      newDefaultUnit === "pkt"
                        ? "grid-cols-2"
                        : "grid-cols-1"
                    )}
                  >
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Shop Default Rate (₹){" "}
                        <span className="font-normal">(optional)</span>
                      </span>
                      <div className="relative">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[11px] text-muted-foreground"
                        >
                          ₹
                        </span>
                        <Input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={newDefaultRate}
                          onChange={(e) => setNewDefaultRate(e.target.value)}
                          placeholder="—"
                          aria-label="New item default rate"
                          className={cn(
                            "num-tabular h-11 bg-card pr-2 pl-6 text-right text-base sm:h-9 sm:text-sm",
                            spinnerlessNumberClass
                          )}
                        />
                      </div>
                    </label>
                    {newDefaultUnit === "pkt" && (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          pcs/pkt
                        </span>
                        <Input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          step="1"
                          value={newPiecesPerPacket}
                          onChange={(e) =>
                            setNewPiecesPerPacket(e.target.value)
                          }
                          placeholder="2"
                          aria-label="New item pieces per packet"
                          className={cn(
                            "num-tabular h-11 bg-card text-base sm:h-9 sm:text-sm",
                            spinnerlessNumberClass
                          )}
                        />
                      </label>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={resetAddForm}
                      className="h-11 bg-card text-xs sm:h-9"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      className="h-11 text-xs sm:h-9"
                    >
                      Add Item
                    </Button>
                  </div>
                </form>
              )}
            </li>
            )}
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
