"use client";

import * as React from "react";
import { CalendarDays, Info, Plus, StickyNote, Wallet } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChannelToggle } from "@/components/LedgerWorkspace";
import { ByProfilePill, useProfileControls } from "@/components/Profiles";
import { resolveEffectiveHandledBy } from "@/lib/cash-profiles";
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
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  getTodayISO,
  getYearMonth,
  parseISODate,
  shiftYearMonth,
} from "@/lib/format";
import { normalizeCustomerKey } from "@/lib/udhari";
import { resolvePartyChannel } from "@/lib/party-channels";
import { type CustomerChannel, type EntryType } from "@/types/ledger";

/**
 * Amounts at or above this need a supplier name to stay attributable in the
 * monthly stock-cost review. The hint is advisory only — it never blocks a save.
 */
const ONLINE_SUPPLIER_HINT_THRESHOLD = 2000;

/**
 * Smallest rupee value the ledger will keep. Amounts are stored to 2dp, so a
 * sub-paisa figure would round to zero and be dropped on the next load.
 */
const MIN_ENTRY_AMOUNT = 0.01;

interface OnlineEntrySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  knownIncomeParties: string[];
  knownExpenseLabels: string[];
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised Udhari customer keys — they resolve `Shop` by default. */
  udhariPartyKeys?: Set<string>;
  /** Day the entry will file to. Defaults to today when absent. */
  targetDate?: string;
  /**
   * Open Udhari balances per customer (keyed by normalised name). Used for
   * the advisory "pending Udhari" banner — it never blocks a save.
   */
  pendingUdhariByCustomer?: Record<string, number>;
  /**
   * Opens the customer's Khata view (payment) pre-filled with this customer,
   * so an Udhari balance can be settled there. It does not open the order
   * drawer.
   */
  onOpenUdhariDrawer?: (customer: string) => void;
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    /** Income only: the `Shop | Direct` channel chosen in the sheet. */
    channel?: CustomerChannel;
    /** Profile id, or `null` for an explicit Unassigned entry. */
    handledBy?: string | null;
    /** True when this UPI expense was paid from the handler's personal UPI. */
    personalUpi?: boolean;
    /** Expense only: `YYYY-MM` P&L month when it differs from the paid month. */
    accrualMonth?: string;
    /** Day the entry files to — passed through, never resolved by the sheet. */
    targetDate: string;
  }) => void;
}

/**
 * `10 Dec 2026` — long enough to disambiguate the month, short enough to
 * stay on one line on a narrow phone.
 */
function formatTargetDate(dateISO: string): string {
  const dt = parseISODate(dateISO);
  if (Number.isNaN(dt.getTime())) return dateISO;
  return `${dt.getUTCDate()} ${dt.toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  })} ${dt.getUTCFullYear()}`;
}

/**
 * `December 2026` — the month the entry files into.
 */
function formatTargetMonth(dateISO: string): string {
  const dt = parseISODate(dateISO);
  if (Number.isNaN(dt.getTime())) return "";
  return `${dt.toLocaleString("en-US", {
    month: "long",
    timeZone: "UTC",
  })} ${dt.getUTCFullYear()}`;
}

export function OnlineEntrySheet({
  open,
  onOpenChange,
  knownIncomeParties,
  knownExpenseLabels,
  partyChannels,
  udhariPartyKeys,
  targetDate,
  pendingUdhariByCustomer,
  onOpenUdhariDrawer,
  onAddEntry,
}: OnlineEntrySheetProps) {
  // Out is the dominant real case (supplier / bank payments), so it leads.
  const [entryType, setEntryType] = React.useState<EntryType>("expense");
  const [party, setParty] = React.useState("");
  const [note, setNote] = React.useState("");
  const [showNote, setShowNote] = React.useState(false);
  const [amountRaw, setAmountRaw] = React.useState("");
  const [amountError, setAmountError] = React.useState(false);
  const [amountTouched, setAmountTouched] = React.useState(false);
  const [dropdownOpen, setDropdownOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [datePopoverOpen, setDatePopoverOpen] = React.useState(false);
  // A day picked in the date popover overrides the caller's `targetDate` until
  // the sheet closes (resetForm drops it). `null` means "follow the caller".
  // Deriving the effective day during render — instead of seeding state from an
  // effect — keeps the FIRST painted frame correct; an effect would paint
  // "today" once and then flip, which is the flash this replaces.
  const [pickedDate, setPickedDate] = React.useState<string | null>(null);
  // `null` follows the party's resolved channel; a value is an explicit tap.
  const [channelOverride, setChannelOverride] =
    React.useState<CustomerChannel | null>(null);
  const { activeProfileId } = useProfileControls();
  const [handledByOverride, setHandledByOverride] = React.useState<
    string | null | undefined
  >(undefined);
  const effectiveHandledBy = resolveEffectiveHandledBy(
    handledByOverride,
    activeProfileId
  );
  // Default OFF: a normal UPI expense logged on someone's behalf stays clean.
  const [personalUpi, setPersonalUpi] = React.useState(false);
  // Expense P&L month: defaults to the filing day's month; one tap files it
  // into the prior month's profit without moving the cash/UPI payment date.
  const [expenseForPriorMonth, setExpenseForPriorMonth] =
    React.useState(false);
  // Nothing may be filed into the future: the register clamps its own target
  // day to today, and this picker is the only other way into `targetDate`.
  const todayISO = getTodayISO();

  const amountInputRef = React.useRef<HTMLInputElement>(null);
  const partyInputRef = React.useRef<HTMLInputElement>(null);
  // Guards against a double-click (or a held Enter) writing two entries while
  // the popup is still mounted through its exit transition.
  const submittingRef = React.useRef(false);
  const blurTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const effectiveTargetDate = pickedDate ?? (targetDate || todayISO);
  // The month the ledger is showing (the caller's day) versus the month this
  // entry would file into — they differ only when the user picks a far day.
  const viewedMonth = (targetDate || todayISO).slice(0, 7);
  const filesToMonth = getYearMonth(effectiveTargetDate);
  const priorMonthYM = shiftYearMonth(filesToMonth, -1);
  const expenseAccrualMonth =
    entryType === "expense" && expenseForPriorMonth ? priorMonthYM : undefined;

  const suggestions = React.useMemo(
    () =>
      entryType === "income" ? knownIncomeParties : knownExpenseLabels,
    [entryType, knownIncomeParties, knownExpenseLabels]
  );

  const filteredSuggestions = React.useMemo(() => {
    const q = party.trim().toLowerCase();
    if (!q) return suggestions.slice(0, 6);
    return suggestions.filter((s) => s.toLowerCase().includes(q)).slice(0, 6);
  }, [party, suggestions]);

  const parsedAmount = React.useMemo(() => {
    const parsed = Number(amountRaw.replace(/,/g, "").trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }, [amountRaw]);

  // Gate on the ROUNDED value: the ledger stores 2dp, so `0.001` would save as
  // zero and be dropped on the next load.
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const canSubmit = roundedAmount >= MIN_ENTRY_AMOUNT;
  const isAmountEmpty = amountRaw.trim().length === 0;
  // The CTA is disabled while the amount is unusable, so the message has to
  // surface inline the moment the field has been touched.
  const showAmountError = amountError || (amountTouched && !canSubmit);

  // Advisory only: names the gap, never blocks the save.
  const showSupplierHint =
    entryType === "expense" &&
    parsedAmount >= ONLINE_SUPPLIER_HINT_THRESHOLD &&
    party.trim().length === 0;

  // A GPay settlement of an Udhari is a real risk here: recorded as plain
  // income it leaves the receivable open AND counts the cash — twice.
  const pendingUdhariMatch = React.useMemo(() => {
    if (entryType !== "income" || !pendingUdhariByCustomer) return undefined;
    const key = normalizeCustomerKey(party);
    if (!key) return undefined;
    const balance = pendingUdhariByCustomer[key];
    return typeof balance === "number" && balance > 0
      ? { customer: party.trim(), balance }
      : undefined;
  }, [entryType, party, pendingUdhariByCustomer]);

  const partyLabel = entryType === "income" ? "PARTY / SHOP" : "PAID TO";
  const partyPlaceholder =
    entryType === "income" ? "Party / Shop" : "Supplier / payee";

  // Income rows carry a wholesale/direct channel; expenses never do. A repeat
  // party reflects its saved channel, a brand-new name starts on Direct.
  const resolvedChannel: CustomerChannel =
    entryType === "income"
      ? resolvePartyChannel(party, partyChannels, udhariPartyKeys)
      : "direct";
  const effectiveChannel = channelOverride ?? resolvedChannel;

  const selectSuggestion = (value: string) => {
    setParty(value);
    // Picking another party drops the tap that belonged to the old name.
    setChannelOverride(null);
    setActiveIndex(0);
    setDropdownOpen(false);
    amountInputRef.current?.focus();
  };

  const clearBlurTimeout = () => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
  };

  const resetForm = () => {
    setEntryType("expense");
    setParty("");
    setNote("");
    setShowNote(false);
    setAmountRaw("");
    setAmountError(false);
    setAmountTouched(false);
    setDropdownOpen(false);
    setActiveIndex(0);
    setDatePopoverOpen(false);
    setPickedDate(null);
    setChannelOverride(null);
    setHandledByOverride(undefined);
    setPersonalUpi(false);
    setExpenseForPriorMonth(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    // Reset on close so the next open starts from a clean Out entry.
    if (!nextOpen) {
      clearBlurTimeout();
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  // Hand-off to the Udhari drawer: the sheet must NOT stay filled behind it.
  // Coming back to a populated online form and pressing Enter would write a
  // second, unlinked income entry — closing the receivable while counting the
  // cash twice, exactly what the banner above warns about.
  const settleInUdhari = (customer: string) => {
    onOpenUdhariDrawer?.(customer);
    resetForm();
    onOpenChange(false);
  };

  // The submit guard must survive the popup's exit transition, so it is
  // cleared only when the sheet is opened again — not when it starts closing.
  // (The amount's validation flags are cleared by resetForm on close.)
  React.useEffect(() => {
    if (open) submittingRef.current = false;
  }, [open]);

  // Never leave a pending blur timer behind.
  React.useEffect(() => clearBlurTimeout, []);

  const commit = () => {
    // A second click (or a held Enter) must not write a duplicate entry.
    if (submittingRef.current) return;
    if (!canSubmit) {
      setAmountError(true);
      setAmountTouched(true);
      amountInputRef.current?.focus();
      return;
    }
    // Both directions name their party — an amount alone is not attributable.
    const trimmedParty = party.trim();
    if (!trimmedParty) {
      toast.error("Please enter a name", {
        description:
          entryType === "income"
            ? "Add the shop or customer this income came from."
            : "Add who this payment went to.",
      });
      partyInputRef.current?.focus();
      return;
    }
    submittingRef.current = true;
    onAddEntry({
      type: entryType,
      party: trimmedParty,
      note: note.trim() || undefined,
      amount: roundedAmount,
      ...(entryType === "income" ? { channel: effectiveChannel } : {}),
      handledBy: effectiveHandledBy,
      ...(entryType === "expense" &&
      personalUpi &&
      effectiveHandledBy !== null
        ? { personalUpi: true }
        : {}),
      ...(expenseAccrualMonth ? { accrualMonth: expenseAccrualMonth } : {}),
      targetDate: effectiveTargetDate,
    });
    handleOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        initialFocus={partyInputRef}
        className="flex max-h-[92dvh] w-full flex-col gap-0 rounded-t-xl border-t border-border bg-card p-0 sm:mx-auto sm:max-w-[440px] sm:rounded-xl sm:border"
      >
        <SheetHeader className="border-b border-border bg-surface-warm px-5 py-3.5">
          <SheetTitle className="text-base font-semibold tracking-[-0.015em] text-foreground">
            Online / Bank entry
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Bank / UPI — not counted as cash.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-4">
          {/* Date — the entry files to this day, so say so up front. */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Date
            </span>
            <Popover
              open={datePopoverOpen}
              onOpenChange={setDatePopoverOpen}
            >
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full justify-start gap-2 bg-card px-3 text-[13px] font-normal text-foreground"
                    aria-label={`Entry date, currently ${formatTargetDate(effectiveTargetDate)}`}
                  >
                    <CalendarDays
                      className="size-3.5 shrink-0 text-muted-foreground"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span className="num-tabular truncate">
                      {formatTargetDate(effectiveTargetDate)}
                    </span>
                  </Button>
                }
              />
              <PopoverContent align="start" className="w-64 space-y-2.5 p-3">
                <PopoverHeader>
                  <PopoverTitle className="text-xs font-semibold">
                    Entry Date
                  </PopoverTitle>
                </PopoverHeader>
                <Input
                  type="date"
                  value={effectiveTargetDate}
                  max={todayISO}
                  onChange={(e) => {
                    // `max` is a hint the user can type past; clamp it so a
                    // future day can never be filed silently.
                    const next = e.target.value;
                    if (!next) return;
                    setPickedDate(next > todayISO ? todayISO : next);
                    setDatePopoverOpen(false);
                  }}
                  aria-label="Choose entry date"
                  className="h-11 bg-card text-base sm:h-8 sm:text-xs"
                />
              </PopoverContent>
            </Popover>
            {/* The filing fact is stated once, in the footer. This inline line
                only appears for the case that actually warns: a pick that
                leaves the month the ledger is showing. */}
            {filesToMonth !== viewedMonth && (
              <span className="text-xs text-muted-foreground">
                Files to {formatTargetMonth(effectiveTargetDate)} — outside the
                month in view.
              </span>
            )}
          </div>

          {/* In | Out — Out leads because supplier payments are the common case */}
          <ToggleGroup
            value={[entryType]}
            onValueChange={(vals) => {
              const next = vals[vals.length - 1];
              if (next === "income" || next === "expense") {
                setEntryType(next);
                setDropdownOpen(false);
                setActiveIndex(0);
                // A channel picked for an Income row must not leak into Out.
                setChannelOverride(null);
                if (next !== "expense") {
                  setPersonalUpi(false);
                  setExpenseForPriorMonth(false);
                }
              }
            }}
            spacing={0}
            className="w-full rounded-lg border border-border bg-muted p-0.5 dark:bg-background"
            aria-label="Online entry direction"
          >
            <ToggleGroupItem
              value="income"
              className="h-10 flex-1 rounded-[6px] border-0 text-[13px] font-medium text-muted-foreground data-[pressed]:bg-primary data-[pressed]:text-primary-foreground data-[pressed]:shadow-[0_1px_2px_rgba(22,22,20,0.18)]"
            >
              In
            </ToggleGroupItem>
            <ToggleGroupItem
              value="expense"
              className="h-10 flex-1 rounded-[6px] border-0 text-[13px] font-medium text-muted-foreground data-[pressed]:bg-primary data-[pressed]:text-primary-foreground data-[pressed]:shadow-[0_1px_2px_rgba(22,22,20,0.18)]"
            >
              Out
            </ToggleGroupItem>
          </ToggleGroup>

          {/* Attribution — auto-tagged with this device's active profile; one
              tap overrides when entering on someone else's behalf. */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Handled by
            </span>
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
              <ByProfilePill
                valueId={effectiveHandledBy}
                onChange={setHandledByOverride}
                allowUnassigned
                mode="upi"
                entryType={entryType}
              />
              {entryType === "expense" && (
                <button
                  type="button"
                  aria-pressed={expenseForPriorMonth}
                  onClick={() => setExpenseForPriorMonth((prev) => !prev)}
                  title="Choose which month's P&L counts this expense"
                  className={cn(
                    "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors",
                    expenseForPriorMonth
                      ? "border-udhari/40 bg-udhari-soft text-udhari"
                      : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
                  )}
                >
                  <CalendarDays
                    className="size-3"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span>
                    For:{" "}
                    {formatMonthNameShort(
                      expenseForPriorMonth ? priorMonthYM : filesToMonth
                    )}
                  </span>
                </button>
              )}
            </div>
          </div>
          {entryType === "expense" && expenseForPriorMonth && (
            <p className="rounded-lg border border-udhari/30 bg-udhari-soft/60 px-3 py-2 text-[11px] leading-snug text-udhari">
              Cash leaves {formatTargetDate(effectiveTargetDate)} pouch ·
              Deducts from {formatMonthYear(priorMonthYM)} profit
            </p>
          )}

          {/* Personal UPI reimbursement — only for UPI expenses with a handler
              profile. Default OFF so a normal expense stays clean. */}
          {entryType === "expense" && effectiveHandledBy !== null && (
            <button
              type="button"
              aria-pressed={personalUpi}
              onClick={() => setPersonalUpi((prev) => !prev)}
              className={cn(
                "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors",
                personalUpi
                  ? "border-udhari/40 bg-udhari-soft text-udhari"
                  : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Wallet
                  className="size-3.5 shrink-0"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-[13px] leading-tight font-medium">
                    Paid from own UPI (reimburse)
                  </span>
                  <span className="text-[11px] leading-tight text-muted-foreground">
                    Personal UPI · business owes you back
                  </span>
                </span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  personalUpi
                    ? "border-udhari/40 bg-card"
                    : "border-border bg-card text-muted-foreground"
                )}
              >
                {personalUpi ? "ON" : "OFF"}
              </span>
            </button>
          )}

          {/* Party + Amount share ONE positioning context so the suggestion
              list opens BELOW the amount field instead of covering it. */}
          <div className="relative flex flex-col gap-3">
            {/* Party / Shop — same autocomplete contract as the ledger entry bar */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="online-entry-party"
                  className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                >
                  {partyLabel}
                </label>
                {/* Income only: repeat parties reflect their saved channel; a
                    new name starts Direct and can be tapped to Shop. */}
                {entryType === "income" && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                      Channel
                    </span>
                    <ChannelToggle
                      channel={effectiveChannel}
                      onChange={setChannelOverride}
                      ariaLabel="Online income channel"
                    />
                  </div>
                )}
              </div>
              <Input
                id="online-entry-party"
                ref={partyInputRef}
                value={party}
                // Deliberately NOT onFocus: the sheet autofocuses this input,
                // so opening on focus would drop the suggestion list before
                // the user has typed anything.
                onClick={() => setDropdownOpen(true)}
                onBlur={() => {
                  clearBlurTimeout();
                  blurTimeoutRef.current = setTimeout(() => {
                    blurTimeoutRef.current = null;
                    setDropdownOpen(false);
                  }, 120);
                }}
                onChange={(e) => {
                  const next = e.target.value;
                  // A typed rename is a party change: the old tap no longer
                  // applies to the new name.
                  if (
                    next.trim().toLowerCase() !== party.trim().toLowerCase()
                  ) {
                    setChannelOverride(null);
                  }
                  setParty(next);
                  setActiveIndex(0);
                  setDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    // Escape closes the dropdown only — the sheet waits for
                    // the next Escape so a mistyped party is recoverable.
                    // `stopPropagation` is not enough here: Next.js hydrates
                    // into `document`, so React's delegated keydown and Base
                    // UI's dismiss listener sit on the SAME node and
                    // `stopImmediatePropagation` is the only thing that keeps
                    // the sheet alive.
                    if (dropdownOpen && filteredSuggestions.length > 0) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.nativeEvent.stopImmediatePropagation();
                      setDropdownOpen(false);
                    }
                    return;
                  }
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIndex((idx) =>
                      filteredSuggestions.length > 0
                        ? (idx + 1) % filteredSuggestions.length
                        : 0
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIndex((idx) =>
                      filteredSuggestions.length > 0
                        ? (idx - 1 + filteredSuggestions.length) %
                          filteredSuggestions.length
                        : 0
                    );
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    // Only a list that is actually on screen can be picked
                    // from: after Escape dismisses it, Enter advances to the
                    // amount instead of silently swapping the typed party for
                    // the top match.
                    const picked = dropdownOpen
                      ? filteredSuggestions[activeIndex]
                      : undefined;
                    if (
                      picked &&
                      picked.toLowerCase() !== party.trim().toLowerCase()
                    ) {
                      selectSuggestion(picked);
                    } else {
                      amountInputRef.current?.focus();
                    }
                  }
                }}
                placeholder={partyPlaceholder}
                aria-label={
                  entryType === "income"
                    ? "Online income party name"
                    : "Online expense label"
                }
                className="h-11 bg-card text-base placeholder:text-muted-foreground sm:h-9 sm:text-[13px]"
              />
              {/* One-tap `Counter` chip for over-the-counter GPay sales —
                  pre-seeded in DEFAULT_INCOME_PARTIES, so it is a known party
                  the moment it is tapped. */}
              {entryType === "income" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {["Counter"].map((chip) => {
                    const active =
                      party.trim().toLowerCase() === chip.toLowerCase();
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => selectSuggestion(chip)}
                        className={cn(
                          "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-normal whitespace-nowrap transition-colors",
                          active
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                        )}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pending Udhari — ADVISORY ONLY. A GPay settlement of an Udhari
                recorded here as plain income leaves the receivable open AND
                counts the cash, so it gets recorded twice. The banner never
                disables the CTA and never blocks the save. */}
            {pendingUdhariMatch && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-udhari/30 bg-udhari-soft px-3 py-1.5 text-xs">
                <span className="num-tabular font-medium text-udhari">
                  {pendingUdhariMatch.customer} has{" "}
                  {formatINR(pendingUdhariMatch.balance)} pending Udhari
                </span>
                {onOpenUdhariDrawer && (
                  <button
                    type="button"
                    onClick={() =>
                      settleInUdhari(pendingUdhariMatch.customer)
                    }
                    className="shrink-0 font-medium text-primary underline underline-offset-2"
                  >
                    Settle in Udhari →
                  </button>
                )}
              </div>
            )}

            {/* Amount */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="online-entry-amount"
                  className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                >
                  Amount
                </label>
                {/* Live formatted figure — it only fills the label row, so the
                    field itself never shifts. */}
                <span className="num-tabular h-4 text-xs font-medium text-muted-foreground">
                  {canSubmit ? formatINR(roundedAmount) : ""}
                </span>
              </div>
              {/* The `₹` rides inside a right-aligned group with the digits.
                  Pinned at `left-3` on a ~340px field it stranded the symbol
                  ~300px from the figure; the input is width-fitted in `ch`
                  (tabular digits), so the one value ends at the field's edge.
                  The label wrapper keeps the whole strip tappable. */}
              <label
                htmlFor="online-entry-amount"
                className={cn(
                  "flex h-11 cursor-text items-center justify-end gap-1 rounded-lg border border-input bg-card pr-3 pl-3 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 sm:h-9",
                  showAmountError &&
                    "border-destructive focus-within:ring-destructive/20"
                )}
              >
                <span
                  aria-hidden="true"
                  className="text-sm font-medium text-muted-foreground"
                >
                  ₹
                </span>
                <input
                  id="online-entry-amount"
                  ref={amountInputRef}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={amountRaw}
                  aria-invalid={showAmountError || undefined}
                  onBlur={() => setAmountTouched(true)}
                  onChange={(e) => {
                    setAmountRaw(e.target.value);
                    // Touched on focus turned the empty field red before any
                    // typing; only real input (or leaving the field) proves it.
                    if (e.target.value.trim() !== "") setAmountTouched(true);
                    if (amountError) setAmountError(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commit();
                    }
                  }}
                  placeholder="0"
                  aria-label="Online entry amount in rupees"
                  style={{ width: `${amountRaw.length || 1}ch` }}
                  className="num-tabular min-w-0 bg-transparent text-right text-base font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground sm:text-sm"
                />
              </label>
              {/* Advisory helper — quieter than the error, never blocks the
                  save. No reserved row: the section gap stays tight when empty
                  and the sheet shifts only when a message actually renders. */}
              {showAmountError ? (
                <span className="text-xs font-medium text-expense">
                  Enter an amount greater than zero.
                </span>
              ) : showSupplierHint ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Info
                    className="size-3 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  Supplier name helps your monthly stock cost.
                </span>
              ) : null}
            </div>

            {/* Suggestion list — anchored to the party + amount block, so it
                opens BELOW the amount field and never covers it. The bottom
                fade still reads as "scrollable", not "broken". */}
            {dropdownOpen && filteredSuggestions.length > 0 && (
              <div className="absolute top-full left-0 z-20 mt-1.5 w-full overflow-hidden rounded-md">
                <div
                  role="listbox"
                  className="max-h-28 w-full overflow-y-auto overscroll-contain rounded-md border border-border bg-card p-1 shadow-[0_4px_12px_rgba(22,22,20,0.08)] [scrollbar-width:thin]"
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
                        "flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs",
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
                {/* Fade hint — signals more rows below the cap. */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-3.5 bg-gradient-to-t from-card via-card/80 to-transparent"
                />
              </div>
            )}
          </div>

          {/* Optional note — matches the ledger entry bar's note affordance */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Note
              </span>
              <button
                type="button"
                aria-pressed={showNote}
                onClick={() => setShowNote((prev) => !prev)}
                className={cn(
                  // Same pill idiom as the `+ Udhari` affordance in the ledger
                  // entry bar: a chrome-less text button beside a bordered pill
                  // read as two different classes of action.
                  "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-normal whitespace-nowrap transition-colors",
                  showNote
                    ? "border-primary bg-primary-soft font-medium text-primary"
                    : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                )}
              >
                <StickyNote className="size-3.5" strokeWidth={1.6} />
                <span>{showNote ? "Hide note" : "+ Note"}</span>
              </button>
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
                placeholder="Optional note (e.g., 27+28 Nov, tempo rent)..."
                aria-label="Online entry note"
                className="h-11 bg-card text-base sm:h-9 sm:text-[13px]"
              />
            )}
          </div>
        </div>

        <div className="border-t border-border px-5 py-3.5">
          {/* The CTA is disabled until the amount is usable, so say what is
              missing while the field is still empty — otherwise a greyed bar is
              the only signal and it reads as "tappable but broken". */}
          {isAmountEmpty && !showAmountError && (
            <span className="mb-1.5 block text-center text-xs text-muted-foreground">
              Enter an amount
            </span>
          )}
          {/* Disabled still keeps its outline: a flat `bg-muted` bar with no
              border read as a footer band on the card surface, not an
              unavailable button. */}
          <Button
            type="button"
            onClick={commit}
            disabled={!canSubmit}
            className="h-11 w-full text-[13px] font-medium disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
          >
            <Plus data-icon="inline-start" strokeWidth={1.75} />
            <span>Add online entry</span>
          </Button>
          <span className="mt-2 block text-center text-xs text-muted-foreground">
            Files to {formatTargetDate(effectiveTargetDate)}
          </span>
        </div>
      </SheetContent>
    </Sheet>
  );
}
