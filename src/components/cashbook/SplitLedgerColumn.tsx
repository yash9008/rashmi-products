"use client";

import * as React from "react";
import {
  Check,
  ChevronRight,
  Package,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ByProfilePill, useProfileControls } from "@/components/Profiles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { QuickAddComposer } from "@/components/cashbook/QuickAddComposer";
import { UpiBadge, usePartyChannelControls } from "@/components/cashbook/controls";
import type { LedgerRowEditor } from "@/components/cashbook/EntryRowParts";
import type { EntryAddPayload, ModeFilter } from "@/components/cashbook/types";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import type { SplitExpenseEntryPayload } from "@/lib/split-expense";
import { formatINR, getDefaultEntryLabel } from "@/lib/format";
import { groupLedgerEntries, normalizeLedgerPartyAndMode } from "@/lib/ledger-groups";
import { resolvePartyChannel, toPaise } from "@/lib/party-channels";
import { formatSaleLineItemSummary } from "@/lib/party-rates";
import { groupEntriesByPerson } from "@/lib/person-groups";
import type {
  DayRecord,
  EntryType,
  LedgerEntry,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  UdhariBillingCycle,
  UdhariOrder,
} from "@/types/ledger";

export interface SplitLedgerColumnProps {
  type: EntryType;
  columnEntries: LedgerEntry[];
  columnTotal: number;
  hideHeaderOnMobile?: boolean;
  fixedMode?: PaymentMode;
  modeFilter: ModeFilter;
  search: string;
  personFilter: string | null;
  isUnassignedPersonFilter: boolean;
  desktopByPerson: boolean;
  expandedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  onStartEditing: (entry: LedgerEntry) => void;
  onDeleteEntry: (id: string) => void;
  incomeSuggestions: string[];
  expenseSuggestions: string[];
  incomeQuickPick: string[];
  expenseQuickPick: string[];
  incomeInputRef: React.RefObject<HTMLInputElement | null>;
  expenseInputRef: React.RefObject<HTMLInputElement | null>;
  products: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  selectedDate: string;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  onAddUdhariOrders?: (payloads: UdhariOrderPayload[]) => void;
  onOpenShopRates?: (party?: string) => void;
  onAddEntry: (payload: EntryAddPayload) => void;
  onAddSplitExpense?: (entries: SplitExpenseEntryPayload[]) => boolean;
  onOpenUdhariDrawer: (prefillCustomer?: string) => void;
  onOpenCustomerUdhari: (customer: string) => void;
  editor: LedgerRowEditor;
  newEntryIds?: Set<string> | null;
}

export function SplitLedgerColumn({
  type,
  columnEntries,
  columnTotal,
  hideHeaderOnMobile = false,
  fixedMode,
  modeFilter,
  search,
  personFilter,
  desktopByPerson,
  expandedGroups,
  onToggleGroup,
  onStartEditing,
  onDeleteEntry,
  incomeSuggestions,
  expenseSuggestions,
  incomeQuickPick,
  expenseQuickPick,
  incomeInputRef,
  expenseInputRef,
  products,
  partyRates,
  allDays,
  allUdhariOrders,
  selectedDate,
  udhariBillingCycles,
  pendingUdhariByCustomer,
  onAddUdhariOrders,
  onOpenShopRates,
  onAddEntry,
  onAddSplitExpense,
  onOpenUdhariDrawer,
  onOpenCustomerUdhari,
  editor,
  newEntryIds,
}: SplitLedgerColumnProps) {
  const { profiles } = useProfileControls();
  const { partyChannels, udhariPartyKeys } = usePartyChannelControls();
  const toggleExpandedGroup = onToggleGroup;
  const startEditing = onStartEditing;
  const {
    editingId,
    setEditingId,
    editParty,
    setEditParty,
    editNote,
    setEditNote,
    editAmount,
    setEditAmount,
    editMode,
    setEditMode,
    editHandledBy,
    setEditHandledBy,
    setEditItems,
    setEditItemsOpen,
    setEditChangeOpen,
    setEditCustomerGaveRaw,
    setEditChangeGivenMode,
    setEditChangeReimburseMode,
    setEditPersonalUpi,
    setEditAccrualMonth,
    editPartyRef,
    commitEdit,
    cancelEdit,
    renderEditSettlementBlock,
    renderEntrySettlementMeta,
    renderEntryNoteLine,
    renderEditAccrualBlock,
    renderAccrualBadge,
    renderEditItemsBlock,
    renderHandlerBadge,
    renderChannelBadge,
  } = editor;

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
          onAddSplitExpense={onAddSplitExpense}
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

}
