"use client";

import * as React from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { partyMonogram } from "@/components/mobile-cashbook-helpers";
import { ByProfilePill } from "@/components/Profiles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { UpiBadge, ChannelBadge, usePartyChannelControls } from "@/components/cashbook/controls";
import type { LedgerRowEditor } from "@/components/cashbook/EntryRowParts";
import { isChannelTaggableParty } from "@/components/cashbook/types";
import { getDefaultEntryLabel } from "@/lib/format";
import { resolvePartyChannel } from "@/lib/party-channels";
import { formatSaleLineItemSummary } from "@/lib/party-rates";
import type { PersonEntryGroup } from "@/lib/person-groups";
import type { LedgerEntry, PaymentMode } from "@/types/ledger";

export interface MobileActivityFeedProps {
  mobileFeedEntries: LedgerEntry[];
  mobilePersonGroups: PersonEntryGroup[];
  showGroupedMobileFeed: boolean;
  mobileScope: "all" | "income" | "expense";
  fixedMode?: PaymentMode;
  mobileExpandedId: string | null;
  onSetMobileExpandedId: React.Dispatch<React.SetStateAction<string | null>>;
  onStartEditing: (entry: LedgerEntry) => void;
  onDeleteEntry: (id: string) => void;
  editor: LedgerRowEditor;
  newEntryIds?: Set<string> | null;
}

export function MobileActivityFeed({
  mobileFeedEntries,
  mobilePersonGroups,
  showGroupedMobileFeed,
  mobileScope,
  fixedMode,
  mobileExpandedId,
  onSetMobileExpandedId,
  onStartEditing,
  onDeleteEntry,
  editor,
  newEntryIds,
}: MobileActivityFeedProps) {
  const { partyChannels, udhariPartyKeys } = usePartyChannelControls();
  const startEditing = onStartEditing;
  const setMobileExpandedId = onSetMobileExpandedId;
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
    <>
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
  );
}
