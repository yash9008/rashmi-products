"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Minus,
  Plus,
  RotateCcw,
  StickyNote,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { BranchPills } from "@/components/BranchPills";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChangeGivenCard } from "@/components/ChangeGivenCard";
import {
  SlidingThumb,
  useSlidingThumb,
} from "@/components/ui/sliding-segmented";
import {
  computeDraftLineAmount,
  filterPartySuggestions,
  findLastSaleItemsForParty,
  findLastUdhariDaySaleItems,
  findProductForItem,
  formatDraftQuantity,
  parseNumericInput,
  resolveEntryTotal,
  roundDraftQuantity,
  stepDraftQuantity,
} from "@/components/mobile-cashbook-helpers";
import { ByProfilePill, useProfileControls } from "@/components/Profiles";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import { Input } from "@/components/ui/input";
import { computeChangeFromReceived } from "@/lib/change-given";
import { resolveEffectiveHandledBy } from "@/lib/cash-profiles";
import {
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import { resolvePartyChannel } from "@/lib/party-channels";
import {
  formatSaleLineItemSummary,
  resolvePartyProductRate,
  sumSaleLineItems,
} from "@/lib/party-rates";
import { partitionDailyProducts } from "@/lib/product-order";
import {
  canonicalizeBranchCustomerName,
  composeOrderNoteWithBranch,
  getLoggedBranchTotalsForDate,
  getRecurringUdhariQuickPicks,
  normalizeCustomerKey,
  pickNextUnloggedBranch,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
} from "@/lib/udhari";
import type {
  ChangeReimburseMode,
  CustomerChannel,
  DayRecord,
  EntryType,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  ProductUnit,
  SaleLineItem,
  UdhariBillingCycle,
  UdhariOrder,
} from "@/types/ledger";

/** Income supports the two cash modes plus native Udhari logging. */
type EntryMode = PaymentMode | "udhari";

function isMonthlyUdhariCustomer(
  name: string,
  cycles?: Record<string, UdhariBillingCycle> | null
): boolean {
  const key = normalizeCustomerKey(name);
  if (!key) return false;
  if (key === "yojak bhide" || key === "yojak bhidhe") return true;
  return resolveUdhariBillingCycle(name, cycles) === "monthly";
}

interface MobileCashbookEntrySheetProps {
  open: boolean;
  type: EntryType;
  onOpenChange: (open: boolean) => void;
  incomeSuggestions: string[];
  expenseSuggestions: string[];
  incomeQuickPick: string[];
  expenseQuickPick: string[];
  products?: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  partyChannels?: Record<string, CustomerChannel>;
  udhariPartyKeys?: Set<string>;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  /** The Cashbook date currently open — dates native Udhari orders. */
  selectedDate: string;
  onOpenShopRates?: (party?: string) => void;
  /** Native Udhari logging from Add Income; when provided, Income gets an Udhari mode. */
  onAddUdhariOrders?: (payloads: UdhariOrderPayload[]) => void;
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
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
    items?: SaleLineItem[];
  }) => void;
  onOpenUdhariDrawer?: (prefillCustomer?: string) => void;
  onOpenCustomerUdhari?: (customer: string) => void;
}

interface MobileItemDraft {
  qty: string;
  unit: ProductUnit;
  rateManual: boolean;
  rate: string;
}

const ALL_UNITS: ProductUnit[] = ["pkt", "pc", "kg"];

const QUICK_KG_WEIGHTS = [
  { label: "250g", value: 0.25 },
  { label: "500g", value: 0.5 },
  { label: "1kg", value: 1 },
] as const;

function unitShortLabel(unit: ProductUnit): string {
  if (unit === "pkt") return "pkt";
  if (unit === "pc") return "pc";
  return "kg";
}

function formatKgDisplay(qty: number): string {
  const kg = Math.round(qty * 1000) / 1000;
  const grams = Math.round(kg * 1000);
  if (grams > 0 && grams < 1000) return `${kg} kg (${grams}g)`;
  return `${kg} kg`;
}

/** Compact segmented control with 40px touch targets (Cash|UPI, Shop|Direct). */
function SheetSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const thumb = useSlidingThumb(trackRef, value);
  return (
    <div
      ref={trackRef}
      role="group"
      aria-label={ariaLabel}
      data-thumb-ready={thumb.ready ? "true" : "false"}
      className={cn(
        "motion-segmented-track relative inline-flex rounded-xl bg-muted p-1 dark:bg-background",
        className
      )}
    >
      <SlidingThumb {...thumb} />
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative z-10 min-h-[44px] flex-1 rounded-[9px] px-3 text-[13px] font-medium transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
              active
                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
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

export function MobileCashbookEntrySheet({
  open,
  onOpenChange,
  type,
  ...rest
}: MobileCashbookEntrySheetProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          data-slot="mobile-entry-backdrop"
          className="fixed inset-0 z-50 bg-neutral-950/45 transition-opacity duration-200 ease-[var(--ease-out)] data-ending-style:duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none dark:bg-black/75"
        />
        <DialogPrimitive.Popup
          data-slot="mobile-entry-sheet"
          initialFocus={false}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] w-full flex-col gap-0 overscroll-contain rounded-t-2xl border-t border-border bg-card text-foreground shadow-[0_16px_48px_-12px_rgba(22,22,20,0.22)] transition-[translate,opacity] duration-260 ease-[var(--ease-drawer)] data-ending-style:duration-180 data-ending-style:ease-[var(--ease-out)] data-ending-style:translate-y-[2.5rem] data-ending-style:opacity-0 data-starting-style:translate-y-[2.5rem] data-starting-style:opacity-0 motion-reduce:transition-none dark:shadow-[0_20px_56px_-12px_rgba(0,0,0,0.65)]"
        >
          <MobileEntryForm key={type} type={type} onOpenChange={onOpenChange} {...rest} />
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function MobileEntryForm({
  type,
  onOpenChange,
  incomeSuggestions,
  expenseSuggestions,
  incomeQuickPick,
  expenseQuickPick,
  products = [],
  partyRates,
  allDays,
  allUdhariOrders,
  partyChannels,
  udhariPartyKeys,
  udhariBillingCycles,
  pendingUdhariByCustomer,
  selectedDate,
  onOpenShopRates,
  onAddUdhariOrders,
  onAddEntry,
  onOpenUdhariDrawer,
  onOpenCustomerUdhari,
}: Omit<MobileCashbookEntrySheetProps, "open">) {
  const isIncome = type === "income";
  const { activeProfileId } = useProfileControls();
  // `undefined` follows the active profile; `null` is an explicit Pouch /
  // Unassigned pick and must not fall back to the active profile.
  const [handledByOverride, setHandledByOverride] = React.useState<
    string | null | undefined
  >(undefined);
  const effectiveHandledBy = resolveEffectiveHandledBy(
    handledByOverride,
    activeProfileId
  );

  const [party, setParty] = React.useState("");
  const [customOpen, setCustomOpen] = React.useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [showNote, setShowNote] = React.useState(false);
  const [mode, setMode] = React.useState<EntryMode>("cash");
  const [channelOverride, setChannelOverride] =
    React.useState<CustomerChannel | null>(null);
  const [selectedBranch, setSelectedBranch] = React.useState<string | null>(
    null
  );
  const [udhariError, setUdhariError] = React.useState(false);
  const [draft, setDraft] = React.useState<Record<string, MobileItemDraft>>(
    {}
  );
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [qtyEditId, setQtyEditId] = React.useState<string | null>(null);
  const [rateEditId, setRateEditId] = React.useState<string | null>(null);
  const [amountRaw, setAmountRaw] = React.useState("");
  const [overrideRaw, setOverrideRaw] = React.useState<string | null>(null);
  const [totalEditing, setTotalEditing] = React.useState(false);
  const [changeOpen, setChangeOpen] = React.useState(false);
  const [customerGaveRaw, setCustomerGaveRaw] = React.useState("");
  const [changeGivenMode, setChangeGivenMode] =
    React.useState<PaymentMode>("cash");
  const [changeReimburseMode, setChangeReimburseMode] =
    React.useState<ChangeReimburseMode>("pouch");
  // UPI expenses default OFF so a normal business expense stays clean.
  const [personalUpiExpense, setPersonalUpiExpense] = React.useState(false);
  // Expense P&L month: default follows the paid day's month; toggling files it
  // into the prior month's profit while cash still leaves the pouch on `selectedDate`.
  const [expenseForPriorMonth, setExpenseForPriorMonth] =
    React.useState(false);

  const partyInputRef = React.useRef<HTMLInputElement>(null);
  const amountInputRef = React.useRef<HTMLInputElement>(null);
  const submittingRef = React.useRef(false);
  const blurTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  React.useEffect(
    () => () => {
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    },
    []
  );

  const quickPick = isIncome ? incomeQuickPick : expenseQuickPick;
  const suggestions = isIncome ? incomeSuggestions : expenseSuggestions;
  const filteredSuggestions = React.useMemo(
    () => filterPartySuggestions(party, suggestions, 6),
    [party, suggestions]
  );

  const hasProducts = isIncome && products.length > 0;
  const { daily, extras } = React.useMemo(
    () => partitionDailyProducts(products),
    [products]
  );
  const orderedProducts = React.useMemo(
    () => [...daily, ...extras],
    [daily, extras]
  );

  const canNativeUdhari = isIncome && Boolean(onAddUdhariOrders);
  const isUdhariMode = mode === "udhari";
  const recurringUdhariQuickPicks = React.useMemo(
    () =>
      isIncome && canNativeUdhari
        ? getRecurringUdhariQuickPicks({
            udhariOrders: allUdhariOrders,
            udhariBillingCycles,
            excludeNames: quickPick,
            limit: 5,
          })
        : [],
    [
      isIncome,
      canNativeUdhari,
      allUdhariOrders,
      udhariBillingCycles,
      quickPick,
    ]
  );

  const customerBranches = React.useMemo(
    () => (isIncome ? resolveCustomerBranches(party) : []),
    [isIncome, party]
  );
  const loggedBranchTotals = React.useMemo(
    () =>
      isIncome && canNativeUdhari
        ? getLoggedBranchTotalsForDate(
            allUdhariOrders ?? [],
            party,
            selectedDate
          )
        : {},
    [isIncome, canNativeUdhari, allUdhariOrders, party, selectedDate]
  );

  // The branch in effect for this draft: the explicit pick when it still
  // belongs to this party, otherwise the next unlogged branch (first unlogged
  // by default, wrapping to branches[0] when all are logged).
  const activeBranch =
    isIncome && isUdhariMode && customerBranches.length > 0
      ? selectedBranch && customerBranches.includes(selectedBranch)
        ? selectedBranch
        : pickNextUnloggedBranch(customerBranches, loggedBranchTotals)
      : null;

  const lastOrderItems = React.useMemo(() => {
    if (!isIncome) return [];
    if (isUdhariMode && activeBranch) {
      const branchItems = findLastUdhariDaySaleItems(
        party,
        activeBranch,
        allUdhariOrders
      );
      if (branchItems.length > 0) return branchItems;
    }
    return findLastSaleItemsForParty(party, allDays, allUdhariOrders);
  }, [
    isIncome,
    isUdhariMode,
    activeBranch,
    party,
    allDays,
    allUdhariOrders,
  ]);

  const resolvedChannel: CustomerChannel = isIncome
    ? resolvePartyChannel(party, partyChannels, udhariPartyKeys)
    : "direct";
  const effectiveChannel = channelOverride ?? resolvedChannel;

  const pendingMatch = React.useMemo(() => {
    if (!isIncome || !pendingUdhariByCustomer) return undefined;
    const key = normalizeCustomerKey(party);
    if (!key) return undefined;
    const match = pendingUdhariByCustomer[key];
    return match && match.balance > 0 ? match : undefined;
  }, [isIncome, party, pendingUdhariByCustomer]);

  const resolvedRates = React.useMemo(() => {
    const map: Record<string, { rate: string; source: string }> = {};
    for (const product of orderedProducts) {
      const unit = draft[product.id]?.unit ?? product.defaultUnit;
      const resolved = resolvePartyProductRate({
        party,
        product,
        unit,
        channel: effectiveChannel,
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
    effectiveChannel,
    partyRates,
    allDays,
    allUdhariOrders,
  ]);

  const activeItems = React.useMemo(() => {
    if (!hasProducts) return [];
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
      if (rateNum === null || rateNum <= 0) continue;
      const unit = d.unit;
      const quantity = roundDraftQuantity(qtyNum, unit);
      if (!(quantity > 0)) continue;
      const unitRate = Math.round(rateNum * 100) / 100;
      items.push({
        productId: product.id,
        productName: product.name,
        quantity,
        unit,
        ...(unit === "pkt"
          ? { piecesPerPacket: product.piecesPerPacket ?? 2 }
          : {}),
        unitRate,
        amount: computeDraftLineAmount(quantity, unitRate),
      });
    }
    return items;
  }, [hasProducts, orderedProducts, draft, resolvedRates]);

  const itemsTotal = React.useMemo(
    () => sumSaleLineItems(activeItems),
    [activeItems]
  );

  const manualAmount = React.useMemo(() => {
    const parsed = parseNumericInput(amountRaw);
    if (parsed === null || parsed <= 0) return 0;
    return Math.round(parsed * 100) / 100;
  }, [amountRaw]);

  const totalResult =
    isIncome && hasProducts
      ? resolveEntryTotal(itemsTotal, overrideRaw)
      : { total: manualAmount, isOverride: false };
  // Native Udhari orders bill each line at qty × rate, so the round-off
  // override never applies there — the total is the live item sum.
  const total = isUdhariMode ? itemsTotal : totalResult.total;
  // Derived inline error: once the draft becomes valid the message disappears
  // on its own, with no effect-driven state sync.
  const udhariErrorMessage = !udhariError
    ? null
    : activeItems.length === 0
      ? "Add at least 1 product with quantity and rate."
      : itemsTotal < 0.01
        ? "Enter an item rate to save to Udhari."
        : null;

  const expenseDateYM = getYearMonth(selectedDate);
  const expensePrevYM = shiftYearMonth(expenseDateYM, -1);
  const expenseAccrualMonth =
    !isIncome && expenseForPriorMonth ? expensePrevYM : undefined;

  const isCashIncome = isIncome && mode === "cash";
  const billAmount = Math.round(Math.max(0, total) * 100) / 100;
  const parsedCustomerGave = parseNumericInput(customerGaveRaw);
  const changeValue =
    isCashIncome && changeOpen && parsedCustomerGave !== null
      ? computeChangeFromReceived(billAmount, parsedCustomerGave)
      : undefined;
  const hasProfileForPersonal = effectiveHandledBy !== null;
  const canPersonalUpiExpense =
    !isIncome && mode === "upi" && hasProfileForPersonal;

  const ensureDraft = (
    prev: Record<string, MobileItemDraft>,
    product: ProductItem
  ): MobileItemDraft =>
    prev[product.id] ?? {
      qty: "",
      unit: product.defaultUnit,
      rateManual: false,
      rate: "",
    };

  const resetRatesForPartyChange = () => {
    setDraft((prev) => {
      const next: Record<string, MobileItemDraft> = {};
      for (const [id, d] of Object.entries(prev)) {
        next[id] = { ...d, rateManual: false, rate: "" };
      }
      return next;
    });
    setOverrideRaw(null);
    setTotalEditing(false);
  };

  const applyPartySelection = (
    name: string,
    options?: { forceUdhari?: boolean }
  ) => {
    setParty(name);
    setChannelOverride(null);
    setUdhariError(false);
    if (isIncome) {
      if (
        canNativeUdhari &&
        (options?.forceUdhari === true ||
          isMonthlyUdhariCustomer(name, udhariBillingCycles))
      ) {
        setMode("udhari");
        setChannelOverride("wholesale");
        const branches = resolveCustomerBranches(name);
        if (branches.length > 0) {
          setSelectedBranch(
            pickNextUnloggedBranch(
              branches,
              getLoggedBranchTotalsForDate(
                allUdhariOrders ?? [],
                name,
                selectedDate
              )
            )
          );
        } else {
          setSelectedBranch(null);
        }
        setOverrideRaw(null);
        setTotalEditing(false);
      } else {
        setMode("cash");
        setSelectedBranch(null);
      }
    }
    resetRatesForPartyChange();
  };

  const selectChip = (
    name: string,
    options?: { forceUdhari?: boolean }
  ) => {
    applyPartySelection(name, options);
    setCustomOpen(false);
    setSuggestionsOpen(false);
  };

  const selectCustomSuggestion = (name: string) => {
    applyPartySelection(name);
    setCustomOpen(true);
    setSuggestionsOpen(false);
  };

  const handlePartyInput = (next: string) => {
    if (next.trim().toLowerCase() !== party.trim().toLowerCase()) {
      setChannelOverride(null);
      setUdhariError(false);
      if (isIncome) {
        if (
          canNativeUdhari &&
          isMonthlyUdhariCustomer(next, udhariBillingCycles)
        ) {
          setMode("udhari");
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
          setOverrideRaw(null);
          setTotalEditing(false);
        } else {
          // A free-typed name that is not a monthly Udhari customer starts
          // from the default Cash mode (same as picking a regular chip).
          setMode("cash");
          setSelectedBranch(null);
        }
      }
      resetRatesForPartyChange();
    }
    setParty(next);
    setSuggestionsOpen(true);
  };

  const selectIncomeMode = (next: EntryMode) => {
    if (next === "udhari") {
      if (!canNativeUdhari) return;
      setMode("udhari");
      setChannelOverride("wholesale");
      setUdhariError(false);
      setChangeOpen(false);
      setCustomerGaveRaw("");
      setChangeGivenMode("cash");
      setChangeReimburseMode("pouch");
      setOverrideRaw(null);
      setTotalEditing(false);
      if (customerBranches.length > 0) {
        setSelectedBranch((prev) =>
          prev && customerBranches.includes(prev)
            ? prev
            : pickNextUnloggedBranch(customerBranches, loggedBranchTotals)
        );
      }
      return;
    }
    setMode(next);
    if (isUdhariMode) {
      setChannelOverride(null);
      setUdhariError(false);
    }
    setSelectedBranch(null);
  };

  const setQty = (product: ProductItem, qty: string) => {
    setDraft((prev) => ({
      ...prev,
      [product.id]: { ...ensureDraft(prev, product), qty },
    }));
    setOverrideRaw(null);
  };

  const stepQty = (product: ProductItem, direction: 1 | -1) => {
    const d = draft[product.id];
    const unit = d?.unit ?? product.defaultUnit;
    const current = parseNumericInput(d?.qty ?? "") ?? 0;
    const step = unit === "kg" ? 0.25 : 1;
    const next = stepDraftQuantity(current, direction * step, unit);
    setQty(product, next > 0 ? formatDraftQuantity(next, unit) : "");
  };

  const setRate = (product: ProductItem, rate: string) => {
    setDraft((prev) => ({
      ...prev,
      [product.id]: {
        ...ensureDraft(prev, product),
        rate,
        rateManual: true,
      },
    }));
    setOverrideRaw(null);
  };

  const setUnit = (product: ProductItem, unit: ProductUnit) => {
    setDraft((prev) => ({
      ...prev,
      [product.id]: {
        ...ensureDraft(prev, product),
        unit,
        rateManual: false,
        rate: "",
      },
    }));
    setOverrideRaw(null);
  };

  const applyLastOrder = () => {
    if (lastOrderItems.length === 0) return;
    const nextDraft: Record<string, MobileItemDraft> = {};
    let usesExtra = false;
    for (const item of lastOrderItems) {
      const product = findProductForItem(item, products);
      if (!product || nextDraft[product.id]) continue;
      const unit = item.unit;
      nextDraft[product.id] = {
        qty: String(item.quantity),
        unit,
        rateManual: true,
        rate: String(item.unitRate),
      };
      if (extras.some((p) => p.id === product.id)) usesExtra = true;
    }
    setDraft(nextDraft);
    if (usesExtra) setMoreOpen(true);
    setOverrideRaw(null);
    setTotalEditing(false);
    setQtyEditId(null);
    setRateEditId(null);
  };

  const clearItems = () => {
    setDraft({});
    setOverrideRaw(null);
    setTotalEditing(false);
    setQtyEditId(null);
    setRateEditId(null);
  };

  const effectiveSelectedBranch = (): string | null => activeBranch;

  const buildUdhariPayloads = (
    items: SaleLineItem[],
    branch: string | null
  ): UdhariOrderPayload[] => {
    const composedNote = composeOrderNoteWithBranch(branch, note);
    const customer = canonicalizeBranchCustomerName(party);
    return items.map((item) => ({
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
  };

  /** Native Udhari save: never calls `onAddEntry`, so Cash Box stays untouched. */
  const commitUdhari = (keepOpen: boolean) => {
    const addOrders = onAddUdhariOrders;
    if (!addOrders) return;
    if (!hasProducts || activeItems.length === 0) {
      setUdhariError(true);
      toast.error("Add at least one product", {
        description: "Tap + on a product to set its quantity for Udhari.",
      });
      return;
    }
    if (itemsTotal < 0.01) {
      setUdhariError(true);
      toast.error("Enter an item rate", {
        description: "Add a rate for at least one product.",
      });
      return;
    }
    if (submittingRef.current) return;
    setUdhariError(false);
    const branch = effectiveSelectedBranch();
    const payloads = buildUdhariPayloads(activeItems, branch);
    submittingRef.current = true;
    addOrders(payloads);
    if (keepOpen) {
      if (branch && customerBranches.length > 0) {
        const addedTotal =
          Math.round(
            payloads.reduce((sum, payload) => sum + payload.amount, 0) * 100
          ) / 100;
        const nextTotals: Record<string, number> = { ...loggedBranchTotals };
        nextTotals[branch] =
          Math.round(((nextTotals[branch] ?? 0) + addedTotal) * 100) / 100;
        setSelectedBranch(
          pickNextUnloggedBranch(customerBranches, nextTotals, branch)
        );
      }
      // Stay open on the same customer with a clean slate for the next branch.
      setParty(canonicalizeBranchCustomerName(party));
      setNote("");
      setDraft({});
      setOverrideRaw(null);
      setTotalEditing(false);
      setQtyEditId(null);
      setRateEditId(null);
      setAmountRaw("");
      setCustomOpen(false);
      setSuggestionsOpen(false);
      submittingRef.current = false;
      return;
    }
    setHandledByOverride(undefined);
    setChangeOpen(false);
    setCustomerGaveRaw("");
    setChangeGivenMode("cash");
    setChangeReimburseMode("pouch");
    setPersonalUpiExpense(false);
    setExpenseForPriorMonth(false);
    onOpenChange(false);
  };

  const commit = () => {
    if (submittingRef.current) return;
    const trimmedParty = party.trim();
    if (!trimmedParty) {
      toast.error("Please enter a name", {
        description: isIncome
          ? "Pick a shop or add the customer this income came from."
          : "Pick a label or add who this expense was for.",
      });
      setCustomOpen(true);
      setSuggestionsOpen(true);
      setTimeout(() => partyInputRef.current?.focus(), 0);
      return;
    }
    if (mode === "udhari") {
      if (onAddUdhariOrders) commitUdhari(false);
      return;
    }
    if (hasProducts) {
      if (activeItems.length === 0) {
        toast.error("Add at least one product", {
          description: "Tap + on a product to set its quantity.",
        });
        return;
      }
      if (itemsTotal < 0.01) {
        toast.error("Enter an item rate", {
          description: "Add a rate for at least one product.",
        });
        return;
      }
    }
    const roundedTotal = Math.round(total * 100) / 100;
    if (!Number.isFinite(total) || roundedTotal < 0.01) {
      toast.error("Enter an amount", {
        description: isIncome
          ? "Add a product quantity or round-off total."
          : "Enter an amount greater than zero.",
      });
      if (!isIncome || !hasProducts) amountInputRef.current?.focus();
      return;
    }
    submittingRef.current = true;
    onAddEntry({
      type,
      party: trimmedParty,
      note: note.trim() || undefined,
      amount: roundedTotal,
      mode,
      ...(isIncome ? { channel: effectiveChannel } : {}),
      handledBy: effectiveHandledBy,
      ...(isCashIncome && changeValue !== undefined
        ? {
            changeGiven: changeValue,
            changeGivenMode,
            changeReimburseMode:
              effectiveHandledBy !== null ? changeReimburseMode : "pouch",
          }
        : {}),
      ...(canPersonalUpiExpense && personalUpiExpense
        ? { personalUpi: true }
        : {}),
      ...(expenseAccrualMonth ? { accrualMonth: expenseAccrualMonth } : {}),
      ...(isIncome && hasProducts && activeItems.length > 0
        ? { items: activeItems }
        : {}),
    });
    setHandledByOverride(undefined);
    setChangeOpen(false);
    setCustomerGaveRaw("");
    setChangeGivenMode("cash");
    setChangeReimburseMode("pouch");
    setPersonalUpiExpense(false);
    setExpenseForPriorMonth(false);
    onOpenChange(false);
  };

  const openChangeGiven = () => {
    setChangeOpen(true);
    setChangeGivenMode("cash");
  };

  const closeChangeGiven = () => {
    setChangeOpen(false);
    setCustomerGaveRaw("");
    setChangeGivenMode("cash");
    setChangeReimburseMode("pouch");
  };

  const openUdhari = () => {
    onOpenUdhariDrawer?.(party.trim() || undefined);
    onOpenChange(false);
  };

  const clearBlurTimeout = () => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
  };

  const renderProductCard = (product: ProductItem) => {
    const d = draft[product.id];
    const unit = d?.unit ?? product.defaultUnit;
    const resolved = resolvedRates[product.id];
    const rateValue = d?.rateManual
      ? d.rate
      : resolved?.rate !== undefined && resolved.rate !== ""
        ? resolved.rate
        : "";
    const qtyRaw = d?.qty ?? "";
    const qtyNum = parseNumericInput(qtyRaw);
    const roundedQty =
      qtyNum !== null ? roundDraftQuantity(Math.max(0, qtyNum), unit) : 0;
    const isActive = roundedQty > 0;
    const rateNum = parseNumericInput(rateValue);
    const lineAmount =
      isActive && rateNum !== null && rateNum >= 0
        ? computeDraftLineAmount(roundedQty, rateNum)
        : null;
    const qtyEditing = qtyEditId === product.id;
    const rateEditing = rateEditId === product.id;

    return (
      <div
        key={product.id}
        className={cn(
          "rounded-2xl border p-3 transition-[background-color,border-color] duration-150 motion-reduce:transition-none",
          isActive
            ? "border-income/50 bg-income-soft/40 dark:bg-income-soft/30"
            : "border-border bg-card"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-[15px] leading-tight font-semibold text-foreground">
                {product.name}
              </span>
              {product.marathiName && (
                <span className="marathi-cue text-[12px] text-muted-foreground">
                  {product.marathiName}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label={`${product.name} unit`}
                className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
              >
                {ALL_UNITS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={unit === option}
                    onClick={() => setUnit(product, option)}
                    className={cn(
                      "min-h-[44px] min-w-[44px] rounded-[6px] px-2 text-[12px] font-medium transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none",
                      unit === option
                        ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {unitShortLabel(option)}
                  </button>
                ))}
              </div>

              {rateEditing ? (
                <label className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-primary bg-card px-2 text-[12px] text-muted-foreground focus-within:ring-2 focus-within:ring-primary/20">
                  <span aria-hidden="true">@₹</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    autoFocus
                    value={rateValue}
                    onChange={(e) => setRate(product, e.target.value)}
                    onBlur={() => setRateEditId(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") {
                        e.preventDefault();
                        setRateEditId(null);
                      }
                    }}
                    aria-label={`${product.name} rate per ${unit}`}
                    className="num-tabular h-10 w-16 bg-transparent text-right text-base text-foreground outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </label>
              ) : (
                <button
                  type="button"
                  onClick={() => setRateEditId(product.id)}
                  aria-label={`Edit ${product.name} rate per ${unit}${
                    rateValue ? `, currently ₹${rateValue}` : ""
                  }`}
                  className="inline-flex min-h-[40px] items-center gap-0.5 rounded-lg border border-transparent px-2 text-[12px] font-medium text-body-ink transition-colors hover:border-border hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
                >
                  <span className="text-muted-foreground" aria-hidden="true">
                    @
                  </span>
                  <span className="num-tabular">
                    {rateValue ? `₹${rateValue}` : "Set rate"}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    /{unitShortLabel(unit)}
                  </span>
                </button>
              )}
            </div>
          </div>

          {lineAmount !== null && isActive && (
            <CurrencyAmount
              value={lineAmount}
              className="shrink-0 text-[15px] font-semibold text-income"
            />
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-xl border border-border bg-card p-0.5">
            <button
              type="button"
              onClick={() => stepQty(product, -1)}
              disabled={roundedQty <= 0}
              aria-label={`Decrease ${product.name} quantity`}
              className="inline-flex size-11 items-center justify-center rounded-[10px] text-foreground transition-[scale,background-color] duration-150 ease-[var(--ease-out)] hover:bg-surface-warm active:scale-[0.94] disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 motion-reduce:transition-none"
            >
              <Minus className="size-4" strokeWidth={2} aria-hidden="true" />
            </button>

            {qtyEditing ? (
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                autoFocus
                value={qtyRaw}
                onChange={(e) => setQty(product, e.target.value)}
                onBlur={() => {
                  const parsed = parseNumericInput(qtyRaw);
                  const rounded =
                    parsed !== null
                      ? roundDraftQuantity(Math.max(0, parsed), unit)
                      : 0;
                  const next = rounded > 0 ? formatDraftQuantity(rounded, unit) : "";
                  if (next !== qtyRaw) setQty(product, next);
                  setQtyEditId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                  if (e.key === "Escape") {
                    setQtyEditId(null);
                  }
                }}
                aria-label={`${product.name} quantity`}
                className="num-tabular h-11 w-16 bg-transparent text-center text-base font-semibold text-foreground outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setQtyEditId(product.id)}
                aria-label={`${product.name} quantity ${
                  roundedQty > 0 ? formatDraftQuantity(roundedQty, unit) : 0
                }. Tap to type`}
                className="num-tabular inline-flex h-11 min-w-[52px] items-center justify-center rounded-[10px] px-1 text-center text-base font-semibold text-foreground transition-colors hover:bg-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              >
                {roundedQty > 0 ? formatDraftQuantity(roundedQty, unit) : "0"}
              </button>
            )}

            <button
              type="button"
              onClick={() => stepQty(product, 1)}
              aria-label={`Increase ${product.name} quantity`}
              className="inline-flex size-11 items-center justify-center rounded-[10px] text-foreground transition-[scale,background-color] duration-150 ease-[var(--ease-out)] hover:bg-surface-warm active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 motion-reduce:transition-none"
            >
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <span className="text-right text-[11px] leading-tight text-muted-foreground">
            {isActive ? (
              <span className="num-tabular">
                {unit === "kg"
                  ? formatKgDisplay(roundedQty)
                  : `${formatDraftQuantity(roundedQty, unit)} ${unitShortLabel(unit)}`}
                {rateNum !== null && rateNum >= 0
                  ? ` @ ${formatINR(rateNum)}`
                  : ""}
              </span>
            ) : (
              <span className="num-tabular">
                {unit === "kg" ? "+0.25 kg steps" : "+1 steps"}
              </span>
            )}
          </span>
        </div>

        {unit === "kg" && (
          <div
            role="group"
            aria-label={`${product.name} quick weight`}
            className="mt-2 flex flex-wrap items-center gap-1.5"
          >
            {QUICK_KG_WEIGHTS.map((weight) => {
              const active = Math.abs(roundedQty - weight.value) < 1e-9;
              return (
                <button
                  key={weight.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setQty(product, formatDraftQuantity(weight.value, "kg"))
                  }
                  className={cn(
                    "num-tabular inline-flex min-h-[38px] items-center justify-center rounded-full border px-3.5 text-[12px] font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
                    active
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                  )}
                >
                  {weight.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const amountInput = (
    <label className="flex items-center justify-start gap-2 rounded-2xl border border-input bg-card px-4 py-2 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
      <span
        aria-hidden="true"
        className="text-2xl font-semibold text-muted-foreground"
      >
        ₹
      </span>
      <input
        ref={amountInputRef}
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={amountRaw}
        onChange={(e) => setAmountRaw(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        placeholder="0"
        aria-label={isIncome ? "Income amount" : "Expense amount"}
        style={{ width: `${Math.max(amountRaw.length, 1)}ch` }}
        className="num-tabular h-12 min-w-0 max-w-full bg-transparent text-left text-2xl font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
    </label>
  );

  const customPartyField = (
    <div className="relative mt-2">
      <Input
        ref={partyInputRef}
        autoFocus
        value={party}
        onFocus={() => setSuggestionsOpen(true)}
        onBlur={() => {
          clearBlurTimeout();
          blurTimeoutRef.current = setTimeout(() => {
            blurTimeoutRef.current = null;
            setSuggestionsOpen(false);
          }, 120);
        }}
        onChange={(e) => handlePartyInput(e.target.value)}
        placeholder={
          isIncome ? "Type shop or customer..." : "Type expense label..."
        }
        aria-label={isIncome ? "Income party name" : "Expense label"}
        className="h-11 rounded-xl bg-card text-base"
      />
      {suggestionsOpen && filteredSuggestions.length > 0 && (
        <div
          role="listbox"
          aria-label={isIncome ? "Party suggestions" : "Expense suggestions"}
          className="mt-1.5 flex max-h-48 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1 shadow-[0_8px_24px_rgba(22,22,20,0.12)]"
        >
          {filteredSuggestions.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={party.trim().toLowerCase() === option.toLowerCase()}
              onMouseDown={(e) => {
                e.preventDefault();
              }}
              onClick={() => selectCustomSuggestion(option)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-left text-[14px] font-normal text-body-ink transition-colors hover:bg-surface-warm focus-visible:bg-surface-warm focus-visible:outline-none"
            >
              <span className="truncate">{option}</span>
              <span className="shrink-0 pl-2 text-[11px] text-muted-foreground">
                Pick
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-surface-warm px-4 py-3">
        <div className="min-w-0">
          <DialogPrimitive.Title className="text-[17px] leading-tight font-semibold tracking-[-0.015em] text-foreground">
            {isIncome ? "Add Income" : "Add Expense"}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-0.5 text-[12px] leading-tight text-muted-foreground">
            {isIncome
              ? "Pick a shop, set quantities, save."
              : "Label, amount, done."}
          </DialogPrimitive.Description>
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Close"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-muted hover:text-foreground active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none"
        >
          <X className="size-5" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {/* Party / label chips */}
        <div className="flex flex-wrap items-center gap-2">
          {quickPick.map((chip) => {
            const active =
              !customOpen &&
              party.trim().toLowerCase() === chip.toLowerCase();
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={active}
                onClick={() => selectChip(chip)}
                className={cn(
                  "inline-flex min-h-[40px] shrink-0 items-center rounded-full border border-transparent px-3.5 text-[13px] leading-none font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
                  active
                    ? "border-primary bg-primary-soft text-primary"
                    : "bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                )}
              >
                {chip}
              </button>
            );
          })}
          {recurringUdhariQuickPicks.map((name) => {
            const active =
              !customOpen &&
              normalizeCustomerKey(canonicalizeBranchCustomerName(party)) ===
                normalizeCustomerKey(name);
            return (
              <button
                key={`udhari-${name}`}
                type="button"
                aria-pressed={active}
                onClick={() => selectChip(name, { forceUdhari: true })}
                className={cn(
                  "inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] leading-none font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-udhari/30 motion-reduce:transition-none",
                  active
                    ? "border-udhari/40 bg-udhari-soft text-udhari"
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
          })}
          <button
            type="button"
            aria-expanded={customOpen}
            onClick={() => {
              setCustomOpen(true);
              setSuggestionsOpen(true);
            }}
            className={cn(
              "inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full border border-dashed px-3.5 text-[13px] leading-none font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
              customOpen
                ? "border-primary bg-primary-soft text-primary"
                : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
            )}
          >
            {isIncome ? "Other / Search" : "Other / Custom"}
          </button>
        </div>

        {customOpen && customPartyField}

        {isIncome && isUdhariMode && customerBranches.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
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

        {isIncome && !isUdhariMode && pendingMatch && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-udhari/30 bg-udhari-soft px-3 py-2.5 text-[13px]">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="num-tabular font-medium text-udhari">
                {pendingMatch.customer} has {formatINR(pendingMatch.balance)}{" "}
                pending Udhari
              </span>
              <span className="text-[11px] leading-tight text-udhari">
                Recording it as income here may count it twice.
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (onOpenCustomerUdhari) {
                  onOpenCustomerUdhari(pendingMatch.customer);
                } else {
                  onOpenUdhariDrawer?.(pendingMatch.customer);
                }
                onOpenChange(false);
              }}
              className="inline-flex min-h-[40px] shrink-0 items-center rounded-full border border-udhari/30 bg-card px-3 text-[12px] font-semibold text-udhari transition-[scale,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-udhari/30 motion-reduce:transition-none"
            >
              Settle in Udhari →
            </button>
          </div>
        )}

        {isIncome && hasProducts && (
          <>
            {party.trim().length > 0 && lastOrderItems.length > 0 && (
              <button
                type="button"
                onClick={applyLastOrder}
                className="mt-2.5 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary-soft/60 px-3 py-2 text-left transition-colors hover:bg-primary-soft dark:bg-primary-soft/40"
              >
                <span className="flex min-w-0 items-center gap-2 text-[12px] leading-tight text-body-ink">
                  <RotateCcw
                    className="size-3.5 shrink-0 text-primary"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="line-clamp-2">
                    Repeat last · {formatSaleLineItemSummary(lastOrderItems)}
                  </span>
                </span>
                <span className="shrink-0 rounded-full border border-primary/30 bg-card px-2.5 py-1 text-[11px] font-semibold text-primary">
                  Apply
                </span>
              </button>
            )}

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Products
              </span>
              <div className="flex items-center gap-1">
                {activeItems.length > 0 && (
                  <button
                    type="button"
                    onClick={clearItems}
                    className="inline-flex min-h-[40px] items-center rounded-full px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    Clear
                  </button>
                )}
                {onOpenShopRates && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenShopRates(party.trim() || undefined);
                    }}
                    className="inline-flex min-h-[40px] items-center rounded-full px-2.5 text-[12px] font-medium text-primary hover:underline hover:underline-offset-2"
                  >
                    Shop rates
                  </button>
                )}
              </div>
            </div>

            <div className="mt-1.5 flex flex-col gap-2">
              {daily.map(renderProductCard)}
            </div>

            {extras.length > 0 && (
              <div className="mt-2.5">
                <button
                  type="button"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((prev) => !prev)}
                  className="inline-flex min-h-[44px] w-full items-center justify-between rounded-xl border border-border bg-card px-3 text-[13px] font-medium text-body-ink transition-colors hover:bg-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
                >
                  <span>
                    {moreOpen
                      ? "Fewer products"
                      : `More products (${extras.length})`}
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      moreOpen && "rotate-180"
                    )}
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                </button>
                {moreOpen && (
                  <div className="mt-2 flex flex-col gap-2">
                    {extras.map(renderProductCard)}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {isIncome && !hasProducts && !isUdhariMode && (
          <>
            <span className="mt-4 block text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              Amount
            </span>
            {amountInput}
          </>
        )}

        {isIncome && !hasProducts && isUdhariMode && (
          <p className="mt-3 rounded-xl border border-udhari/30 bg-udhari-soft/70 px-3 py-2.5 text-[12px] leading-snug text-udhari">
            No products in the catalog yet — add products to save an Udhari
            order.
          </p>
        )}

        {isIncome && (
          <div className="mt-4 flex flex-col gap-2 border-t border-border/70 pt-3.5">
            <div className="flex items-center gap-2">
              <SheetSegmented
                value={mode}
                onChange={selectIncomeMode}
                ariaLabel="Income payment mode"
                className="min-w-0 flex-1"
                options={[
                  { value: "cash", label: "Cash" },
                  { value: "upi", label: "UPI" },
                  ...(canNativeUdhari
                    ? [{ value: "udhari" as const, label: "Udhari" }]
                    : []),
                ]}
              />
              {!isUdhariMode && (
                <SheetSegmented
                  value={effectiveChannel}
                  onChange={setChannelOverride}
                  ariaLabel="Income channel"
                  className="min-w-0 flex-1"
                  options={[
                    { value: "wholesale", label: "Shop" },
                    { value: "direct", label: "Direct" },
                  ]}
                />
              )}
            </div>
            <div className="flex items-center gap-2">
              {!canNativeUdhari && onOpenUdhariDrawer && (
                <button
                  type="button"
                  onClick={openUdhari}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-transparent bg-udhari-soft/85 px-3 text-[13px] font-medium text-udhari transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-udhari-soft active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-udhari/30 motion-reduce:transition-none"
                >
                  <Plus
                    className="size-3.5"
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                  Udhari
                </button>
              )}
              <button
                type="button"
                aria-pressed={showNote}
                onClick={() => setShowNote((prev) => !prev)}
                className={cn(
                  "inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-[13px] font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
                  showNote
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                )}
              >
                <StickyNote
                  className="size-3.5"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                {showNote ? "Hide note" : "Note"}
              </button>
              {isCashIncome && !changeOpen && (
                <button
                  type="button"
                  onClick={openChangeGiven}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-3 text-[13px] font-medium text-body-ink transition-colors hover:border-primary/40 hover:bg-surface-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                >
                  <ArrowLeftRight
                    className="size-3.5 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="truncate">Change</span>
                </button>
              )}
            </div>
            {showNote && (
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commit();
                  }
                }}
                placeholder="Add an optional note..."
                aria-label="Income entry note"
                className="h-11 rounded-xl bg-card text-base"
              />
            )}
            {isCashIncome && changeOpen && (
              <ChangeGivenCard
                billAmount={billAmount}
                customerGaveRaw={customerGaveRaw}
                onChangeCustomerGaveRaw={setCustomerGaveRaw}
                changeValue={changeValue}
                changeGivenMode={changeGivenMode}
                onChangeGivenMode={setChangeGivenMode}
                changeReimburseMode={changeReimburseMode}
                onChangeReimburseMode={setChangeReimburseMode}
                handledBy={effectiveHandledBy}
                onClose={closeChangeGiven}
                maxChips={2}
              />
            )}
            {!isUdhariMode && (
              <ByProfilePill
                valueId={effectiveHandledBy}
                onChange={setHandledByOverride}
                allowUnassigned
                touch
                mode={mode === "upi" ? "upi" : "cash"}
                entryType="income"
              />
            )}
          </div>
        )}

        {!isIncome && (
          <>
            <div className="mt-4">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Amount
              </span>
              {amountInput}
            </div>
            <div className="mt-3">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Payment mode
              </span>
              <SheetSegmented
                value={mode}
                onChange={setMode}
                ariaLabel="Expense payment mode"
                className="w-full"
                options={[
                  { value: "cash", label: "Cash" },
                  { value: "upi", label: "UPI" },
                ]}
              />
            </div>
            <div className="mt-3">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                For month (P&amp;L)
              </span>
              <SheetSegmented
                value={expenseForPriorMonth ? "prev" : "current"}
                onChange={(next) => setExpenseForPriorMonth(next === "prev")}
                ariaLabel="Expense P&L month"
                className="w-full"
                options={[
                  {
                    value: "current",
                    label: `This month (${formatMonthNameShort(expenseDateYM)})`,
                  },
                  {
                    value: "prev",
                    label: `Last month (${formatMonthNameShort(expensePrevYM)})`,
                  },
                ]}
              />
              {expenseForPriorMonth && (
                <p className="mt-1.5 rounded-lg border border-udhari/30 bg-udhari-soft/50 px-2.5 py-1.5 text-[12px] leading-snug text-udhari">
                  Cash leaves {formatShortDate(selectedDate)} pouch · Deducts
                  from {formatMonthYear(expensePrevYM)} profit
                </p>
              )}
            </div>
            <div className="mt-3">
              <label
                htmlFor="mobile-expense-note"
                className="mb-1.5 block text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
              >
                Note (optional)
              </label>
              <Input
                id="mobile-expense-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commit();
                  }
                }}
                placeholder="e.g., tempo rent..."
                className="h-11 rounded-xl bg-card text-base"
              />
            </div>
            {mode === "upi" && hasProfileForPersonal && (
              <button
                type="button"
                aria-pressed={personalUpiExpense}
                onClick={() => setPersonalUpiExpense((prev) => !prev)}
                className={cn(
                  "mt-3 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[13px] font-medium transition-colors",
                  personalUpiExpense
                    ? "border-udhari/40 bg-udhari-soft text-udhari"
                    : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                )}
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Wallet
                    className="size-4 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    Paid from own UPI (reimburse)
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                    personalUpiExpense
                      ? "border-udhari/40 bg-card"
                      : "border-border bg-card text-muted-foreground"
                  )}
                >
                  {personalUpiExpense ? "ON" : "OFF"}
                </span>
              </button>
            )}
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-border bg-card/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] backdrop-blur-md">
        {isIncome ? (
          <>
            {isUdhariMode && udhariErrorMessage && (
              <p
                role="alert"
                className="mb-2 rounded-xl border border-expense/30 bg-expense-soft/70 px-3 py-2 text-[12px] leading-snug font-medium text-expense"
              >
                {udhariErrorMessage}
              </p>
            )}
            {isUdhariMode ? (
              <div className="flex items-stretch gap-2">
                {customerBranches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (submittingRef.current) return;
                      const trimmedParty = party.trim();
                      if (!trimmedParty) {
                        toast.error("Please enter a name", {
                          description:
                            "Pick a shop or add the customer this income came from.",
                        });
                        setCustomOpen(true);
                        setSuggestionsOpen(true);
                        setTimeout(
                          () => partyInputRef.current?.focus(),
                          0
                        );
                        return;
                      }
                      commitUdhari(true);
                    }}
                    className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-udhari/40 bg-card px-3 text-[14px] font-semibold text-udhari transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-udhari-soft active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-udhari/30 motion-reduce:transition-none"
                  >
                    Save &amp; next
                  </button>
                )}
                <button
                  type="button"
                  onClick={commit}
                  className="inline-flex min-h-[48px] flex-[1.4] items-center justify-center gap-1.5 rounded-2xl bg-udhari px-3 text-[14px] font-semibold text-white transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-udhari/90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-udhari/30 motion-reduce:transition-none dark:text-neutral-950"
                >
                  <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                  <span className="num-tabular whitespace-nowrap">
                    {total >= 0.01
                      ? `Save to Udhari · ${formatINR(total)}`
                      : "Save to Udhari"}
                  </span>
                </button>
              </div>
            ) : (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                    Total
                  </span>
                  {totalEditing && hasProducts ? (
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        autoFocus
                        value={overrideRaw ?? ""}
                        onChange={(e) => setOverrideRaw(e.target.value)}
                        onBlur={() => setTotalEditing(false)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            setTotalEditing(false);
                          }
                          if (e.key === "Escape") setTotalEditing(false);
                        }}
                        aria-label="Round-off total override"
                        placeholder={String(itemsTotal)}
                        className="num-tabular h-11 w-28 rounded-xl border border-primary bg-card px-2.5 text-right text-base font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/20 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setOverrideRaw(null);
                          setTotalEditing(false);
                        }}
                        className="inline-flex min-h-[40px] items-center rounded-full border border-border bg-muted px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                      >
                        Auto
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!hasProducts) return;
                        setOverrideRaw(total > 0 ? String(total) : null);
                        setTotalEditing(true);
                      }}
                      disabled={!hasProducts}
                      aria-label="Edit round-off total"
                      className="num-tabular inline-flex min-h-[44px] items-baseline gap-1.5 text-left text-[22px] leading-none font-semibold tracking-[-0.02em] text-foreground disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
                    >
                      <CurrencyAmount value={total} />
                      {totalResult.isOverride && (
                        <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          Round-off
                        </span>
                      )}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={commit}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 motion-reduce:transition-none"
                >
                  <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                  <span>
                    {total >= 0.01 ? `Save ${formatINR(total)}` : "Save"}
                  </span>
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="mb-2">
              <ByProfilePill
                valueId={effectiveHandledBy}
                onChange={setHandledByOverride}
                allowUnassigned
                touch
                mode={mode === "upi" ? "upi" : "cash"}
                entryType="expense"
              />
            </div>
            <button
              type="button"
              onClick={commit}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 motion-reduce:transition-none"
            >
              <Check className="size-4" strokeWidth={2} aria-hidden="true" />
              <span>Save Expense</span>
            </button>
          </>
        )}
      </div>
    </>
  );
}
