"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronDown,
  Package,
  Plus,
  Split,
  StickyNote,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { BranchPills } from "@/components/BranchPills";
import { parseNumericInput } from "@/components/mobile-cashbook-helpers";
import { ByProfilePill, useProfileControls } from "@/components/Profiles";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import {
  ChannelToggle,
  IncomeModeToggle,
  PaymentModeToggle,
  usePartyChannelControls,
} from "@/components/cashbook/controls";
import { SaleItemsStrip } from "@/components/cashbook/SaleItemsStrip";
import { SettlementAdjustmentFields } from "@/components/cashbook/SettlementAdjustmentFields";
import {
  isMonthlyUdhariCustomer,
  useCanShowLongPlaceholder,
  useIsSmUp,
  type IncomeMode,
} from "@/components/cashbook/types";
import { Input } from "@/components/ui/input";
import { resolveEffectiveHandledBy } from "@/lib/cash-profiles";
import { computeChangeFromReceived } from "@/lib/change-given";
import {
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import { resolvePartyChannel } from "@/lib/party-channels";
import { sumSaleLineItems } from "@/lib/party-rates";
import {
  MAX_SPLIT_EXPENSE_LEGS,
  buildSplitExpenseEntries,
  computeSplitRemainder,
  validateSplitExpense,
  type SplitExpenseEntryPayload,
} from "@/lib/split-expense";
import {
  canonicalizeBranchCustomerName,
  composeOrderNoteWithBranch,
  getLoggedBranchTotalsForDate,
  getRecurringUdhariQuickPicks,
  normalizeCustomerKey,
  pickNextUnloggedBranch,
  resolveCustomerBranches,
} from "@/lib/udhari";
import type {
  ChangeReimburseMode,
  CustomerChannel,
  DayRecord,
  EntryType,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  SaleLineItem,
  UdhariBillingCycle,
  UdhariOrder,
} from "@/types/ledger";

interface SplitLegDraft {
  mode: PaymentMode;
  amountRaw: string;
}

function createDefaultSplitLegs(): SplitLegDraft[] {
  return [
    { mode: "cash", amountRaw: "" },
    { mode: "upi", amountRaw: "" },
  ];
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
  /** Expense-only split helper: standard expense rows written as one batch. */
  onAddSplitExpense?: (entries: SplitExpenseEntryPayload[]) => boolean;
  onOpenUdhariDrawer?: (prefillCustomer?: string) => void;
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  onOpenCustomerUdhari?: (customer: string) => void;
}

export function QuickAddComposer({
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
  onAddSplitExpense,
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

  // Expense-only split payment helper. UI-only: submits ordinary expense rows
  // (one per leg), so Income/Udhari/settlement modes can never reach it.
  const [splitOpen, setSplitOpen] = React.useState(false);
  const [splitLegs, setSplitLegs] = React.useState<SplitLegDraft[]>(
    createDefaultSplitLegs
  );
  const splitAvailable =
    !isIncome && !fixedMode && Boolean(onAddSplitExpense);
  const splitActive = splitAvailable && splitOpen;

  const autoFillSplitLastLeg = React.useCallback(
    (legs: SplitLegDraft[], totalRaw: string): SplitLegDraft[] => {
      if (legs.length < 2) return legs;
      const enteredLegs = legs.slice(0, -1);
      const remainder = computeSplitRemainder(
        parseNumericInput(totalRaw),
        enteredLegs.map((leg) => parseNumericInput(leg.amountRaw))
      );
      const hasEntered = enteredLegs.some(
        (leg) => leg.amountRaw.trim() !== ""
      );
      const nextRaw =
        hasEntered && remainder.canAutoFill ? remainder.autoFillInput : "";
      const last = legs[legs.length - 1];
      if (last.amountRaw === nextRaw) return legs;
      return [...legs.slice(0, -1), { ...last, amountRaw: nextRaw }];
    },
    []
  );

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
    if (splitActive) {
      setSplitLegs((prev) => autoFillSplitLastLeg(prev, value));
    }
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
    !isIncome &&
    (splitActive
      ? splitLegs.some((leg) => leg.mode === "upi")
      : activeMode === "upi") &&
    effectiveHandledBy !== null;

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

  const toggleSplit = () => {
    if (!splitAvailable) return;
    if (splitOpen) {
      setSplitOpen(false);
      return;
    }
    setSplitOpen(true);
    setSplitLegs((prev) => autoFillSplitLastLeg(prev, amountRaw));
  };

  const handleSplitLegModeChange = (index: number, mode: PaymentMode) => {
    setSplitLegs((prev) =>
      prev.map((leg, i) => (i === index ? { ...leg, mode } : leg))
    );
  };

  const handleSplitLegAmountChange = (index: number, raw: string) => {
    setSplitLegs((prev) => {
      const isLast = index === prev.length - 1;
      const next = prev.map((leg, i) =>
        i === index ? { ...leg, amountRaw: raw } : leg
      );
      // Editing any earlier leg auto-fills the exact remainder into the last
      // leg; editing the last leg manually leaves the user's figure alone so
      // the live mismatch warning can report it.
      return isLast ? next : autoFillSplitLastLeg(next, amountRaw);
    });
  };

  const addSplitLeg = () => {
    if (!splitAvailable) return;
    setSplitLegs((prev) => {
      if (prev.length >= MAX_SPLIT_EXPENSE_LEGS) return prev;
      const lastMode = prev[prev.length - 1]?.mode ?? "upi";
      const next: SplitLegDraft[] = [
        ...prev,
        { mode: lastMode === "cash" ? "upi" : "cash", amountRaw: "" },
      ];
      return autoFillSplitLastLeg(next, amountRaw);
    });
  };

  const removeSplitLeg = (index: number) => {
    if (index < 2) return;
    setSplitLegs((prev) => {
      if (prev.length <= 2 || index >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== index);
      return autoFillSplitLastLeg(next, amountRaw);
    });
  };

  const splitRemainder = React.useMemo(() => {
    if (!splitActive) return null;
    return computeSplitRemainder(
      parseNumericInput(amountRaw),
      splitLegs.map((leg) => parseNumericInput(leg.amountRaw))
    );
  }, [amountRaw, splitActive, splitLegs]);

  const splitValidation = React.useMemo(() => {
    if (!splitActive) return null;
    const total = parseNumericInput(amountRaw);
    return validateSplitExpense(
      total ?? Number.NaN,
      splitLegs.map((leg) => ({
        mode: leg.mode,
        amount: parseNumericInput(leg.amountRaw),
      }))
    );
  }, [amountRaw, splitActive, splitLegs]);

  const splitInvalidLegIndexes = React.useMemo(() => {
    const indexes = new Set<number>();
    if (splitValidation && !splitValidation.ok) {
      for (const error of splitValidation.errors) {
        if (typeof error.legIndex === "number") indexes.add(error.legIndex);
      }
    }
    return indexes;
  }, [splitValidation]);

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
    if (splitActive) {
      const built = buildSplitExpenseEntries(
        rounded,
        splitLegs.map((leg) => ({
          mode: leg.mode,
          amount: parseNumericInput(leg.amountRaw),
        })),
        {
          party: trimmedParty,
          note: note.trim() || undefined,
          handledBy: effectiveHandledBy,
          ...(canComposerPersonalUpiExpense && personalUpiExpense
            ? { personalUpi: true }
            : {}),
          ...(composerAccrualMonth
            ? { accrualMonth: composerAccrualMonth }
            : {}),
        }
      );
      if (!built.ok) {
        toast.error("Check split amounts", {
          description:
            built.errors[0]?.message ??
            "Legs must add up to the total bill.",
        });
        return;
      }
      const saved = onAddSplitExpense?.(built.entries);
      if (!saved) return;
    } else {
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
    }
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
    setSplitOpen(false);
    setSplitLegs(createDefaultSplitLegs());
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

  const splitStatusTone =
    !splitRemainder || splitRemainder.status === "invalid-total"
      ? "text-muted-foreground"
      : splitRemainder.status === "over"
        ? "text-expense"
        : splitRemainder.status === "remaining"
          ? "text-udhari"
          : "text-muted-foreground";
  const splitStatusText =
    !splitRemainder || splitRemainder.status === "invalid-total"
      ? "Enter total bill"
      : splitRemainder.status === "exact"
        ? "Remaining: ₹0"
        : splitRemainder.status === "over"
          ? `Over by ${formatINR(splitRemainder.overAllocatedAmount)}`
          : `Remaining: ${formatINR(splitRemainder.remainingAmount)}`;
  const splitWarning =
    splitValidation && !splitValidation.ok
      ? splitValidation.errors[0]?.message ?? null
      : null;
  const showSplitWarning =
    Boolean(splitWarning) &&
    !(splitRemainder?.status === "invalid-total" && amountRaw.trim() === "");

  const splitExpensePanel = splitActive ? (
    <div
      data-testid="split-expense-panel"
      className="rounded-lg border border-border bg-card/85 p-2.5 shadow-[0_1px_2px_rgba(22,22,20,0.03)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
          <span>Total bill</span>
          <span className="flex h-8 w-32 items-center gap-1 rounded-md border border-input bg-card px-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
            <span aria-hidden="true" className="text-xs text-muted-foreground">
              ₹
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amountRaw}
              onChange={(e) => handleAmountInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                }
              }}
              aria-label="Split total bill"
              aria-invalid={
                splitRemainder?.status === "over" || undefined
              }
              placeholder="0"
              className="num-tabular h-full w-full min-w-0 bg-transparent text-right text-xs font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
            />
          </span>
        </label>
        <span
          aria-live="polite"
          className={cn(
            "num-tabular text-[11px] font-medium whitespace-nowrap",
            splitStatusTone
          )}
        >
          {splitStatusText}
        </span>
      </div>

      <div className="mt-2 flex flex-col gap-1.5">
        {splitLegs.map((leg, index) => (
          <div
            key={index}
            className="flex items-center gap-2"
            data-testid={`split-leg-${index + 1}`}
          >
            <span className="w-9 shrink-0 text-[10px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
              Leg {index + 1}
            </span>
            <PaymentModeToggle
              mode={leg.mode}
              onChange={(next) => handleSplitLegModeChange(index, next)}
              ariaLabel={`Leg ${index + 1} payment mode`}
              className="rounded-md p-0.5"
              itemClassName="h-7 rounded-[6px] px-2 text-[11px]"
            />
            <label className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-md border border-input bg-card px-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
              <span aria-hidden="true" className="text-xs text-muted-foreground">
                ₹
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={leg.amountRaw}
                onChange={(e) =>
                  handleSplitLegAmountChange(index, e.target.value)
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commit();
                  }
                }}
                aria-label={`Leg ${index + 1} amount`}
                aria-invalid={splitInvalidLegIndexes.has(index) || undefined}
                placeholder={index === splitLegs.length - 1 ? "Auto" : "0"}
                className="num-tabular h-full w-full min-w-0 bg-transparent text-right text-xs font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
              />
            </label>
            {index >= 2 && splitLegs.length > 2 && (
              <button
                type="button"
                onClick={() => removeSplitLeg(index)}
                aria-label={`Remove leg ${index + 1}`}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" strokeWidth={1.6} />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {splitLegs.length < MAX_SPLIT_EXPENSE_LEGS ? (
          <button
            type="button"
            onClick={addSplitLeg}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-input bg-card px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap text-body-ink transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary"
          >
            <Plus className="size-3" strokeWidth={1.6} />
            <span>Add 3rd leg</span>
          </button>
        ) : (
          <span className="text-[10px] text-muted-foreground">Max 3 legs</span>
        )}
        {showSplitWarning && (
          <p
            role="status"
            aria-live="polite"
            className="text-[11px] leading-snug text-expense"
          >
            {splitWarning}
          </p>
        )}
      </div>
    </div>
  ) : null;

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
                      activeIsUdhari
                        ? "Auto"
                        : splitActive
                          ? "Total"
                          : fixedMode
                            ? "Amount"
                            : "0"
                    }
                    aria-label={
                      splitActive
                        ? "Total bill amount"
                        : isIncome
                          ? "Income amount"
                          : "Expense amount"
                    }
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
                {splitAvailable && (
                  <button
                    type="button"
                    aria-pressed={splitOpen}
                    onClick={toggleSplit}
                    title="Split this expense across Cash and UPI"
                    className={cn(
                      "inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl border px-3 text-[13px] font-medium transition-colors",
                      splitOpen
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                    )}
                  >
                    <Split className="size-4" strokeWidth={1.6} />
                    <span>Split</span>
                  </button>
                )}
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

            {splitExpensePanel}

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
              placeholder={
                activeIsUdhari
                  ? "Auto"
                  : splitActive
                    ? "Total"
                    : fixedMode
                      ? "Amount"
                      : "0"
              }
              aria-label={
                splitActive
                  ? "Total bill amount"
                  : isIncome
                    ? "Income amount"
                    : "Expense amount"
              }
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
                <>
                  <PaymentModeToggle
                    mode={paymentMode}
                    onChange={setModeOverride}
                  />
                  {splitAvailable && (
                    <button
                      type="button"
                      aria-pressed={splitOpen}
                      onClick={toggleSplit}
                      title="Split this expense across Cash and UPI"
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
                        splitOpen
                          ? "border-primary bg-primary-soft font-medium text-primary"
                          : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                      )}
                    >
                      <Split className="size-3" strokeWidth={1.6} />
                      <span>Split</span>
                    </button>
                  )}
                </>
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

        {splitExpensePanel}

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
