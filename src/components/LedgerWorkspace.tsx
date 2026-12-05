"use client";

import * as React from "react";
import {
  Check,
  Columns2,
  List,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatINR, getDefaultEntryLabel } from "@/lib/format";
import { formatOrderQtyLabel, normalizeCustomerKey } from "@/lib/udhari";
import {
  type EntryType,
  type LedgerEntry,
  type PaymentMode,
  type UdhariOrder,
} from "@/types/ledger";

type LedgerViewMode = "split" | "table";
type ModeFilter = "all" | PaymentMode;
type TypeFilter = "all" | EntryType;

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

  const amountInputRef = React.useRef<HTMLInputElement>(null);
  const activeMode = fixedMode ?? mode;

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
    setActiveIndex(0);
    setDropdownOpen(false);
    amountInputRef.current?.focus();
  };

  const commit = () => {
    const parsed = Number(amountRaw.replace(/,/g, "").trim());
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setAmountError(true);
      amountInputRef.current?.focus();
      return;
    }
    onAddEntry({
      type,
      party: party.trim(),
      note: note.trim() || undefined,
      amount: Math.round(parsed * 100) / 100,
      mode: activeMode,
    });
    setParty("");
    setNote("");
    setShowNote(false);
    setAmountRaw("");
    setMode(fixedMode ?? "cash");
    setAmountError(false);
    setDropdownOpen(false);
    partyInputRef.current?.focus();
  };

  return (
    <div className="border-b border-border bg-muted/35 px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-2">
        <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Input
              ref={partyInputRef}
              value={party}
              onFocus={() => setDropdownOpen(true)}
              onBlur={() => setTimeout(() => setDropdownOpen(false), 120)}
              onChange={(e) => {
                setParty(e.target.value);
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
              placeholder={
                isIncome ? "Party / Shop (optional)" : "Expense label (optional)"
              }
              aria-label={isIncome ? "Income party name" : "Expense label"}
              className="h-8.5 bg-card text-[13px]"
            />

            {dropdownOpen && filteredSuggestions.length > 0 && (
              <div
                role="listbox"
                className="absolute top-full left-0 z-20 mt-1.5 max-h-44 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md"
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
                      "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium",
                      idx === activeIndex
                        ? "bg-muted font-semibold text-foreground"
                        : "text-body-ink hover:bg-muted/60"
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

          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            {!fixedMode && (
              <ToggleGroup
                value={[mode]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (next === "cash" || next === "upi") {
                    setMode(next);
                  }
                }}
                spacing={0}
                className="rounded-lg bg-muted p-0.5"
                aria-label="Payment mode"
              >
                <ToggleGroupItem
                  value="cash"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Cash
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="upi"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  UPI
                </ToggleGroupItem>
              </ToggleGroup>
            )}

            <div className="relative min-w-24 flex-1 sm:w-28 sm:flex-none">
              <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                ₹
              </span>
              <Input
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
                placeholder="0"
                aria-label={isIncome ? "Income amount" : "Expense amount"}
                className="num-tabular h-8.5 bg-card pl-6 text-right text-[13px] font-semibold"
              />
            </div>

            <Button type="button" onClick={commit} className="h-8.5 font-medium">
              <Plus data-icon="inline-start" />
              <span>Add</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {quickPickOptions.map((chip) => {
              const active = party.trim().toLowerCase() === chip.toLowerCase();
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => selectSuggestion(chip)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card text-body-ink hover:border-input hover:text-foreground"
                  )}
                >
                  {chip}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            {isIncome && fixedMode !== "upi" && onOpenUdhariDrawer && (
              <button
                type="button"
                onClick={() => onOpenUdhariDrawer(party.trim() || undefined)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-udhari hover:underline"
              >
                <Plus className="size-3" />
                <span>Udhari</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowNote((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              <StickyNote className="size-3" />
              <span>{showNote ? "Hide note" : "+ Note"}</span>
            </button>
          </div>
        </div>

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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-udhari/25 bg-udhari-soft/60 px-2.5 py-1.5 text-[11px]">
            <span className="num-tabular font-medium text-udhari">
              {pendingMatch.customer} has {formatINR(pendingMatch.balance)} pending Udhari
            </span>
            {onOpenCustomerUdhari && (
              <button
                type="button"
                onClick={() => onOpenCustomerUdhari(pendingMatch.customer)}
                className="shrink-0 font-semibold text-foreground hover:underline"
              >
                Settle in Udhari →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface LedgerWorkspaceProps {
  entries: LedgerEntry[];
  fixedMode?: PaymentMode;
  search: string;
  onClearSearch: () => void;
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
  search,
  onClearSearch,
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
  const [viewMode, setViewMode] = React.useState<LedgerViewMode>("split");
  const [modeFilter, setModeFilter] = React.useState<ModeFilter>("all");
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("all");
  const [tableAddType, setTableAddType] = React.useState<EntryType>("income");

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editParty, setEditParty] = React.useState("");
  const [editNote, setEditNote] = React.useState("");
  const [editAmount, setEditAmount] = React.useState("");
  const [editMode, setEditMode] = React.useState<PaymentMode>("cash");

  const effectiveModeFilter: ModeFilter = fixedMode ?? modeFilter;

  const filteredEntries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (effectiveModeFilter !== "all" && entry.mode !== effectiveModeFilter) {
        return false;
      }
      if (
        viewMode === "table" &&
        typeFilter !== "all" &&
        entry.type !== typeFilter
      ) {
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
  }, [entries, effectiveModeFilter, search, typeFilter, viewMode]);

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
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    onUpdateEntry(editingId, {
      party: editParty.trim(),
      note: editNote.trim() || undefined,
      amount: Math.round(parsed * 100) / 100,
      mode: editMode,
    });
    setEditingId(null);
  };

  const renderSplitColumn = (
    type: EntryType,
    columnEntries: LedgerEntry[],
    columnTotal: number
  ) => {
    const isIncome = type === "income";
    const columnHeading =
      fixedMode === "cash"
        ? isIncome
          ? "Cash Income"
          : "Cash Expenses"
        : fixedMode === "upi"
          ? isIncome
            ? "UPI Income"
            : "UPI Expenses"
          : isIncome
            ? "Income"
            : "Expenses";
    const columnMarathi =
      fixedMode === "cash"
        ? isIncome
          ? "रोख जमा"
          : "रोख खर्च"
        : fixedMode === "upi"
          ? isIncome
            ? "जि पे जमा"
            : "जि पे खर्च"
          : isIncome
            ? "जमा"
            : "नावे";
    const hasFilter = search.trim().length > 0 || (!fixedMode && modeFilter !== "all");

    return (
      <section
        aria-label={isIncome ? "Income ledger column" : "Expenses ledger column"}
        className="flex min-h-[340px] flex-col bg-card lg:min-h-0 lg:flex-1"
      >
        <div className="flex items-center justify-between border-b border-border bg-card px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "size-1.5 rounded-full",
                isIncome ? "bg-income" : "bg-foreground/60"
              )}
              aria-hidden="true"
            />
            <h2 className="text-[13px] font-semibold text-foreground">
              {columnHeading}
            </h2>
            <span className="text-xs text-muted-foreground">
              {columnMarathi}
            </span>
            <span className="num-tabular rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {columnEntries.length}
            </span>
          </div>
          <span
            className={cn(
              "num-tabular text-[15px] font-semibold",
              isIncome ? "text-income" : "text-foreground"
            )}
          >
            {formatINR(columnTotal)}
          </span>
        </div>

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

        <div className="flex-1 overflow-y-auto px-4 sm:px-5">
          {columnEntries.length === 0 ? (
            <div className="flex h-full min-h-36 flex-col items-center justify-center gap-1 py-10 text-center">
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
                  className="mt-1 text-xs font-medium text-foreground underline"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border/70">
              {columnEntries.map((entry) => {
                const isEditing = editingId === entry.id;
                const fallbackName = getDefaultEntryLabel(entry.type, entry.mode);

                if (isEditing) {
                  return (
                    <li key={entry.id} className="flex flex-col gap-2 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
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
                          className="h-8 min-w-32 flex-1 bg-card text-[13px]"
                          autoFocus={!entry.udhariPaymentId}
                        />
                        <ToggleGroup
                          value={[editMode]}
                          onValueChange={(vals) => {
                            const next = vals[vals.length - 1];
                            if (next === "cash" || next === "upi")
                              setEditMode(next);
                          }}
                          spacing={0}
                          className="rounded-lg bg-muted p-0.5"
                        >
                          <ToggleGroupItem
                            value="cash"
                            className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-2xs"
                          >
                            Cash
                          </ToggleGroupItem>
                          <ToggleGroupItem
                            value="upi"
                            className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-2xs"
                          >
                            UPI
                          </ToggleGroupItem>
                        </ToggleGroup>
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
                          className="num-tabular h-8 w-24 bg-card text-right text-[13px]"
                        />
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon-sm"
                            aria-label="Save entry"
                            onClick={commitEdit}
                          >
                            <Check />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Cancel edit"
                            onClick={() => setEditingId(null)}
                          >
                            <X />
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
                        className="h-7.5 bg-card text-xs"
                      />
                    </li>
                  );
                }

                return (
                  <li
                    key={entry.id}
                    className="group -mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 text-[13px] transition-colors hover:bg-muted/35"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "truncate font-medium",
                            entry.party
                              ? "text-body-ink"
                              : "italic text-muted-foreground"
                          )}
                        >
                          {entry.party || fallbackName}
                        </span>
                        {entry.udhariPaymentId && (
                          <Badge
                            variant="secondary"
                            className="border-transparent bg-udhari-soft text-[10px] font-medium text-udhari"
                          >
                            Udhari
                          </Badge>
                        )}
                        {!fixedMode && entry.mode === "upi" && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-medium text-muted-foreground"
                          >
                            UPI
                          </Badge>
                        )}
                      </div>
                      {entry.note && (
                        <span className="truncate text-[11px] text-muted-foreground">
                          {entry.note}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "num-tabular font-semibold",
                          isIncome ? "text-income" : "text-foreground"
                        )}
                      >
                        {isIncome ? "+" : ""}
                        {formatINR(entry.amount)}
                      </span>
                      <div className="flex items-center gap-0.5 transition-all sm:pointer-events-none sm:w-0 sm:overflow-hidden sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:w-13 sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:w-13 sm:group-focus-within:opacity-100">
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Edit ${entry.party || fallbackName}`}
                          onClick={() => startEditing(entry)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Delete ${entry.party || fallbackName}`}
                          onClick={() => onDeleteEntry(entry.id)}
                          className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {isIncome && fixedMode !== "upi" && filteredDayUdhariOrders.length > 0 && (
          <div className="border-t border-border bg-udhari-soft/40 px-4 py-2.5 sm:px-5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-udhari">
                Credit given today ({filteredDayUdhariOrders.length})
              </span>
              <span className="num-tabular text-xs font-semibold text-udhari">
                {formatINR(dayUdhariTotal)}
              </span>
            </div>
            <ul className="divide-y divide-border/60">
              {filteredDayUdhariOrders.map((order) => (
                <li
                  key={order.id}
                  className="group flex items-center justify-between gap-2 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-body-ink">
                      {order.customer}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {formatOrderQtyLabel(order)} · {order.productName}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenCustomerUdhari(order.customer)}
                      className="text-[11px] font-medium text-foreground hover:underline"
                    >
                      Open Khata →
                    </button>
                    <span className="num-tabular font-semibold text-foreground">
                      {formatINR(order.amount)}
                    </span>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Delete credit order for ${order.customer}`}
                      onClick={() => onDeleteUdhariOrder(order.id)}
                      className="text-muted-foreground hover:bg-expense-soft hover:text-expense sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-6 sm:px-6">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)]">
        {/* Slim Filter & View Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-card px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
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
                className="rounded-lg bg-muted p-0.5"
                aria-label="Filter by payment mode"
              >
                <ToggleGroupItem
                  value="all"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  All
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="cash"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Cash
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="upi"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  UPI
                </ToggleGroupItem>
              </ToggleGroup>
            )}

            {viewMode === "table" && (
              <ToggleGroup
                value={[typeFilter]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "all" ||
                    next === "income" ||
                    next === "expense"
                  ) {
                    setTypeFilter(next);
                  }
                }}
                spacing={0}
                className="rounded-lg bg-muted p-0.5"
                aria-label="Filter by entry type"
              >
                <ToggleGroupItem
                  value="all"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Both
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="income"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Income
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="expense"
                  className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                >
                  Expenses
                </ToggleGroupItem>
              </ToggleGroup>
            )}

            {search && (
              <button
                type="button"
                onClick={onClearSearch}
                className="text-xs font-medium text-foreground underline"
              >
                Clear &ldquo;{search}&rdquo;
              </button>
            )}
          </div>

          <ToggleGroup
            value={[viewMode]}
            onValueChange={(vals) => {
              const next = vals[vals.length - 1];
              if (next === "split" || next === "table") setViewMode(next);
            }}
            spacing={0}
            className="rounded-lg bg-muted p-0.5"
            aria-label="Ledger layout view"
          >
            <ToggleGroupItem
              value="split"
              className="h-7 gap-1.5 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
            >
              <Columns2 className="size-3.5" />
              <span>Split</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="table"
              className="h-7 gap-1.5 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
            >
              <List className="size-3.5" />
              <span>Table</span>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {/* Main Content */}
        {viewMode === "split" ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            {renderSplitColumn("income", incomeEntries, displayedIncomeTotal)}
            {renderSplitColumn("expense", expenseEntries, displayedExpenseTotal)}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-border bg-card">
              <div className="flex items-center gap-2 border-b border-border/70 px-4 py-2 sm:px-5">
                <span className="text-xs font-medium text-muted-foreground">
                  Log as:
                </span>
                <ToggleGroup
                  value={[tableAddType]}
                  onValueChange={(vals) => {
                    const next = vals[vals.length - 1];
                    if (next === "income" || next === "expense")
                      setTableAddType(next);
                  }}
                  spacing={0}
                  className="rounded-lg bg-muted p-0.5"
                >
                  <ToggleGroupItem
                    value="income"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                  >
                    Income
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="expense"
                    className="h-7 rounded-md border-0 px-2.5 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-2xs"
                  >
                    Expense
                  </ToggleGroupItem>
                </ToggleGroup>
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
            </div>

            <div className="flex-1 overflow-x-auto">
              {filteredEntries.length === 0 ? (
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
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="px-4 text-xs text-muted-foreground sm:px-6">
                        Type
                      </TableHead>
                      <TableHead className="text-xs text-muted-foreground">
                        Party / Label
                      </TableHead>
                      <TableHead className="text-xs text-muted-foreground">
                        Mode
                      </TableHead>
                      <TableHead className="text-right text-xs text-muted-foreground">
                        Amount
                      </TableHead>
                      <TableHead className="w-24 pr-4 text-right text-xs text-muted-foreground sm:pr-6">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredEntries.map((entry) => {
                      const isIncome = entry.type === "income";
                      const fallback = getDefaultEntryLabel(entry.type, entry.mode);
                      const isEditing = editingId === entry.id;

                      if (isEditing) {
                        return (
                          <TableRow key={entry.id}>
                            <TableCell className="px-4 sm:px-6">
                              <Badge variant="outline" className="text-xs">
                                {isIncome ? "Income" : "Expense"}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-1.5">
                                <Input
                                  value={editParty}
                                  onChange={(e) => setEditParty(e.target.value)}
                                  placeholder={fallback}
                                  disabled={Boolean(entry.udhariPaymentId)}
                                  title={
                                    entry.udhariPaymentId
                                      ? "Linked to Udhari customer — edit in Udhari tab"
                                      : undefined
                                  }
                                  className="h-7.5 bg-card text-[13px]"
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
                            <TableCell>
                              <ToggleGroup
                                value={[editMode]}
                                onValueChange={(vals) => {
                                  const next = vals[vals.length - 1];
                                  if (next === "cash" || next === "upi")
                                    setEditMode(next);
                                }}
                                spacing={0}
                                className="rounded-lg bg-muted p-0.5"
                              >
                                <ToggleGroupItem
                                  value="cash"
                                  className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-2xs"
                                >
                                  Cash
                                </ToggleGroupItem>
                                <ToggleGroupItem
                                  value="upi"
                                  className="h-7 rounded-md border-0 px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-2xs"
                                >
                                  UPI
                                </ToggleGroupItem>
                              </ToggleGroup>
                            </TableCell>
                            <TableCell className="text-right">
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
                                className="num-tabular ml-auto h-7.5 w-24 bg-card text-right text-[13px]"
                              />
                            </TableCell>
                            <TableCell className="pr-4 text-right sm:pr-6">
                              <div className="flex justify-end gap-1">
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  aria-label="Save entry"
                                  onClick={commitEdit}
                                >
                                  <Check />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="Cancel edit"
                                  onClick={() => setEditingId(null)}
                                >
                                  <X />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      }

                      return (
                        <TableRow key={entry.id} className="group text-[13px]">
                          <TableCell className="px-4 sm:px-6">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 text-xs font-medium",
                                isIncome
                                  ? "text-income"
                                  : "text-muted-foreground"
                              )}
                            >
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  isIncome ? "bg-income" : "bg-foreground/60"
                                )}
                              />
                              {isIncome ? "Income" : "Expense"}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={cn(
                                    "font-medium",
                                    entry.party
                                      ? "text-body-ink"
                                      : "italic text-muted-foreground"
                                  )}
                                >
                                  {entry.party || fallback}
                                </span>
                                {entry.udhariPaymentId && (
                                  <Badge
                                    variant="secondary"
                                    className="border-transparent bg-udhari-soft text-[10px] font-medium text-udhari"
                                  >
                                    Udhari
                                  </Badge>
                                )}
                              </div>
                              {entry.note && (
                                <span className="text-[11px] text-muted-foreground">
                                  {entry.note}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className="text-[11px] font-medium text-muted-foreground"
                            >
                              {entry.mode === "upi" ? "UPI" : "Cash"}
                            </Badge>
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-semibold",
                              isIncome ? "text-income" : "text-foreground"
                            )}
                          >
                            {isIncome ? "+" : "−"}
                            {formatINR(entry.amount)}
                          </TableCell>
                          <TableCell className="pr-4 text-right sm:pr-6">
                            <div className="flex justify-end gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Edit ${entry.party || fallback}`}
                                onClick={() => startEditing(entry)}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Delete ${entry.party || fallback}`}
                                onClick={() => onDeleteEntry(entry.id)}
                                className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
