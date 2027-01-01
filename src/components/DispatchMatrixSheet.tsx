"use client";

import * as React from "react";
import { Check, Copy, MoreHorizontal, Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  collectDispatchShops,
  computeDispatchMatrixTotals,
  formatDispatchPackingList,
  type DispatchRowInput,
  type DispatchSettlement,
  type DispatchShop,
} from "@/lib/dispatch-matrix";
import { formatINR, formatShortDate } from "@/lib/format";
import {
  collectUdhariPartyKeys,
  isSyntheticWalkInParty,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import { resolvePartyProductRate } from "@/lib/party-rates";
import { partitionDailyProducts } from "@/lib/product-order";
import { DEFAULT_INCOME_PARTIES } from "@/lib/storage";
import type {
  LedgerStore,
  ProductItem,
  ProductUnit,
} from "@/types/ledger";

interface DispatchMatrixSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDate: string;
  todayISO: string;
  store: LedgerStore;
  onSave: (payload: {
    targetDate: string;
    rows: DispatchRowInput[];
  }) => boolean;
}

interface CellDraft {
  quantity: string;
  unitRate: string;
}

interface DispatchRowState {
  key: string;
  shopName: string;
  settlement: DispatchSettlement;
  cells: Record<string, CellDraft>;
  alreadyLoggedToday: DispatchShop["alreadyLoggedToday"];
  lastActivityDate: string;
}

const SETTLEMENT_OPTIONS: ReadonlyArray<{
  value: DispatchSettlement;
  label: string;
}> = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "udhari", label: "Udhari" },
];

function parseDraftNumber(value: string): number {
  const cleaned = value.replace(/,/g, "").trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sanitizeNumericDraft(value: string, allowDecimal: boolean): string {
  const cleaned = value.replace(/,/g, "");
  if (!allowDecimal) return cleaned.replace(/[^\d]/g, "");
  let out = "";
  let hasDot = false;
  for (const ch of cleaned) {
    if (ch >= "0" && ch <= "9") {
      out += ch;
    } else if (ch === "." && !hasDot) {
      out += ch;
      hasDot = true;
    }
  }
  return out;
}

function formatQtyWithUnit(quantity: number, unit: ProductUnit): string {
  const rounded = Math.round(quantity * 1000) / 1000;
  if (unit === "pkt") return `${rounded} pkt`;
  if (unit === "pc") return `${rounded} ${rounded === 1 ? "pc" : "pcs"}`;
  return `${rounded} kg`;
}

function unitCue(unit: ProductUnit): string {
  if (unit === "pkt") return "pkt";
  if (unit === "pc") return "pc";
  return "kg";
}

function resolveRateDraft(
  store: LedgerStore,
  shopName: string,
  product: ProductItem
): string {
  const resolved = resolvePartyProductRate({
    party: shopName,
    product,
    unit: product.defaultUnit,
    channel: resolvePartyChannel(
      shopName,
      store.partyChannels,
      collectUdhariPartyKeys(store)
    ),
    partyRates: store.partyRates,
    days: store.days,
    udhariOrders: store.udhariOrders,
  });
  const rate = resolved.rate;
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0
    ? String(rate)
    : "";
}

function buildEmptyCells(
  store: LedgerStore,
  shopName: string,
  products: ProductItem[]
): Record<string, CellDraft> {
  const cells: Record<string, CellDraft> = {};
  for (const product of products) {
    cells[product.id] = {
      quantity: "",
      unitRate: resolveRateDraft(store, shopName, product),
    };
  }
  return cells;
}

function buildInitialRows(
  store: LedgerStore,
  targetDate: string,
  products: ProductItem[]
): DispatchRowState[] {
  return collectDispatchShops(store, targetDate).map((shop) => ({
    key: shop.key,
    shopName: shop.shopName,
    settlement: shop.defaultSettlement,
    cells: buildEmptyCells(store, shop.shopName, products),
    alreadyLoggedToday: shop.alreadyLoggedToday,
    lastActivityDate: shop.lastActivityDate,
  }));
}

function SettlementToggle({
  value,
  onChange,
  touch = false,
  label,
}: {
  value: DispatchSettlement;
  onChange: (next: DispatchSettlement) => void;
  touch?: boolean;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "rounded-lg bg-muted p-0.5 dark:bg-background",
        touch
          ? "grid w-full grid-cols-3 rounded-xl"
          : "inline-flex shrink-0"
      )}
    >
      {SETTLEMENT_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "font-medium transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none",
              touch
                ? "h-11 min-h-[44px] rounded-[10px] px-2 text-[13px]"
                : "h-7 rounded-[6px] px-2 text-[11px]",
              active
                ? option.value === "udhari"
                  ? "bg-card text-udhari shadow-xs dark:ring-1 dark:ring-border"
                  : "bg-card text-foreground shadow-xs dark:ring-1 dark:ring-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function DispatchMatrixSheet({
  open,
  onOpenChange,
  selectedDate,
  todayISO,
  store,
  onSave,
}: DispatchMatrixSheetProps) {
  const products = store.products;

  const [rows, setRows] = React.useState<DispatchRowState[]>(() =>
    buildInitialRows(store, selectedDate, products)
  );
  const [showExtras, setShowExtras] = React.useState(false);
  const [editRates, setEditRates] = React.useState(false);
  const [editingRateKey, setEditingRateKey] = React.useState<string | null>(
    null
  );
  const [addShopQuery, setAddShopQuery] = React.useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const mobileMenuTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setRows(buildInitialRows(store, selectedDate, store.products));
      setShowExtras(false);
      setEditRates(false);
      setEditingRateKey(null);
      setAddShopQuery("");
      setMobileMenuOpen(false);
    }
    wasOpenRef.current = open;
  }, [open, store, selectedDate]);

  const { daily, extras } = React.useMemo(
    () => partitionDailyProducts(products),
    [products]
  );
  const visibleProducts = React.useMemo(
    () => (showExtras ? [...daily, ...extras] : daily),
    [showExtras, daily, extras]
  );

  const rowInputs: DispatchRowInput[] = React.useMemo(
    () =>
      rows.map((row) => ({
        key: row.key,
        shopName: row.shopName,
        settlement: row.settlement,
        cells: Object.fromEntries(
          Object.entries(row.cells).map(([productId, draft]) => [
            productId,
            {
              quantity: parseDraftNumber(draft.quantity),
              unitRate: parseDraftNumber(draft.unitRate),
            },
          ])
        ),
      })),
    [rows]
  );

  const totals = React.useMemo(
    () => computeDispatchMatrixTotals(rowInputs, products),
    [rowInputs, products]
  );

  const updateCell = React.useCallback(
    (rowKey: string, productId: string, patch: Partial<CellDraft>) => {
      setRows((prev) =>
        prev.map((row) => {
          if (row.key !== rowKey) return row;
          const current = row.cells[productId] ?? {
            quantity: "",
            unitRate: "",
          };
          return {
            ...row,
            cells: {
              ...row.cells,
              [productId]: { ...current, ...patch },
            },
          };
        })
      );
    },
    []
  );

  const updateSettlement = React.useCallback(
    (rowKey: string, settlement: DispatchSettlement) => {
      setRows((prev) =>
        prev.map((row) =>
          row.key === rowKey ? { ...row, settlement } : row
        )
      );
    },
    []
  );

  const addShopSuggestions = React.useMemo(() => {
    const existing = new Set(rows.map((row) => row.key));
    const seen = new Set(existing);
    const out: string[] = [];
    const pool = [
      ...DEFAULT_INCOME_PARTIES,
      ...(store.knownIncomeParties ?? []),
      ...(store.knownUdhariCustomers ?? []),
    ];
    for (const raw of pool) {
      if (typeof raw !== "string") continue;
      const cleaned = raw.trim().replace(/\s+/g, " ");
      if (!cleaned) continue;
      if (isSyntheticWalkInParty(cleaned)) continue;
      const key = normalizePartyKey(cleaned);
      if (!key || key === "counter" || seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }
    return out;
  }, [rows, store.knownIncomeParties, store.knownUdhariCustomers]);

  const filteredAddShopSuggestions = React.useMemo(() => {
    const query = addShopQuery.trim().toLowerCase();
    const matched = query
      ? addShopSuggestions.filter((name) =>
          name.toLowerCase().includes(query)
        )
      : addShopSuggestions;
    return matched.slice(0, 8);
  }, [addShopQuery, addShopSuggestions]);

  const handleAddShop = React.useCallback(
    (rawName?: string) => {
      const cleaned = (rawName ?? addShopQuery).trim().replace(/\s+/g, " ");
      const key = normalizePartyKey(cleaned);
      if (!key) return;
      if (rows.some((row) => row.key === key)) {
        toast.error(`${cleaned} is already in the list`);
        return;
      }
      const nextRow: DispatchRowState = {
        key,
        shopName: cleaned,
        settlement: "cash",
        cells: buildEmptyCells(store, cleaned, products),
        alreadyLoggedToday: {
          cashTotal: 0,
          upiTotal: 0,
          udhariTotal: 0,
          total: 0,
        },
        lastActivityDate: "",
      };
      setRows((prev) => [...prev, nextRow]);
      setAddShopQuery("");
    },
    [addShopQuery, rows, store, products]
  );

  const handleClear = React.useCallback(() => {
    setRows(buildInitialRows(store, selectedDate, products));
    setEditingRateKey(null);
    setAddShopQuery("");
  }, [store, selectedDate, products]);

  const handleCopyPackList = React.useCallback(async () => {
    const text = formatDispatchPackingList({
      targetDate: selectedDate,
      rows: rowInputs,
      products,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Packing list copied");
    } catch {
      toast.error("Could not access clipboard");
    }
  }, [selectedDate, rowInputs, products]);

  const handleSave = React.useCallback(() => {
    if (totals.activeShopCount === 0 || totals.hasMissingRates) return;
    const saved = onSave({ targetDate: selectedDate, rows: rowInputs });
    if (saved !== false) onOpenChange(false);
  }, [totals.activeShopCount, totals.hasMissingRates, onSave, selectedDate, rowInputs, onOpenChange]);

  const isPastDay = Boolean(todayISO) && selectedDate < todayISO;
  const hasExtras = extras.length > 0;
  const saveDisabled =
    totals.activeShopCount === 0 || totals.hasMissingRates;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="flex h-full w-full flex-col gap-0 border-l-border bg-card p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-4xl data-[side=right]:lg:max-w-5xl"
      >
        <SheetHeader
          className="shrink-0 gap-2 border-b border-border bg-surface-warm px-4 pt-3 pb-3 md:px-5 md:pb-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <SheetTitle className="text-[15px] font-semibold tracking-[-0.015em] text-foreground md:text-base">
                <span className="md:hidden">Dispatch</span>
                <span className="hidden md:inline">Daily Dispatch Matrix</span>
              </SheetTitle>
              <span className="marathi-cue hidden text-[13px] text-muted-foreground md:inline">
                रोजचा माल वाटप
              </span>
              <span className="num-tabular inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground md:ml-auto">
                {formatShortDate(selectedDate)}
                {isPastDay && (
                  <span className="rounded bg-muted px-1 py-px text-[10px] font-medium text-udhari">
                    Past
                  </span>
                )}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {/* Compact mobile actions menu */}
              <Popover open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      ref={mobileMenuTriggerRef}
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Dispatch actions"
                      className={cn(
                        "relative size-11 shrink-0 bg-card md:hidden",
                        (editRates || showExtras) &&
                          "border-primary bg-primary-soft text-primary"
                      )}
                    >
                      <MoreHorizontal className="size-4" strokeWidth={1.6} />
                      {(editRates || showExtras) && (
                        <span
                          aria-hidden="true"
                          className="absolute top-2 right-2 size-1.5 rounded-full bg-primary"
                        />
                      )}
                    </Button>
                  }
                />
                <PopoverContent
                  align="end"
                  sideOffset={6}
                  className="w-52 p-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void handleCopyPackList();
                    }}
                    className="flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted motion-reduce:transition-none"
                  >
                    <Copy className="size-4 text-muted-foreground" strokeWidth={1.6} />
                    <span>Copy Pack List</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={editRates}
                    onClick={() => {
                      setEditRates((prev) => !prev);
                      setEditingRateKey(null);
                      setMobileMenuOpen(false);
                    }}
                    className="flex h-11 w-full items-center justify-between gap-2.5 rounded-md px-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted motion-reduce:transition-none"
                  >
                    <span className="flex items-center gap-2.5">
                      <Pencil className="size-4 text-muted-foreground" strokeWidth={1.6} />
                      <span>Edit rates</span>
                    </span>
                    {editRates && <Check className="size-4 text-primary" strokeWidth={2} />}
                  </button>
                  {hasExtras && (
                    <button
                      type="button"
                      aria-pressed={showExtras}
                      onClick={() => {
                        setShowExtras((prev) => !prev);
                        setMobileMenuOpen(false);
                      }}
                      className="flex h-11 w-full items-center justify-between gap-2.5 rounded-md px-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted motion-reduce:transition-none"
                    >
                      <span className="flex items-center gap-2.5">
                        <Plus className="size-4 text-muted-foreground" strokeWidth={1.6} />
                        <span>Extra items</span>
                      </span>
                      {showExtras && <Check className="size-4 text-primary" strokeWidth={2} />}
                    </button>
                  )}
                </PopoverContent>
              </Popover>

              <SheetClose
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Close dispatch"
                    className="size-11 shrink-0 bg-card md:size-8"
                  />
                }
              >
                <X className="size-4" strokeWidth={1.6} />
              </SheetClose>
            </div>
          </div>

          {(editRates || showExtras) && (
            <div className="flex flex-wrap items-center gap-1.5 md:hidden">
              {editRates && (
                <button
                  type="button"
                  onClick={() => {
                    setEditRates(false);
                    setEditingRateKey(null);
                    mobileMenuTriggerRef.current?.focus();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-primary/40 bg-primary-soft px-3 text-[11px] font-medium text-primary transition-[scale,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none"
                >
                  <span>Editing rates</span>
                  <X className="size-3" strokeWidth={1.8} />
                </button>
              )}
              {showExtras && (
                <button
                  type="button"
                  onClick={() => {
                    setShowExtras(false);
                    mobileMenuTriggerRef.current?.focus();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-primary/40 bg-primary-soft px-3 text-[11px] font-medium text-primary transition-[scale,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none"
                >
                  <span>Extra items</span>
                  <X className="size-3" strokeWidth={1.8} />
                </button>
              )}
            </div>
          )}
          <SheetDescription className="sr-only text-xs text-muted-foreground md:not-sr-only md:block">
            Enter packets per shop — saves normal Cashbook entries and Udhari
            orders in one go.
          </SheetDescription>
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyPackList}
              className="h-8 gap-1.5 bg-card text-xs"
            >
              <Copy className="size-3.5" strokeWidth={1.6} />
              Copy Pack List
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={editRates}
              onClick={() => {
                setEditRates((prev) => !prev);
                setEditingRateKey(null);
              }}
              className={cn(
                "h-8 gap-1.5 bg-card text-xs",
                editRates &&
                  "border-primary bg-primary-soft text-primary hover:bg-primary-soft"
              )}
            >
              <Pencil className="size-3.5" strokeWidth={1.6} />
              Edit rates
            </Button>
            {hasExtras && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={showExtras}
                onClick={() => setShowExtras((prev) => !prev)}
                className={cn(
                  "h-8 gap-1.5 bg-card text-xs",
                  showExtras &&
                    "border-primary bg-primary-soft text-primary hover:bg-primary-soft"
                )}
              >
                <Plus className="size-3.5" strokeWidth={1.6} />
                Extra items
              </Button>
            )}
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-card">
          {/* Desktop / tablet matrix */}
          <div className="hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-left">
                <thead className="sticky top-0 z-20 bg-surface-warm">
                  <tr>
                    <th
                      scope="col"
                      className="sticky left-0 z-30 w-[180px] min-w-[168px] border-r border-b border-border bg-surface-warm px-4 py-2 text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
                    >
                      Shop
                    </th>
                    {visibleProducts.map((product) => (
                      <th
                        key={product.id}
                        scope="col"
                        className="w-[108px] min-w-[96px] border-b border-border bg-surface-warm px-2 py-2 text-center text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
                      >
                        <span className="block truncate">{product.name}</span>
                        <span className="block text-[10px] font-normal tracking-normal text-muted-foreground normal-case">
                          {unitCue(product.defaultUnit)}
                        </span>
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="w-[152px] min-w-[148px] border-b border-border bg-surface-warm px-2 py-2 text-center text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
                    >
                      Settlement
                    </th>
                    <th
                      scope="col"
                      className="w-[104px] min-w-[92px] border-b border-border bg-surface-warm px-4 py-2 text-right text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
                    >
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, rowIndex) => {
                    const rowTotals = totals.rows[rowIndex];
                    const missingSet = new Set(
                      rowTotals?.missingRateProductIds ?? []
                    );
                    const addsToExisting =
                      Boolean(rowTotals?.active) &&
                      row.alreadyLoggedToday.total > 0;
                    const loggedTitle = `Cash ${formatINR(
                      row.alreadyLoggedToday.cashTotal
                    )} · UPI ${formatINR(
                      row.alreadyLoggedToday.upiTotal
                    )} · Udhari ${formatINR(
                      row.alreadyLoggedToday.udhariTotal
                    )}`;

                    return (
                      <tr key={row.key} className="group">
                        <th
                          scope="row"
                          className="sticky left-0 z-10 border-r border-b border-border bg-card px-4 py-2.5 text-left align-top font-normal"
                        >
                          <div className="flex min-w-0 flex-col gap-1">
                            <span
                              className="truncate text-[13px] font-medium text-foreground"
                              title={row.shopName}
                            >
                              {row.shopName}
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              {row.alreadyLoggedToday.total > 0 && (
                                <span
                                  title={loggedTitle}
                                  className="num-tabular inline-flex shrink-0 items-center rounded-full border border-border bg-surface-warm px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                                >
                                  Logged {formatINR(row.alreadyLoggedToday.total)}
                                </span>
                              )}
                              {addsToExisting && (
                                <span className="shrink-0 text-[10px] font-medium text-udhari">
                                  Adds to existing
                                </span>
                              )}
                            </div>
                          </div>
                        </th>

                        {visibleProducts.map((product) => {
                          const draft = row.cells[product.id] ?? {
                            quantity: "",
                            unitRate: "",
                          };
                          const missing = missingSet.has(product.id);
                          const allowDecimal =
                            product.defaultUnit === "kg";
                          const cellKey = `${row.key}|${product.id}`;
                          const editable =
                            editRates || editingRateKey === cellKey;
                          const rateValue = parseDraftNumber(draft.unitRate);

                          return (
                            <td
                              key={product.id}
                              className={cn(
                                "border-b border-border px-2 py-1.5 align-top",
                                missing && "bg-expense-soft/60"
                              )}
                            >
                              <div className="flex flex-col gap-0.5">
                                <Input
                                  type="text"
                                  inputMode={
                                    allowDecimal ? "decimal" : "numeric"
                                  }
                                  value={draft.quantity}
                                  onChange={(event) =>
                                    updateCell(row.key, product.id, {
                                      quantity: sanitizeNumericDraft(
                                        event.target.value,
                                        allowDecimal
                                      ),
                                    })
                                  }
                                  placeholder="0"
                                  aria-label={`${row.shopName} ${product.name} quantity (${unitCue(product.defaultUnit)})`}
                                  className={cn(
                                    "num-tabular h-8 w-full min-w-[64px] bg-card px-2 text-right text-[13px]",
                                    missing &&
                                      "border-expense bg-expense-soft text-expense focus-visible:border-expense focus-visible:ring-expense/20"
                                  )}
                                />
                                {editable ? (
                                  <Input
                                    type="text"
                                    inputMode="decimal"
                                    autoFocus={
                                      !editRates &&
                                      editingRateKey === cellKey
                                    }
                                    value={draft.unitRate}
                                    onChange={(event) =>
                                      updateCell(row.key, product.id, {
                                        unitRate: sanitizeNumericDraft(
                                          event.target.value,
                                          true
                                        ),
                                      })
                                    }
                                    onBlur={() =>
                                      setEditingRateKey((prev) =>
                                        prev === cellKey ? null : prev
                                      )
                                    }
                                    placeholder="Rate"
                                    aria-label={`${row.shopName} ${product.name} rate per ${unitCue(product.defaultUnit)}`}
                                    className={cn(
                                      "num-tabular h-7 w-full min-w-[64px] bg-card px-2 text-right text-[11px]",
                                      missing &&
                                        "border-expense bg-expense-soft text-expense focus-visible:border-expense focus-visible:ring-expense/20"
                                    )}
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRateKey(cellKey);
                                    }}
                                    title={`Edit ${product.name} rate for ${row.shopName}`}
                                    className={cn(
                                      "num-tabular inline-flex h-7 items-center justify-end rounded px-1 text-[11px] transition-colors hover:bg-muted",
                                      missing
                                        ? "font-medium text-expense"
                                        : rateValue > 0
                                          ? "text-muted-foreground hover:text-foreground"
                                          : "text-muted-foreground hover:text-foreground"
                                    )}
                                  >
                                    {missing
                                      ? "Set rate"
                                      : rateValue > 0
                                        ? formatINR(rateValue)
                                        : "Set rate"}
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        })}

                        <td className="border-b border-border px-2 py-2.5 text-center align-middle">
                          <SettlementToggle
                            value={row.settlement}
                            onChange={(next) =>
                              updateSettlement(row.key, next)
                            }
                            label={`${row.shopName} settlement`}
                          />
                        </td>

                        <td className="border-b border-border px-4 py-2.5 text-right align-middle">
                          <CurrencyAmount
                            value={rowTotals?.rowTotal ?? 0}
                            className={cn(
                              "text-[13px] font-medium",
                              (rowTotals?.rowTotal ?? 0) > 0
                                ? "text-foreground"
                                : "text-muted-foreground"
                            )}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                No wholesale shops yet — add one below.
              </p>
            )}
          </div>

          {/* Mobile compact shop cards */}
          <div className="flex flex-col gap-3 bg-background px-3.5 py-3.5 md:hidden">
            {rows.map((row, rowIndex) => {
              const rowTotals = totals.rows[rowIndex];
              const missingSet = new Set(
                rowTotals?.missingRateProductIds ?? []
              );
              const addsToExisting =
                Boolean(rowTotals?.active) && row.alreadyLoggedToday.total > 0;
              const loggedTitle = `Cash ${formatINR(
                row.alreadyLoggedToday.cashTotal
              )} · UPI ${formatINR(
                row.alreadyLoggedToday.upiTotal
              )} · Udhari ${formatINR(row.alreadyLoggedToday.udhariTotal)}`;

              return (
                <section
                  key={row.key}
                  aria-label={row.shopName}
                  className={cn(
                    "flex flex-col gap-2.5 rounded-2xl border bg-card p-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.03)] transition-colors motion-reduce:transition-none dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
                    rowTotals?.active
                      ? "border-primary/45 ring-1 ring-primary/15"
                      : "border-border"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <h3 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-foreground">
                        {row.shopName}
                      </h3>
                      {row.alreadyLoggedToday.total > 0 && (
                        <span
                          title={loggedTitle}
                          className="num-tabular inline-flex shrink-0 items-center rounded-full border border-border bg-surface-warm px-1.5 py-px text-[10px] font-medium text-muted-foreground"
                        >
                          {addsToExisting ? "+" : ""}Logged{" "}
                          {formatINR(row.alreadyLoggedToday.total)}
                        </span>
                      )}
                    </div>
                    <CurrencyAmount
                      value={rowTotals?.rowTotal ?? 0}
                      className={cn(
                        "shrink-0 text-[15px] font-semibold",
                        (rowTotals?.rowTotal ?? 0) > 0
                          ? "text-foreground"
                          : "text-muted-foreground"
                      )}
                    />
                  </div>

                  <SettlementToggle
                    value={row.settlement}
                    onChange={(next) => updateSettlement(row.key, next)}
                    touch
                    label={`${row.shopName} settlement`}
                  />

                  <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 pt-0.5">
                    {visibleProducts.map((product) => {
                      const draft = row.cells[product.id] ?? {
                        quantity: "",
                        unitRate: "",
                      };
                      const missing = missingSet.has(product.id);
                      const allowDecimal = product.defaultUnit === "kg";
                      const cellKey = `${row.key}|${product.id}`;
                      const editable =
                        editRates || editingRateKey === cellKey;
                      const rateValue = parseDraftNumber(draft.unitRate);

                      return (
                        <div
                          key={product.id}
                          className="flex min-w-0 flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-1 px-0.5">
                            <span
                              className="truncate text-[12px] font-medium text-body-ink"
                              title={product.name}
                            >
                              {product.name}
                            </span>
                            {!editable && (
                              <button
                                type="button"
                                onClick={() => setEditingRateKey(cellKey)}
                                aria-label={`Edit ${product.name} rate for ${row.shopName}`}
                                className={cn(
                                  "num-tabular -mr-1 inline-flex min-h-[44px] shrink-0 items-center rounded-md px-1.5 text-[11px] leading-none transition-colors hover:bg-muted motion-reduce:transition-none",
                                  missing
                                    ? "bg-expense-soft font-semibold text-expense"
                                    : "text-muted-foreground hover:text-foreground"
                                )}
                              >
                                {rateValue > 0
                                  ? formatINR(rateValue)
                                  : "Set rate"}
                              </button>
                            )}
                          </div>
                          <div className="relative flex items-center">
                            <span className="pointer-events-none absolute left-2.5 text-[11px] text-muted-foreground">
                              {unitCue(product.defaultUnit)}
                            </span>
                            <Input
                              type="text"
                              inputMode={allowDecimal ? "decimal" : "numeric"}
                              value={draft.quantity}
                              onChange={(event) =>
                                updateCell(row.key, product.id, {
                                  quantity: sanitizeNumericDraft(
                                    event.target.value,
                                    allowDecimal
                                  ),
                                })
                              }
                              placeholder="0"
                              aria-label={`${row.shopName} ${product.name} quantity (${unitCue(product.defaultUnit)})`}
                              className={cn(
                                "num-tabular h-11 min-h-[44px] w-full bg-card pl-9 pr-2.5 text-right text-base font-medium",
                                missing &&
                                  "border-expense bg-expense-soft text-expense focus-visible:border-expense focus-visible:ring-expense/20"
                              )}
                            />
                          </div>
                          {editable && (
                            <div className="relative flex items-center">
                              <span className="pointer-events-none absolute left-2.5 text-[11px] text-muted-foreground">
                                ₹
                              </span>
                              <Input
                                type="text"
                                inputMode="decimal"
                                autoFocus={
                                  !editRates && editingRateKey === cellKey
                                }
                                value={draft.unitRate}
                                onChange={(event) =>
                                  updateCell(row.key, product.id, {
                                    unitRate: sanitizeNumericDraft(
                                      event.target.value,
                                      true
                                    ),
                                  })
                                }
                                onBlur={() =>
                                  setEditingRateKey((prev) =>
                                    prev === cellKey ? null : prev
                                  )
                                }
                                placeholder="Rate"
                                aria-label={`${row.shopName} ${product.name} rate per ${unitCue(product.defaultUnit)}`}
                                className={cn(
                                  "num-tabular h-11 min-h-[44px] w-full bg-surface-warm pl-6 pr-2.5 text-right text-base",
                                  missing &&
                                    "border-expense bg-expense-soft text-expense focus-visible:border-expense focus-visible:ring-expense/20"
                                )}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {rows.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No wholesale shops yet — add one below.
              </p>
            )}
          </div>

          {/* Add shop */}
          <div className="border-t border-border bg-card px-4 py-4 sm:px-5">
            <div className="flex flex-col gap-2">
              <label
                htmlFor="dispatch-add-shop"
                className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
              >
                Add shop
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="dispatch-add-shop"
                  type="text"
                  value={addShopQuery}
                  onChange={(event) => setAddShopQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAddShop();
                    }
                  }}
                  placeholder="Type a shop name..."
                  className="h-11 min-h-[44px] bg-card text-base md:h-9 md:min-h-0 md:text-[13px]"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleAddShop()}
                  disabled={!addShopQuery.trim()}
                  className="h-11 shrink-0 gap-1.5 bg-card text-xs md:h-9"
                >
                  <Plus className="size-3.5" strokeWidth={1.6} />
                  Add shop
                </Button>
              </div>
              {filteredAddShopSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {filteredAddShopSuggestions.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => handleAddShop(name)}
                      className="inline-flex min-h-11 items-center rounded-full border border-transparent bg-muted/75 px-3 text-xs font-medium text-body-ink transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-muted hover:text-foreground active:scale-[0.97] motion-reduce:transition-none md:min-h-0 md:h-7 md:px-2.5"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sticky summary + action footer */}
        <div className="chrome-translucent shrink-0 border-t border-border bg-card/95 backdrop-blur-md md:bg-surface-warm md:backdrop-blur-none">
          <div className="flex flex-col gap-1 px-4 py-2.5 md:gap-1.5 md:px-5">
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase md:text-[11px]">
                Pack
              </span>
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-contain md:flex-wrap md:overflow-visible">
                {totals.products.filter((col) => col.totalQty > 0).length ===
                0 ? (
                  <span className="text-[11px] text-muted-foreground">
                    No quantities yet
                  </span>
                ) : (
                  totals.products
                    .filter((col) => col.totalQty > 0)
                    .map((col) => (
                      <span
                        key={col.productId}
                        className="num-tabular inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-body-ink"
                      >
                        <span className="font-medium text-foreground">
                          {col.productName}
                        </span>
                        <span className="text-muted-foreground">
                          {formatQtyWithUnit(col.totalQty, col.unit)}
                        </span>
                      </span>
                    ))
                )}
              </div>
              <CurrencyAmount
                value={totals.grandTotal}
                className="hidden shrink-0 text-base font-semibold text-foreground md:inline-flex"
              />
            </div>
            {(totals.activeShopCount > 0 || totals.hasMissingRates) && (
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span className="num-tabular text-[11px] text-muted-foreground">
                  <span className="text-income">
                    Cash {formatINR(totals.cashTotal)}
                  </span>{" "}
                  ·{" "}
                  <span className="text-income">
                    UPI {formatINR(totals.upiTotal)}
                  </span>{" "}
                  ·{" "}
                  <span className="text-udhari">
                    Udhari {formatINR(totals.udhariTotal)}
                  </span>
                </span>
                {totals.hasMissingRates && (
                  <span className="text-[11px] font-medium text-expense">
                    Set missing rates
                  </span>
                )}
              </div>
            )}
          </div>
          <div
            className="flex items-center justify-between gap-2 border-t border-border px-4 pt-2.5 pb-3 md:px-5 md:pt-3"
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClear}
              className="h-12 min-h-[48px] bg-card px-3.5 text-[13px] font-medium text-body-ink hover:bg-muted hover:text-foreground md:h-9 md:min-h-0 md:text-xs"
            >
              Clear
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={saveDisabled}
              className="h-12 min-h-[48px] min-w-0 flex-[1.4] px-3 text-[13px] font-semibold md:h-9 md:min-h-0 md:flex-none md:px-4 md:text-xs"
            >
              <span className="truncate whitespace-nowrap">
                Save {totals.activeShopCount}{" "}
                {totals.activeShopCount === 1 ? "Shop" : "Shops"} ·{" "}
                {formatINR(totals.grandTotal)}
              </span>
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
