"use client";

import * as React from "react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { buildPeopleRailModel } from "@/lib/cashbook-people-rail";
import { formatINR } from "@/lib/format";
import type { PouchHandoffTotals } from "@/lib/pouch-handoff-ui";
import type { CashProfile, LedgerEntry } from "@/types/ledger";

interface CashbookPeopleRailProps {
  entries: LedgerEntry[];
  profiles: CashProfile[];
  pouchHandedOver?: Record<string, boolean>;
  activePersonFilter: string | null;
  onSelectPerson: (personKey: string) => void;
  onClearPersonFilter: () => void;
  onToggleHandedOver: (profileId: string) => void;
}

/**
 * Desktop-only (`lg:+`) People & Pouch rail beside the 50/50 *rojmel* columns.
 *
 * Purely a presentation + handoff aid: it never alters `closingCash`, P&L,
 * sync, or storage. Every person with entries today appears, including
 * UPI-only people with zero physical cash movement, plus an Unassigned bucket.
 */
export function CashbookPeopleRail({
  entries,
  profiles,
  pouchHandedOver,
  activePersonFilter,
  onSelectPerson,
  onClearPersonFilter,
  onToggleHandedOver,
}: CashbookPeopleRailProps) {
  const model = React.useMemo(
    () => buildPeopleRailModel(entries, profiles, pouchHandedOver),
    [entries, profiles, pouchHandedOver]
  );
  const { totals } = model;
  const hasPouchBadge = model.pouchPeople.length > 0;
  const allActive = activePersonFilter === null;

  const pouchBadge = pouchBadgeModel(totals);
  const pouchBadgeTitle =
    totals.pendingPersonalUpi > 0
      ? `GPay back pending ${formatINR(totals.pendingPersonalUpi)}`
      : undefined;

  return (
    <aside
      aria-label="People & Pouch"
      className="hidden w-[252px] shrink-0 flex-col self-start overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.03)] lg:flex xl:w-[268px] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
    >
      <div className="flex flex-col gap-1.5 border-b border-border bg-surface-warm px-3 py-2">
        <h2 className="min-w-0 truncate text-xs font-semibold text-foreground">
          People &amp; Pouch
        </h2>
        {hasPouchBadge && (
          <div className="flex flex-wrap items-center gap-1">
            <span
              data-testid="people-rail-pouch-total"
              title={pouchBadgeTitle}
              className={cn(
                "num-tabular inline-flex max-w-full items-center gap-x-1 rounded-full border px-2 py-0.5 text-[10.5px] leading-tight font-medium",
                pouchBadge.tone
              )}
            >
              <span>{pouchBadge.label}</span>
              <span>{pouchBadge.amount}</span>
              {pouchBadge.total && (
                <span className="opacity-70">/ {pouchBadge.total}</span>
              )}
            </span>
            {totals.pendingPersonalUpi > 0 && (
              <span
                title={pouchBadgeTitle}
                className="num-tabular inline-flex items-center rounded-full border border-udhari/25 bg-udhari-soft px-2 py-0.5 text-[10.5px] leading-tight font-medium text-udhari"
              >
                GPay {formatINR(totals.pendingPersonalUpi)}
              </span>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        aria-pressed={allActive}
        onClick={onClearPersonFilter}
        className={cn(
          "flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-left transition-colors motion-reduce:transition-none",
          allActive
            ? "bg-primary-soft"
            : "bg-card hover:bg-surface-warm/80"
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-medium text-foreground">
            All people
          </span>
          <span className="num-tabular shrink-0 text-[10.5px] text-muted-foreground">
            · {model.allCount} {model.allCount === 1 ? "entry" : "entries"}
          </span>
        </span>
        <CurrencyAmount
          value={model.allNet}
          signed
          className={cn(
            "shrink-0 text-xs font-semibold",
            model.allNet > 0
              ? "text-income"
              : model.allNet < 0
                ? "text-expense"
                : "text-muted-foreground"
          )}
        />
      </button>

      {model.rows.length === 0 ? (
        <p className="px-3 py-4 text-center text-[11px] leading-relaxed text-muted-foreground">
          No entries yet today.
        </p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto overscroll-contain">
          {model.rows.map((row) => {
            const isActive = activePersonFilter === row.key;
            const hasPouch = Boolean(row.pouchPerson);
            const pouchNet = row.pouchPerson?.net ?? 0;
            const displayAmount = hasPouch ? pouchNet : row.net;
            const gpayBack = row.pouchPerson?.personalUpiOut ?? 0;
            const showGpayBack = gpayBack > 0;
            const showToggle =
              row.kind !== "unassigned" &&
              hasPouch &&
              typeof onToggleHandedOver === "function";
            const entryCountLabel = `${row.entryCount} ${
              row.entryCount === 1 ? "entry" : "entries"
            }`;

            return (
              <li
                key={row.key}
                className={cn(
                  "transition-colors motion-reduce:transition-none",
                  isActive ? "bg-primary-soft" : "hover:bg-surface-warm/70"
                )}
              >
                <div
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("button")) return;
                    onSelectPerson(row.key);
                  }}
                  className="flex flex-col gap-2 px-3 py-2"
                >
                  <button
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`Filter entries by ${row.label}`}
                    onClick={() => onSelectPerson(row.key)}
                    className="flex w-full min-w-0 items-start gap-2 rounded-md text-left focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] leading-none font-semibold",
                        isActive
                          ? "bg-primary text-primary-foreground dark:bg-primary/20 dark:text-primary"
                          : row.kind === "unassigned"
                            ? "bg-muted text-muted-foreground"
                            : "bg-primary-soft text-foreground"
                      )}
                    >
                      {row.initial}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex min-w-0 items-baseline justify-between gap-2">
                        <span className="truncate text-xs font-medium text-foreground">
                          {row.label}
                        </span>
                        <span
                          title={
                            hasPouch
                              ? undefined
                              : `Day net ${formatINR(row.net, {
                                  signed: row.net !== 0,
                                })}`
                          }
                          className="shrink-0"
                        >
                          <CurrencyAmount
                            value={displayAmount}
                            signed
                            className={cn(
                              "text-[11.5px] font-semibold",
                              displayAmount > 0
                                ? "text-income"
                                : displayAmount < 0
                                  ? "text-expense"
                                  : "text-muted-foreground"
                            )}
                          />
                        </span>
                      </span>
                      <span className="flex min-w-0 flex-wrap items-center gap-x-1 text-[10.5px] leading-tight text-muted-foreground">
                        <span className="num-tabular whitespace-nowrap">
                          {entryCountLabel}
                        </span>
                        {row.pouchCue && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              title={row.pouchCard?.ownChangeNote ?? undefined}
                              className="truncate"
                            >
                              {row.pouchCue}
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>

                  {(showToggle || showGpayBack) && (
                    <div className="flex flex-wrap items-center justify-end gap-1.5 pl-8">
                      {showGpayBack && (
                        <span className="inline-flex items-center rounded-full border border-udhari/30 bg-udhari-soft px-2 py-0.5 text-[10px] leading-none font-medium whitespace-nowrap text-udhari">
                          GPay back {formatINR(gpayBack)}
                        </span>
                      )}
                      {showToggle && (
                        <button
                          type="button"
                          aria-pressed={row.handedOver}
                          aria-label={
                            row.handedOver
                              ? `${row.label} handed over`
                              : `Mark ${row.label} handed over`
                          }
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleHandedOver(row.key);
                          }}
                          className={cn(
                            "inline-flex items-center justify-center rounded-full border px-2 py-1 text-[10px] leading-none font-medium whitespace-nowrap transition-colors motion-reduce:transition-none",
                            row.handedOver
                              ? "border-income/30 bg-income-soft text-income"
                              : "border-border bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                          )}
                        >
                          {row.handedOver ? "✓ In pouch" : "Handed over"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function pouchBadgeModel(totals: PouchHandoffTotals): {
  label: string;
  amount: string;
  total?: string;
  tone: string;
} {
  if (totals.allCashSettled) {
    return {
      label: totals.totalNet > 0 ? "✓ In pouch" : "✓ Settled",
      amount: formatINR(totals.totalNet, { signed: true }),
      tone:
        totals.totalNet >= 0
          ? "border-income/30 bg-income-soft/70 text-income"
          : "border-expense/30 bg-expense-soft/70 text-expense",
    };
  }
  if (totals.hasAnyCashHandedOver) {
    return {
      label: "Left",
      amount: formatINR(totals.pendingNet, { signed: true }),
      total: formatINR(totals.totalNet, { signed: true }),
      tone: "border-border bg-muted/80 text-body-ink",
    };
  }
  return {
    label:
      totals.totalNet > 0
        ? "To pouch"
        : totals.totalNet < 0
          ? "From pouch"
          : "Pouch net",
    amount: formatINR(totals.totalNet, { signed: true }),
    tone:
      totals.totalNet > 0
        ? "border-income/30 bg-income-soft/70 text-income"
        : totals.totalNet < 0
          ? "border-expense/30 bg-expense-soft/70 text-expense"
          : "border-border bg-muted/60 text-muted-foreground",
  };
}
