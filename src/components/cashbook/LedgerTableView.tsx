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
import { ByProfilePill } from "@/components/Profiles";
import { QuickAddComposer } from "@/components/cashbook/QuickAddComposer";
import { UpiBadge } from "@/components/cashbook/controls";
import type { LedgerRowEditor } from "@/components/cashbook/EntryRowParts";
import {
  useIsSmUp,
  type EntryAddPayload,
  type ModeFilter,
  type TypeFilter,
} from "@/components/cashbook/types";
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
import { SlidingToggleGroup } from "@/components/ui/sliding-segmented";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import type { SplitExpenseEntryPayload } from "@/lib/split-expense";
import { getDefaultEntryLabel } from "@/lib/format";
import {
  groupLedgerEntries,
  normalizeLedgerPartyAndMode,
} from "@/lib/ledger-groups";
import { formatSaleLineItemSummary } from "@/lib/party-rates";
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

export interface LedgerTableViewProps {
  visibleEntries: LedgerEntry[];
  fixedMode?: PaymentMode;
  modeFilter: ModeFilter;
  typeFilter: TypeFilter;
  tableAddType: EntryType;
  tableIncomeTotal: number;
  tableExpenseTotal: number;
  isFiltered: boolean;
  isTypeFiltered: boolean;
  filteredCount: number;
  filteredIncomeCount: number;
  filteredExpenseCount: number;
  visibleCount: number;
  effectiveModeFilter: ModeFilter;
  isUnassignedPersonFilter: boolean;
  personFilter: string | null;
  search: string;
  expandedGroups: Set<string>;
  tableExpandedId: string | null;
  onToggleGroup: (key: string) => void;
  onSetTableExpandedId: React.Dispatch<React.SetStateAction<string | null>>;
  onTableFilterChange: (next: TypeFilter) => void;
  onSetTableAddType: (next: EntryType) => void;
  onClearSearch: () => void;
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
  creditGivenBand: React.ReactNode;
}

export function LedgerTableView({
  visibleEntries,
  fixedMode,
  modeFilter,
  typeFilter,
  tableAddType,
  tableIncomeTotal,
  tableExpenseTotal,
  isFiltered,
  isTypeFiltered,
  filteredCount,
  filteredIncomeCount,
  filteredExpenseCount,
  visibleCount,
  effectiveModeFilter,
  search,
  expandedGroups,
  tableExpandedId,
  onToggleGroup,
  onSetTableExpandedId,
  onTableFilterChange,
  onSetTableAddType,
  onClearSearch,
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
  creditGivenBand,
}: LedgerTableViewProps) {
  const isSmUp = useIsSmUp();
  const toggleExpandedGroup = onToggleGroup;
  const setTableExpandedId = onSetTableExpandedId;
  const handleTableFilterChange = onTableFilterChange;
  const setTableAddType = onSetTableAddType;
  const startEditing = onStartEditing;
  const {
    editingId,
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

  return (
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
                onAddSplitExpense={onAddSplitExpense}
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
            {creditGivenBand}
          </div>
  );
}
