"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { BranchPills } from "@/components/BranchPills";
import { ChangeGivenCard } from "@/components/ChangeGivenCard";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { MobileCashbookEntrySheet } from "@/components/MobileCashbookEntrySheet";
import {
  computeDraftLineAmount,
  findLastSaleItemsForParty,
  findLastUdhariDaySaleItems,
  findProductForItem,
  parseNumericInput,
  partyMonogram,
  roundDraftQuantity,
} from "@/components/mobile-cashbook-helpers";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import { ByProfilePill, useProfileControls } from "@/components/Profiles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  SlidingThumb,
  SlidingToggleGroup,
  useSlidingThumb,
} from "@/components/ui/sliding-segmented";
import { computeChangeFromReceived } from "@/lib/change-given";
import { resolveEffectiveHandledBy } from "@/lib/cash-profiles";
import {
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  getDefaultEntryLabel,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import { normalizeAccrualMonth } from "@/lib/storage";
import { groupLedgerEntries, normalizeLedgerPartyAndMode } from "@/lib/ledger-groups";
import { matchesPersonFilter } from "@/lib/cashbook-people-rail";
import {
  UNASSIGNED_PERSON_KEY,
  groupEntriesByPerson,
} from "@/lib/person-groups";
import {
  CHANNEL_LABELS,
  isSyntheticWalkInParty,
  resolvePartyChannel,
  toPaise,
} from "@/lib/party-channels";
import {
  formatSaleLineItemSummary,
  resolvePartyProductRate,
  sumSaleLineItems,
} from "@/lib/party-rates";
import { partitionDailyProducts } from "@/lib/product-order";
import {
  canonicalizeBranchCustomerName,
  composeOrderNoteWithBranch,
  computeUdhariPaymentMonthAttributions,
  extractOrderBranch,
  formatCompactOrderItemLabel,
  formatUdhariPaymentCashbookCue,
  getLoggedBranchTotalsForDate,
  getRecurringUdhariQuickPicks,
  groupDayUdhariOrders,
  normalizeCustomerKey,
  normalizeDeliveryCharge,
  pickNextUnloggedBranch,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
} from "@/lib/udhari";
import {
  type ChangeReimburseMode,
  type CustomerChannel,
  type DayRecord,
  type EntryType,
  type LedgerEntry,
  type PartyRateMap,
  type PaymentMode,
  type ProductItem,
  type ProductUnit,
  type SaleLineItem,
  type UdhariBillingCycle,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";

export type LedgerViewMode = "split" | "table";
type MobileColumnTab = "income" | "expense";
/** `All | Cash | UPI` channel scope for the mixed daily ledger. */
export type ModeFilter = "all" | PaymentMode;
type TypeFilter = "all" | EntryType;

/**
 * True from the `sm` breakpoint up. The composer only fits the long
 * placeholders ("Party / Shop", "Expense label") once the bar has room; on a
 * phone they were cut mid-word with no ellipsis, and a placeholder cannot be
 * shortened in CSS, so the width is read here.
 */
const SM_QUERY = "(min-width: 640px)";

function subscribeSm(onChange: () => void) {
  const mql = window.matchMedia(SM_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const getSmSnapshot = () => window.matchMedia(SM_QUERY).matches;
const getServerSmSnapshot = () => false;

function useIsSmUp() {
  return React.useSyncExternalStore(
    subscribeSm,
    getSmSnapshot,
    getServerSmSnapshot
  );
}

/**
 * Long composer placeholders need a wide bar: they fit from `sm` up to `lg`,
 * but between `lg` and `xl` the desktop icon rail squeezes the party input, so
 * the concise `Party` / `Label` hints are used there instead.
 */
const LONG_PLACEHOLDER_QUERY =
  "(min-width: 640px) and (max-width: 1023px), (min-width: 1280px)";

function subscribeLongPlaceholder(onChange: () => void) {
  const mql = window.matchMedia(LONG_PLACEHOLDER_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const getLongPlaceholderSnapshot = () =>
  window.matchMedia(LONG_PLACEHOLDER_QUERY).matches;
const getServerLongPlaceholderSnapshot = () => false;

function useCanShowLongPlaceholder() {
  return React.useSyncExternalStore(
    subscribeLongPlaceholder,
    getLongPlaceholderSnapshot,
    getServerLongPlaceholderSnapshot
  );
}

/* ---------------------- Wholesale (`Shop`) / Direct ---------------------- */

export interface PartyChannelControls {
  /** Explicit overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised keys of every Udhari account — they resolve `Shop` by default. */
  udhariPartyKeys?: Set<string>;
  /** Persists one party's channel through the page's sync mutation. */
  onSetPartyChannel?: (party: string, channel: CustomerChannel) => void;
}

/**
 * One channel map for every ledger on screen.
 *
 * Channel state travels through context rather than props because other
 * modules (Udhari sheets, Statements surfaces) mount this workspace without
 * owning the store; a single provider in the page keeps the Cashbook, Udhari
 * and Statements reading the same overrides.
 */
export const PartyChannelContext = React.createContext<PartyChannelControls>(
  {}
);

export function usePartyChannelControls(): PartyChannelControls {
  return React.useContext(PartyChannelContext);
}

/**
 * Compact `Shop | Direct` segmented control (DESIGN.md: `--muted` track,
 * `p-0.5`, `--radius-sm` inner items, one active segment on `--card`).
 */
const SEGMENT_ITEM_CLASS =
  "h-6 rounded-[6px] border-0 px-1.5 text-[11px] font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)] active:scale-[0.98]";

export function ChannelToggle({
  channel,
  onChange,
  ariaLabel = "Party channel",
  className,
  itemClassName,
}: {
  channel: CustomerChannel;
  onChange: (next: CustomerChannel) => void;
  ariaLabel?: string;
  className?: string;
  /** Extra classes for each segment — the composer passes touch-sized mobile rules. */
  itemClassName?: string;
}) {
  return (
    <SlidingToggleGroup
      value={[channel]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "wholesale" || next === "direct") onChange(next);
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="wholesale"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        {CHANNEL_LABELS.wholesale}
      </ToggleGroupItem>
      <ToggleGroupItem
        value="direct"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        {CHANNEL_LABELS.direct}
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );
}

/**
 * Compact `Cash | UPI` segmented control, matching `ChannelToggle`'s visual
 * spec exactly (`--muted` track, `p-0.5`, `--radius-sm` items, `h-6`,
 * `text-[11px]`) so a mixed ledger's two toggles read as one control family.
 */
export function PaymentModeToggle({
  mode,
  onChange,
  ariaLabel = "Payment mode",
  className,
  itemClassName,
}: {
  mode: PaymentMode;
  onChange: (next: PaymentMode) => void;
  ariaLabel?: string;
  className?: string;
  /** Extra classes for each segment — the composer passes touch-sized mobile rules. */
  itemClassName?: string;
}) {
  return (
    <SlidingToggleGroup
      value={[mode]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "cash" || next === "upi") onChange(next);
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="cash"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        Cash
      </ToggleGroupItem>
      <ToggleGroupItem
        value="upi"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        UPI
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );
}

/** Income payment modes: Cash, UPI, or native Udhari (credit order). */
export type IncomeMode = PaymentMode | "udhari";

/**
 * Compact `Cash | UPI | Udhari` segmented control for the income composer,
 * matching `PaymentModeToggle`'s visual spec.
 */
export function IncomeModeToggle({
  mode,
  onChange,
  ariaLabel = "Income payment mode",
  className,
  itemClassName,
}: {
  mode: IncomeMode;
  onChange: (next: IncomeMode) => void;
  ariaLabel?: string;
  className?: string;
  /** Extra classes for each segment — the composer passes touch-sized mobile rules. */
  itemClassName?: string;
}) {
  return (
    <SlidingToggleGroup
      value={[mode]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "cash" || next === "upi" || next === "udhari") {
          onChange(next);
        }
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="cash"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        Cash
      </ToggleGroupItem>
      <ToggleGroupItem
        value="upi"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        UPI
      </ToggleGroupItem>
      <ToggleGroupItem
        value="udhari"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        Udhari
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );
}

function isMonthlyUdhariCustomer(
  name: string,
  cycles?: Record<string, UdhariBillingCycle> | null
): boolean {
  const key = normalizeCustomerKey(name);
  if (!key) return false;
  if (key === "yojak bhide" || key === "yojak bhidhe") return true;
  return resolveUdhariBillingCycle(name, cycles) === "monthly";
}

/**
 * The one `UPI` marker in a mixed ledger. Cash rows stay clean, so this badge
 * is meaningful: it says the row moved no notes in or out of the pouch.
 */
function UpiBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-primary-soft-border bg-primary-soft px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-primary",
        className
      )}
    >
      UPI
    </span>
  );
}

/**
 * Subtle clickable `Shop` / `Direct` badge on a named income party. Clicking
 * flips the party's channel everywhere (Cashbook, register, Udhari, Statements)
 * through one `partyChannels` override.
 */
export function ChannelBadge({
  channel,
  onToggle,
  className,
}: {
  channel: CustomerChannel;
  onToggle?: () => void;
  className?: string;
}) {
  const next = channel === "wholesale" ? "direct" : "wholesale";
  const label = CHANNEL_LABELS[channel];
  const nextLabel = CHANNEL_LABELS[next];
  // One quiet neutral pill for both channels: the badge is a fixable label,
  // not a status. Tinting one channel and not the other made `Shop` read as a
  // state worth noticing beside the `UPI` and `Udhari` badges, which are.
  // No resting border — only a whisper-subtle fill — so real status badges
  // keep their weight; the hover/focus state still reads as a control.
  const badgeClass = cn(
    "inline-flex shrink-0 items-center rounded-full border border-transparent bg-muted/45 px-1.5 py-px text-[10px] font-normal whitespace-nowrap text-muted-foreground transition-colors dark:bg-muted/50",
    className
  );
  // A read-only badge stays a span: a button that does nothing is a trap for
  // keyboard and screen-reader users.
  if (!onToggle) {
    return <span className={badgeClass}>{label}</span>;
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      title={`${label} · tap to mark ${nextLabel}`}
      aria-label={`Channel: ${label}. Switch to ${nextLabel}`}
      // The visual pill stays compact, while the pseudo-element extends the
      // click/tap target so the toggle never becomes a pixel hunt.
      className={cn(
        badgeClass,
        "relative transition-[scale,color,background-color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.95] after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] hover:border-primary/40 hover:bg-primary-soft hover:text-primary focus-visible:z-10 focus-visible:border-primary/40 focus-visible:bg-primary-soft focus-visible:text-primary"
      )}
    >
      {label}
    </button>
  );
}

/** True when a row is a real party name whose channel can be flipped. */
function isChannelTaggableParty(name: string): boolean {
  return name.trim().length > 0 && !isSyntheticWalkInParty(name);
}

/** Quiet inline attribution metadata on tagged ledger rows (untagged rows stay clean). */
function ProfileTag({ name }: { name: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-normal whitespace-nowrap text-muted-foreground/85">
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50"
      />
      {name}
    </span>
  );
}

/* --------------------- Inline multi-product entry strip ------------------- */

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

function SaleItemsStrip({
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

interface SettlementAdjustmentFieldsProps {
  entryType: EntryType;
  mode: PaymentMode;
  handledBy: string | null;
  amount: number;
  changeOpen: boolean;
  customerGaveRaw: string;
  changeGivenMode: PaymentMode;
  changeReimburseMode: ChangeReimburseMode;
  personalUpiExpense: boolean;
  onToggleChange: () => void;
  onChangeCustomerGaveRaw: (value: string) => void;
  onChangeGivenMode: (mode: PaymentMode) => void;
  onChangeReimburseMode: (mode: ChangeReimburseMode) => void;
  /** Edit flows: inline `Pocket of` picker inside the change card. */
  onChangeHandledBy?: (profileId: string | null) => void;
  onTogglePersonalUpiExpense: () => void;
  /** Hide the toggle for host layouts that park it in their own meta row. */
  showToggle?: boolean;
  /** Desktop-density card; false for touch-first phone rows. */
  compact?: boolean;
  /** Cap quick chips on tight phone rows. */
  maxChips?: number;
}

/**
 * Delivery Person Settlement controls.
 *
 * Cash income: `+ Change given` opens the compact `Customer gave (₹)` card
 * (change derived from the bill; `Paid change by` Cash | UPI; for a tagged
 * profile `Get ₹X back` From pouch | Via GPay). Untagged Pouch entries show a
 * quiet note explaining the box/UPI effect instead of a reimbursement toggle.
 * UPI expense: a single `Paid from own UPI (reimburse)` toggle, default OFF.
 */
function SettlementAdjustmentFields({
  entryType,
  mode,
  handledBy,
  amount,
  changeOpen,
  customerGaveRaw,
  changeGivenMode,
  changeReimburseMode,
  personalUpiExpense,
  onToggleChange,
  onChangeCustomerGaveRaw,
  onChangeGivenMode,
  onChangeReimburseMode,
  onChangeHandledBy,
  onTogglePersonalUpiExpense,
  showToggle = true,
  compact = false,
  maxChips = 3,
}: SettlementAdjustmentFieldsProps) {
  const isIncome = entryType === "income";
  const isCashIncome = isIncome && mode === "cash";
  const hasProfile = handledBy !== null;
  const billAmount = Math.round(Math.max(0, amount) * 100) / 100;
  const parsedCustomerGave = parseNumericInput(customerGaveRaw);
  const changeValue =
    isCashIncome && changeOpen && parsedCustomerGave !== null
      ? computeChangeFromReceived(billAmount, parsedCustomerGave)
      : undefined;
  const canPersonalUpiExpense = !isIncome && mode === "upi" && hasProfile;

  if (isCashIncome) {
    return (
      <div className="flex flex-col gap-1.5">
        {showToggle && !changeOpen && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={false}
              onClick={onToggleChange}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-input bg-card px-2.5 text-xs font-medium whitespace-nowrap text-body-ink transition-colors hover:border-primary/40 hover:bg-surface-warm sm:h-7"
            >
              <ArrowLeftRight
                className="size-3 shrink-0"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>+ Change given</span>
            </button>
          </div>
        )}
        {changeOpen && (
          <ChangeGivenCard
            billAmount={billAmount}
            customerGaveRaw={customerGaveRaw}
            onChangeCustomerGaveRaw={onChangeCustomerGaveRaw}
            changeValue={changeValue}
            changeGivenMode={changeGivenMode}
            onChangeGivenMode={onChangeGivenMode}
            changeReimburseMode={changeReimburseMode}
            onChangeReimburseMode={onChangeReimburseMode}
            handledBy={handledBy}
            onChangeHandledBy={onChangeHandledBy}
            onClose={onToggleChange}
            compact={compact}
            maxChips={maxChips}
          />
        )}
      </div>
    );
  }

  if (canPersonalUpiExpense && showToggle) {
    return (
      <button
        type="button"
        aria-pressed={personalUpiExpense}
        onClick={onTogglePersonalUpiExpense}
        className={cn(
          "inline-flex h-9 w-fit items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors sm:h-7",
          personalUpiExpense
            ? "border-udhari/40 bg-udhari-soft text-udhari"
            : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
        )}
      >
        <Wallet className="size-3 shrink-0" strokeWidth={1.6} aria-hidden="true" />
        <span>Paid from own UPI (reimburse)</span>
        <span
          className={cn(
            "rounded-full border px-1.5 py-0.5 text-[10px] leading-none",
            personalUpiExpense
              ? "border-udhari/40 bg-card font-semibold"
              : "border-border bg-card text-muted-foreground"
          )}
        >
          {personalUpiExpense ? "ON" : "OFF"}
        </span>
      </button>
    );
  }

  return null;
}

interface ComposerProps {
  type: EntryType;
  fixedMode?: PaymentMode;
  suggestions: string[];
  quickPickOptions: string[];
  partyInputRef: React.RefObject<HTMLInputElement | null>;
  products?: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  /** The Cashbook date currently open — dates native Udhari orders. */
  selectedDate: string;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  /** Native Udhari logging from the Income composer. */
  onAddUdhariOrders?: (payloads: UdhariOrderPayload[]) => void;
  onOpenShopRates?: (party?: string) => void;
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
    /** Income only: the `Shop | Direct` channel chosen in the composer. */
    channel?: CustomerChannel;
    /** Profile id, or `null` for an explicit Pouch / Unassigned entry. */
    handledBy?: string | null;
    /** Cash income only: change given to the customer from own pocket. */
    changeGiven?: number;
    /** How the delivery person paid the change back: cash or UPI. */
    changeGivenMode?: PaymentMode;
    /** How the delivery person gets changeGiven back: pouch or GPay. */
    changeReimburseMode?: ChangeReimburseMode;
    /** True when the handler paid a UPI expense from personal UPI. */
    personalUpi?: boolean;
    /** Expense only: `YYYY-MM` P&L month when it differs from the paid month. */
    accrualMonth?: string;
    /** Income only: product line items entered in the inline strip. */
    items?: SaleLineItem[];
  }) => void;
  onOpenUdhariDrawer?: (prefillCustomer?: string) => void;
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  onOpenCustomerUdhari?: (customer: string) => void;
}

function QuickAddComposer({
  type,
  fixedMode,
  suggestions,
  quickPickOptions,
  partyInputRef,
  products = [],
  partyRates,
  allDays,
  allUdhariOrders,
  selectedDate,
  udhariBillingCycles,
  onAddUdhariOrders,
  onOpenShopRates,
  onAddEntry,
  onOpenUdhariDrawer,
  pendingUdhariByCustomer,
  onOpenCustomerUdhari,
}: ComposerProps) {
  const isIncome = type === "income";
  const [party, setParty] = React.useState("");
  const [note, setNote] = React.useState("");
  const [showNote, setShowNote] = React.useState(false);
  const [amountRaw, setAmountRaw] = React.useState("");
  // `null` = follow the party default (Cash for shops / counter). A manual
  // tap on Cash|UPI|Udhari overrides only this entry; picking another party resets it.
  const [modeOverride, setModeOverride] = React.useState<IncomeMode | null>(
    null
  );
  const [selectedBranch, setSelectedBranch] = React.useState<string | null>(
    null
  );
  // Bumped after an Udhari save so the product strip remounts with zeroed qty.
  const [itemsResetKey, setItemsResetKey] = React.useState(0);
  const [dropdownOpen, setDropdownOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [amountError, setAmountError] = React.useState(false);
  const [itemsOpen, setItemsOpen] = React.useState(false);
  const [composerItems, setComposerItems] = React.useState<SaleLineItem[]>([]);
  const [autoSumPaused, setAutoSumPaused] = React.useState(false);
  const [changeOpen, setChangeOpen] = React.useState(false);
  const [customerGaveRaw, setCustomerGaveRaw] = React.useState("");
  const [changeGivenMode, setChangeGivenMode] =
    React.useState<PaymentMode>("cash");
  const [changeReimburseMode, setChangeReimburseMode] =
    React.useState<ChangeReimburseMode>("pouch");
  // UPI expenses default OFF so logging Mom's expense stays clean.
  const [personalUpiExpense, setPersonalUpiExpense] = React.useState(false);
  // Expense P&L month: default follows the selected day's month; one tap files
  // the expense into the prior month's profit without moving its cash date.
  const [expenseForPriorMonth, setExpenseForPriorMonth] =
    React.useState(false);
  const composerDayYM = getYearMonth(selectedDate);
  const composerPrevYM = shiftYearMonth(composerDayYM, -1);
  const composerAccrualMonth =
    !isIncome && expenseForPriorMonth ? composerPrevYM : undefined;

  const showItemsControl = isIncome && products.length > 0;
  const composerItemsTotal = React.useMemo(
    () => sumSaleLineItems(composerItems),
    [composerItems]
  );
  const amountParsed = parseNumericInput(amountRaw);
  const amountOverrideDiffers =
    showItemsControl &&
    composerItems.length > 0 &&
    composerItemsTotal > 0 &&
    amountParsed !== null &&
    amountParsed > 0 &&
    Math.abs(amountParsed - composerItemsTotal) > 0.004;

  // Keep the compound bar's ₹ amount in step with the product strip unless
  // the operator has typed a deliberate round-off override.
  const handleComposerItemsChange = React.useCallback(
    (next: SaleLineItem[]) => {
      setComposerItems(next);
      if (next.length === 0) {
        setAutoSumPaused(false);
        return;
      }
      if (autoSumPaused) return;
      const total = sumSaleLineItems(next);
      if (total > 0) setAmountRaw(String(total));
    },
    [autoSumPaused]
  );

  const toggleItemsStrip = () => {
    if (itemsOpen) {
      setItemsOpen(false);
      setComposerItems([]);
      setAutoSumPaused(false);
    } else {
      setItemsOpen(true);
    }
  };

  const handleAmountInputChange = (value: string) => {
    setAmountRaw(value);
    if (amountError) setAmountError(false);
    if (!showItemsControl || composerItems.length === 0) return;
    const parsed = parseNumericInput(value);
    if (
      parsed === null ||
      parsed <= 0 ||
      Math.abs(parsed - composerItemsTotal) > 0.004
    ) {
      setAutoSumPaused(true);
    } else {
      setAutoSumPaused(false);
    }
  };

  const matchItemsAmount = () => {
    if (composerItemsTotal > 0) {
      setAmountRaw(String(composerItemsTotal));
      setAutoSumPaused(false);
      setAmountError(false);
    }
  };

  const { partyChannels, udhariPartyKeys } = usePartyChannelControls();
  const { activeProfileId } = useProfileControls();
  // `undefined` means "follow the active device profile"; `null` is an
  // explicit Pouch / Unassigned pick; a value is a 1-tap override for logging
  // on someone else's behalf.
  const [handledByOverride, setHandledByOverride] = React.useState<
    string | null | undefined
  >(undefined);
  const effectiveHandledBy = resolveEffectiveHandledBy(
    handledByOverride,
    activeProfileId
  );
  // `null` means "follow the party's resolved channel"; a value is an explicit
  // tap. Zero extra clicks for a repeat party, one tap for a new one.
  const [channelOverride, setChannelOverride] =
    React.useState<CustomerChannel | null>(null);

  const amountInputRef = React.useRef<HTMLInputElement>(null);
  const canUseUdhari = Boolean(
    isIncome && fixedMode !== "upi" && onAddUdhariOrders
  );
  const activeMode: IncomeMode = fixedMode ?? modeOverride ?? "cash";
  const activeIsUdhari = canUseUdhari && activeMode === "udhari";
  // Narrowed payment mode for the legacy Cash/UPI controls & `onAddEntry`.
  const paymentMode: PaymentMode = activeMode === "udhari" ? "cash" : activeMode;
  const customerBranches = React.useMemo(
    () => (isIncome ? resolveCustomerBranches(party) : []),
    [isIncome, party]
  );
  const loggedBranchTotals = React.useMemo(
    () =>
      isIncome && canUseUdhari
        ? getLoggedBranchTotalsForDate(
            allUdhariOrders ?? [],
            party,
            selectedDate
          )
        : {},
    [isIncome, canUseUdhari, allUdhariOrders, party, selectedDate]
  );

  // Branch in effect for this draft: the explicit pick when it still belongs
  // to this party, else the next unlogged branch (wrapping when all logged).
  const activeBranch =
    activeIsUdhari && customerBranches.length > 0
      ? selectedBranch && customerBranches.includes(selectedBranch)
        ? selectedBranch
        : pickNextUnloggedBranch(customerBranches, loggedBranchTotals)
      : null;

  // Udhari lines bill at qty × rate — the compound bar mirrors the live item
  // sum, never a manual round-off override.
  const displayedAmountRaw = activeIsUdhari
    ? composerItemsTotal > 0
      ? String(composerItemsTotal)
      : ""
    : amountRaw;

  const composerAmountForPreview =
    (amountParsed ?? 0) > 0 ? (amountParsed ?? 0) : composerItemsTotal;
  const composerBillAmount =
    Math.round(Math.max(0, composerAmountForPreview) * 100) / 100;
  const parsedCustomerGave = parseNumericInput(customerGaveRaw);
  const composerChangeValue =
    isIncome &&
    activeMode === "cash" &&
    changeOpen &&
    parsedCustomerGave !== null
      ? computeChangeFromReceived(composerBillAmount, parsedCustomerGave)
      : undefined;
  const canComposerPersonalUpiExpense =
    !isIncome && activeMode === "upi" && effectiveHandledBy !== null;

  const toggleComposerChange = () => {
    setChangeOpen((prev) => {
      if (prev) {
        setCustomerGaveRaw("");
        setChangeGivenMode("cash");
        setChangeReimburseMode("pouch");
      } else {
        setChangeGivenMode("cash");
      }
      return !prev;
    });
  };

  const resolvedChannel: CustomerChannel = isIncome
    ? resolvePartyChannel(party, partyChannels, udhariPartyKeys)
    : "direct";
  const effectiveChannel = channelOverride ?? resolvedChannel;

  const filteredSuggestions = React.useMemo(() => {
    const q = party.trim().toLowerCase();
    if (!q) return suggestions.slice(0, 6);
    return suggestions.filter((s) => s.toLowerCase().includes(q)).slice(0, 6);
  }, [party, suggestions]);

  const pendingMatch = React.useMemo(() => {
    if (!isIncome || !pendingUdhariByCustomer) return undefined;
    const key = normalizeCustomerKey(party);
    if (!key) return undefined;
    const match = pendingUdhariByCustomer[key];
    return match && match.balance > 0 ? match : undefined;
  }, [isIncome, party, pendingUdhariByCustomer]);

  const selectSuggestion = (
    value: string,
    options?: { forceUdhari?: boolean }
  ) => {
    setParty(value);
    // The toggles belong to the name they were tapped for: picking a different
    // party re-derives Shop/Direct + Cash instead of carrying the old override.
    setChannelOverride(null);
    setModeOverride(null);
    setSelectedBranch(null);
    const useUdhari =
      canUseUdhari &&
      (options?.forceUdhari === true ||
        isMonthlyUdhariCustomer(value, udhariBillingCycles));
    if (useUdhari) {
      setModeOverride("udhari");
      setChannelOverride("wholesale");
      const branches = resolveCustomerBranches(value);
      if (branches.length > 0) {
        setSelectedBranch(
          pickNextUnloggedBranch(
            branches,
            getLoggedBranchTotalsForDate(
              allUdhariOrders ?? [],
              value,
              selectedDate
            )
          )
        );
      }
      setAutoSumPaused(false);
    }
    setActiveIndex(0);
    setDropdownOpen(false);
    if (showItemsControl) {
      if (!itemsOpen) setItemsOpen(true);
    } else if (!useUdhari) {
      amountInputRef.current?.focus();
    }
  };

  const handlePartyValueChange = (next: string) => {
    if (next.trim().toLowerCase() !== party.trim().toLowerCase()) {
      // Free-typed edits are party changes too: a tap must never follow a
      // different name into `partyChannels`.
      setChannelOverride(null);
      if (canUseUdhari && isMonthlyUdhariCustomer(next, udhariBillingCycles)) {
        setModeOverride("udhari");
        setChannelOverride("wholesale");
        const branches = resolveCustomerBranches(next);
        if (branches.length > 0) {
          setSelectedBranch(
            pickNextUnloggedBranch(
              branches,
              getLoggedBranchTotalsForDate(
                allUdhariOrders ?? [],
                next,
                selectedDate
              )
            )
          );
        } else {
          setSelectedBranch(null);
        }
        if (showItemsControl && !itemsOpen) setItemsOpen(true);
      } else {
        setModeOverride(null);
        setSelectedBranch(null);
      }
    }
    setParty(next);
    setActiveIndex(0);
    setDropdownOpen(true);
  };

  const handleModeChange = (next: IncomeMode) => {
    if (next === "udhari") {
      if (!canUseUdhari) return;
      setModeOverride("udhari");
      setChannelOverride("wholesale");
      setChangeOpen(false);
      setCustomerGaveRaw("");
      setChangeGivenMode("cash");
      setChangeReimburseMode("pouch");
      setAutoSumPaused(false);
      if (composerItemsTotal > 0) setAmountRaw(String(composerItemsTotal));
      if (showItemsControl && !itemsOpen) setItemsOpen(true);
      if (customerBranches.length > 0) {
        setSelectedBranch((prev) =>
          prev && customerBranches.includes(prev)
            ? prev
            : pickNextUnloggedBranch(customerBranches, loggedBranchTotals)
        );
      }
      return;
    }
    setModeOverride(next);
    if (activeIsUdhari) {
      setChannelOverride(null);
      setSelectedBranch(null);
      setAutoSumPaused(false);
      setAmountRaw(composerItemsTotal > 0 ? String(composerItemsTotal) : "");
    }
  };

  const commit = (itemsOverride?: SaleLineItem[]) => {
    const currentItems = Array.isArray(itemsOverride)
      ? itemsOverride
      : composerItems;
    const currentItemsTotal =
      currentItems === composerItems
        ? composerItemsTotal
        : sumSaleLineItems(currentItems);
    const useItemSum =
      showItemsControl &&
      itemsOpen &&
      currentItems.length > 0 &&
      !autoSumPaused &&
      currentItemsTotal > 0;
    const parsed = useItemSum
      ? currentItemsTotal
      : Number(amountRaw.replace(/,/g, "").trim());
    const rounded = Math.round(parsed * 100) / 100;
    // Every new entry names its party — a blank row is no longer a "walk-in"
    // by accident, it is an unattributable entry. Historical unnamed rows keep
    // their Walk-in labels; only new writes are gated.
    const trimmedParty = party.trim();
    if (!trimmedParty) {
      toast.error("Please enter a name", {
        description: isIncome
          ? "Add the shop or customer this income came from."
          : "Add the label for this expense.",
      });
      partyInputRef.current?.focus();
      return;
    }
    // Native Udhari mode: writes credit orders only and never touches the
    // Cashbook / Cash Box (`onAddEntry` is not called).
    if (activeIsUdhari && onAddUdhariOrders) {
      if (!showItemsControl || currentItems.length === 0) {
        toast.error("Add at least one product", {
          description: "Choose the products delivered to this Udhari branch.",
        });
        if (showItemsControl) setItemsOpen(true);
        return;
      }
      if (currentItemsTotal < 0.01) {
        toast.error("Enter an item rate", {
          description: "Add quantity and rate for at least one product.",
        });
        setItemsOpen(true);
        return;
      }
      const branches = customerBranches;
      const branch = activeBranch;
      const composedNote = composeOrderNoteWithBranch(branch, note);
      const customer = canonicalizeBranchCustomerName(trimmedParty);
      // Only priced lines become credit orders (matches mobile's activeItems).
      const billableItems = currentItems.filter(
        (item) => item.unitRate > 0 && item.amount > 0
      );
      const payloads: UdhariOrderPayload[] = billableItems.map((item) => ({
        date: selectedDate,
        customer,
        ...(item.productId ? { productId: item.productId } : {}),
        productName: item.productName,
        quantity: item.quantity,
        unit: item.unit,
        ...(item.unit === "pkt"
          ? { piecesPerPacket: item.piecesPerPacket ?? 2 }
          : {}),
        unitRate: item.unitRate,
        amount: item.amount,
        ...(composedNote ? { note: composedNote } : {}),
        channel: "wholesale" as const,
      }));
      onAddUdhariOrders(payloads);
      if (branches.length > 0) {
        const addedTotal =
          Math.round(
            payloads.reduce((sum, payload) => sum + payload.amount, 0) * 100
          ) / 100;
        const nextTotals: Record<string, number> = { ...loggedBranchTotals };
        if (branch) {
          nextTotals[branch] =
            Math.round(((nextTotals[branch] ?? 0) + addedTotal) * 100) / 100;
        }
        setSelectedBranch(
          pickNextUnloggedBranch(branches, nextTotals, branch)
        );
      }
      // Reset quantities for the next branch and stay on the same customer.
      setParty(customer);
      setNote("");
      setAmountRaw("");
      setAmountError(false);
      setAutoSumPaused(false);
      setComposerItems([]);
      setItemsResetKey((prev) => prev + 1);
      setItemsOpen(true);
      setHandledByOverride(undefined);
      setChangeOpen(false);
      setCustomerGaveRaw("");
      setChangeGivenMode("cash");
      setChangeReimburseMode("pouch");
      setPersonalUpiExpense(false);
      return;
    }
    // Product items are mandatory on fresh income entries so the ledger always
    // records what the money was received for.
    if (showItemsControl && currentItems.length === 0) {
      toast.error("Add at least one product", {
        description: "Choose the products delivered for this income entry.",
      });
      setItemsOpen(true);
      return;
    }
    if (
      showItemsControl &&
      currentItems.length > 0 &&
      currentItemsTotal < 0.01
    ) {
      toast.error("Enter an item rate", {
        description: "Add quantity and rate for at least one product.",
      });
      setItemsOpen(true);
      return;
    }
    // Validate the rounded value: a sub-paisa amount would persist as ₹0,
    // which the server rejects (400 on the whole outbox batch).
    if (!Number.isFinite(parsed) || rounded < 0.01) {
      setAmountError(true);
      amountInputRef.current?.focus();
      return;
    }
    const entryItems =
      showItemsControl && currentItems.length > 0 ? currentItems : undefined;
    const changeOut = composerChangeValue;
    onAddEntry({
      type,
      party: trimmedParty,
      note: note.trim() || undefined,
      amount: rounded,
      mode: paymentMode,
      ...(isIncome ? { channel: effectiveChannel } : {}),
      handledBy: effectiveHandledBy,
      ...(changeOut !== undefined
        ? {
            changeGiven: changeOut,
            changeGivenMode,
            changeReimburseMode:
              effectiveHandledBy !== null ? changeReimburseMode : "pouch",
          }
        : {}),
      ...(!isIncome && canComposerPersonalUpiExpense && personalUpiExpense
        ? { personalUpi: true }
        : {}),
      ...(composerAccrualMonth ? { accrualMonth: composerAccrualMonth } : {}),
      ...(entryItems ? { items: entryItems } : {}),
    });
    setParty("");
    setNote("");
    setShowNote(false);
    setAmountRaw("");
    setModeOverride(null);
    setSelectedBranch(null);
    setAmountError(false);
    setChannelOverride(null);
    setHandledByOverride(undefined);
    setChangeOpen(false);
    setCustomerGaveRaw("");
    setChangeGivenMode("cash");
    setChangeReimburseMode("pouch");
    setPersonalUpiExpense(false);
    setExpenseForPriorMonth(false);
    setItemsOpen(false);
    setComposerItems([]);
    setAutoSumPaused(false);
    setDropdownOpen(false);
    partyInputRef.current?.focus();
  };

  const hasUdhariTrigger = Boolean(
    isIncome && fixedMode !== "upi" && onOpenUdhariDrawer
  );
  // The legacy jump button only remains when native Udhari mode is unavailable.
  const canJumpToUdhari = hasUdhariTrigger && !canUseUdhari;

  const isSmUp = useIsSmUp();
  const canShowLongPlaceholder = useCanShowLongPlaceholder();
  // A clipped placeholder is never a real hint, so narrow bars (below `sm` or
  // between `lg` and `xl`) carry the short word only. The aria-label keeps the
  // full name at every width.
  const partyPlaceholder = isIncome
    ? canShowLongPlaceholder
      ? "Party / Shop"
      : "Party"
    : canShowLongPlaceholder
      ? "Expense label"
      : "Label";

  // The + Note / Udhari pills: parked at the right edge of the composer's meta
  // row (beside the mode / channel toggles), so they have exactly one home in
  // every variant.
  const noteAndUdhariPills = (
    <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
      {showItemsControl && (
        <button
          type="button"
          aria-pressed={itemsOpen}
          onClick={toggleItemsStrip}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
            itemsOpen || composerItems.length > 0
              ? "border-primary bg-primary-soft font-medium text-primary"
              : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
          )}
        >
          <Package className="size-3" strokeWidth={1.6} />
          <span>
            {composerItems.length > 0
              ? `Items (${composerItems.length})`
              : "+ Items"}
          </span>
        </button>
      )}
      {isIncome && activeMode === "cash" && (
        <button
          type="button"
          aria-pressed={changeOpen}
          onClick={toggleComposerChange}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
            changeOpen
              ? "border-primary bg-primary-soft font-medium text-primary"
              : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
          )}
        >
          <ArrowLeftRight className="size-3" strokeWidth={1.6} />
          <span>{changeOpen ? "Change given" : "+ Change given"}</span>
          {composerChangeValue !== undefined && (
            <span className="num-tabular font-semibold">
              {formatINR(composerChangeValue)}
            </span>
          )}
        </button>
      )}
      {canComposerPersonalUpiExpense && (
        <button
          type="button"
          aria-pressed={personalUpiExpense}
          onClick={() => setPersonalUpiExpense((prev) => !prev)}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
            personalUpiExpense
              ? "border-udhari/40 bg-udhari-soft font-medium text-udhari"
              : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
          )}
        >
          <Wallet className="size-3" strokeWidth={1.6} />
          <span>Own UPI (reimburse)</span>
          <span
            className={cn(
              "rounded-full border px-1 py-0 text-[9px] leading-tight",
              personalUpiExpense
                ? "border-udhari/40 bg-card font-semibold"
                : "border-border bg-card text-muted-foreground"
            )}
          >
            {personalUpiExpense ? "ON" : "OFF"}
          </span>
        </button>
      )}
      {!isIncome && (
        <button
          type="button"
          aria-pressed={expenseForPriorMonth}
          onClick={() => setExpenseForPriorMonth((prev) => !prev)}
          title="Choose which month's P&L counts this expense"
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
            expenseForPriorMonth
              ? "border-udhari/40 bg-udhari-soft font-medium text-udhari"
              : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
          )}
        >
          <CalendarDays className="size-3" strokeWidth={1.6} aria-hidden="true" />
          <span>
            For:{" "}
            {formatMonthNameShort(
              expenseForPriorMonth ? composerPrevYM : composerDayYM
            )}
          </span>
        </button>
      )}
      {/* Same bordered pill as `+ Udhari` beside it — a chrome-less text
          button next to a bordered pill read as two classes of action. */}
      <button
        type="button"
        aria-pressed={showNote}
        onClick={() => setShowNote((prev) => !prev)}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
          showNote
            ? "border-primary bg-primary-soft font-medium text-primary"
            : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
        )}
      >
        <StickyNote className="size-3" strokeWidth={1.6} />
        <span>{showNote ? "Hide note" : "+ Note"}</span>
      </button>

      {canJumpToUdhari && onOpenUdhariDrawer && (
        <button
          type="button"
          onClick={() => onOpenUdhariDrawer(party.trim() || undefined)}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-transparent bg-udhari-soft/85 px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-udhari transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-udhari-soft active:scale-[0.97]"
        >
          <Plus className="size-3" strokeWidth={1.75} />
          <span>Udhari</span>
        </button>
      )}
    </div>
  );

  const itemsStrip =
    showItemsControl && itemsOpen ? (
      <SaleItemsStrip
        key={itemsResetKey}
        party={party}
        products={products}
        partyRates={partyRates}
        allDays={allDays}
        allUdhariOrders={allUdhariOrders}
        udhariBranch={activeBranch}
        onItemsChange={handleComposerItemsChange}
        onOpenShopRates={onOpenShopRates}
        onEnter={(items) => commit(items)}
        autoFocusFirstQty
        hideHeaderOnMobile={!isSmUp}
        overrideSummary={
          amountOverrideDiffers
            ? {
                itemsTotal: composerItemsTotal,
                paid: amountParsed ?? 0,
                onMatch: matchItemsAmount,
              }
            : null
        }
      />
    ) : null;

  const recurringUdhariQuickPicks = React.useMemo(
    () =>
      isIncome && canUseUdhari
        ? getRecurringUdhariQuickPicks({
            udhariOrders: allUdhariOrders,
            udhariBillingCycles,
            excludeNames: quickPickOptions,
            limit: 5,
          })
        : [],
    [
      isIncome,
      canUseUdhari,
      allUdhariOrders,
      udhariBillingCycles,
      quickPickOptions,
    ]
  );
  const canonicalPartyKey = normalizeCustomerKey(
    canonicalizeBranchCustomerName(party)
  );

  const quickPickChips = [
    ...quickPickOptions.map((chip) => {
      const active = party.trim().toLowerCase() === chip.toLowerCase();
      return (
        <button
          key={chip}
          type="button"
          onClick={() => selectSuggestion(chip)}
          className={cn(
            // Quiet by default: a quick pick is a shortcut, not a state. Only the
            // active chip speaks in the primary tint, so the chips never compete
            // with the `Cash | UPI` / `Shop | Direct` toggles beside them.
            "inline-flex h-10 shrink-0 items-center justify-center rounded-full border px-3 text-[13px] font-normal whitespace-nowrap transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:h-auto sm:px-2 sm:py-0.5 sm:text-[11px]",
            active
              ? "border-transparent bg-primary-soft font-medium text-primary"
              : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
          )}
        >
          {chip}
        </button>
      );
    }),
    ...recurringUdhariQuickPicks.map((name) => {
      const active = canonicalPartyKey === normalizeCustomerKey(name);
      return (
        <button
          key={`udhari-${name}`}
          type="button"
          aria-pressed={active}
          onClick={() => selectSuggestion(name, { forceUdhari: true })}
          className={cn(
            "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] font-normal whitespace-nowrap transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:h-auto sm:px-2 sm:py-0.5 sm:text-[11px]",
            active
              ? "border-udhari/40 bg-udhari-soft font-medium text-udhari"
              : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
          )}
        >
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-udhari"
          />
          <span>{name}</span>
          <span className="text-[10px] font-semibold text-udhari/90">
            Udhari
          </span>
        </button>
      );
    }),
    ...(isIncome && canJumpToUdhari
      ? [
          <button
            key="yojak-bhide-udhari"
            type="button"
            onClick={() => onOpenUdhariDrawer?.("Yojak Bhide")}
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-full border border-udhari/30 bg-udhari-soft px-3 text-[13px] font-medium whitespace-nowrap text-udhari transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:h-auto sm:px-2 sm:py-0.5 sm:text-[11px]"
          >
            Yojak Bhide · Udhari
          </button>,
        ]
      : []),
  ];

  if (!isSmUp) {
    return (
      <>
        <div className="border-b border-border/70 bg-surface-warm/70 px-4 py-3 dark:bg-background/35">
          <div className="flex flex-col gap-2.5">
            {/* Touch-first compound bar: 48px tall, 16px inputs so iOS never
                zooms on focus, and a full-height Add target. */}
            <div className="relative">
              <div
                className={cn(
                  "flex h-12 items-stretch rounded-lg border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.04)] transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25",
                  amountError ? "border-destructive focus-within:border-destructive" : "border-border"
                )}
              >
                <div className="relative flex min-w-0 flex-1 items-center rounded-l-[7px]">
                  <input
                    ref={partyInputRef}
                    value={party}
                    onFocus={() => setDropdownOpen(true)}
                    onBlur={(e) => {
                      const value = e.target.value.trim();
                      setTimeout(() => setDropdownOpen(false), 120);
                      if (showItemsControl && value.length > 0) {
                        setItemsOpen(true);
                      }
                    }}
                    onChange={(e) => handlePartyValueChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setDropdownOpen(false);
                        return;
                      }
                      if (dropdownOpen && filteredSuggestions.length > 0) {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setActiveIndex(
                            (idx) =>
                              (idx + 1) % filteredSuggestions.length
                          );
                          return;
                        }
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setActiveIndex(
                            (idx) =>
                              (idx - 1 + filteredSuggestions.length) %
                              filteredSuggestions.length
                          );
                          return;
                        }
                        if (e.key === "Enter" && party.trim().length > 0) {
                          const picked = filteredSuggestions[activeIndex];
                          if (
                            picked &&
                            picked.toLowerCase() !== party.trim().toLowerCase()
                          ) {
                            e.preventDefault();
                            selectSuggestion(picked);
                            return;
                          }
                        }
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (showItemsControl) {
                          if (!itemsOpen) setItemsOpen(true);
                          else amountInputRef.current?.focus();
                        } else {
                          amountInputRef.current?.focus();
                        }
                      }
                    }}
                    placeholder={partyPlaceholder}
                    aria-label={isIncome ? "Income party name" : "Expense label"}
                    className="h-full w-full min-w-0 bg-transparent px-3 pr-8 text-base text-foreground outline-none placeholder:text-muted-foreground"
                  />

                  {dropdownOpen && filteredSuggestions.length > 0 && (
                    <div
                      role="listbox"
                      className="absolute top-full left-0 z-20 mt-1.5 max-h-56 w-[min(300px,calc(100vw-56px))] overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-[0_8px_24px_rgba(22,22,20,0.18)]"
                    >
                      {filteredSuggestions.map((option, idx) => (
                        <button
                          key={option}
                          type="button"
                          role="option"
                          aria-selected={idx === activeIndex}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectSuggestion(option);
                          }}
                          className={cn(
                            "flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm",
                            idx === activeIndex
                              ? "bg-primary-soft font-medium text-foreground"
                              : "font-normal text-body-ink hover:bg-surface-warm"
                          )}
                        >
                          <span className="truncate">{option}</span>
                          <span className="shrink-0 pl-2 text-xs text-muted-foreground">
                            Pick
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {party && (
                    <button
                      type="button"
                      aria-label="Clear party"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setParty("");
                        setChannelOverride(null);
                        setModeOverride(null);
                        setSelectedBranch(null);
                        setItemsOpen(false);
                        setComposerItems([]);
                        setAutoSumPaused(false);
                        setAmountRaw("");
                        setAmountError(false);
                        setDropdownOpen(false);
                        partyInputRef.current?.focus();
                      }}
                      className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-4" strokeWidth={1.6} />
                    </button>
                  )}
                </div>

                <label
                  className={cn(
                    "flex shrink-0 cursor-text items-center justify-end gap-1 border-l border-border pr-2.5 pl-2",
                    fixedMode ? "w-24" : "w-[92px]"
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "text-sm font-medium",
                      amountRaw
                        ? "text-muted-foreground/80"
                        : "text-muted-foreground"
                    )}
                  >
                    ₹
                  </span>
                  <input
                    ref={amountInputRef}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={displayedAmountRaw}
                    disabled={activeIsUdhari}
                    aria-invalid={amountError || undefined}
                    onChange={(e) => handleAmountInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commit();
                      }
                    }}
                    placeholder={
                      activeIsUdhari ? "Auto" : fixedMode ? "Amount" : "0"
                    }
                    aria-label={isIncome ? "Income amount" : "Expense amount"}
                    style={{
                      width: `${displayedAmountRaw.length || (fixedMode ? 6 : 1)}ch`,
                    }}
                    className="num-tabular h-full min-w-0 bg-transparent text-right text-base font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground disabled:cursor-default disabled:opacity-70"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => commit()}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-r-[7px] px-3.5 text-sm font-semibold transition-colors active:opacity-90",
                    activeIsUdhari
                      ? "bg-udhari text-white hover:bg-udhari/90 dark:text-neutral-950"
                      : "bg-primary text-primary-foreground hover:bg-primary-hover"
                  )}
                >
                  <Plus className="size-4" strokeWidth={1.9} />
                  <span>{activeIsUdhari ? "Add Udhari" : "Add"}</span>
                </button>
              </div>
            </div>

            {(quickPickOptions.length > 0 || canUseUdhari) &&
              fixedMode !== "upi" &&
              !party.trim() && (
                <div className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_90%,transparent)]">
                  {quickPickChips}
                </div>
              )}

            {(!fixedMode || isIncome) && (
              <div className="flex items-center gap-2">
                {!fixedMode &&
                  (canUseUdhari ? (
                    <IncomeModeToggle
                      mode={activeMode}
                      onChange={handleModeChange}
                      className="min-w-0 flex-1 rounded-xl p-1"
                      itemClassName="h-10 min-w-0 flex-1 rounded-[9px] px-3 text-[13px] font-medium"
                    />
                  ) : (
                    <PaymentModeToggle
                      mode={paymentMode}
                      onChange={setModeOverride}
                      className="min-w-0 flex-1 rounded-xl p-1"
                      itemClassName="h-10 min-w-0 flex-1 rounded-[9px] px-3 text-[13px] font-medium"
                    />
                  ))}
                {isIncome && !activeIsUdhari && (
                  <ChannelToggle
                    channel={effectiveChannel}
                    onChange={setChannelOverride}
                    ariaLabel="Income channel"
                    className="min-w-0 flex-1 rounded-xl p-1"
                    itemClassName="h-10 min-w-0 flex-1 rounded-[9px] px-3 text-[13px] font-medium"
                  />
                )}
              </div>
            )}

            {activeIsUdhari && customerBranches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                  Branch
                </span>
                <BranchPills
                  branches={customerBranches}
                  selectedBranch={activeBranch}
                  loggedTotals={loggedBranchTotals}
                  onSelect={setSelectedBranch}
                />
              </div>
            )}

            {isIncome &&
              !activeIsUdhari &&
              channelOverride &&
              channelOverride !== resolvedChannel && (
                <p className="text-xs text-muted-foreground">
                  Channel saved for this party on Add
                </p>
              )}

            {/* Items is the main income input: pick a party above, add the
                products delivered here, and the ₹ amount fills itself. */}
            {showItemsControl && (
              <button
                type="button"
                aria-expanded={itemsOpen}
                onClick={toggleItemsStrip}
                className={cn(
                  "flex min-h-[52px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
                  itemsOpen || composerItems.length > 0 || party.trim()
                    ? "border-primary/35 bg-primary-soft/60 dark:bg-primary-soft/40"
                    : "border-border/70 bg-card"
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-lg",
                      composerItems.length > 0
                        ? "bg-primary text-primary-foreground"
                        : "bg-primary/10 text-primary"
                    )}
                  >
                    <Package className="size-4" strokeWidth={1.8} />
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                      Items
                      {composerItems.length === 0 && (
                        <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                          Required
                        </span>
                      )}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {composerItems.length > 0
                        ? `${composerItems.length} ${
                            composerItems.length === 1 ? "item" : "items"
                          } · ${formatINR(composerItemsTotal)}`
                        : party.trim()
                          ? `Choose products for ${party.trim()}`
                          : "Pick a party, add items"}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-primary">
                  {itemsOpen
                    ? "Hide"
                    : composerItems.length > 0
                      ? "Edit"
                      : "Add"}
                  <ChevronDown
                    className={cn(
                      "size-3.5 transition-transform",
                      itemsOpen && "rotate-180"
                    )}
                    strokeWidth={1.8}
                  />
                </span>
              </button>
            )}

            {itemsStrip}

            <div
              className={cn(
                "grid gap-2",
                canJumpToUdhari
                  ? "grid-cols-2 min-[380px]:grid-cols-3"
                  : "grid-cols-2"
              )}
            >
              {!activeIsUdhari && (
                <ByProfilePill
                  valueId={effectiveHandledBy}
                  onChange={setHandledByOverride}
                  allowUnassigned
                  touch
                  mode={paymentMode}
                  entryType={type}
                />
              )}
              <button
                type="button"
                aria-pressed={showNote}
                onClick={() => setShowNote((prev) => !prev)}
                className={cn(
                  "inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border px-2 text-[13px] font-medium transition-colors",
                  showNote
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                )}
              >
                <StickyNote className="size-4 shrink-0" strokeWidth={1.6} />
                <span className="truncate">
                  {showNote ? "Hide note" : "Add note"}
                </span>
              </button>
              {!isIncome && (
                <button
                  type="button"
                  aria-pressed={expenseForPriorMonth}
                  onClick={() => setExpenseForPriorMonth((prev) => !prev)}
                  title="Choose which month's P&L counts this expense"
                  className={cn(
                    "inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border px-2 text-[13px] font-medium transition-colors",
                    expenseForPriorMonth
                      ? "border-udhari/40 bg-udhari-soft text-udhari"
                      : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                  )}
                >
                  <CalendarDays className="size-4 shrink-0" strokeWidth={1.6} />
                  <span className="truncate">
                    For:{" "}
                    {formatMonthNameShort(
                      expenseForPriorMonth ? composerPrevYM : composerDayYM
                    )}
                  </span>
                </button>
              )}
              {canJumpToUdhari && onOpenUdhariDrawer && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenUdhariDrawer(party.trim() || undefined)
                  }
                  className="col-span-2 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-transparent bg-udhari-soft/85 px-2 text-[13px] font-medium text-udhari transition-colors hover:bg-udhari-soft min-[380px]:col-span-1"
                >
                  <Plus className="size-4 shrink-0" strokeWidth={1.9} />
                  <span className="truncate">Udhari</span>
                </button>
              )}
            </div>

            {((isIncome && activeMode === "cash") ||
              canComposerPersonalUpiExpense) && (
              <SettlementAdjustmentFields
                entryType={type}
                mode={paymentMode}
                handledBy={effectiveHandledBy}
                amount={composerAmountForPreview}
                changeOpen={changeOpen}
                customerGaveRaw={customerGaveRaw}
                changeGivenMode={changeGivenMode}
                changeReimburseMode={changeReimburseMode}
                personalUpiExpense={personalUpiExpense}
                onToggleChange={toggleComposerChange}
                onChangeCustomerGaveRaw={setCustomerGaveRaw}
                onChangeGivenMode={setChangeGivenMode}
                onChangeReimburseMode={setChangeReimburseMode}
                onTogglePersonalUpiExpense={() =>
                  setPersonalUpiExpense((prev) => !prev)
                }
                maxChips={2}
              />
            )}

            {showNote && (
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    amountInputRef.current?.focus();
                  }
                }}
                placeholder="Add an optional note..."
                aria-label={
                  isIncome ? "Income entry note" : "Expense entry note"
                }
                className="h-11 rounded-xl bg-card text-base"
              />
            )}

            {pendingMatch && !activeIsUdhari && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-udhari/30 bg-udhari-soft px-3 py-2.5 text-[13px]">
                <span className="num-tabular font-medium text-udhari">
                  {pendingMatch.customer} has{" "}
                  {formatINR(pendingMatch.balance)} pending Udhari
                </span>
                {onOpenCustomerUdhari && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCustomerUdhari(pendingMatch.customer)
                    }
                    className="shrink-0 py-1 font-medium text-primary underline underline-offset-2"
                  >
                    Settle in Udhari →
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {fixedMode === "upi" && quickPickOptions.length > 0 && (
          <>
            <div className="px-4 pt-2">
              <span className="text-[10px] leading-none font-medium tracking-wide text-muted-foreground uppercase">
                Quick add
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 px-4 py-2">
              {quickPickChips}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <div className="border-b border-border/70 bg-surface-warm/70 px-4 py-3 sm:px-5 dark:bg-background/35">
      <div className="@container flex flex-col gap-1.5">
        {/* ONE Unified Compound Entry Bar (Party | ₹ Amount | Zoho Blue Add) */}
        <div
          className={cn(
            "relative flex h-10 items-stretch rounded-lg border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.04)] transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25",
            amountError ? "border-destructive focus-within:border-destructive" : "border-border"
          )}
        >
          {/* Party / Label input */}
          <div className="relative flex min-w-0 flex-1 items-center rounded-l-[7px]">
            <input
              ref={partyInputRef}
              value={party}
              onFocus={() => setDropdownOpen(true)}
              onBlur={(e) => {
                const value = e.target.value.trim();
                setTimeout(() => setDropdownOpen(false), 120);
                if (showItemsControl && value.length > 0) {
                  setItemsOpen(true);
                }
              }}
              onChange={(e) => handlePartyValueChange(e.target.value)}
              onKeyDown={(e) => {
                // Escape dismisses the listbox in place: it must not submit,
                // clear the typed name or move focus, so the 120ms blur timer
                // is not the only way out of an open list covering quick-pick.
                if (e.key === "Escape") {
                  e.preventDefault();
                  setDropdownOpen(false);
                  return;
                }
                if (dropdownOpen && filteredSuggestions.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIndex(
                      (idx) => (idx + 1) % filteredSuggestions.length
                    );
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIndex(
                      (idx) =>
                        (idx - 1 + filteredSuggestions.length) %
                        filteredSuggestions.length
                    );
                    return;
                  }
                  if (e.key === "Enter" && party.trim().length > 0) {
                    const picked = filteredSuggestions[activeIndex];
                    if (
                      picked &&
                      picked.toLowerCase() !== party.trim().toLowerCase()
                    ) {
                      e.preventDefault();
                      selectSuggestion(picked);
                      return;
                    }
                  }
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (showItemsControl) {
                    if (!itemsOpen) setItemsOpen(true);
                    else amountInputRef.current?.focus();
                  } else {
                    amountInputRef.current?.focus();
                  }
                }
              }}
              placeholder={partyPlaceholder}
              aria-label={isIncome ? "Income party name" : "Expense label"}
              className="h-full w-full min-w-0 bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />

            {dropdownOpen && filteredSuggestions.length > 0 && (
              <div
                role="listbox"
                className="absolute top-full left-0 z-20 mt-1.5 max-h-44 w-full overflow-y-auto rounded-md border border-border bg-card p-1 shadow-[0_4px_12px_rgba(22,22,20,0.08)]"
              >
                {filteredSuggestions.map((option, idx) => (
                  <button
                    key={option}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectSuggestion(option);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs",
                      idx === activeIndex
                        ? "bg-primary-soft font-medium text-foreground"
                        : "font-normal text-body-ink hover:bg-surface-warm"
                    )}
                  >
                    <span>{option}</span>
                    <span className="text-[11px] text-muted-foreground">
                      Pick
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Amount input with hairline left divider. The `₹` rides inside a
              right-aligned group with the digits (same treatment as the online
              sheet): pinned at `left-2.5` it stranded the symbol ~100px from the
              figure on a wide bar. The input is width-fitted in `ch` (tabular
              digits), so the value ends at the field's right edge and the symbol
              stays beside it. Narrower below `sm` so the party field keeps a
              readable placeholder on a 320px phone. */}
          <label
            className={cn(
              "flex shrink-0 cursor-text items-center justify-end gap-1 border-l border-border pr-2.5 pl-2 sm:w-28 lg:w-24 xl:w-32",
              fixedMode ? "w-24" : "w-20"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "text-xs font-medium",
                // Empty amount reads as placeholder: ₹ keeps the same muted
                // tone as the placeholder beside it.
                displayedAmountRaw
                  ? "text-muted-foreground/80"
                  : "text-muted-foreground"
              )}
            >
              ₹
            </span>
            <input
              ref={amountInputRef}
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={displayedAmountRaw}
              disabled={activeIsUdhari}
              aria-invalid={amountError || undefined}
              onChange={(e) => handleAmountInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                }
              }}
              placeholder={activeIsUdhari ? "Auto" : fixedMode ? "Amount" : "0"}
              aria-label={isIncome ? "Income amount" : "Expense amount"}
              style={{
                width: `${displayedAmountRaw.length || (fixedMode ? 6 : 1)}ch`,
              }}
              className="num-tabular h-full min-w-0 bg-transparent text-right text-sm font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground disabled:cursor-default disabled:opacity-70"
            />
          </label>

          {/* Primary Zoho Blue Add CTA attached cleanly */}
          <button
            type="button"
            onClick={() => commit()}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-r-[7px] px-3 text-xs font-medium transition-colors active:opacity-95 sm:px-3.5 lg:px-2.5 xl:px-3.5",
              activeIsUdhari
                ? "bg-udhari text-white hover:bg-udhari/90 dark:text-neutral-950"
                : "bg-primary text-primary-foreground hover:bg-primary-hover"
            )}
          >
            <Plus className="size-3.5" strokeWidth={1.75} />
            <span>{activeIsUdhari ? "Add Udhari" : "Add"}</span>
          </button>
        </div>

        {/* ONE meta row under the bar: `Cash | UPI`, then `Shop | Direct` (income
            only) behind a hairline divider, with `+ Note` / `+ Udhari` parked
            right. The uppercase MODE / CHANNEL labels are gone — the controls
            name themselves, and 11px pills in a 6px gutter are the narrowest
            this row gets without shrinking the Party / Amount inputs above.
            (At 375 the composer's content box is ~309px and the two clusters
            need ~345px, so the pills still take a second line; that is honest
            geometry, not a regression this row can fix on its own.)

            The income meta row needs ~460px of content width for both clusters
            (`PaymentModeToggle` + divider + `ChannelToggle` + compact `By`
            pill + `+ Note` / `+ Udhari`). Below that it wraps `+ Note` /
            `+ Udhari` onto a second line (28 + 6 gap + 22.5 pill = 56.5px),
            while the expense row stays on one 28px line. A composer container
            query reserves the wrapped height only while the composer's content
            box is under 460px (real margin over the measured wrap threshold):
            both rows then top-align their first line, so the quick picks and
            the first entry rule sit on one Y across the two 50/50 columns
            instead of the income list starting ~28px lower. At `xl` (1280+)
            the composer is wider than the threshold, both rows fit on one
            line, and no dead band is reserved. Scoped to `lg` so the stacked
            mobile composer is untouched. */}
        <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1.5 lg:@max-[420px]:min-h-[56.5px] lg:@max-[420px]:items-start">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            {!fixedMode &&
              (canUseUdhari ? (
                <IncomeModeToggle
                  mode={activeMode}
                  onChange={handleModeChange}
                />
              ) : (
                <PaymentModeToggle
                  mode={paymentMode}
                  onChange={setModeOverride}
                />
              ))}
            {!fixedMode && isIncome && !activeIsUdhari && (
              <span aria-hidden="true" className="h-4 w-px bg-border" />
            )}
            {isIncome && !activeIsUdhari && (
              <>
                <ChannelToggle
                  channel={effectiveChannel}
                  onChange={setChannelOverride}
                  ariaLabel="Income channel"
                />
                {channelOverride && channelOverride !== resolvedChannel && (
                  <span className="text-[10px] whitespace-nowrap text-muted-foreground">
                    Saved on Add
                  </span>
                )}
              </>
            )}
            {!activeIsUdhari && (
              <ByProfilePill
                valueId={effectiveHandledBy}
                onChange={setHandledByOverride}
                allowUnassigned
                compact
                mode={paymentMode}
                entryType={type}
              />
            )}
          </div>
          {noteAndUdhariPills}
        </div>

        {!isIncome && expenseForPriorMonth && (
          <p className="text-[11px] leading-snug text-udhari">
            Cash leaves {formatShortDate(selectedDate)} pouch · Deducts from{" "}
            {formatMonthYear(composerPrevYM)} profit
          </p>
        )}

        {activeIsUdhari && customerBranches.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              Branch
            </span>
            <BranchPills
              compact
              branches={customerBranches}
              selectedBranch={activeBranch}
              loggedTotals={loggedBranchTotals}
              onSelect={setSelectedBranch}
            />
          </div>
        )}

        {isIncome && activeMode === "cash" && changeOpen && (
          <SettlementAdjustmentFields
            showToggle={false}
            entryType={type}
            mode={paymentMode}
            handledBy={effectiveHandledBy}
            amount={composerAmountForPreview}
            changeOpen={changeOpen}
            customerGaveRaw={customerGaveRaw}
            changeGivenMode={changeGivenMode}
            changeReimburseMode={changeReimburseMode}
            personalUpiExpense={personalUpiExpense}
            onToggleChange={toggleComposerChange}
            onChangeCustomerGaveRaw={setCustomerGaveRaw}
            onChangeGivenMode={setChangeGivenMode}
            onChangeReimburseMode={setChangeReimburseMode}
            onTogglePersonalUpiExpense={() =>
              setPersonalUpiExpense((prev) => !prev)
            }
            compact
            maxChips={3}
          />
        )}

        {itemsStrip}

        {/* Quick picks — the only row below the meta row. The rail only
            overflows on a phone (309px for 493px of chips) and at `lg` (330px
            for 445px), so the fade stays on exactly there. Dropping it from
            `sm` up sliced the third chip mid-pill at 1024 with nothing telling
            the owner the rail scrolls; the 640–1023 single column and `xl` both
            fit their chips and keep a clean edge. */}
        {(quickPickOptions.length > 0 || canUseUdhari) &&
          fixedMode !== "upi" && (
            <div className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pr-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_88%,transparent)] sm:max-lg:[mask-image:none] 2xl:[mask-image:none] 2xl:pr-0">
              {quickPickChips}
            </div>
          )}

        {showNote && (
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                amountInputRef.current?.focus();
              }
            }}
            placeholder="Optional note (e.g., 27+28 Nov, tempo rent)..."
            aria-label={isIncome ? "Income entry note" : "Expense entry note"}
            className="h-8 bg-card text-xs"
          />
        )}

        {pendingMatch && !activeIsUdhari && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-udhari/30 bg-udhari-soft px-3 py-1.5 text-xs">
            <span className="num-tabular font-medium text-udhari">
              {pendingMatch.customer} has {formatINR(pendingMatch.balance)} pending Udhari
            </span>
            {onOpenCustomerUdhari && (
              <button
                type="button"
                onClick={() => onOpenCustomerUdhari(pendingMatch.customer)}
                className="shrink-0 font-medium text-primary underline underline-offset-2"
              >
                Settle in Udhari →
              </button>
            )}
          </div>
        )}
      </div>
      </div>

      {/* Fixed-mode register: quick picks live at the TOP OF THE BODY, below
          the composer divider — both columns' header zones are then
          identical (title band + composer only), so dividers align. */}
      {fixedMode === "upi" && quickPickOptions.length > 0 && (
        <div className="px-4 pt-2 sm:px-5">
          <span className="text-[10px] leading-none font-medium tracking-wide text-muted-foreground uppercase">
            Quick add
          </span>
        </div>
      )}
      {fixedMode === "upi" && quickPickOptions.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-5">
          {quickPickChips}
        </div>
      )}
    </>
  );
}

interface LedgerWorkspaceProps {
  entries: LedgerEntry[];
  fixedMode?: PaymentMode;
  /**
   * The active `All | Cash | UPI` scope. Owned by the host so the filter's
   * control can live in the page title row; `fixedMode` still wins when a
   * single-channel ledger is mounted.
   */
  modeFilter?: ModeFilter;
  onModeFilterChange?: (next: ModeFilter) => void;
  /**
   * Adds the page gutter (`px-4 sm:px-6`) around the sheet. A host that already
   * owns that gutter — the online register's page — opts out, so its caption,
   * chips and the ledger all share one left edge.
   */
  inset?: boolean;
  viewMode: LedgerViewMode;
  onViewModeChange: (mode: LedgerViewMode) => void;
  search: string;
  onClearSearch: () => void;
  /** Reports how many rows the active filters leave visible, so a caption above
   * the sheet can never claim more rows than the sheet shows. */
  onFilteredCountChange?: (count: number) => void;
  totalIncome: number;
  totalExpenses: number;
  incomeSuggestions: string[];
  expenseSuggestions: string[];
  incomeQuickPick: string[];
  expenseQuickPick: string[];
  dayUdhariOrders: UdhariOrder[];
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  incomeInputRef: React.RefObject<HTMLInputElement | null>;
  expenseInputRef: React.RefObject<HTMLInputElement | null>;
  /** Product catalog for income line items (inline strip + edit mode). */
  products?: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  /** All Udhari payments — used to derive settled-month cues on Cashbook rows. */
  udhariPayments?: UdhariPayment[];
  /** The Cashbook date currently open — dates native Udhari orders. */
  selectedDate: string;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  /** Native Udhari logging from Add Income (never touches the Cash Box). */
  onAddUdhariOrders?: (payloads: UdhariOrderPayload[]) => void;
  onOpenShopRates?: (party?: string) => void;
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
    /** Income only: the `Shop | Direct` channel chosen in the composer. */
    channel?: CustomerChannel;
    /** Profile id, or `null` for an explicit Pouch / Unassigned entry. */
    handledBy?: string | null;
    /** Cash income only: change given to the customer from own pocket. */
    changeGiven?: number;
    /** How the delivery person paid the change back: cash or UPI. */
    changeGivenMode?: PaymentMode;
    /** How the delivery person gets changeGiven back: pouch or GPay. */
    changeReimburseMode?: ChangeReimburseMode;
    /** True when the handler paid a UPI expense from personal UPI. */
    personalUpi?: boolean;
    /** Expense only: `YYYY-MM` P&L month when it differs from the paid month. */
    accrualMonth?: string;
    /** Income only: product line items entered in the inline strip. */
    items?: SaleLineItem[];
  }) => void;
  onUpdateEntry: (
    id: string,
    patch: {
      party: string;
      note?: string;
      amount: number;
      mode: PaymentMode;
      /** `null` / omitted clears the attribution (Pouch / Unassigned). */
      handledBy?: string | null;
      /** Cash income only: omitted clears any previous value. */
      changeGiven?: number;
      /** How the delivery person paid the change back: cash or UPI. */
      changeGivenMode?: PaymentMode;
      /** How the delivery person gets changeGiven back: pouch or GPay. */
      changeReimburseMode?: ChangeReimburseMode;
      /** True when the handler paid a UPI expense from personal UPI; omitted clears. */
      personalUpi?: boolean;
      /** Expense only: `YYYY-MM` P&L month; omitted / same month clears. */
      accrualMonth?: string;
      /** Income only (non-Udhari): explicit `[]` clears existing items. */
      items?: SaleLineItem[];
    }
  ) => void;
  onDeleteEntry: (id: string) => void;
  onOpenUdhariDrawer: (prefillCustomer?: string) => void;
  onDeleteUdhariOrder: (id: string) => void;
  onOpenCustomerUdhari: (customer: string) => void;
  /** Daily Cashbook-only person scope (clicked from the pouch handoff strip). */
  personFilter?: string | null;
  onClearPersonFilter?: () => void;
  /** Desktop-only (`lg:+`) People & Pouch rail rendered left of the ledger. */
  desktopLeftRail?: React.ReactNode;
}

export function LedgerWorkspace({
  entries,
  fixedMode,
  modeFilter: modeFilterProp = "all",
  onModeFilterChange,
  inset = true,
  viewMode,
  onViewModeChange,
  search,
  onClearSearch,
  onFilteredCountChange,
  totalIncome,
  totalExpenses,
  incomeSuggestions,
  expenseSuggestions,
  incomeQuickPick,
  expenseQuickPick,
  dayUdhariOrders,
  pendingUdhariByCustomer,
  incomeInputRef,
  expenseInputRef,
  products = [],
  partyRates,
  allDays,
  allUdhariOrders,
  udhariPayments = [],
  selectedDate,
  udhariBillingCycles,
  onAddUdhariOrders,
  onOpenShopRates,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onOpenUdhariDrawer,
  onDeleteUdhariOrder,
  onOpenCustomerUdhari,
  personFilter = null,
  onClearPersonFilter,
  desktopLeftRail,
}: LedgerWorkspaceProps) {
  const [mobileColumn, setMobileColumn] = React.useState<MobileColumnTab>("income");
  const [mobileScope, setMobileScope] = React.useState<
    "all" | "income" | "expense"
  >("all");
  const [mobileGroupMode, setMobileGroupMode] = React.useState<
    "person" | "flat"
  >("person");
  const [desktopGroupMode, setDesktopGroupMode] = React.useState<
    "person" | "flat"
  >("person");
  const [mobileExpandedId, setMobileExpandedId] = React.useState<string | null>(
    null
  );
  const [tableExpandedId, setTableExpandedId] = React.useState<string | null>(
    null
  );
  const [mobileSheet, setMobileSheet] = React.useState<{
    open: boolean;
    type: EntryType;
  }>({ open: false, type: "income" });
  const isSmUp = useIsSmUp();
  const { profiles } = useProfileControls();
  const isUnassignedPersonFilter = personFilter === UNASSIGNED_PERSON_KEY;
  const personFilterName = React.useMemo(() => {
    if (!personFilter) return null;
    if (personFilter === UNASSIGNED_PERSON_KEY) return "Direct / Unassigned";
    return (
      profiles.find((profile) => profile.id === personFilter)?.name ?? personFilter
    );
  }, [personFilter, profiles]);
  // The channel filter is owned by the page (its control lives in the KPI title
  // row, and it resets to `All` on a date switch there). This component only
  // reads it and reports changes back.
  const modeFilter = modeFilterProp;
  const setModeFilter = React.useCallback(
    (next: ModeFilter) => {
      onModeFilterChange?.(next);
    },
    [onModeFilterChange]
  );
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("all");
  const [tableAddType, setTableAddType] = React.useState<EntryType>("income");

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editParty, setEditParty] = React.useState("");
  const [editNote, setEditNote] = React.useState("");
  const [editAmount, setEditAmount] = React.useState("");
  const [editMode, setEditMode] = React.useState<PaymentMode>("cash");
  const [editHandledBy, setEditHandledBy] = React.useState<string | null>(null);
  const [editItems, setEditItems] = React.useState<SaleLineItem[]>([]);
  const [editItemsOpen, setEditItemsOpen] = React.useState(false);
  const [editItemsPrevTotal, setEditItemsPrevTotal] = React.useState(0);
  const [editChangeOpen, setEditChangeOpen] = React.useState(false);
  const [editCustomerGaveRaw, setEditCustomerGaveRaw] = React.useState("");
  const [editChangeGivenMode, setEditChangeGivenMode] =
    React.useState<PaymentMode>("cash");
  const [editChangeReimburseMode, setEditChangeReimburseMode] =
    React.useState<ChangeReimburseMode>("pouch");
  const [editPersonalUpi, setEditPersonalUpi] = React.useState(false);
  const [editAccrualMonth, setEditAccrualMonth] = React.useState<
    string | undefined
  >(undefined);

  const { partyChannels, udhariPartyKeys, onSetPartyChannel } =
    usePartyChannelControls();
  const editPartyRef = React.useRef<HTMLInputElement>(null);

  // Rolled-up same-party groups the user has opened. Keys include the first
  // entry id so expansions never leak across dates, channels, or tabs.
  const [expandedGroups, setExpandedGroups] = React.useState<Set<string>>(
    () => new Set()
  );
  // Track newly added entries for this day so ONLY freshly added rows animate in
  // (never existing rows on initial paint, date change, or filter toggle).
  const [entryAnimState, setEntryAnimState] = React.useState<{
    date: string;
    seenIds: Set<string>;
    newIds: Set<string>;
  }>(() => ({
    date: selectedDate,
    seenIds: new Set(entries.map((entry) => entry.id)),
    newIds: new Set(),
  }));

  if (entryAnimState.date !== selectedDate) {
    setEntryAnimState({
      date: selectedDate,
      seenIds: new Set(entries.map((entry) => entry.id)),
      newIds: new Set(),
    });
  } else {
    const missing = entries.filter(
      (entry) => !entryAnimState.seenIds.has(entry.id)
    );
    if (missing.length > 0) {
      const nextSeen = new Set(entryAnimState.seenIds);
      const nextNew = new Set<string>();
      for (const entry of missing) {
        nextSeen.add(entry.id);
        nextNew.add(entry.id);
      }
      setEntryAnimState({
        date: selectedDate,
        seenIds: nextSeen,
        newIds: nextNew,
      });
    }
  }
  const newEntryIds =
    entryAnimState.date === selectedDate ? entryAnimState.newIds : null;

  const smTabTrackRef = React.useRef<HTMLDivElement>(null);
  const smActiveTab =
    viewMode === "table"
      ? "table"
      : mobileColumn === "expense"
        ? "expense"
        : "income";
  const smTabThumb = useSlidingThumb(smTabTrackRef, smActiveTab);

  const phoneTabTrackRef = React.useRef<HTMLDivElement>(null);
  const phoneActiveTab = viewMode === "table" ? "table" : mobileScope;
  const phoneTabThumb = useSlidingThumb(phoneTabTrackRef, phoneActiveTab);

  // Expanded customer groups (and branch buckets inside them) in the Credit
  // given today band; reset whenever the viewed date changes.
  const [expandedCreditKeys, setExpandedCreditKeys] = React.useState<
    Set<string>
  >(() => new Set());
  const [expandedCreditBranchKeys, setExpandedCreditBranchKeys] =
    React.useState<Set<string>>(() => new Set());
  const [expandedCreditDate, setExpandedCreditDate] =
    React.useState(selectedDate);
  if (expandedCreditDate !== selectedDate) {
    setExpandedCreditDate(selectedDate);
    setExpandedCreditKeys(new Set());
    setExpandedCreditBranchKeys(new Set());
  }

  const toggleExpandedGroup = React.useCallback((key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const effectiveModeFilter: ModeFilter = fixedMode ?? modeFilter;

  const udhariPaymentAttributions = React.useMemo(
    () =>
      computeUdhariPaymentMonthAttributions(
        allUdhariOrders ?? [],
        udhariPayments
      ),
    [allUdhariOrders, udhariPayments]
  );


  const filteredEntries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (effectiveModeFilter !== "all" && entry.mode !== effectiveModeFilter) {
        return false;
      }
      if (!matchesPersonFilter(entry, personFilter)) {
        return false;
      }
      if (!q) return true;
      const fallback = getDefaultEntryLabel(entry.type, entry.mode).toLowerCase();
      return (
        entry.party.toLowerCase().includes(q) ||
        (entry.note?.toLowerCase().includes(q) ?? false) ||
        fallback.includes(q) ||
        String(entry.amount).includes(q)
      );
    });
  }, [entries, effectiveModeFilter, personFilter, search]);

  // Toolbar counts follow the same mode + search scope as the rows, before the
  // table's own type filter narrows them further.
  const filteredCount = filteredEntries.length;
  const filteredIncomeCount = React.useMemo(
      () => filteredEntries.filter((e) => e.type === "income").length,
      [filteredEntries]
    );
  const filteredExpenseCount = React.useMemo(
      () => filteredEntries.filter((e) => e.type === "expense").length,
      [filteredEntries]
    );



  // The table's type filter narrows the ROWS and the footer together: a footer
  // that printed the whole day's Expense total under an `Income` filter made
  // the columns contradict each other. The excluded column now prints "—"
  // instead of a ₹0 that would look like a real, matched zero.
  const visibleEntries = React.useMemo(
    () =>
      viewMode === "table" && typeFilter !== "all"
        ? filteredEntries.filter((entry) => entry.type === typeFilter)
        : filteredEntries,
    [filteredEntries, typeFilter, viewMode]
  );

  const visibleCount = visibleEntries.length;

  const visibleIncomeTotal = React.useMemo(
    () =>
      Math.round(
        visibleEntries
          .filter((entry) => entry.type === "income")
          .reduce((sum, entry) => sum + entry.amount, 0) * 100
      ) / 100,
    [visibleEntries]
  );

  const visibleExpenseTotal = React.useMemo(
    () =>
      Math.round(
        visibleEntries
          .filter((entry) => entry.type === "expense")
          .reduce((sum, entry) => sum + entry.amount, 0) * 100
      ) / 100,
    [visibleEntries]
  );


  // Tell a caption above the sheet how many rows survived the filters.
  React.useEffect(() => {
    onFilteredCountChange?.(visibleCount);
  }, [onFilteredCountChange, visibleCount]);

  const incomeEntries = React.useMemo(
    () => filteredEntries.filter((e) => e.type === "income"),
    [filteredEntries]
  );

  const expenseEntries = React.useMemo(
    () => filteredEntries.filter((e) => e.type === "expense"),
    [filteredEntries]
  );

  // Phone Slice-Flow activity feed scope: All rows or a single direction.
  const mobileFeedEntries = React.useMemo(
    () =>
      mobileScope === "income"
        ? incomeEntries
        : mobileScope === "expense"
          ? expenseEntries
          : filteredEntries,
    [mobileScope, filteredEntries, incomeEntries, expenseEntries]
  );

  // Phone `<sm` income/expense tabs default to person-grouped cards; `All`
  // stays a flat chronological feed and an active person scope stays flat so
  // the single person's header is never duplicated.
  const mobilePersonGroups = React.useMemo(() => {
    if (mobileScope !== "income" && mobileScope !== "expense") return [];
    return groupEntriesByPerson(mobileFeedEntries, profiles, mobileScope);
  }, [mobileFeedEntries, mobileScope, profiles]);

  const canGroupMobileFeed =
    !isSmUp &&
    !personFilter &&
    (mobileScope === "income" || mobileScope === "expense") &&
    mobileFeedEntries.length > 0;
  const showGroupedMobileFeed =
    canGroupMobileFeed && mobileGroupMode === "person";

  // Desktop (`lg:+`) split columns default to person-grouped bands; an active
  // single-person filter flattens automatically so the person header is never
  // duplicated.
  const desktopByPerson = desktopGroupMode === "person" && !personFilter;

  const isFiltered =
    (!fixedMode && modeFilter !== "all") ||
    Boolean(personFilter) ||
    search.trim().length > 0;

  const displayedIncomeTotal = React.useMemo(
    () =>
      isFiltered
        ? Math.round(
            incomeEntries.reduce((sum, e) => sum + e.amount, 0) * 100
          ) / 100
        : totalIncome,
    [isFiltered, incomeEntries, totalIncome]
  );

  const displayedExpenseTotal = React.useMemo(
    () =>
      isFiltered
        ? Math.round(
            expenseEntries.reduce((sum, e) => sum + e.amount, 0) * 100
          ) / 100
        : totalExpenses,
    [isFiltered, expenseEntries, totalExpenses]
  );

  // With a type filter on, the footer follows the rows it sits under (see
  // `visibleEntries`); with no filter it keeps the true day totals.
  const isTypeFiltered = viewMode === "table" && typeFilter !== "all";
  const tableIncomeTotal = isTypeFiltered
    ? visibleIncomeTotal
    : displayedIncomeTotal;
  const tableExpenseTotal = isTypeFiltered
    ? visibleExpenseTotal
    : displayedExpenseTotal;

  const filteredDayUdhariOrders = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dayUdhariOrders;
    return dayUdhariOrders.filter(
      (o) =>
        o.customer.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        (o.note?.toLowerCase().includes(q) ?? false) ||
        String(o.amount).includes(q)
    );
  }, [dayUdhariOrders, search]);

  const dayUdhariTotal = React.useMemo(
    () =>
      Math.round(
        filteredDayUdhariOrders.reduce((sum, o) => sum + o.amount, 0) * 100
      ) / 100,
    [filteredDayUdhariOrders]
  );

  const dayUdhariGroups = React.useMemo(
    () => groupDayUdhariOrders(filteredDayUdhariOrders),
    [filteredDayUdhariOrders]
  );

  const toggleCreditGroup = (key: string) => {
    setExpandedCreditKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleCreditBranch = (key: string) => {
    setExpandedCreditBranchKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const startEditing = (entry: LedgerEntry) => {
    setEditingId(entry.id);
    setEditParty(entry.party);
    setEditNote(entry.note ?? "");
    setEditAmount(String(entry.amount));
    setEditMode(entry.mode);
    setEditHandledBy(entry.handledBy ?? null);
    setEditItems(entry.items ? [...entry.items] : []);
    setEditItemsOpen(false);
    setEditItemsPrevTotal(sumSaleLineItems(entry.items));
    const hasChange =
      typeof entry.changeGiven === "number" &&
      Number.isFinite(entry.changeGiven) &&
      entry.changeGiven > 0;
    setEditChangeOpen(hasChange);
    // Prefill what the customer handed over so `computeChangeFromReceived`
    // reproduces the saved `changeGiven` exactly.
    setEditCustomerGaveRaw(
      hasChange
        ? String(Math.round((entry.amount + (entry.changeGiven ?? 0)) * 100) / 100)
        : ""
    );
    setEditChangeGivenMode(
      hasChange && entry.changeGivenMode === "upi" ? "upi" : "cash"
    );
    setEditChangeReimburseMode(
      hasChange && entry.changeReimburseMode === "upi" ? "upi" : "pouch"
    );
    setEditPersonalUpi(entry.personalUpi === true);
    setEditAccrualMonth(
      normalizeAccrualMonth(entry.accrualMonth, entry.type, selectedDate)
    );
  };

  const editEntrySupportsItems = (entry: LedgerEntry | undefined): boolean =>
    Boolean(
      entry &&
        entry.type === "income" &&
        !entry.udhariPaymentId &&
        products.length > 0
    );

  const handleEditItemsChange = React.useCallback(
    (next: SaleLineItem[]) => {
      const nextTotal = sumSaleLineItems(next);
      setEditItems(next);
      setEditAmount((currentAmountRaw) => {
        const parsed = parseNumericInput(currentAmountRaw);
        if (
          nextTotal > 0 &&
          (parsed === null ||
            Math.abs(parsed - editItemsPrevTotal) < 0.005)
        ) {
          return String(nextTotal);
        }
        return currentAmountRaw;
      });
      setEditItemsPrevTotal(nextTotal);
    },
    [editItemsPrevTotal]
  );

  const commitEdit = (itemsOverride?: SaleLineItem[]) => {
    if (!editingId) return;
    const editingEntry = entries.find((entry) => entry.id === editingId);
    const supportsItems = editEntrySupportsItems(editingEntry);
    const resolvedItems = supportsItems
      ? Array.isArray(itemsOverride)
        ? itemsOverride
        : editItems
      : editItems;
    const itemsTotal = supportsItems ? sumSaleLineItems(resolvedItems) : 0;
    let rawAmount = editAmount;
    if (Array.isArray(itemsOverride) && itemsTotal > 0) {
      const parsedCurrent = parseNumericInput(editAmount);
      if (
        parsedCurrent === null ||
        Math.abs(parsedCurrent - editItemsPrevTotal) < 0.005
      ) {
        rawAmount = String(itemsTotal);
      }
    }
    const parsed = Number(rawAmount.replace(/,/g, "").trim());
    const rounded = Math.round(parsed * 100) / 100;
    // Same rule as the composer: persist nothing the server would reject.
    if (!Number.isFinite(parsed) || rounded < 0.01) return;
    // An edit may not blank a party name either — renaming is fine, erasing is
    // how an entry loses its owner (and its channel) for good.
    const trimmedParty = editParty.trim();
    if (!trimmedParty) {
      toast.error("Please enter a name", {
        description: "Edits keep a party or label — clearing it would orphan the entry.",
      });
      editPartyRef.current?.focus();
      return;
    }
    // A single-mode ledger (Cashbook / online register) can never change an
    // entry's channel — flipping it would move the row out of the register
    // and reclassify it as physical cash in the P&L.
    const nextMode = fixedMode ?? editMode;
    const editingType = editingEntry?.type ?? "expense";
    let editChangeValue: number | undefined;
    if (editingType === "income" && nextMode === "cash" && editChangeOpen) {
      const parsedCustomerGave = parseNumericInput(editCustomerGaveRaw);
      if (parsedCustomerGave !== null) {
        editChangeValue = computeChangeFromReceived(
          Math.round(Math.max(0, rounded) * 100) / 100,
          parsedCustomerGave
        );
      }
    }
    const editPersonalUpiFlag =
      editingType === "expense" &&
      nextMode === "upi" &&
      editHandledBy !== null &&
      editPersonalUpi;
    const normalizedEditAccrualMonth = normalizeAccrualMonth(
      editAccrualMonth,
      editingType,
      selectedDate
    );
    onUpdateEntry(editingId, {
      party: trimmedParty,
      note: editNote.trim() || undefined,
      amount: rounded,
      mode: nextMode,
      // Always sent: `null` is an explicit Pouch / Unassigned pick and must
      // clear any previous `handledBy` instead of preserving it.
      handledBy: editHandledBy,
      ...(editChangeValue !== undefined
        ? {
            changeGiven: editChangeValue,
            changeGivenMode: editChangeGivenMode,
            changeReimburseMode:
              editHandledBy !== null ? editChangeReimburseMode : "pouch",
          }
        : {}),
      ...(editPersonalUpiFlag ? { personalUpi: true } : {}),
      accrualMonth: normalizedEditAccrualMonth,
      ...(supportsItems ? { items: resolvedItems } : {}),
    });
    setEditingId(null);
    setEditItemsOpen(false);
    setEditItems([]);
    setEditItemsPrevTotal(0);
    setEditChangeOpen(false);
    setEditCustomerGaveRaw("");
    setEditChangeGivenMode("cash");
    setEditChangeReimburseMode("pouch");
    setEditPersonalUpi(false);
    setEditAccrualMonth(undefined);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditItemsOpen(false);
    setEditItems([]);
    setEditItemsPrevTotal(0);
    setEditChangeOpen(false);
    setEditCustomerGaveRaw("");
    setEditChangeGivenMode("cash");
    setEditChangeReimburseMode("pouch");
    setEditPersonalUpi(false);
    setEditAccrualMonth(undefined);
  };

  const editEffectiveMode: PaymentMode = fixedMode ?? editMode;

  const renderEditSettlementBlock = (entry: LedgerEntry) => {
    const eligible =
      (entry.type === "income" && editEffectiveMode === "cash") ||
      (entry.type === "expense" &&
        editEffectiveMode === "upi" &&
        editHandledBy !== null);
    if (!eligible) return null;
    const parsedAmount = parseNumericInput(editAmount) ?? 0;
    return (
      <SettlementAdjustmentFields
        entryType={entry.type}
        mode={editEffectiveMode}
        handledBy={editHandledBy}
        amount={parsedAmount}
        changeOpen={editChangeOpen}
        customerGaveRaw={editCustomerGaveRaw}
        changeGivenMode={editChangeGivenMode}
        changeReimburseMode={editChangeReimburseMode}
        personalUpiExpense={editPersonalUpi}
        onToggleChange={() =>
          setEditChangeOpen((prev) => {
            if (prev) {
              setEditCustomerGaveRaw("");
              setEditChangeGivenMode("cash");
              setEditChangeReimburseMode("pouch");
            } else {
              setEditChangeGivenMode("cash");
            }
            return !prev;
          })
        }
        onChangeCustomerGaveRaw={setEditCustomerGaveRaw}
        onChangeGivenMode={setEditChangeGivenMode}
        onChangeReimburseMode={setEditChangeReimburseMode}
        onChangeHandledBy={setEditHandledBy}
        onTogglePersonalUpiExpense={() => setEditPersonalUpi((prev) => !prev)}
        compact={isSmUp}
        maxChips={isSmUp ? 3 : 2}
      />
    );
  };

  const renderEntrySettlementMeta = (entry: LedgerEntry) => {
    const change =
      typeof entry.changeGiven === "number" &&
      Number.isFinite(entry.changeGiven) &&
      entry.changeGiven > 0
        ? entry.changeGiven
        : 0;
    const isPersonalUpiExpense =
      entry.mode === "upi" &&
      entry.type === "expense" &&
      entry.personalUpi === true;
    if (change <= 0 && !isPersonalUpiExpense) return null;
    const shopGave = Math.round((entry.amount + change) * 100) / 100;
    const changeModeLabel = entry.changeGivenMode === "cash" ? "Cash" : "UPI";
    const reimburseUpi = entry.changeReimburseMode === "upi";
    return (
      <>
        {change > 0 && (
          <span className="num-tabular inline-flex w-fit flex-wrap items-center gap-1 rounded-md border border-income/20 bg-income-soft/60 px-1.5 py-0.5 text-[11px] leading-4 text-income">
            <span>
              Gave {formatINR(shopGave)} · Change {formatINR(change)} (
              {changeModeLabel})
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">
              {reimburseUpi ? "GPay back" : "From pouch"}
            </span>
          </span>
        )}
        {isPersonalUpiExpense && (
          <span className="inline-flex w-fit items-center gap-1 rounded-md border border-udhari/30 bg-udhari-soft px-1.5 py-0.5 text-[11px] leading-4 font-medium text-udhari">
            Own UPI · GPay back
          </span>
        )}
      </>
    );
  };

  const renderEntryNoteLine = (entry: LedgerEntry, className: string) => {
    const cue = entry.udhariPaymentId
      ? formatUdhariPaymentCashbookCue(
          udhariPaymentAttributions.get(entry.udhariPaymentId),
          selectedDate,
          entry.note
        )
      : null;
    if (cue) {
      return (
        <span className={className}>
          <span
            className={
              cue.isPriorMonth
                ? "font-medium text-udhari"
                : "font-normal text-muted-foreground"
            }
          >
            {cue.label}
          </span>
          {cue.extraNote ? (
            <span className="font-normal text-muted-foreground">
              {" · "}
              {cue.extraNote}
            </span>
          ) : null}
        </span>
      );
    }
    if (!entry.note) return null;
    return <span className={className}>{entry.note}</span>;
  };

  const renderEditAccrualBlock = (entry: LedgerEntry) => {
    if (entry.type !== "expense") return null;
    const dayYM = getYearMonth(selectedDate);
    const prevYM = shiftYearMonth(dayYM, -1);
    const activeAccrual = normalizeAccrualMonth(
      editAccrualMonth,
      entry.type,
      selectedDate
    );
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={Boolean(activeAccrual)}
          onClick={() =>
            setEditAccrualMonth(activeAccrual ? undefined : prevYM)
          }
          title="Choose which month's P&L counts this expense"
          className={cn(
            "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium whitespace-nowrap transition-colors sm:h-7",
            activeAccrual
              ? "border-udhari/40 bg-udhari-soft text-udhari"
              : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
          )}
        >
          <CalendarDays className="size-3" strokeWidth={1.6} aria-hidden="true" />
          <span>For: {formatMonthNameShort(activeAccrual ?? dayYM)}</span>
        </button>
        {activeAccrual && (
          <span className="text-[11px] leading-snug text-udhari">
            Cash leaves {formatShortDate(selectedDate)} pouch · Deducts from{" "}
            {formatMonthYear(activeAccrual)} profit
          </span>
        )}
      </div>
    );
  };

  const renderAccrualBadge = (entry: LedgerEntry) => {
    if (entry.type !== "expense") return null;
    const accrualMonth = normalizeAccrualMonth(
      entry.accrualMonth,
      entry.type,
      selectedDate
    );
    if (!accrualMonth) return null;
    return (
      <span className="inline-flex w-fit shrink-0 items-center rounded-md border border-udhari/40 bg-udhari-soft px-1.5 py-0.5 text-[11px] leading-4 font-medium text-udhari">
        For {formatMonthNameShort(accrualMonth)} P&amp;L
      </span>
    );
  };

  const renderEditItemsBlock = (entry: LedgerEntry) => {
    if (!editEntrySupportsItems(entry)) return null;
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {editItems.length > 0 ? (
            <span
              className="num-tabular min-w-0 truncate text-xs text-muted-foreground"
              title={formatSaleLineItemSummary(editItems)}
            >
              {formatSaleLineItemSummary(editItems)}
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              No products linked
            </span>
          )}
          <button
            type="button"
            aria-pressed={editItemsOpen}
            onClick={() => setEditItemsOpen((prev) => !prev)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1 rounded-full border px-3 text-[11px] font-normal transition-colors sm:h-6 sm:px-2.5",
              editItemsOpen || editItems.length > 0
                ? "border-primary bg-primary-soft font-medium text-primary"
                : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
            )}
          >
            <Package className="size-3" strokeWidth={1.6} />
            <span>
              {editItems.length > 0
                ? `Items (${editItems.length})`
                : "+ Items"}
            </span>
          </button>
        </div>
        {editItemsOpen && (
          <SaleItemsStrip
            party={editParty}
            products={products}
            partyRates={partyRates}
            allDays={allDays}
            allUdhariOrders={allUdhariOrders}
            initialItems={editItems}
            onItemsChange={handleEditItemsChange}
            onOpenShopRates={onOpenShopRates}
            onEnter={(items) => commitEdit(items)}
          />
        )}
      </div>
    );
  };

  const renderHandlerBadge = (entry: LedgerEntry) => {
    if (!entry.handledBy) return null;
    const name =
      profiles.find((profile) => profile.id === entry.handledBy)?.name ??
      entry.handledBy;
    return <ProfileTag name={name} />;
  };

  const renderChannelBadge = (entry: LedgerEntry) => {
    if (entry.type !== "income" || !isChannelTaggableParty(entry.party)) {
      return null;
    }
    const channel = resolvePartyChannel(
      entry.party,
      partyChannels,
      udhariPartyKeys
    );
    return (
      <ChannelBadge
        channel={channel}
        onToggle={
          onSetPartyChannel
            ? () =>
                onSetPartyChannel(
                  entry.party,
                  channel === "wholesale" ? "direct" : "wholesale"
                )
            : undefined
        }
      />
    );
  };

  const renderSplitColumn = (
    type: EntryType,
    columnEntries: LedgerEntry[],
    columnTotal: number,
    hideHeaderOnMobile = false
  ) => {
    const isIncome = type === "income";
    // The heading names the channel only when the ledger is scoped to one: in
    // `All` mode the row badge and the footer breakdown carry that job, so the
    // column title stays the plain rojmel word.
    const cashScoped =
      fixedMode === "cash" || (!fixedMode && modeFilter === "cash");
    const upiScoped =
      fixedMode === "upi" || (!fixedMode && modeFilter === "upi");
    const columnHeading = cashScoped
      ? isIncome
        ? "Cash Income"
        : "Cash Expenses"
      : upiScoped
        ? isIncome
          ? "UPI Income"
          : "UPI Expenses"
        : isIncome
          ? "Income"
          : "Expenses";
    const columnMarathi = cashScoped
      ? isIncome
        ? "रोख जमा"
        : "रोख खर्च"
      : upiScoped
        ? isIncome
          ? "UPI जमा"
          : "UPI खर्च"
        : isIncome
          ? "जमा"
          : "खर्च";
    const hasFilter =
      search.trim().length > 0 ||
      Boolean(personFilter) ||
      (!fixedMode && modeFilter !== "all");

    // Same-party Cash and UPI rows stay apart: ₹500 cash and ₹375 UPI from one
    // shop are two pouches' worth of arithmetic, never one ₹875 row.
    const columnGroups = fixedMode
      ? groupLedgerEntries(columnEntries)
      : groupLedgerEntries(columnEntries, normalizeLedgerPartyAndMode);

    // Desktop-only person grouping: sm–lg single-column view keeps its
    // existing party-rollup rendering untouched.
    const showDesktopPersonGroups =
      !hideHeaderOnMobile && desktopByPerson && columnEntries.length > 0;
    const columnPersonGroups = showDesktopPersonGroups
      ? groupEntriesByPerson(columnEntries, profiles, type)
      : [];

    // In `All` mode the footer still spells out how much of the column moved
    // through the pouch versus the phone.
    const columnModeSplit = (() => {
      let cashPaise = 0;
      let upiPaise = 0;
      for (const entry of columnEntries) {
        const paise = toPaise(entry.amount);
        if (entry.mode === "upi") upiPaise += paise;
        else cashPaise += paise;
      }
      return { cash: cashPaise / 100, upi: upiPaise / 100 };
    })();

    // Presentation-only day split for the income column: exact paise, derived
    // from each row's party, never written back to accounting.
    const dayChannelSplit = (() => {
      let wholesalePaise = 0;
      let directPaise = 0;
      for (const entry of columnEntries) {
        const paise = toPaise(entry.amount);
        if (
          resolvePartyChannel(entry.party, partyChannels, udhariPartyKeys) ===
          "wholesale"
        ) {
          wholesalePaise += paise;
        } else {
          directPaise += paise;
        }
      }
      return { wholesale: wholesalePaise / 100, direct: directPaise / 100 };
    })();


    const renderEntryRow = (entry: LedgerEntry, nested = false) => {
      const isEditing = editingId === entry.id;
      const fallbackName = getDefaultEntryLabel(entry.type, entry.mode);

      if (isEditing) {
        return (
          <li
            key={entry.id}
            className={cn(
              "flex flex-col gap-2 bg-surface-warm py-2.5 pr-4 sm:pr-5",
              nested
                ? "ml-4 border-l-2 border-border pl-8 sm:pl-14"
                : "pl-4 sm:pl-5"
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                ref={editPartyRef}
                value={editParty}
                onChange={(e) => setEditParty(e.target.value)}
                placeholder={fallbackName}
                disabled={Boolean(entry.udhariPaymentId)}
                title={
                  entry.udhariPaymentId
                    ? "Linked to Udhari customer — edit in Udhari tab"
                    : undefined
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") {
                    setEditingId(null);
                    setEditItemsOpen(false);
                    setEditItems([]);
                    setEditChangeOpen(false);
                    setEditCustomerGaveRaw("");
                    setEditChangeGivenMode("cash");
                    setEditChangeReimburseMode("pouch");
                    setEditPersonalUpi(false);
                    setEditAccrualMonth(undefined);
                  }
                }}
                className="h-11 min-w-32 flex-1 bg-card text-base sm:h-8 sm:text-sm"
                autoFocus={!entry.udhariPaymentId}
              />
              {/* Payment-mode toggle only exists on a mixed ledger — a
                  single-mode ledger (Cashbook / online register) must never
                  let an edit flip the channel. */}
              {!fixedMode && (
                <ToggleGroup
                  value={[editMode]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (next === "cash" || next === "upi") setEditMode(next);
                  }}
                  spacing={0}
                  className="rounded-lg bg-muted p-0.5 dark:bg-background"
                >
                  <ToggleGroupItem
                    value="cash"
                    className="h-7 rounded-[6px] border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                  >
                    Cash
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="upi"
                    className="h-7 rounded-[6px] border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                  >
                    UPI
                  </ToggleGroupItem>
                </ToggleGroup>
              )}
              <ByProfilePill
                valueId={editHandledBy}
                onChange={setEditHandledBy}
                allowUnassigned
                mode={fixedMode ?? editMode}
                entryType={entry.type}
              />
              <Input
                type="number"
                min="0"
                step="any"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") cancelEdit();
                }}
                className="num-tabular h-11 w-24 bg-card text-right text-base sm:h-8 sm:text-sm"
              />
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="icon-sm"
                  className="size-11 sm:size-8"
                  aria-label="Save entry"
                  onClick={() => commitEdit()}
                >
                  <Check strokeWidth={1.8} />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  className="size-11 sm:size-8"
                  variant="ghost"
                  aria-label="Cancel edit"
                  onClick={() => cancelEdit()}
                >
                  <X strokeWidth={1.8} />
                </Button>
              </div>
            </div>
            <Input
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Optional note..."
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") {
                  cancelEdit();
                  setEditItemsOpen(false);
                  setEditItems([]);
                }
              }}
              className="h-11 bg-card text-base sm:h-7.5 sm:text-xs"
            />
            {renderEditSettlementBlock(entry)}
            {renderEditAccrualBlock(entry)}
            {renderEditItemsBlock(entry)}
          </li>
        );
      }

      return (
        <li
          key={entry.id}
          className={cn(
            "group relative flex min-h-[48px] items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-surface-warm/80 sm:min-h-[44px] sm:px-5",
            nested
              ? "ml-4 border-l-2 border-border pl-8 sm:pl-14"
              : "",
            newEntryIds?.has(entry.id) && "motion-row-enter"
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
              <span
                title={entry.party || undefined}
                className={cn(
                  "line-clamp-2 max-w-full break-words sm:line-clamp-1 sm:truncate",
                  entry.party
                    ? "font-normal text-foreground"
                    : "italic font-normal text-muted-foreground"
                )}
              >
                {entry.party || fallbackName}
              </span>
              {renderChannelBadge(entry)}
              {entry.udhariPaymentId && (
                <Badge
                  variant="secondary"
                  className="border-udhari/30 bg-udhari-soft text-[11px] font-medium text-udhari"
                >
                  Udhari
                </Badge>
              )}
              {renderHandlerBadge(entry)}
              {!fixedMode && entry.mode === "upi" && <UpiBadge />}
            </div>
            {entry.type === "income" &&
              entry.items &&
              entry.items.length > 0 && (
                <span
                  className="inline-flex w-fit max-w-full items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] leading-4 text-body-ink"
                  title={formatSaleLineItemSummary(entry.items)}
                >
                  <Package
                    className="size-3 shrink-0 text-muted-foreground"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="num-tabular line-clamp-2 min-w-0 break-words sm:line-clamp-1 sm:truncate">
                    {formatSaleLineItemSummary(entry.items)}
                  </span>
                </span>
              )}
            {renderAccrualBadge(entry)}
            {renderEntrySettlementMeta(entry)}
            {renderEntryNoteLine(
              entry,
              "truncate text-xs leading-snug text-muted-foreground"
            )}
          </div>

          {/* The action slot sits BEFORE the figure at every width, so the
              amount — not the action pair — holds the row's right edge: a leaf
              figure on a phone then shares its x with the group subtotal above
              it and the TOTAL footer below. Mobile keeps the inline 32px touch
              targets; desktop reserves the slot and only fades it in. */}
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="order-first flex items-center gap-0.5 sm:w-14 sm:justify-end sm:pointer-events-none sm:opacity-0 sm:transition-opacity sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Edit ${entry.party || fallbackName}`}
                onClick={() => startEditing(entry)}
                className="h-10 w-10 text-muted-foreground hover:text-foreground sm:h-7 sm:w-7"
              >
                <Pencil className="size-4 sm:size-3.5" strokeWidth={1.6} />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete ${entry.party || fallbackName}`}
                onClick={() => onDeleteEntry(entry.id)}
                className="h-10 w-10 text-muted-foreground hover:bg-expense-soft hover:text-expense sm:h-7 sm:w-7"
              >
                <Trash2 className="size-4 sm:size-3.5" strokeWidth={1.6} />
              </Button>
            </div>
            <CurrencyAmount
              value={entry.amount}
              signed={isIncome}
              className={cn(
                "text-sm font-medium",
                isIncome ? "text-income" : "text-foreground"
              )}
            />
          </div>
        </li>
      );
    };

    return (
      <section
        aria-label={isIncome ? "Income ledger column" : "Expenses ledger column"}
        className={cn(
        "flex flex-col overflow-hidden bg-card max-lg:min-h-0 lg:flex-1",
        // An empty column hugs its content instead of stretching to a
        // 280px void beside a populated sibling column.
        columnEntries.length > 0 && "lg:min-h-[280px]"
      )}
      >
        {/* Crisp accounting column header band — semantic accent rule, then ONE
            line per side, vertically centred in a fixed 52px so both columns'
            composers start on the same Y line.

            Left: `INCOME · जमा · 6 entries`. The count rides on the title's own
            baseline instead of floating alone at the far right, so the expenses
            column never shows an orphaned `0 entries` label.

            Right (income only): the `Shops ₹… · Direct ₹…` day split. From `xl`
            up it is one line; at `lg` (1024–1279) the column is only ~380px
            wide, too narrow for the two clusters plus a one-line split, so the
            same figures stack into a compact two-line block (right-aligned,
            separator folded away) instead of being dropped or truncating an
            amount — the count always stays visible and the band stays 52px. */}
        <div
          className={cn(
            "h-[52px] items-center justify-between gap-3 border-b border-border/70 bg-surface-warm px-4 py-3 sm:px-5",
            hideHeaderOnMobile ? "hidden lg:flex" : "flex"
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full",
                isIncome ? "bg-income" : "bg-expense"
              )}
            />
            <h2 className="text-[11px] font-semibold tracking-[0.08em] whitespace-nowrap text-muted-foreground uppercase">
              {columnHeading}
            </h2>
            <span aria-hidden="true" className="text-[11px] text-muted-foreground">
              ·
            </span>
            <span className="marathi-cue text-[11px] whitespace-nowrap text-muted-foreground">
              {/* Heading already names the channel ("UPI INCOME") — the cue
                  carries only the Marathi word ("जमा"), never "UPI जमा". */}
              {columnMarathi.replace(/^UPI\s+/, "")}
            </span>
            <span aria-hidden="true" className="text-[11px] text-muted-foreground">
              ·
            </span>
            <span className="num-tabular text-[11px] leading-[1.3] font-normal whitespace-nowrap text-muted-foreground">
              {columnEntries.length}{" "}
              {columnEntries.length === 1 ? "entry" : "entries"}
            </span>
          </div>
          {isIncome && columnEntries.length > 0 && (
            <span className="num-tabular hidden shrink-0 flex-col items-end gap-0.5 text-[11px] leading-[1.3] whitespace-nowrap text-muted-foreground lg:flex xl:flex-row xl:items-end xl:gap-1.5">
              <span>Shops {formatINR(dayChannelSplit.wholesale)}</span>
              <span aria-hidden="true" className="hidden xl:inline">
                ·
              </span>
              <span>Direct {formatINR(dayChannelSplit.direct)}</span>
            </span>
          )}
        </div>

        <QuickAddComposer
          type={type}
          fixedMode={fixedMode}
          suggestions={isIncome ? incomeSuggestions : expenseSuggestions}
          quickPickOptions={isIncome ? incomeQuickPick : expenseQuickPick}
          partyInputRef={isIncome ? incomeInputRef : expenseInputRef}
          products={products}
          partyRates={partyRates}
          allDays={allDays}
          allUdhariOrders={allUdhariOrders}
          selectedDate={selectedDate}
          udhariBillingCycles={udhariBillingCycles}
          onAddUdhariOrders={isIncome ? onAddUdhariOrders : undefined}
          onOpenShopRates={onOpenShopRates}
          onAddEntry={onAddEntry}
          onOpenUdhariDrawer={isIncome ? onOpenUdhariDrawer : undefined}
          pendingUdhariByCustomer={isIncome ? pendingUdhariByCustomer : undefined}
          onOpenCustomerUdhari={isIncome ? onOpenCustomerUdhari : undefined}
        />

        <div className="flex-1 overflow-y-auto">
          {columnEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1 px-4 py-6 text-center">
              <p className="text-sm font-medium text-foreground">
                {hasFilter
                  ? "No matching entries"
                  : fixedMode === "upi"
                    ? isIncome
                      ? "No UPI income yet"
                      : "No UPI expenses yet"
                    : isIncome
                      ? "No income entries yet"
                      : "No expenses yet"}
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                {hasFilter
                  ? fixedMode
                    ? "Clear the active search."
                    : personFilter
                      ? "Clear the active search or filters."
                      : "Clear the active search or payment mode filter."
                  : fixedMode === "upi"
                    ? isIncome
                      ? "Enter a walk-in GPay amount or party above."
                      : "Enter an online expense label and amount above."
                    : isIncome
                      ? "Pick a shop above, add the items delivered, then press Add."
                      : "Enter a label and amount above."}
              </p>
            </div>
          ) : showDesktopPersonGroups ? (
            <ul className="divide-y divide-border">
              {columnPersonGroups.map((group) => (
                <React.Fragment key={group.key}>
                  <li className="flex items-center justify-between gap-2 bg-surface-warm/60 px-4 py-1.5 sm:px-5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] leading-none font-semibold",
                          group.profileId
                            ? "bg-primary-soft text-foreground"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {group.initial}
                      </span>
                      <span className="truncate text-[11px] font-semibold text-foreground">
                        {group.label}
                      </span>
                      {group.subtitle && (
                        <span className="shrink-0 text-[10px] whitespace-nowrap text-muted-foreground">
                          · {group.subtitle}
                        </span>
                      )}
                      <span className="num-tabular shrink-0 text-[10.5px] whitespace-nowrap text-muted-foreground">
                        · {group.count}{" "}
                        {group.count === 1 ? "entry" : "entries"}
                      </span>
                    </span>
                    <CurrencyAmount
                      value={group.totalAmount}
                      signed={isIncome}
                      forceMinus={!isIncome}
                      className={cn(
                        "shrink-0 text-[11.5px] font-semibold",
                        isIncome ? "text-income" : "text-expense"
                      )}
                    />
                  </li>
                  {group.entries.map((entry) => renderEntryRow(entry))}
                </React.Fragment>
              ))}
            </ul>
          ) : (
            <ul className="divide-y divide-border">
              {columnGroups.map((group) => {
                if (!group.isGrouped) {
                  return renderEntryRow(group.entries[0]);
                }

                const groupKey = `${type}:${group.key}:${group.entries[0].id}`;
                const hasEditingChild = group.entries.some(
                  (entry) => entry.id === editingId
                );
                const isExpanded =
                  hasEditingChild || expandedGroups.has(groupKey);

                return (
                  <li key={group.key}>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpandedGroup(groupKey)}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-surface-warm/80 focus-visible:bg-surface-warm/80 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:min-h-[44px] sm:px-5"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <ChevronRight
                          className={cn(
                            "size-3.5 shrink-0 text-muted-foreground transition-transform",
                            isExpanded && "rotate-90"
                          )}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <span
                          title={group.displayName}
                          className="truncate font-normal text-foreground"
                        >
                          {group.displayName}
                        </span>
                        {!fixedMode && group.entries[0].mode === "upi" && (
                          <UpiBadge />
                        )}
                        <Badge
                          variant="secondary"
                          className="num-tabular border-transparent bg-muted text-[11px] font-normal text-muted-foreground"
                        >
                          {group.entries.length}
                        </Badge>
                      </span>
                      <CurrencyAmount
                        value={group.totalAmount}
                        signed={isIncome}
                        className={cn(
                          "shrink-0 text-sm font-medium",
                          isIncome ? "text-income" : "text-foreground"
                        )}
                      />
                    </button>
                    {isExpanded && (
                      <ul className="divide-y divide-border border-t border-border bg-surface-warm">
                        {group.entries.map((entry) =>
                          renderEntryRow(entry, true)
                        )}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Rojmel column totals footer (matching Devanagari label + exact pr-5 right edge) */}
        <div className="mt-auto flex items-baseline justify-between gap-3 border-t border-border bg-surface-warm px-4 py-2.5 sm:px-5">
          <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
            Total <span className="marathi-cue">{columnMarathi}</span>
          </span>
          <span className="flex flex-col items-end gap-0.5">
            <CurrencyAmount
              value={columnTotal}
              className={cn(
                "text-sm font-semibold",
                isIncome
                  ? columnTotal > 0
                    ? "text-income"
                    : "text-muted-foreground"
                  : columnTotal > 0
                    ? "text-expense"
                    : "text-muted-foreground"
              )}
            />
            {/* `All` mode mixes both channels in one column, so the footer says
                which part of the total the pouch actually held. */}
            {!fixedMode &&
              modeFilter === "all" &&
              columnModeSplit.upi > 0 && (
                <span className="num-tabular text-[10px] text-muted-foreground">
                  Cash {formatINR(columnModeSplit.cash)} · UPI{" "}
                  {formatINR(columnModeSplit.upi)}
                </span>
              )}
          </span>
        </div>
      </section>
    );
  };

  const handleTableFilterChange = (next: TypeFilter) => {
    setTypeFilter(next);
    if (next === "income" || next === "expense") {
      setTableAddType(next);
    }
  };

  // Table rows roll up per entry type so an income "Ramesh" never merges with
  // an expense "Ramesh" in the same dual-column sheet; a mixed ledger adds the
  // payment mode to the key for the same reason (Cash vs UPI stay separate).
  const tableGroups = React.useMemo(
    () =>
      groupLedgerEntries(visibleEntries, (entry) => {
        if (!entry.party.trim()) return "";
        return fixedMode
          ? `${entry.type}:${entry.party.trim().toLowerCase()}`
          : `${entry.type}:${normalizeLedgerPartyAndMode(entry)}`;
      }),
    [visibleEntries, fixedMode]
  );

  const renderTableEntryRow = (entry: LedgerEntry, nested = false) => {
    const isIncome = entry.type === "income";
    const fallback = getDefaultEntryLabel(entry.type, entry.mode);
    const isEditing = editingId === entry.id;

    if (!isSmUp) {
      if (isEditing) {
        return (
          <TableRow
            key={entry.id}
            className="bg-surface-warm hover:bg-surface-warm"
          >
            <TableCell
              colSpan={showModeColumn ? 4 : 3}
              className="px-3 py-3 whitespace-normal"
            >
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    ref={editPartyRef}
                    value={editParty}
                    onChange={(e) => setEditParty(e.target.value)}
                    placeholder={fallback}
                    disabled={Boolean(entry.udhariPaymentId)}
                    title={
                      entry.udhariPaymentId
                        ? "Linked to Udhari customer — edit in Udhari tab"
                        : undefined
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitEdit();
                      if (e.key === "Escape") cancelEdit();
                    }}
                    className="h-11 min-w-0 flex-1 rounded-xl bg-card text-base"
                    autoFocus={!entry.udhariPaymentId}
                  />
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitEdit();
                      if (e.key === "Escape") cancelEdit();
                    }}
                    aria-label="Entry amount"
                    className="num-tabular h-11 w-28 shrink-0 rounded-xl bg-card text-right text-base"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!fixedMode && (
                    <ToggleGroup
                      value={[editMode]}
                      onValueChange={(vals) => {
                        const next = vals[vals.length - 1];
                        if (next === "cash" || next === "upi") {
                          setEditMode(next);
                        }
                      }}
                      spacing={0}
                      className="rounded-xl bg-muted p-1 dark:bg-background"
                      aria-label="Payment mode"
                    >
                      <ToggleGroupItem
                        value="cash"
                        className="min-h-[40px] rounded-[9px] border-0 px-3 text-[13px] text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                      >
                        Cash
                      </ToggleGroupItem>
                      <ToggleGroupItem
                        value="upi"
                        className="min-h-[40px] rounded-[9px] border-0 px-3 text-[13px] text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                      >
                        UPI
                      </ToggleGroupItem>
                    </ToggleGroup>
                  )}
                  <ByProfilePill
                    valueId={editHandledBy}
                    onChange={setEditHandledBy}
                    allowUnassigned
                    touch
                    mode={fixedMode ?? editMode}
                    entryType={entry.type}
                    className="min-w-0 flex-1"
                  />
                </div>
                <Input
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="Optional note..."
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitEdit();
                    if (e.key === "Escape") {
                      cancelEdit();
                      setEditItemsOpen(false);
                      setEditItems([]);
                    }
                  }}
                  className="h-11 rounded-xl bg-card text-base"
                />
                {renderEditSettlementBlock(entry)}
                {renderEditAccrualBlock(entry)}
                {renderEditItemsBlock(entry)}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => commitEdit()}
                    className="min-h-[44px] flex-1 rounded-xl text-[13px]"
                  >
                    <Check strokeWidth={1.8} aria-hidden="true" />
                    Save
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => cancelEdit()}
                    className="min-h-[44px] rounded-xl text-[13px]"
                  >
                    <X strokeWidth={1.8} aria-hidden="true" />
                    Cancel
                  </Button>
                </div>
              </div>
            </TableCell>
          </TableRow>
        );
      }

      const mobileExpanded = tableExpandedId === entry.id;
      const displayName = entry.party || fallback;
      const itemsSummary =
        entry.type === "income" && entry.items && entry.items.length > 0
          ? formatSaleLineItemSummary(entry.items)
          : "";

      return (
        <React.Fragment key={entry.id}>
          <TableRow
            className={cn(
              "cursor-pointer text-sm hover:bg-surface-warm",
              nested && "bg-surface-warm",
              newEntryIds?.has(entry.id) && "motion-row-enter"
            )}
            onClick={() =>
              setTableExpandedId((prev) =>
                prev === entry.id ? null : entry.id
              )
            }
          >
            <TableCell className="min-w-0 px-3 py-3 whitespace-normal align-top">
              <div
                className={cn(
                  "flex min-w-0 flex-col",
                  nested && "ml-4 border-l-2 border-border pl-4"
                )}
              >
                <button
                  type="button"
                  aria-expanded={mobileExpanded}
                  onClick={(event) => {
                    event.stopPropagation();
                    setTableExpandedId((prev) =>
                      prev === entry.id ? null : entry.id
                    );
                  }}
                  className="block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span
                    title={entry.party || undefined}
                    className={cn(
                      "block font-medium break-words",
                      entry.party
                        ? "text-foreground"
                        : "font-normal text-muted-foreground italic"
                    )}
                  >
                    {displayName}
                  </span>
                </button>
                <div
                  className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground"
                  onClick={(event) => event.stopPropagation()}
                >
                  {itemsSummary && (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Package
                        className="size-3 shrink-0"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span className="num-tabular line-clamp-2 break-words">
                        {itemsSummary}
                      </span>
                    </span>
                  )}
                  {renderChannelBadge(entry)}
                  {entry.udhariPaymentId && (
                    <Badge
                      variant="secondary"
                      className="h-auto border-udhari/30 bg-udhari-soft px-1.5 py-px text-[10px] font-medium text-udhari"
                    >
                      Udhari
                    </Badge>
                  )}
                  {renderHandlerBadge(entry)}
                  {showModeColumn && entry.mode === "upi" && <UpiBadge />}
                  {renderAccrualBadge(entry)}
                  {renderEntrySettlementMeta(entry)}
                  {renderEntryNoteLine(
                    entry,
                    "min-w-0 line-clamp-2 break-words"
                  )}
                </div>
              </div>
            </TableCell>
            {showModeColumn && (
              <TableCell className="hidden sm:table-cell" />
            )}
            <TableCell className="px-1.5 py-3 text-right whitespace-nowrap tabular-nums">
              {isIncome ? (
                <CurrencyAmount
                  value={entry.amount}
                  signed
                  className="text-[13px] font-medium text-income"
                />
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </TableCell>
            <TableCell className="max-sm:pl-1.5 max-sm:pr-3 py-3 text-right whitespace-nowrap tabular-nums sm:px-2 sm:pr-5">
              {!isIncome ? (
                <CurrencyAmount
                  value={entry.amount}
                  className="text-[13px] font-medium text-foreground"
                />
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </TableCell>
          </TableRow>
          {mobileExpanded && (
            <TableRow className="bg-surface-warm/60 hover:bg-surface-warm/60">
              <TableCell
                colSpan={showModeColumn ? 4 : 3}
                className="px-3 py-2 whitespace-normal"
              >
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      startEditing(entry);
                      setTableExpandedId(null);
                    }}
                    className="min-h-[44px] flex-1 rounded-xl text-[13px]"
                  >
                    <Pencil
                      className="size-3.5"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDeleteEntry(entry.id);
                      setTableExpandedId(null);
                    }}
                    className="min-h-[44px] flex-1 rounded-xl border-expense/30 text-[13px] text-expense hover:bg-expense-soft hover:text-expense"
                  >
                    <Trash2
                      className="size-3.5"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    Delete
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )}
        </React.Fragment>
      );
    }

    if (isEditing) {
      return (
        <TableRow
          key={entry.id}
          className={cn("bg-surface-warm", nested && "bg-muted")}
        >
          <TableCell className="px-3 sm:px-5">
            {/* Same inset rail as the read cell, so opening an edit row never
                shifts its own indentation and the rail never touches the sheet
                edge. */}
            <div
              className={cn(
                "flex flex-col gap-1.5",
                nested && "ml-4 border-l-2 border-border pl-4"
              )}
            >
              <Input
                ref={editPartyRef}
                value={editParty}
                onChange={(e) => setEditParty(e.target.value)}
                placeholder={fallback}
                disabled={Boolean(entry.udhariPaymentId)}
                className="h-11 bg-card text-base sm:h-8 sm:text-sm"
                autoFocus={!entry.udhariPaymentId}
              />
              <Input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Optional note..."
                className="h-11 bg-card text-base sm:h-7.5 sm:text-xs"
              />
              <div className="flex items-center gap-1.5">
                <ByProfilePill
                  valueId={editHandledBy}
                  onChange={setEditHandledBy}
                  allowUnassigned
                  mode={fixedMode ?? editMode}
                  entryType={entry.type}
                />
              </div>
              {renderEditSettlementBlock(entry)}
              {renderEditAccrualBlock(entry)}
              {renderEditItemsBlock(entry)}
            </div>
          </TableCell>
          {showModeColumn && (
            <TableCell className="hidden sm:table-cell">
              <ToggleGroup
                value={[editMode]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (next === "cash" || next === "upi") setEditMode(next);
                }}
                spacing={0}
                className="rounded-lg bg-muted p-0.5 dark:bg-background"
              >
                <ToggleGroupItem
                  value="cash"
                  className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                >
                  Cash
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="upi"
                  className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                >
                  UPI
                </ToggleGroupItem>
              </ToggleGroup>
            </TableCell>
          )}
          <TableCell colSpan={2} className="pr-2 text-right sm:pr-5">
            <div className="flex items-center justify-end gap-1.5">
              <Input
                type="number"
                min="0"
                step="any"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") cancelEdit();
                }}
                className="num-tabular h-11 w-28 bg-card text-right text-base sm:h-8 sm:text-sm"
              />
              <Button
                type="button"
                size="icon-xs"
                className="size-11 sm:size-8"
                aria-label="Save entry"
                onClick={() => commitEdit()}
              >
                <Check strokeWidth={1.6} />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                className="size-11 sm:size-8"
                variant="ghost"
                aria-label="Cancel edit"
                onClick={() => cancelEdit()}
              >
                <X strokeWidth={1.6} />
              </Button>
            </div>
          </TableCell>
        </TableRow>
      );
    }

    return (
      <TableRow
        key={entry.id}
        className={cn(
          "group text-sm hover:bg-surface-warm",
          nested && "bg-surface-warm",
          newEntryIds?.has(entry.id) && "motion-row-enter"
        )}
      >
        <TableCell className="min-w-0 px-3 py-3 whitespace-normal sm:px-5">
          {/* The nested rail rides an inner wrapper inset by `ml-4`: on the
              cell's own edge it merged into the sheet border and read as a
              second frame instead of a child of the group above it. */}
          <div
            className={cn(
              "flex min-w-0 flex-col",
              nested && "ml-4 border-l-2 border-border pl-4"
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                title={entry.party || fallback}
                className={cn(
                  "min-w-0 truncate",
                  entry.party
                    ? "font-normal text-foreground"
                    : "italic font-normal text-muted-foreground"
                )}
              >
                {entry.party || fallback}
              </span>
              {renderChannelBadge(entry)}
              {entry.udhariPaymentId && (
                <Badge
                  variant="secondary"
                  className="border-udhari/30 bg-udhari-soft text-[11px] font-medium text-udhari"
                >
                  Udhari
                </Badge>
              )}
              {renderHandlerBadge(entry)}
              {/* Below `sm` the Mode column is gone, so the phone keeps the
                  one marker that says this row moved no notes in or out. */}
              {showModeColumn && entry.mode === "upi" && (
                <UpiBadge className="sm:hidden" />
              )}
            </div>
            {entry.type === "income" &&
              entry.items &&
              entry.items.length > 0 && (
                <span
                  className="inline-flex w-fit max-w-full items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] leading-4 text-body-ink"
                  title={formatSaleLineItemSummary(entry.items)}
                >
                  <Package
                    className="size-3 shrink-0 text-muted-foreground"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="num-tabular line-clamp-2 min-w-0 break-words sm:line-clamp-1 sm:truncate">
                    {formatSaleLineItemSummary(entry.items)}
                  </span>
                </span>
              )}
            {renderAccrualBadge(entry)}
            {renderEntrySettlementMeta(entry)}
            {renderEntryNoteLine(
              entry,
              "truncate text-xs leading-snug text-muted-foreground"
            )}
          </div>
        </TableCell>

        {showModeColumn && (
          <TableCell className="hidden sm:table-cell">
            {/* One treatment for both modes in the table's Mode column: a
                muted value, never the split view's `UPI` status chip, so a
                chip and a plain word cannot share one column. */}
            <span className="text-xs text-muted-foreground">
              {entry.mode === "upi" ? "UPI" : "Cash"}
            </span>
          </TableCell>
        )}

        <TableCell className="text-right">
          {isIncome ? (
            <CurrencyAmount
              value={entry.amount}
              signed
              className="font-medium text-income"
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </TableCell>

        <TableCell className="pr-2 text-right sm:pr-5">
          {/* Same reserved action slot as the split rows, and BEFORE the figure
              at every width: the amount — not the action pair — holds the
              cell's right edge, so at 375 the row figure shares one x with its
              own column header above and the TOTAL footer below. */}
          <div className="flex items-center justify-end gap-1.5">
            <div className="order-first flex items-center gap-1 sm:w-14 sm:justify-end sm:gap-0.5 sm:pointer-events-none sm:opacity-0 sm:transition-opacity sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Edit ${entry.party || fallback}`}
                onClick={() => startEditing(entry)}
                className="h-10 w-10 text-muted-foreground hover:text-foreground sm:h-7 sm:w-7"
              >
                <Pencil strokeWidth={1.6} />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete ${entry.party || fallback}`}
                onClick={() => onDeleteEntry(entry.id)}
                className="h-10 w-10 text-muted-foreground hover:bg-expense-soft hover:text-expense sm:h-7 sm:w-7"
              >
                <Trash2 strokeWidth={1.6} />
              </Button>
            </div>
            {!isIncome ? (
              <CurrencyAmount
                value={entry.amount}
                className="font-medium text-foreground"
              />
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const tableCashScoped =
    fixedMode === "cash" || (!fixedMode && modeFilter === "cash");
  const tableUpiScoped =
    fixedMode === "upi" || (!fixedMode && modeFilter === "upi");
  const tableHeadingIncome = tableCashScoped
    ? "Cash Income"
    : tableUpiScoped
      ? "UPI Income"
      : "Income";
  const tableHeadingExpense = tableCashScoped
    ? "Cash Expenses"
    : tableUpiScoped
      ? "UPI Expenses"
      : "Expenses";
  const tableHeadingIncomeMarathi = tableCashScoped
    ? "रोख जमा"
    : tableUpiScoped
      ? "जमा"
      : "जमा";
  const tableHeadingExpenseMarathi = tableCashScoped
    ? "रोख खर्च"
    : tableUpiScoped
      ? "खर्च"
      : "खर्च";
  // The Mode column only earns its width when both channels are on screen.
  const showModeColumn = effectiveModeFilter === "all";

  const tableIncomeMarathi =
    fixedMode === "cash"
      ? "रोख जमा"
      : fixedMode === "upi"
        ? "UPI जमा"
        : "जमा";
  const tableExpenseMarathi =
    fixedMode === "cash"
      ? "रोख खर्च"
      : fixedMode === "upi"
        ? "UPI खर्च"
        : "खर्च";

  const renderCreditOrderLine = (
    order: UdhariOrder,
    customerBranches: readonly string[]
  ) => {
    const { restNote } = extractOrderBranch(order.note, customerBranches);
    const delivery = normalizeDeliveryCharge(order.deliveryCharge);
    const metaParts: string[] = [];
    if (restNote) metaParts.push(restNote);
    if (delivery !== undefined) {
      metaParts.push(`+${formatINR(delivery)} delivery`);
    }
    return (
      <li
        key={order.id}
        className="flex items-center justify-between gap-2 px-3 py-2"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-foreground">
            {formatCompactOrderItemLabel(order)}
          </div>
          {metaParts.length > 0 && (
            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {metaParts.join(" · ")}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <CurrencyAmount
            value={order.amount}
            className="text-xs font-medium text-foreground"
          />
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={`Delete credit order for ${order.customer}`}
            onClick={() => onDeleteUdhariOrder(order.id)}
            className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
          >
            <Trash2 strokeWidth={1.6} />
          </Button>
        </div>
      </li>
    );
  };

  const renderCreditGivenBand = () => {
    if (effectiveModeFilter === "upi" || filteredDayUdhariOrders.length === 0) {
      return null;
    }
    const groups = dayUdhariGroups;
    return (
      <div
        role="group"
        aria-label="Credit given today"
        className="border-t border-udhari/30 bg-card"
      >
        <div className="flex items-baseline justify-between gap-2 border-b border-udhari/15 bg-udhari-soft/50 px-4 py-2.5 sm:px-5 dark:bg-udhari/10">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="size-1.5 shrink-0 rounded-full bg-udhari"
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-foreground">
              Credit given today · {groups.length}{" "}
              {groups.length === 1 ? "shop" : "shops"}
            </span>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              · separate from cash drawer
            </span>
          </div>
          <CurrencyAmount
            value={dayUdhariTotal}
            className="shrink-0 text-sm font-semibold text-udhari"
          />
        </div>

        <ul className="divide-y divide-udhari/15">
          {groups.map((group) => {
            const isExpanded = expandedCreditKeys.has(group.customerKey);
            const customerBranches = resolveCustomerBranches(group.customer);
            return (
              <li key={group.customerKey} className="min-w-0">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleCreditGroup(group.customerKey)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-[background-color,scale] duration-150 ease-[var(--ease-out)] active:scale-[0.995] hover:bg-surface-warm/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:px-5"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-udhari/25 bg-udhari-soft text-xs font-semibold text-udhari">
                    {partyMonogram(group.customer)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span
                        title={group.customer}
                        className="truncate text-sm font-medium text-foreground"
                      >
                        {group.customer}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <CurrencyAmount
                          value={group.totalAmount}
                          className="text-sm font-semibold text-udhari"
                        />
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                            isExpanded && "rotate-180"
                          )}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {group.itemSummary}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full bg-udhari-soft px-1.5 py-0.5 text-[10px] leading-none font-semibold text-udhari">
                        Udhari
                      </span>
                      {group.hasBranches ? (
                        <span className="text-[11px] text-muted-foreground">
                          · {group.branches.length}{" "}
                          {group.branches.length === 1 ? "branch" : "branches"}
                        </span>
                      ) : group.orders.length > 1 ? (
                        <span className="text-[11px] text-muted-foreground">
                          · {group.orders.length} items
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>

                <div
                  data-open={isExpanded ? "true" : "false"}
                  aria-hidden={!isExpanded}
                  inert={!isExpanded}
                  className="motion-collapsible"
                >
                  <div className="motion-collapsible-inner">
                    <div
                      className={cn(
                        "mb-3 overflow-hidden rounded-xl border border-border bg-surface-warm",
                        isSmUp ? "mr-5 ml-[52px]" : "mx-3 ml-[52px]"
                      )}
                    >
                      {group.hasBranches ? (
                        <div className="divide-y divide-border/70">
                          {group.branches.map((branch) => {
                            const branchKey = `${group.customerKey}::${branch.label}`;
                            const branchExpanded =
                              expandedCreditBranchKeys.has(branchKey);
                            return (
                              <div key={branchKey}>
                                <button
                                  type="button"
                                  aria-expanded={branchExpanded}
                                  onClick={() => toggleCreditBranch(branchKey)}
                                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-card/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      <span className="truncate text-[13px] font-medium text-foreground">
                                        {branch.label}
                                      </span>
                                      <ChevronDown
                                        className={cn(
                                          "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                                          branchExpanded && "rotate-180"
                                        )}
                                        strokeWidth={1.6}
                                        aria-hidden="true"
                                      />
                                    </span>
                                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                      {branch.itemSummary}
                                    </span>
                                  </span>
                                  <CurrencyAmount
                                    value={branch.totalAmount}
                                    className="shrink-0 text-sm font-medium text-foreground"
                                  />
                                </button>
                                <div
                                  data-open={branchExpanded ? "true" : "false"}
                                  aria-hidden={!branchExpanded}
                                  inert={!branchExpanded}
                                  className="motion-collapsible"
                                >
                                  <div className="motion-collapsible-inner">
                                    <ul className="divide-y divide-border/50 border-t border-border/60 bg-card/40">
                                      {branch.orders.map((order) =>
                                        renderCreditOrderLine(
                                          order,
                                          customerBranches
                                        )
                                      )}
                                    </ul>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <ul className="divide-y divide-border/60">
                          {group.orders.map((order) =>
                            renderCreditOrderLine(order, customerBranches)
                          )}
                        </ul>
                      )}
                      <div className="border-t border-border/70 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => onOpenCustomerUdhari(group.customer)}
                          className="text-xs font-medium text-udhari transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          Open Khata →
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  const renderMobileActivityRow = (entry: LedgerEntry) => {
    const isIncome = entry.type === "income";
    const fallbackName = getDefaultEntryLabel(entry.type, entry.mode);

    if (editingId === entry.id) {
      return (
        <li key={entry.id} className="bg-surface-warm px-4 py-3">
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                ref={editPartyRef}
                value={editParty}
                onChange={(e) => setEditParty(e.target.value)}
                placeholder={fallbackName}
                disabled={Boolean(entry.udhariPaymentId)}
                title={
                  entry.udhariPaymentId
                    ? "Linked to Udhari customer — edit in Udhari tab"
                    : undefined
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") cancelEdit();
                }}
                className="h-11 min-w-0 flex-1 rounded-xl bg-card text-base"
                autoFocus={!entry.udhariPaymentId}
              />
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") cancelEdit();
                }}
                aria-label="Entry amount"
                className="num-tabular h-11 w-28 shrink-0 rounded-xl bg-card text-right text-base"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!fixedMode && (
                <ToggleGroup
                  value={[editMode]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (next === "cash" || next === "upi") setEditMode(next);
                  }}
                  spacing={0}
                  className="rounded-xl bg-muted p-1 dark:bg-background"
                  aria-label="Payment mode"
                >
                  <ToggleGroupItem
                    value="cash"
                    className="min-h-[40px] rounded-[9px] border-0 px-3 text-[13px] text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                  >
                    Cash
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="upi"
                    className="min-h-[40px] rounded-[9px] border-0 px-3 text-[13px] text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                  >
                    UPI
                  </ToggleGroupItem>
                </ToggleGroup>
              )}
              <ByProfilePill
                valueId={editHandledBy}
                onChange={setEditHandledBy}
                allowUnassigned
                touch
                mode={fixedMode ?? editMode}
                entryType={entry.type}
                className="min-w-0 flex-1"
              />
            </div>
            <Input
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Optional note..."
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") {
                  cancelEdit();
                  setEditItemsOpen(false);
                  setEditItems([]);
                }
              }}
              className="h-11 rounded-xl bg-card text-base"
            />
            {renderEditSettlementBlock(entry)}
            {renderEditAccrualBlock(entry)}
            {renderEditItemsBlock(entry)}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                onClick={() => commitEdit()}
                className="min-h-[44px] flex-1 rounded-xl text-[13px]"
              >
                <Check strokeWidth={1.8} aria-hidden="true" />
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => cancelEdit()}
                className="min-h-[44px] rounded-xl text-[13px]"
              >
                <X strokeWidth={1.8} aria-hidden="true" />
                Cancel
              </Button>
            </div>
          </div>
        </li>
      );
    }

    const displayName = entry.party || fallbackName;
    const isExpanded = mobileExpandedId === entry.id;
    const itemsSummary =
      entry.type === "income" && entry.items && entry.items.length > 0
        ? formatSaleLineItemSummary(entry.items)
        : "";
    const channel =
      isIncome && isChannelTaggableParty(entry.party)
        ? resolvePartyChannel(entry.party, partyChannels, udhariPartyKeys)
        : null;

    return (
      <li
        key={entry.id}
        className={cn(
          "bg-card",
          newEntryIds?.has(entry.id) && "motion-row-enter"
        )}
      >
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() =>
            setMobileExpandedId((prev) =>
              prev === entry.id ? null : entry.id
            )
          }
          className="flex min-h-[64px] w-full items-start gap-3 rounded-lg px-4 py-3 text-left transition-colors hover:bg-surface-warm/70 focus-visible:bg-surface-warm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[13px] leading-none font-semibold",
              isIncome
                ? "bg-income-soft text-income"
                : "bg-expense-soft text-expense"
            )}
          >
            {partyMonogram(displayName)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span
              className={cn(
                "line-clamp-2 text-[15px] leading-snug font-medium break-words",
                entry.party
                  ? "text-foreground"
                  : "font-normal text-muted-foreground italic"
              )}
            >
              {displayName}
            </span>
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] leading-tight text-muted-foreground">
              {itemsSummary && (
                <span className="line-clamp-2 break-words">{itemsSummary}</span>
              )}
              {itemsSummary && <span aria-hidden="true">·</span>}
              {entry.mode === "upi" ? <UpiBadge /> : <span>Cash</span>}
              {channel && (
                <>
                  <span aria-hidden="true">·</span>
                  <ChannelBadge channel={channel} />
                </>
              )}
              {entry.udhariPaymentId && (
                <Badge
                  variant="secondary"
                  className="border-udhari/30 bg-udhari-soft text-[10px] font-medium text-udhari"
                >
                  Udhari
                </Badge>
              )}
              {renderAccrualBadge(entry)}
            </span>
            {renderEntrySettlementMeta(entry)}
            {renderEntryNoteLine(
              entry,
              "line-clamp-1 text-[12px] leading-tight text-muted-foreground"
            )}
          </span>
          <CurrencyAmount
            value={entry.amount}
            signed={isIncome}
            forceMinus={!isIncome}
            className={cn(
              "mt-0.5 shrink-0 text-[15px] font-semibold",
              isIncome ? "text-income" : "text-expense"
            )}
          />
        </button>
        {isExpanded && (
          <div className="flex items-center gap-2 border-t border-border/70 bg-surface-warm/60 px-4 py-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                startEditing(entry);
                setMobileExpandedId(null);
              }}
              className="min-h-[44px] flex-1 rounded-xl text-[13px]"
            >
              <Pencil className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onDeleteEntry(entry.id);
                setMobileExpandedId(null);
              }}
              className="min-h-[44px] flex-1 rounded-xl border-expense/30 text-[13px] text-expense hover:bg-expense-soft hover:text-expense"
            >
              <Trash2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              Delete
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div
      className={cn(
        "flex flex-col pb-40 sm:pb-6",
        inset && "px-4 sm:px-6"
      )}
    >
      <div className="flex min-w-0 flex-col lg:flex-row lg:items-start lg:gap-4">
        {desktopLeftRail}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.04)] sm:rounded-lg">
        {/* Mobile 1-Tap Column / Table Switcher (<1024px) — 40px touch-friendly height */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3 py-1.5 lg:hidden">
          {isSmUp ? (
            <div
              ref={smTabTrackRef}
              role="tablist"
              aria-label="Mobile ledger view"
              data-thumb-ready={smTabThumb.ready ? "true" : "false"}
              className="motion-segmented-track relative grid w-full grid-cols-3 rounded-lg bg-muted p-0.5 dark:bg-background"
            >
              <SlidingThumb {...smTabThumb} />
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "split" && mobileColumn === "income"}
                onClick={() => {
                  setMobileColumn("income");
                  if (viewMode !== "split") onViewModeChange("split");
                }}
                className={cn(
                  "num-tabular relative z-10 h-10 rounded-[6px] px-1.5 text-xs whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-[360px]:px-2 min-[360px]:text-[13px]",
                  viewMode === "split" && mobileColumn === "income"
                    ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                    : "font-normal text-muted-foreground"
                )}
              >
                Income ({incomeEntries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "split" && mobileColumn === "expense"}
                onClick={() => {
                  setMobileColumn("expense");
                  if (viewMode !== "split") onViewModeChange("split");
                }}
                className={cn(
                  "num-tabular relative z-10 h-10 rounded-[6px] px-1.5 text-xs whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-[360px]:px-2 min-[360px]:text-[13px]",
                  viewMode === "split" && mobileColumn === "expense"
                    ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                    : "font-normal text-muted-foreground"
                )}
              >
                Expenses ({expenseEntries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "table"}
                onClick={() => onViewModeChange("table")}
                className={cn(
                  "relative z-10 h-10 rounded-[6px] px-1.5 text-xs whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-[360px]:px-2 min-[360px]:text-[13px]",
                  viewMode === "table"
                    ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                    : "font-normal text-muted-foreground"
                )}
              >
                Table
              </button>
            </div>
          ) : (
            <div
              ref={phoneTabTrackRef}
              role="tablist"
              aria-label="Today's activity view"
              data-thumb-ready={phoneTabThumb.ready ? "true" : "false"}
              className="motion-segmented-track relative grid w-full grid-cols-4 rounded-xl bg-muted p-0.5 dark:bg-background"
            >
              <SlidingThumb {...phoneTabThumb} />
              {(
                [
                  { id: "all", label: "All" },
                  { id: "income", label: "Income" },
                  { id: "expense", label: "Expenses" },
                  { id: "table", label: "Table" },
                ] as const
              ).map((tab) => {
                const active =
                  tab.id === "table"
                    ? viewMode === "table"
                    : viewMode === "split" && mobileScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (tab.id === "table") {
                        onViewModeChange("table");
                        return;
                      }
                      setMobileScope(tab.id);
                      if (viewMode !== "split") onViewModeChange("split");
                    }}
                    className={cn(
                      "relative z-10 h-10 rounded-[9px] px-1 text-[12px] whitespace-nowrap transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none",
                      active
                        ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                        : "font-normal text-muted-foreground"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Channel scope cue. The control itself lives in the page title row, so
            a scoped day only needs a quiet reminder of what the rows below are
            — never a second segmented bar on top of the ledger. `All` says
            nothing at all. */}
        {!fixedMode && modeFilter !== "all" && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-1.5 sm:px-5">
            <span className="num-tabular text-[11px] text-muted-foreground">
              {modeFilter === "cash"
                ? "Pouch only · Cash rows"
                : "UPI only · Online rows"}
            </span>
            <button
              type="button"
              onClick={() => setModeFilter("all")}
              className="inline-flex min-h-6 items-center px-1 text-[11px] font-medium text-primary hover:underline hover:underline-offset-2"
            >
              Show all
            </button>
          </div>
        )}

        {/* Person scope cue from a clicked Pouch Handoff card. */}
        {!fixedMode && personFilter && personFilterName && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-1.5 sm:px-5">
            <span className="text-[11px] text-muted-foreground">
              {isUnassignedPersonFilter ? (
                "Showing only Direct / Unassigned entries"
              ) : (
                <>Showing only {personFilterName}&apos;s entries</>
              )}
            </span>
            <button
              type="button"
              onClick={() => onClearPersonFilter?.()}
              className="inline-flex min-h-6 items-center px-1 text-[11px] font-medium text-primary hover:underline hover:underline-offset-2"
            >
              Show all
            </button>
          </div>
        )}

        {/* Search clear banner (when searching in Split mode) */}
        {viewMode === "split" && search && (
          <div className="flex items-center justify-between border-b border-border bg-surface-warm px-4 py-2 text-xs sm:px-5">
            <span className="text-muted-foreground">
              Showing entries matching &ldquo;{search}&rdquo;
            </span>
            <button
              type="button"
              onClick={onClearSearch}
              className="font-medium text-primary underline underline-offset-2"
            >
              Clear search
            </button>
          </div>
        )}

        {/* Main Content */}
        {viewMode === "split" ? (
          <>
            {isSmUp ? (
              /* Mobile single-column active tab (sm–<lg, <1024px) */
              <div className="lg:hidden">
                {mobileColumn === "income"
                  ? renderSplitColumn(
                      "income",
                      incomeEntries,
                      displayedIncomeTotal,
                      true
                    )
                  : renderSplitColumn(
                      "expense",
                      expenseEntries,
                      displayedExpenseTotal,
                      true
                    )}
              </div>
            ) : mobileFeedEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
                <p className="text-[15px] font-medium text-foreground">
                  {isFiltered
                    ? "No matching entries"
                    : mobileScope === "income"
                      ? "No income yet"
                      : mobileScope === "expense"
                        ? "No expenses yet"
                        : "Nothing logged yet"}
                </p>
                <p className="max-w-[240px] text-[12px] leading-relaxed text-muted-foreground">
                  Tap + Income or + Expense below to add one.
                </p>
              </div>
            ) : (
              <>
                {canGroupMobileFeed && (
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm/70 px-4 py-2">
                    <span className="text-[11px] text-muted-foreground">
                      {showGroupedMobileFeed ? "Grouped by person" : "Chronological"}
                    </span>
                    <div
                      role="group"
                      aria-label="Activity grouping"
                      className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                    >
                      {(
                        [
                          { id: "person", label: "By person" },
                          { id: "flat", label: "Flat" },
                        ] as const
                      ).map((option) => {
                        const active = mobileGroupMode === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setMobileGroupMode(option.id)}
                            className={cn(
                              "min-h-8 rounded-md px-2.5 text-[12px] transition-colors motion-reduce:transition-none",
                              active
                                ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                                : "font-normal text-muted-foreground"
                            )}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {showGroupedMobileFeed ? (
                  <div className="flex flex-col gap-2.5 p-3">
                    {mobilePersonGroups.map((group) => (
                      <div
                        key={group.key}
                        className="overflow-hidden rounded-2xl border border-border bg-card"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3.5 py-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] leading-none font-semibold",
                                group.profileId
                                  ? "bg-primary-soft text-foreground"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {group.initial}
                            </span>
                            <span className="truncate text-[13px] font-medium text-foreground">
                              {group.label}
                            </span>
                            <span className="num-tabular shrink-0 text-[11px] text-muted-foreground">
                              · {group.count}
                            </span>
                          </div>
                          <CurrencyAmount
                            value={group.totalAmount}
                            signed={mobileScope === "income"}
                            forceMinus={mobileScope === "expense"}
                            className={cn(
                              "shrink-0 text-[13px] font-semibold",
                              mobileScope === "income"
                                ? "text-income"
                                : "text-expense"
                            )}
                          />
                        </div>
                        <ul className="divide-y divide-border">
                          {group.entries.map((entry) =>
                            renderMobileActivityRow(entry)
                          )}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className="divide-y divide-border">
                    {mobileFeedEntries.map((entry) =>
                      renderMobileActivityRow(entry)
                    )}
                  </ul>
                )}
              </>
            )}

            {/* Desktop person grouping toolbar (lg:+) */}
            {!personFilter && (
              <div className="hidden items-center justify-between gap-2 border-b border-border bg-surface-warm/70 px-4 py-1.5 sm:px-5 lg:flex">
                <span className="text-[11px] text-muted-foreground">
                  {desktopByPerson ? "Grouped by person" : "Grouped by party"}
                </span>
                <div
                  role="group"
                  aria-label="Ledger grouping"
                  className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                >
                  {(
                    [
                      { id: "person", label: "By person" },
                      { id: "flat", label: "By party" },
                    ] as const
                  ).map((option) => {
                    const active = desktopGroupMode === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDesktopGroupMode(option.id)}
                        className={cn(
                          "min-h-6 rounded-md px-2.5 text-[11px] transition-colors motion-reduce:transition-none",
                          active
                            ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                            : "font-normal text-muted-foreground"
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Desktop 50/50 Rojmel Split (>=1024px) */}
            <div className="hidden lg:grid lg:grid-cols-2 lg:divide-x lg:divide-border">
              {renderSplitColumn("income", incomeEntries, displayedIncomeTotal)}
              {renderSplitColumn("expense", expenseEntries, displayedExpenseTotal)}
            </div>

            {/* Amber-tinted Credit Given Today footer section */}
            {renderCreditGivenBand()}
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Single Unified Table Toolbar (Filter + Add-as in ONE calm bar — zero triple-toggle clutter!)
                Hidden below `sm`: the phone's top `All | Income | Expenses | Table`
                switcher already owns the scope, so this is a duplicate bar there. */}
            <div className="hidden flex-wrap items-center justify-between gap-2.5 border-b border-border bg-card px-4 py-2.5 sm:flex sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <SlidingToggleGroup
                  value={[typeFilter]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (
                      next === "all" ||
                      next === "income" ||
                      next === "expense"
                    ) {
                      handleTableFilterChange(next);
                    }
                  }}
                  spacing={0}
                  className="rounded-lg bg-muted p-0.5 dark:bg-background"
                  aria-label="Filter entries"
                >
                  <ToggleGroupItem
                    value="all"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground"
                  >
                    All ({filteredCount})
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="income"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground"
                  >
                    Income ({filteredIncomeCount})
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="expense"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground"
                  >
                    Expenses ({filteredExpenseCount})
                  </ToggleGroupItem>
                </SlidingToggleGroup>

                {/* No payment-mode toggle here: the header control owns the
                    channel scope for both views, so the table toolbar keeps only
                    its type filter (and still honors the header scope). */}
                {search && (
                  <button
                    type="button"
                    onClick={onClearSearch}
                    className="text-xs font-medium text-foreground underline underline-offset-2"
                  >
                    Clear &ldquo;{search}&rdquo;
                  </button>
                )}
              </div>

              {/* Deliberately NOT a second segmented track: `All / Income /
                  Expenses` above already owns the track look, so `Log as:`
                  reads as a compose switch — plain text that only takes the
                  primary tint when pressed. */}
              {typeFilter === "all" && isSmUp && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Log as:</span>
                  <ToggleGroup
                    value={[tableAddType]}
                    onValueChange={(vals) => {
                      const next = vals[vals.length - 1];
                      if (next === "income" || next === "expense") {
                        setTableAddType(next);
                      }
                    }}
                    spacing={0}
                    className="gap-1"
                    aria-label="Log entry type"
                  >
                    <ToggleGroupItem
                      value="income"
                      className="h-7 rounded-md border-0 px-2 text-xs font-normal text-muted-foreground aria-pressed:font-medium aria-pressed:text-primary"
                    >
                      Income <span className="marathi-cue ml-1">{tableIncomeMarathi}</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="expense"
                      className="h-7 rounded-md border-0 px-2 text-xs font-normal text-muted-foreground aria-pressed:font-medium aria-pressed:text-primary"
                    >
                      Expense <span className="marathi-cue ml-1">{tableExpenseMarathi}</span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}
            </div>

            {isSmUp && (
              <QuickAddComposer
                type={tableAddType}
                fixedMode={fixedMode}
                suggestions={
                  tableAddType === "income"
                    ? incomeSuggestions
                    : expenseSuggestions
                }
                quickPickOptions={
                  tableAddType === "income" ? incomeQuickPick : expenseQuickPick
                }
                partyInputRef={
                  tableAddType === "income" ? incomeInputRef : expenseInputRef
                }
                products={products}
                partyRates={partyRates}
                allDays={allDays}
                allUdhariOrders={allUdhariOrders}
                selectedDate={selectedDate}
                udhariBillingCycles={udhariBillingCycles}
                onAddUdhariOrders={
                  tableAddType === "income" ? onAddUdhariOrders : undefined
                }
                onOpenShopRates={onOpenShopRates}
                onAddEntry={onAddEntry}
                onOpenUdhariDrawer={
                  tableAddType === "income" ? onOpenUdhariDrawer : undefined
                }
                pendingUdhariByCustomer={
                  tableAddType === "income" ? pendingUdhariByCustomer : undefined
                }
                onOpenCustomerUdhari={
                  tableAddType === "income" ? onOpenCustomerUdhari : undefined
                }
              />
            )}

            {/* Authentic Dual-Column Rojmel Table (no redundant Mode column on single-mode tabs, no empty Actions header!) */}
            <div className="flex-1 overflow-x-auto">
              {visibleCount === 0 ? (
                <div className="flex min-h-56 flex-col items-center justify-center gap-1 py-12 text-center">
                  <p className="text-sm font-medium text-foreground">
                    {isFiltered || isTypeFiltered
                      ? "No ledger entries match the current filters"
                      : "No entries logged for this day yet"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {isFiltered || isTypeFiltered
                      ? "Clear the active search or filters to see all entries."
                      : "Use the quick-add bar above to log a new transaction."}
                  </p>
                </div>
              ) : (
                <Table className="max-sm:table-fixed">
                  <TableHeader>
                    <TableRow className="bg-surface-warm hover:bg-surface-warm">
                      <TableHead className="px-3 py-2 align-middle text-[11px] font-semibold tracking-[0.06em] whitespace-normal text-muted-foreground uppercase sm:px-5 sm:whitespace-nowrap">
                        Party / Particulars
                      </TableHead>
                      {showModeColumn && (
                        <TableHead className="hidden py-2 align-middle text-[11px] font-semibold tracking-[0.06em] whitespace-normal text-muted-foreground uppercase sm:table-cell sm:w-20 sm:whitespace-nowrap">
                          Mode
                        </TableHead>
                      )}
                      <TableHead className="max-sm:w-[96px] max-sm:px-1.5 py-2 text-right align-middle text-[11px] font-semibold tracking-[0.06em] whitespace-normal text-muted-foreground uppercase tabular-nums sm:w-36 sm:px-2 sm:whitespace-nowrap">
                        <span className="block leading-tight sm:inline">
                          {tableHeadingIncome}
                        </span>{" "}
                        <span
                          aria-hidden="true"
                          className="hidden font-normal sm:inline"
                        >
                          ·
                        </span>{" "}
                        <span className="marathi-cue block text-muted-foreground sm:inline">
                          {tableHeadingIncomeMarathi}
                        </span>
                      </TableHead>
                      <TableHead className="max-sm:w-[98px] max-sm:pl-1.5 max-sm:pr-3 py-2 text-right align-middle text-[11px] font-semibold tracking-[0.06em] whitespace-normal text-muted-foreground uppercase tabular-nums sm:w-40 sm:px-2 sm:pr-5 sm:whitespace-nowrap">
                        <span className="block leading-tight sm:inline">
                          {tableHeadingExpense}
                        </span>{" "}
                        <span
                          aria-hidden="true"
                          className="hidden font-normal sm:inline"
                        >
                          ·
                        </span>{" "}
                        <span className="marathi-cue block text-muted-foreground sm:inline">
                          {tableHeadingExpenseMarathi}
                        </span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tableGroups.map((group) => {
                      const firstEntry = group.entries[0];

                      if (!group.isGrouped) {
                        return renderTableEntryRow(firstEntry);
                      }

                      const isIncome = firstEntry.type === "income";
                      const fallback = getDefaultEntryLabel(
                        firstEntry.type,
                        firstEntry.mode
                      );
                      const groupKey = `table:${group.key}:${firstEntry.id}`;
                      const hasEditingChild = group.entries.some(
                        (entry) => entry.id === editingId
                      );
                      const isExpanded =
                        hasEditingChild || expandedGroups.has(groupKey);
                      const modes = Array.from(
                        new Set(group.entries.map((entry) => entry.mode))
                      );
                      const modeLabel =
                        modes.length > 1
                          ? "Mixed"
                          : modes[0] === "upi"
                            ? "UPI"
                            : "Cash";

                      return (
                        <React.Fragment key={groupKey}>
                          <TableRow
                            className="cursor-pointer bg-surface-warm text-sm hover:bg-primary-soft"
                            onClick={() => toggleExpandedGroup(groupKey)}
                          >
                            <TableCell className="min-w-0 px-3 py-3 whitespace-normal align-top sm:px-5">
                              {isSmUp ? (
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    toggleExpandedGroup(groupKey);
                                  }}
                                  className="flex w-full items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
                                >
                                  <ChevronRight
                                    className={cn(
                                      "size-3.5 shrink-0 text-muted-foreground transition-transform",
                                      isExpanded && "rotate-90"
                                    )}
                                    strokeWidth={1.6}
                                    aria-hidden="true"
                                  />
                                  <span
                                    title={group.displayName || fallback}
                                    className="truncate font-normal text-foreground"
                                  >
                                    {group.displayName || fallback}
                                  </span>
                                  <Badge
                                    variant="secondary"
                                    className="num-tabular border-transparent bg-muted text-[11px] font-normal text-muted-foreground"
                                  >
                                    {group.entries.length}
                                  </Badge>
                                  {/* Same phone-only marker as a leaf row: the Mode column is gone
                                      below `sm`, the UPI cue is not. */}
                                  {showModeColumn && firstEntry.mode === "upi" && (
                                    <UpiBadge className="sm:hidden" />
                                  )}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    toggleExpandedGroup(groupKey);
                                  }}
                                  className="flex w-full min-w-0 items-start gap-1.5 text-left focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
                                >
                                  <ChevronRight
                                    className={cn(
                                      "mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform",
                                      isExpanded && "rotate-90"
                                    )}
                                    strokeWidth={1.6}
                                    aria-hidden="true"
                                  />
                                  <span className="flex min-w-0 flex-1 flex-col">
                                    <span
                                      title={group.displayName || fallback}
                                      className="block font-medium break-words text-foreground"
                                    >
                                      {group.displayName || fallback}
                                    </span>
                                    <span className="num-tabular mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                                      <span>
                                        {group.entries.length}{" "}
                                        {group.entries.length === 1
                                          ? "entry"
                                          : "entries"}
                                      </span>
                                      {showModeColumn && firstEntry.mode === "upi" && (
                                        <UpiBadge />
                                      )}
                                    </span>
                                  </span>
                                </button>
                              )}
                            </TableCell>

                            {showModeColumn && (
                              <TableCell className="hidden sm:table-cell">
                                <span className="text-xs text-muted-foreground">{modeLabel}</span>
                              </TableCell>
                            )}

                            <TableCell className="px-1.5 text-right whitespace-nowrap tabular-nums sm:px-2">
                              {isIncome ? (
                                <CurrencyAmount
                                  value={group.totalAmount}
                                  signed
                                  className="font-medium text-income"
                                />
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>

                            <TableCell className="max-sm:pl-1.5 max-sm:pr-3 text-right whitespace-nowrap tabular-nums sm:px-2 sm:pr-5">
                              {!isIncome ? (
                                <CurrencyAmount
                                  value={group.totalAmount}
                                  className="font-medium text-foreground"
                                />
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          </TableRow>

                          {isExpanded &&
                            group.entries.map((entry) => renderTableEntryRow(entry, true))}
                        </React.Fragment>
                      );
                    })}
                  </TableBody>
                  <TableFooter className="border-t border-border bg-surface-warm">
                    <TableRow className="text-sm hover:bg-surface-warm">
                      <TableCell className="px-3 py-2.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase sm:px-5">
                        Total
                      </TableCell>
                      {showModeColumn && <TableCell className="hidden sm:table-cell" />}
                      <TableCell className="px-1.5 py-2.5 text-right whitespace-nowrap tabular-nums sm:px-2">
                        {isTypeFiltered && typeFilter === "expense" ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <CurrencyAmount
                            value={tableIncomeTotal}
                            className={cn(
                              "text-sm font-semibold",
                              tableIncomeTotal > 0 ? "text-income" : "text-muted-foreground"
                            )}
                          />
                        )}
                      </TableCell>
                      <TableCell className="max-sm:pl-1.5 max-sm:pr-3 py-2.5 text-right whitespace-nowrap tabular-nums sm:px-2 sm:pr-5">
                        {isTypeFiltered && typeFilter === "income" ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <CurrencyAmount
                            value={tableExpenseTotal}
                            className={cn(
                              "text-sm font-semibold",
                              tableExpenseTotal > 0 ? "text-expense" : "text-muted-foreground"
                            )}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              )}
            </div>

            {/* Full Credit given today band parity in Table view */}
            {renderCreditGivenBand()}
          </div>
        )}
        </div>
      </div>

      {/* Phone Slice-Flow: dedicated entry sheet + floating 2-button dock,
          pinned above the fixed bottom tab bar (h-14 + safe-area). */}
      {!fixedMode && (
        <MobileCashbookEntrySheet
          open={mobileSheet.open}
          type={mobileSheet.type}
          onOpenChange={(nextOpen) => {
            setMobileSheet((prev) => ({ ...prev, open: nextOpen }));
          }}
          incomeSuggestions={incomeSuggestions}
          expenseSuggestions={expenseSuggestions}
          incomeQuickPick={incomeQuickPick}
          expenseQuickPick={expenseQuickPick}
          products={products}
          partyRates={partyRates}
          allDays={allDays}
          allUdhariOrders={allUdhariOrders}
          partyChannels={partyChannels}
          udhariPartyKeys={udhariPartyKeys}
          udhariBillingCycles={udhariBillingCycles}
          pendingUdhariByCustomer={pendingUdhariByCustomer}
          selectedDate={selectedDate}
          onAddUdhariOrders={onAddUdhariOrders}
          onOpenShopRates={onOpenShopRates}
          onAddEntry={onAddEntry}
          onOpenUdhariDrawer={onOpenUdhariDrawer}
          onOpenCustomerUdhari={onOpenCustomerUdhari}
        />
      )}

      {!isSmUp && !fixedMode && (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px)+8px)] z-30 px-4 sm:hidden">
          <div className="chrome-translucent rounded-2xl border border-border bg-card/95 p-1.5 shadow-[0_8px_24px_-8px_rgba(22,22,20,0.2)] backdrop-blur-md dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setMobileSheet((prev) => ({
                    ...prev,
                    open: true,
                    type: "income",
                  }))
                }
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl bg-primary px-3 text-[15px] font-medium text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 motion-reduce:transition-none"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                <span>Income</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setMobileSheet((prev) => ({
                    ...prev,
                    open: true,
                    type: "expense",
                  }))
                }
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-border bg-card px-3 text-[15px] font-medium text-foreground shadow-sm transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] hover:bg-surface-warm active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                <span>Expense</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
