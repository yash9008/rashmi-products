"use client";

import * as React from "react";
import { CalendarDays, Package } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { parseNumericInput } from "@/components/mobile-cashbook-helpers";
import { useProfileControls } from "@/components/Profiles";
import {
  ChannelBadge,
  ProfileTag,
  usePartyChannelControls,
} from "@/components/cashbook/controls";
import { SaleItemsStrip } from "@/components/cashbook/SaleItemsStrip";
import { SettlementAdjustmentFields } from "@/components/cashbook/SettlementAdjustmentFields";
import {
  isChannelTaggableParty,
  useIsSmUp,
  type EntryUpdatePayload,
} from "@/components/cashbook/types";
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
import { formatSaleLineItemSummary, sumSaleLineItems } from "@/lib/party-rates";
import { normalizeAccrualMonth } from "@/lib/storage";
import {
  formatUdhariPaymentCashbookCue,
  type UdhariPaymentMonthAttribution,
} from "@/lib/udhari";
import type {
  ChangeReimburseMode,
  DayRecord,
  LedgerEntry,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  SaleLineItem,
  UdhariOrder,
} from "@/types/ledger";

export interface UseLedgerRowEditorOptions {
  entries: LedgerEntry[];
  fixedMode?: PaymentMode;
  products: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  selectedDate: string;
  udhariPaymentAttributions: Map<string, UdhariPaymentMonthAttribution>;
  onUpdateEntry: (id: string, patch: EntryUpdatePayload) => void;
  onOpenShopRates?: (party?: string) => void;
}

export function useLedgerRowEditor({
  entries,
  fixedMode,
  products,
  partyRates,
  allDays,
  allUdhariOrders,
  selectedDate,
  udhariPaymentAttributions,
  onUpdateEntry,
  onOpenShopRates,
}: UseLedgerRowEditorOptions) {
  const isSmUp = useIsSmUp();
  const { profiles } = useProfileControls();
  const { partyChannels, udhariPartyKeys, onSetPartyChannel } =
    usePartyChannelControls();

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
  const editPartyRef = React.useRef<HTMLInputElement>(null);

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
              Shop gave {formatINR(shopGave)} · Change {formatINR(change)} (
              {changeModeLabel})
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">
              {reimburseUpi ? "GPay back" : "Take from pouch"}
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

  return {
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
    editItems,
    setEditItems,
    editItemsOpen,
    setEditItemsOpen,
    setEditChangeOpen,
    setEditCustomerGaveRaw,
    setEditChangeGivenMode,
    setEditChangeReimburseMode,
    setEditPersonalUpi,
    setEditAccrualMonth,
    editPartyRef,
    editEffectiveMode,
    startEditing,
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
  };
}

export type LedgerRowEditor = ReturnType<typeof useLedgerRowEditor>;
