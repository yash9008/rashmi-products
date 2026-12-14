"use client";

import * as React from "react";
import {
  Check,
  ChevronRight,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { CurrencyAmount } from "@/components/CurrencyAmount";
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
import { formatINR, getDefaultEntryLabel } from "@/lib/format";
import { groupLedgerEntries, normalizeLedgerPartyAndMode } from "@/lib/ledger-groups";
import {
  CHANNEL_LABELS,
  isSyntheticWalkInParty,
  resolvePartyChannel,
  toPaise,
} from "@/lib/party-channels";
import { formatOrderQtyLabel, normalizeCustomerKey } from "@/lib/udhari";
import {
  type CustomerChannel,
  type EntryType,
  type LedgerEntry,
  type PaymentMode,
  type UdhariOrder,
} from "@/types/ledger";

export type LedgerViewMode = "split" | "table";
type MobileColumnTab = "income" | "expense";
type ModeFilter = "all" | PaymentMode;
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
export function ChannelToggle({
  channel,
  onChange,
  ariaLabel = "Party channel",
  className,
}: {
  channel: CustomerChannel;
  onChange: (next: CustomerChannel) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <ToggleGroup
      value={[channel]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "wholesale" || next === "direct") onChange(next);
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-md bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="wholesale"
        className="h-6 rounded-sm border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
      >
        {CHANNEL_LABELS.wholesale}
      </ToggleGroupItem>
      <ToggleGroupItem
        value="direct"
        className="h-6 rounded-sm border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
      >
        {CHANNEL_LABELS.direct}
      </ToggleGroupItem>
    </ToggleGroup>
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
}: {
  mode: PaymentMode;
  onChange: (next: PaymentMode) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <ToggleGroup
      value={[mode]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "cash" || next === "upi") onChange(next);
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-md bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="cash"
        className="h-6 rounded-sm border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
      >
        Cash
      </ToggleGroupItem>
      <ToggleGroupItem
        value="upi"
        className="h-6 rounded-sm border-0 px-1.5 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
      >
        UPI
      </ToggleGroupItem>
    </ToggleGroup>
  );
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
  const badgeClass = cn(
    "inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[10px] font-medium whitespace-nowrap transition-colors",
    channel === "wholesale"
      ? "border-primary-soft-border bg-primary-soft text-primary"
      : "border-border bg-muted text-muted-foreground",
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
      className={cn(
        badgeClass,
        channel === "direct" && "hover:border-primary hover:text-primary"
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

interface ComposerProps {
  type: EntryType;
  fixedMode?: PaymentMode;
  suggestions: string[];
  quickPickOptions: string[];
  partyInputRef: React.RefObject<HTMLInputElement | null>;
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
    /** Income only: the `Shop | Direct` channel chosen in the composer. */
    channel?: CustomerChannel;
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
  const [mode, setMode] = React.useState<PaymentMode>(fixedMode ?? "cash");
  const [dropdownOpen, setDropdownOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [amountError, setAmountError] = React.useState(false);

  const { partyChannels, udhariPartyKeys } = usePartyChannelControls();
  // `null` means "follow the party's resolved channel"; a value is an explicit
  // tap. Zero extra clicks for a repeat party, one tap for a new one.
  const [channelOverride, setChannelOverride] =
    React.useState<CustomerChannel | null>(null);

  const amountInputRef = React.useRef<HTMLInputElement>(null);
  const activeMode = fixedMode ?? mode;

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

  const selectSuggestion = (value: string) => {
    setParty(value);
    // The toggle belongs to the name it was tapped for: picking a different
    // party re-derives the channel instead of reclassifying the new one.
    setChannelOverride(null);
    setActiveIndex(0);
    setDropdownOpen(false);
    amountInputRef.current?.focus();
  };

  const commit = () => {
    const parsed = Number(amountRaw.replace(/,/g, "").trim());
    const rounded = Math.round(parsed * 100) / 100;
    // Validate the rounded value: a sub-paisa amount would persist as ₹0,
    // which the server rejects (400 on the whole outbox batch).
    if (!Number.isFinite(parsed) || rounded < 0.01) {
      setAmountError(true);
      amountInputRef.current?.focus();
      return;
    }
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
    onAddEntry({
      type,
      party: trimmedParty,
      note: note.trim() || undefined,
      amount: rounded,
      mode: activeMode,
      ...(isIncome ? { channel: effectiveChannel } : {}),
    });
    setParty("");
    setNote("");
    setShowNote(false);
    setAmountRaw("");
    setMode(fixedMode ?? "cash");
    setAmountError(false);
    setChannelOverride(null);
    setDropdownOpen(false);
    partyInputRef.current?.focus();
  };

  const hasUdhariTrigger = Boolean(
    isIncome && fixedMode !== "upi" && onOpenUdhariDrawer
  );
  const hasQuickPickRow = quickPickOptions.length > 0 || hasUdhariTrigger;
  // Cashbook pills ride inline (no-chip variant) or on the quick-pick row
  // below the bar; in the fixed-mode register they sit inline in the bar as
  // a static third flex item between Amount and Add (symmetric columns).
  const pillsInline = !hasQuickPickRow || fixedMode === "upi";

  const isSmUp = useIsSmUp();
  // A clipped placeholder is never a real hint, so below `sm` the bar carries
  // the short word only. The aria-label keeps the full name at every width.
  const partyPlaceholder = isIncome
    ? isSmUp
      ? "Party / Shop"
      : "Party"
    : isSmUp
      ? "Expense label"
      : "Label";

  // The + Note / Udhari pills: below the bar beside quick picks when chips
  // exist; inline INSIDE the bar when there are no chips, so the pill never
  // sits orphaned on its own row (e.g. the UPI register's income column).
  const noteAndUdhariPills = (
          <div
      className={cn(
              "flex shrink-0 items-center gap-2 sm:justify-end sm:gap-1.5",
              // Mobile stacks (flex-col): spread full-width. On sm+ rows the
              // wrapper must hug its pills — w-full + shrink-0 squeezed the
              // quick-pick chips to zero width beside it.
              hasQuickPickRow
                ? "w-full justify-between sm:w-auto"
                : "ml-auto justify-end"
            )}
          >
            {/* Same bordered pill as `+ Udhari` beside it — a chrome-less text
                button next to a bordered pill read as two classes of action. */}
            <button
              type="button"
              aria-pressed={showNote}
              onClick={() => setShowNote((prev) => !prev)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-normal whitespace-nowrap transition-colors sm:text-[11px]",
                showNote
                  ? "border-primary bg-primary-soft font-medium text-primary"
                  : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
              )}
            >
              <StickyNote className="size-3" strokeWidth={1.6} />
              <span>{showNote ? "Hide note" : "+ Note"}</span>
            </button>

            {hasUdhariTrigger && onOpenUdhariDrawer && (
              <button
                type="button"
                onClick={() => onOpenUdhariDrawer(party.trim() || undefined)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-udhari/30 bg-udhari-soft px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-udhari transition-colors hover:bg-udhari/15 sm:text-[11px]"
              >
                <Plus className="size-3" strokeWidth={1.75} />
                <span>Udhari</span>
              </button>
            )}
          </div>
  );

  const quickPickChips = quickPickOptions.map((chip) => {
    const active = party.trim().toLowerCase() === chip.toLowerCase();
    return (
      <button
        key={chip}
        type="button"
        onClick={() => selectSuggestion(chip)}
        className={cn(
          "shrink-0 rounded-full border px-2.5 py-1 text-xs font-normal whitespace-nowrap transition-colors sm:px-2 sm:py-0.5 sm:text-[11px]",
          active
            ? "border-primary bg-primary-soft text-primary"
            : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
        )}
      >
        {chip}
      </button>
    );
  });

  return (
    <>
      <div className="border-b border-border bg-surface-warm px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-2">
        {/* ONE Unified Compound Entry Bar (Party | ₹ Amount | [inline Note when no chips] | Zoho Blue Add) */}
        <div
          className={cn(
            "relative flex h-10 items-stretch rounded-md border bg-card transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15",
            amountError ? "border-destructive" : "border-input"
          )}
        >
          {/* Party / Label input */}
          <div className="relative flex min-w-0 flex-1 items-center rounded-l-[6px]">
            <input
              ref={partyInputRef}
              value={party}
              onFocus={() => setDropdownOpen(true)}
              onBlur={() => setTimeout(() => setDropdownOpen(false), 120)}
              onChange={(e) => {
                const next = e.target.value;
                // Free-typed edits are party changes too: a tap must never
                // follow a different name into `partyChannels`.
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
                  amountInputRef.current?.focus();
                }
              }}
              placeholder={partyPlaceholder}
              aria-label={isIncome ? "Income party name" : "Expense label"}
              className="h-full w-full min-w-0 bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />

            {dropdownOpen && filteredSuggestions.length > 0 && (
              <div
                role="listbox"
                className="absolute top-full left-0 z-20 mt-1.5 max-h-44 w-full overflow-y-auto rounded-md border border-border bg-card p-1 shadow-[0_4px_12px_rgba(15,23,42,0.08)]"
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
              "flex shrink-0 cursor-text items-center justify-end gap-1 border-l border-border pr-2.5 pl-2 sm:w-32",
              fixedMode ? "w-24" : "w-20"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "text-xs font-medium",
                // Empty amount reads as placeholder: ₹ keeps the same muted
                // tone as the placeholder beside it.
                amountRaw ? "text-muted-foreground/80" : "text-muted-foreground"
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
              value={amountRaw}
              aria-invalid={amountError || undefined}
              onChange={(e) => {
                setAmountRaw(e.target.value);
                if (amountError) setAmountError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                }
              }}
              placeholder={fixedMode ? "Amount" : "0"}
              aria-label={isIncome ? "Income amount" : "Expense amount"}
              style={{ width: `${amountRaw.length || (fixedMode ? 6 : 1)}ch` }}
              className="num-tabular h-full min-w-0 bg-transparent text-right text-sm font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
            />
          </label>

          {pillsInline && (
            <div className="flex shrink-0 items-center border-l border-border px-1.5">
              {noteAndUdhariPills}
            </div>
          )}

          {/* Primary Zoho Blue Add CTA attached cleanly */}
          <button
            type="button"
            onClick={commit}
            className="inline-flex shrink-0 items-center gap-1 rounded-r-[6px] bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover active:opacity-95 sm:px-3.5"
          >
            <Plus className="size-3.5" strokeWidth={1.75} />
            <span>Add</span>
          </button>
        </div>

        {/* Secondary action row — payment mode and (income only) channel. Both
            segmented controls share one wrapping row, so at 375px they drop
            under each other instead of squeezing the Party / Amount inputs in
            the bar above. A mixed ledger therefore never crams `Cash | UPI`
            into the compound bar itself. */}
        {(!fixedMode || isIncome) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {!fixedMode && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] leading-none font-medium tracking-wide text-muted-foreground uppercase">
                  Mode
                </span>
                <PaymentModeToggle mode={mode} onChange={setMode} />
              </div>
            )}
            {isIncome && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] leading-none font-medium tracking-wide text-muted-foreground uppercase">
                  Channel
                </span>
                <ChannelToggle
                  channel={effectiveChannel}
                  onChange={setChannelOverride}
                  ariaLabel="Income channel"
                />
                {channelOverride && channelOverride !== resolvedChannel && (
                  <span className="truncate text-[10px] text-muted-foreground">
                    Saved on Add
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Note + quick picks + Udhari. The `+ Note` pill is the ONE note
            affordance in every variant — it used to be a bare sticky-note
            glyph in the no-chip variant, which read as a different action. It
            is tabbable, so a visible control is never skipped by Tab. */}
        {hasQuickPickRow && fixedMode !== "upi" && (
        <div className="flex flex-col gap-2 sm:min-h-[26px] sm:flex-row sm:items-center sm:justify-between">
          {quickPickOptions.length > 0 && (
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_88%,transparent)] sm:[mask-image:none]">
              {quickPickChips}
            </div>
          )}

          {!pillsInline && noteAndUdhariPills}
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

        {pendingMatch && (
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
   * The day this ledger is showing. Switching dates resets the `All | Cash | UPI`
   * filter, so a stale channel filter never silently hides the new day's rows.
   */
  selectedDate?: string;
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
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
    /** Income only: the `Shop | Direct` channel chosen in the composer. */
    channel?: CustomerChannel;
  }) => void;
  onUpdateEntry: (
    id: string,
    patch: { party: string; note?: string; amount: number; mode: PaymentMode }
  ) => void;
  onDeleteEntry: (id: string) => void;
  onOpenUdhariDrawer: (prefillCustomer?: string) => void;
  onDeleteUdhariOrder: (id: string) => void;
  onOpenCustomerUdhari: (customer: string) => void;
}

export function LedgerWorkspace({
  entries,
  fixedMode,
  selectedDate,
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
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onOpenUdhariDrawer,
  onDeleteUdhariOrder,
  onOpenCustomerUdhari,
}: LedgerWorkspaceProps) {
  const [mobileColumn, setMobileColumn] = React.useState<MobileColumnTab>("income");
  // The channel filter belongs to the day it was chosen on: switching dates
  // derives back to `all` instead of leaving a stale `Cash` filter hiding the
  // new day's UPI rows. Derived rather than synced through an effect, so a
  // date change never paints a frame with the previous day's filter.
  const [modeFilterByDay, setModeFilterByDay] = React.useState<{
    date?: string;
    filter: ModeFilter;
  }>(() => ({ date: selectedDate, filter: "all" }));
  const modeFilter: ModeFilter =
    modeFilterByDay.date === selectedDate ? modeFilterByDay.filter : "all";
  if (modeFilterByDay.date !== selectedDate && modeFilterByDay.filter !== "all") {
    // Round-trip guard: landing on any other day discards the stored filter
    // during render (React's adjust-state pattern — no effect, no painted
    // frame), so returning to the filter's original day can never resurrect
    // a stale `Cash` scope that silently hides that day's UPI rows.
    setModeFilterByDay({ date: selectedDate, filter: "all" });
  }
  const setModeFilter = React.useCallback(
    (next: ModeFilter) => {
      setModeFilterByDay({ date: selectedDate, filter: next });
    },
    [selectedDate]
  );
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("all");
  const [tableAddType, setTableAddType] = React.useState<EntryType>("income");

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editParty, setEditParty] = React.useState("");
  const [editNote, setEditNote] = React.useState("");
  const [editAmount, setEditAmount] = React.useState("");
  const [editMode, setEditMode] = React.useState<PaymentMode>("cash");

  const { partyChannels, udhariPartyKeys, onSetPartyChannel } =
    usePartyChannelControls();
  const editPartyRef = React.useRef<HTMLInputElement>(null);

  // Rolled-up same-party groups the user has opened. Keys include the first
  // entry id so expansions never leak across dates, channels, or tabs.
  const [expandedGroups, setExpandedGroups] = React.useState<Set<string>>(
    () => new Set()
  );

  const toggleExpandedGroup = React.useCallback((key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const effectiveModeFilter: ModeFilter = fixedMode ?? modeFilter;

  const modeScopedEntries = React.useMemo(
    () =>
      effectiveModeFilter === "all"
        ? entries
        : entries.filter((e) => e.mode === effectiveModeFilter),
    [entries, effectiveModeFilter]
  );

  const modeScopedCount = modeScopedEntries.length;
  const modeScopedIncomeCount = React.useMemo(
    () => modeScopedEntries.filter((e) => e.type === "income").length,
    [modeScopedEntries]
  );
  const modeScopedExpenseCount = React.useMemo(
    () => modeScopedEntries.filter((e) => e.type === "expense").length,
    [modeScopedEntries]
  );

  const filteredEntries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (effectiveModeFilter !== "all" && entry.mode !== effectiveModeFilter) {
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
  }, [entries, effectiveModeFilter, search]);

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

  const isFiltered =
    (!fixedMode && modeFilter !== "all") || search.trim().length > 0;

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

  const startEditing = (entry: LedgerEntry) => {
    setEditingId(entry.id);
    setEditParty(entry.party);
    setEditNote(entry.note ?? "");
    setEditAmount(String(entry.amount));
    setEditMode(entry.mode);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const parsed = Number(editAmount.replace(/,/g, "").trim());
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
    onUpdateEntry(editingId, {
      party: trimmedParty,
      note: editNote.trim() || undefined,
      amount: rounded,
      mode: nextMode,
    });
    setEditingId(null);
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
          : "नावे";
    const hasFilter =
      search.trim().length > 0 || (!fixedMode && modeFilter !== "all");

    // Same-party Cash and UPI rows stay apart: ₹500 cash and ₹375 UPI from one
    // shop are two pouches' worth of arithmetic, never one ₹875 row.
    const columnGroups = fixedMode
      ? groupLedgerEntries(columnEntries)
      : groupLedgerEntries(columnEntries, normalizeLedgerPartyAndMode);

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
              nested ? "pl-8 sm:pl-10" : "pl-4 sm:pl-5"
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
                  if (e.key === "Escape") setEditingId(null);
                }}
                className="h-8 min-w-32 flex-1 bg-card text-sm"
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
                    className="h-7 rounded-[6px] border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                  >
                    Cash
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="upi"
                    className="h-7 rounded-[6px] border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                  >
                    UPI
                  </ToggleGroupItem>
                </ToggleGroup>
              )}
              <Input
                type="number"
                min="0"
                step="any"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") setEditingId(null);
                }}
                className="num-tabular h-8 w-24 bg-card text-right text-sm"
              />
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="icon-sm"
                  aria-label="Save entry"
                  onClick={commitEdit}
                >
                  <Check strokeWidth={1.8} />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Cancel edit"
                  onClick={() => setEditingId(null)}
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
                if (e.key === "Escape") setEditingId(null);
              }}
              className="h-8 bg-card text-xs"
            />
          </li>
        );
      }

      return (
        <li
          key={entry.id}
          className={cn(
            "group relative flex min-h-[48px] items-center justify-between gap-3 py-2.5 pr-4 text-sm transition-colors hover:bg-surface-warm sm:min-h-[44px] sm:pr-5",
            nested ? "pl-8 sm:pl-10" : "pl-4 sm:pl-5"
          )}
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  "truncate",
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
              {!fixedMode && entry.mode === "upi" && <UpiBadge />}
            </div>
            {entry.note && (
              <span className="truncate text-xs text-muted-foreground">
                {entry.note}
              </span>
            )}
          </div>

          {/* Zero static gutter shift on desktop: hover actions float cleanly over right edge */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-0">
            <CurrencyAmount
              value={entry.amount}
              signed={isIncome}
              className={cn(
                "text-sm font-medium transition-opacity sm:group-hover:opacity-0 sm:group-focus-within:opacity-0",
                isIncome ? "text-income" : "text-foreground"
              )}
            />
            <div className="flex items-center gap-0.5 sm:pointer-events-none sm:absolute sm:top-1/2 sm:right-4 sm:-translate-y-1/2 sm:rounded-md sm:bg-card/95 sm:pl-1.5 sm:opacity-0 sm:transition-opacity sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Edit ${entry.party || fallbackName}`}
                onClick={() => startEditing(entry)}
                className="h-8 w-8 text-muted-foreground hover:text-foreground sm:h-7 sm:w-7"
              >
                <Pencil className="size-3.5" strokeWidth={1.6} />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete ${entry.party || fallbackName}`}
                onClick={() => onDeleteEntry(entry.id)}
                className="h-8 w-8 text-muted-foreground hover:bg-expense-soft hover:text-expense sm:h-7 sm:w-7"
              >
                <Trash2 className="size-3.5" strokeWidth={1.6} />
              </Button>
            </div>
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
        {/* Crisp accounting column header band — accent rule, uppercase title, Devanagari cue, count */}
        <div
          className={cn(
            "items-baseline justify-between border-t-2 border-b border-border bg-surface-warm px-4 py-3 sm:px-5",
            isIncome ? "border-t-[#059669]" : "border-t-[#DC2626]",
            hideHeaderOnMobile ? "hidden lg:flex" : "flex"
          )}
        >
          <div className="flex items-baseline gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {columnHeading}
            </h2>
            <span aria-hidden="true" className="text-[11px] text-muted-foreground">
              ·
            </span>
            <span className="marathi-cue text-[11px] text-muted-foreground">
              {/* Heading already names the channel ("UPI INCOME") — the cue
                  carries only the Marathi word ("जमा"), never "UPI जमा". */}
              {columnMarathi.replace(/^UPI\s+/, "")}
            </span>
          </div>
          <span className="num-tabular text-[11px] font-normal text-muted-foreground">
            {columnEntries.length}{" "}
            {columnEntries.length === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Day split sub-line — `Cash In`, `Today's Net` and `Closing Cash`
            stay exactly as they were; this only names where the inflow came
            from. Hidden with the header band on the mobile single column. */}
        {isIncome && columnEntries.length > 0 && (
          <div
            className={cn(
              "num-tabular items-baseline justify-end gap-1.5 border-b border-border bg-surface-warm px-4 py-1 text-[10px] text-muted-foreground sm:px-5",
              hideHeaderOnMobile ? "hidden lg:flex" : "flex"
            )}
          >
            <span>Shops {formatINR(dayChannelSplit.wholesale)}</span>
            <span aria-hidden="true">·</span>
            <span>Direct {formatINR(dayChannelSplit.direct)}</span>
          </div>
        )}

        <QuickAddComposer
          type={type}
          fixedMode={fixedMode}
          suggestions={isIncome ? incomeSuggestions : expenseSuggestions}
          quickPickOptions={isIncome ? incomeQuickPick : expenseQuickPick}
          partyInputRef={isIncome ? incomeInputRef : expenseInputRef}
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
                    : "Clear the active search or payment mode filter."
                  : fixedMode === "upi"
                    ? isIncome
                      ? "Enter a walk-in GPay amount or party above."
                      : "Enter an online expense label and amount above."
                    : isIncome
                      ? "Pick a shop above or enter an amount directly."
                      : "Enter a label and amount above."}
              </p>
              {search && (
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="mt-1 text-xs font-medium text-primary underline"
                >
                  Clear search
                </button>
              )}
            </div>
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
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-surface-warm focus-visible:bg-surface-warm focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:min-h-[44px] sm:px-5"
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
                        <span className="truncate font-normal text-foreground">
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

    if (isEditing) {
      return (
        <TableRow
          key={entry.id}
          className={cn("bg-surface-warm", nested && "bg-muted")}
        >
          <TableCell className={cn("px-4 sm:px-5", nested && "pl-8 sm:pl-10")}>
            <div className="flex flex-col gap-1.5">
              <Input
                ref={editPartyRef}
                value={editParty}
                onChange={(e) => setEditParty(e.target.value)}
                placeholder={fallback}
                disabled={Boolean(entry.udhariPaymentId)}
                className="h-8 bg-card text-sm"
                autoFocus={!entry.udhariPaymentId}
              />
              <Input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Optional note..."
                className="h-7.5 bg-card text-xs"
              />
            </div>
          </TableCell>
          {!fixedMode && (
            <TableCell>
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
                  className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                >
                  Cash
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="upi"
                  className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:font-medium aria-pressed:text-foreground"
                >
                  UPI
                </ToggleGroupItem>
              </ToggleGroup>
            </TableCell>
          )}
          <TableCell colSpan={2} className="pr-4 text-right sm:pr-5">
            <div className="flex items-center justify-end gap-1.5">
              <Input
                type="number"
                min="0"
                step="any"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") setEditingId(null);
                }}
                className="num-tabular h-8 w-28 bg-card text-right text-sm"
              />
              <Button
                type="button"
                size="icon-xs"
                aria-label="Save entry"
                onClick={commitEdit}
              >
                <Check strokeWidth={1.6} />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label="Cancel edit"
                onClick={() => setEditingId(null)}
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
          nested && "bg-surface-warm"
        )}
      >
        <TableCell
          className={cn("px-4 py-3 sm:px-5", nested && "pl-8 sm:pl-10")}
        >
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span
                className={cn(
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
            </div>
            {entry.note && (
              <span className="text-xs text-muted-foreground">
                {entry.note}
              </span>
            )}
          </div>
        </TableCell>

        {!fixedMode && (
          <TableCell>
            {entry.mode === "upi" ? (
              <UpiBadge />
            ) : (
              <span className="text-xs text-muted-foreground">Cash</span>
            )}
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

        <TableCell className="relative pr-4 text-right sm:pr-5">
          <span className="transition-opacity sm:group-hover:opacity-0 sm:group-focus-within:opacity-0">
            {!isIncome ? (
              <CurrencyAmount
                value={entry.amount}
                className="font-medium text-foreground"
              />
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </span>
          <div className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-card/95 pl-1.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 sm:flex">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Edit ${entry.party || fallback}`}
              onClick={() => startEditing(entry)}
              className="text-muted-foreground hover:text-foreground"
            >
              <Pencil strokeWidth={1.6} />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Delete ${entry.party || fallback}`}
              onClick={() => onDeleteEntry(entry.id)}
              className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
            >
              <Trash2 strokeWidth={1.6} />
            </Button>
          </div>
        </TableCell>
      </TableRow>
    );
  };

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
        : "नावे";

  const renderCreditGivenBand = () => {
    if (fixedMode === "upi" || filteredDayUdhariOrders.length === 0) {
      return null;
    }
    return (
      <div className="border-t border-udhari/30 bg-udhari-soft px-4 py-3 sm:px-5">
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="size-1.5 rounded-full bg-[#D97706]"
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-foreground">
              Credit given today ({filteredDayUdhariOrders.length})
            </span>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              · separate from cash drawer
            </span>
          </div>
          <CurrencyAmount
            value={dayUdhariTotal}
            className="text-xs font-semibold text-udhari"
          />
        </div>

        <ul className="divide-y divide-udhari/30">
          {filteredDayUdhariOrders.map((order) => (
            <li
              key={order.id}
              className="group relative flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <div className="flex items-baseline justify-between gap-2 sm:min-w-0 sm:flex-1 sm:justify-start">
                <span className="truncate text-sm font-normal text-foreground">
                  {order.customer}
                </span>
                <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                  {formatOrderQtyLabel(order)} · {order.productName}
                </span>
                <CurrencyAmount
                  value={order.amount}
                  className="shrink-0 text-sm font-medium text-foreground sm:hidden"
                />
              </div>

              <div className="flex items-center justify-between gap-3 sm:shrink-0">
                <span className="truncate text-xs text-muted-foreground sm:hidden">
                  {formatOrderQtyLabel(order)} · {order.productName}
                </span>

                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenCustomerUdhari(order.customer)}
                    className="text-xs font-medium text-udhari transition-colors hover:underline"
                  >
                    Open Khata →
                  </button>
                  <CurrencyAmount
                    value={order.amount}
                    className="hidden text-sm font-medium text-foreground transition-opacity sm:inline-flex sm:group-hover:opacity-0"
                  />
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Delete credit order for ${order.customer}`}
                    onClick={() => onDeleteUdhariOrder(order.id)}
                    className="text-muted-foreground transition-opacity hover:bg-expense-soft hover:text-expense sm:pointer-events-none sm:absolute sm:top-1/2 sm:right-0 sm:-translate-y-1/2 sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100"
                  >
                    <Trash2 strokeWidth={1.6} />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className={cn("flex flex-col pb-6", inset && "px-4 sm:px-6")}>
      <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Mobile 1-Tap Column / Table Switcher (<1024px) — 40px touch-friendly height */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3 py-2 lg:hidden">
          <div
            role="tablist"
            aria-label="Mobile ledger view"
            className="grid w-full grid-cols-3 rounded-lg bg-muted p-0.5 dark:bg-background"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "split" && mobileColumn === "income"}
              onClick={() => {
                setMobileColumn("income");
                if (viewMode !== "split") onViewModeChange("split");
              }}
              className={cn(
                "num-tabular h-9 rounded-[6px] px-2 text-xs transition-colors",
                viewMode === "split" && mobileColumn === "income"
                  ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:ring-1 dark:ring-border"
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
                "num-tabular h-9 rounded-[6px] px-2 text-xs transition-colors",
                viewMode === "split" && mobileColumn === "expense"
                  ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:ring-1 dark:ring-border"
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
                "h-9 rounded-[6px] px-2 text-xs transition-colors",
                viewMode === "table"
                  ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:ring-1 dark:ring-border"
                  : "font-normal text-muted-foreground"
              )}
            >
              Table
            </button>
          </div>
        </div>

        {/* Channel scope for the mixed ledger. `Cash` is the reconciliation
            view: it shows exactly the rows that moved notes in or out of the
            pouch, so the day's cash rows can be ticked off one by one. */}
        {!fixedMode && viewMode === "split" && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2 sm:px-5">
            <span className="text-[10px] leading-none font-medium tracking-wide text-muted-foreground uppercase">
              Show
            </span>
            <ToggleGroup
              value={[modeFilter]}
              onValueChange={(vals) => {
                const next = vals[vals.length - 1];
                if (next === "all" || next === "cash" || next === "upi") {
                  setModeFilter(next);
                }
              }}
              spacing={0}
              className="rounded-md bg-muted p-0.5 dark:bg-background"
              aria-label="Filter by payment mode"
            >
              <ToggleGroupItem
                value="all"
                className="h-6 rounded-sm border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
              >
                All
              </ToggleGroupItem>
              <ToggleGroupItem
                value="cash"
                className="h-6 rounded-sm border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
              >
                Cash
              </ToggleGroupItem>
              <ToggleGroupItem
                value="upi"
                className="h-6 rounded-sm border-0 px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
              >
                UPI
              </ToggleGroupItem>
            </ToggleGroup>
            <span className="num-tabular text-[10px] text-muted-foreground">
              {modeFilter === "cash"
                ? "Physical cash rows = the pouch"
                : modeFilter === "upi"
                  ? "Online / UPI rows only"
                  : "Cash + UPI together"}
            </span>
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
            {/* Mobile single-column active tab (<1024px) */}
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
            {/* Single Unified Table Toolbar (Filter + Add-as in ONE calm bar — zero triple-toggle clutter!) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-card px-4 py-2.5 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <ToggleGroup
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
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                  >
                    All ({modeScopedCount})
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="income"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                  >
                    Income ({modeScopedIncomeCount})
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="expense"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                  >
                    Expenses ({modeScopedExpenseCount})
                  </ToggleGroupItem>
                </ToggleGroup>

                {!fixedMode && (
                  <ToggleGroup
                    value={[modeFilter]}
                    onValueChange={(vals) => {
                      const next = vals[vals.length - 1];
                      if (next === "all" || next === "cash" || next === "upi") {
                        setModeFilter(next);
                      }
                    }}
                    spacing={0}
                    className="rounded-lg bg-muted p-0.5 dark:bg-background"
                    aria-label="Filter by payment mode"
                  >
                    <ToggleGroupItem
                      value="all"
                      className="h-7 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                    >
                      All
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="cash"
                      className="h-7 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                    >
                      Cash
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="upi"
                      className="h-7 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                    >
                      UPI
                    </ToggleGroupItem>
                  </ToggleGroup>
                )}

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

              {/* Harmonized segmented toggle matching left filter geometry */}
              {typeFilter === "all" && (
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
                    className="rounded-lg bg-muted p-0.5 dark:bg-background"
                    aria-label="Log entry type"
                  >
                    <ToggleGroupItem
                      value="income"
                      className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-income"
                    >
                      Income <span className="marathi-cue ml-1">{tableIncomeMarathi}</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="expense"
                      className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.06)] aria-pressed:text-foreground"
                    >
                      Expense <span className="marathi-cue ml-1">{tableExpenseMarathi}</span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}
            </div>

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

            {/* Authentic Dual-Column Rojmel Table (no redundant Mode column on single-mode tabs, no empty Actions header!) */}
            <div className="flex-1 overflow-x-auto">
              {visibleCount === 0 ? (
                <div className="flex min-h-56 flex-col items-center justify-center gap-1 py-12 text-center">
                  <p className="text-sm font-medium text-foreground">
                    No ledger entries match the current filters
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Use the quick-add bar above to log a new transaction.
                  </p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-surface-warm hover:bg-surface-warm">
                      <TableHead className="px-4 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase sm:px-5">
                        Party / Particulars
                      </TableHead>
                      {!fixedMode && (
                        <TableHead className="w-20 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                          Mode
                        </TableHead>
                      )}
                      <TableHead className="w-36 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Income <span className="marathi-cue">{tableIncomeMarathi}</span>
                      </TableHead>
                      <TableHead className="w-40 pr-4 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase sm:pr-5">
                        Expenses <span className="marathi-cue">{tableExpenseMarathi}</span>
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
                            <TableCell className="px-4 py-3 sm:px-5">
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
                                <span className="truncate font-normal text-foreground">
                                  {group.displayName || fallback}
                                </span>
                                <Badge
                                  variant="secondary"
                                  className="num-tabular border-transparent bg-muted text-[11px] font-normal text-muted-foreground"
                                >
                                  {group.entries.length}
                                </Badge>
                              </button>
                            </TableCell>

                            {!fixedMode && (
                              <TableCell>
                                {modeLabel === "UPI" ? (
                                  <UpiBadge />
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    {modeLabel}
                                  </span>
                                )}
                              </TableCell>
                            )}

                            <TableCell className="text-right">
                              {isIncome ? (
                                <CurrencyAmount
                                  value={group.totalAmount}
                                  signed
                                  className="font-medium text-income"
                                />
                              ) : (
                                <span className="text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>

                            <TableCell className="pr-4 text-right sm:pr-5">
                              {!isIncome ? (
                                <CurrencyAmount
                                  value={group.totalAmount}
                                  className="font-medium text-foreground"
                                />
                              ) : (
                                <span className="text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>
                          </TableRow>

                          {isExpanded &&
                            group.entries.map((entry) =>
                              renderTableEntryRow(entry, true)
                            )}
                        </React.Fragment>
                      );
                    })}
                  </TableBody>
                  <TableFooter className="border-t border-border bg-surface-warm">
                    <TableRow className="text-sm hover:bg-surface-warm">
                      <TableCell
                        colSpan={fixedMode ? 1 : 2}
                        className="px-4 py-2.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase sm:px-5"
                      >
                        Total
                      </TableCell>
                      <TableCell className="py-2.5 text-right">
                        {isTypeFiltered && typeFilter === "expense" ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <CurrencyAmount
                            value={tableIncomeTotal}
                            className={cn(
                              "text-sm font-semibold",
                              tableIncomeTotal > 0
                                ? "text-income"
                                : "text-muted-foreground"
                            )}
                          />
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 pr-4 text-right sm:pr-5">
                        {isTypeFiltered && typeFilter === "income" ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <CurrencyAmount
                            value={tableExpenseTotal}
                            className={cn(
                              "text-sm font-semibold",
                              tableExpenseTotal > 0
                                ? "text-expense"
                                : "text-muted-foreground"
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
  );
}
