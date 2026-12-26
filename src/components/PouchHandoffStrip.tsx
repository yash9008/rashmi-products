"use client";

import * as React from "react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { computePouchHandoff, profileInitial } from "@/lib/cash-profiles";
import { formatINR } from "@/lib/format";
import {
  computePouchHandoffTotals,
  pouchHandoffTitle,
  shouldCollapsePouchHandoff,
} from "@/lib/pouch-handoff-ui";
import type { CashProfile, LedgerEntry } from "@/types/ledger";

interface PouchHandoffStripProps {
  profiles: CashProfile[];
  entries: LedgerEntry[];
  pouchHandedOver?: Record<string, boolean>;
  activePersonFilter: string | null;
  onToggleHandedOver: (profileId: string) => void;
  onSelectPerson: (profileId: string) => void;
  /** `false` on past days, where a fully settled strip collapses by default. */
  isToday?: boolean;
}

/**
 * Daily Cashbook-only "Cash in Pocket · Pouch Handoff" checklist.
 *
 * Purely a per-person handoff aid: cash-only net per profile, toggled as a
 * checklist. It never alters `closingCash`, P&L, or Monthly Statements.
 */
export function PouchHandoffStrip({
  profiles,
  entries,
  pouchHandedOver,
  activePersonFilter,
  onToggleHandedOver,
  onSelectPerson,
  isToday = true,
}: PouchHandoffStripProps) {
  const people = React.useMemo(
    () => computePouchHandoff(entries, profiles),
    [entries, profiles]
  );

  const handedOverMap = pouchHandedOver ?? {};
  const totals = computePouchHandoffTotals(people, handedOverMap);
  const hasAnyReimbursement = people.some(
    (person) =>
      (person.ownChangePouch ?? 0) > 0 || (person.personalUpiOut ?? 0) > 0
  );
  // Reset any manual Show/Hide when the day context or the people list changes,
  // without an effect: a stale key simply means "not manually expanded".
  const peopleKey = people
    .map(
      (person) =>
        `${person.profileId}:${person.net}:${person.cashIn}:${person.cashOut}:${person.ownChangePouch ?? 0}:${person.personalUpiOut ?? 0}`
    )
    .join("|");
  const stateKey = `${isToday ? "today" : "past"}|${peopleKey}`;
  const [manualExpand, setManualExpand] = React.useState<{
    key: string;
    expanded: boolean;
  }>({ key: "", expanded: false });
  const manuallyExpanded =
    manualExpand.key === stateKey && manualExpand.expanded;

  if (people.length === 0) return null;

  const canCollapseByDefault = shouldCollapsePouchHandoff({
    isToday,
    people,
    handedOver: handedOverMap,
    activePersonFilter,
    manuallyExpanded: false,
  });
  const collapsed = shouldCollapsePouchHandoff({
    isToday,
    people,
    handedOver: handedOverMap,
    activePersonFilter,
    manuallyExpanded,
  });

  const setExpanded = (next: boolean) => {
    setManualExpand({ key: stateKey, expanded: next });
  };

  if (collapsed) {
    return (
      <section
        aria-label="Cash in Pocket · Pouch Handoff"
        className="mt-3 rounded-2xl border border-border bg-card sm:rounded-xl"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-2.5 sm:px-3 sm:py-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-income">
            <span aria-hidden="true">✓</span>
            Pouch handoff complete
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {people
              .map(
                (person) =>
                  `${person.name} ${formatINR(person.net, { signed: true })}${
                    (person.personalUpiOut ?? 0) > 0
                      ? ` · GPay back ${formatPlain(person.personalUpiOut ?? 0)}`
                      : ""
                  }`
              )
              .join(" · ")}
            {totals.cashPeopleCount >= 2
              ? ` · Total ${formatINR(totals.totalNet, { signed: true })}`
              : ""}
          </span>
          <button
            type="button"
            aria-expanded={false}
            onClick={() => setExpanded(true)}
            className="ml-auto inline-flex min-h-10 items-center px-2 text-xs font-medium text-primary hover:underline hover:underline-offset-2 sm:min-h-6 sm:px-1 sm:text-[11px]"
          >
            Show
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Cash in Pocket · Pouch Handoff"
      className="mt-3 overflow-hidden rounded-2xl border border-border bg-card sm:rounded-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-surface-warm px-3.5 py-2.5 sm:px-3 sm:py-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-[11px] font-semibold tracking-[0.06em] text-foreground uppercase">
            {pouchHandoffTitle(isToday)}
          </h2>
          <span className="text-[11px] text-muted-foreground">
            {hasAnyReimbursement
              ? "Cash & Personal Reimbursements"
              : "Cash only · UPI excluded"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {totals.cashPeopleCount >= 2 && (
            <span
              data-testid="pouch-handoff-total"
              className={cn(
                "num-tabular inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-medium whitespace-nowrap",
                totals.allCashSettled
                  ? totals.totalNet >= 0
                    ? "border-income/30 bg-income-soft/70 text-income"
                    : "border-expense/30 bg-expense-soft/70 text-expense"
                  : totals.hasAnyCashHandedOver
                    ? "border-border bg-muted/60 text-muted-foreground"
                    : totals.totalNet > 0
                      ? "border-income/30 bg-income-soft/70 text-income"
                      : totals.totalNet < 0
                        ? "border-expense/30 bg-expense-soft/70 text-expense"
                        : "border-border bg-muted/60 text-muted-foreground"
              )}
            >
              {totals.allCashSettled ? (
                <>
                  <span>{totals.totalNet > 0 ? "✓ In pouch" : "✓ Settled"}</span>
                  <span>{formatINR(totals.totalNet, { signed: true })}</span>
                </>
              ) : totals.hasAnyCashHandedOver ? (
                <>
                  <span>Left</span>
                  <span>{formatINR(totals.pendingNet, { signed: true })}</span>
                  <span className="opacity-70">
                    / {formatINR(totals.totalNet, { signed: true })}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {totals.totalNet > 0
                      ? "To pouch"
                      : totals.totalNet < 0
                        ? "From pouch"
                        : "Pouch net"}
                  </span>
                  <span>{formatINR(totals.totalNet, { signed: true })}</span>
                </>
              )}
            </span>
          )}
          {activePersonFilter && (
            <span className="text-[11px] font-medium text-primary">
              Filtered ·{" "}
              {profiles.find((profile) => profile.id === activePersonFilter)?.name ??
                activePersonFilter}
            </span>
          )}
          {canCollapseByDefault && (
            <button
              type="button"
              aria-expanded={true}
              onClick={() => setExpanded(false)}
              className="inline-flex min-h-10 items-center px-2 text-xs font-medium text-primary hover:underline hover:underline-offset-2 sm:min-h-6 sm:px-1 sm:text-[11px]"
            >
              Hide
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 p-3 sm:gap-2 sm:px-3 sm:py-2">
        {people.map((person) => {
          const isActive = activePersonFilter === person.profileId;
          const handedOver = handedOverMap[person.profileId] === true;
          const isPositive = person.net > 0;
          const isNegative = person.net < 0;
          const personalUpiOut = person.personalUpiOut ?? 0;
          const ownChangePouch = person.ownChangePouch ?? 0;
          const ownChangeTotal = person.ownChangeTotal ?? 0;
          const ownChangeCash = person.ownChangeCash ?? 0;
          const ownChangeUpi = person.ownChangeUpi ?? 0;
          const hasPersonalUpi = personalUpiOut > 0;
          const hasCashMove = person.cashIn > 0 || person.cashOut > 0;
          const changeModeTag =
            ownChangeCash > 0 && ownChangeUpi > 0
              ? "Cash+UPI"
              : ownChangeUpi > 0
                ? "UPI"
                : ownChangeCash > 0
                  ? "Cash"
                  : "";
          const toggleLabel =
            hasPersonalUpi && !hasCashMove
              ? handedOver
                ? "✓ Reimbursed"
                : "○ Reimbursed"
              : hasPersonalUpi || (hasCashMove && !isPositive && !isNegative)
                ? handedOver
                  ? "✓ Settled"
                  : "○ Settled"
                : isPositive
                  ? handedOver
                    ? "✓ Put in pouch"
                    : "○ Put in pouch"
                  : handedOver
                    ? "✓ Settled from pouch"
                    : "○ Settle from pouch";

          return (
            <div
              key={person.profileId}
              data-profile-card={person.profileId}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("button")) return;
                onSelectPerson(person.profileId);
              }}
              className={cn(
                "flex w-full min-w-0 flex-col gap-2.5 rounded-xl border px-3.5 py-3 transition-colors motion-reduce:transition-none sm:w-auto sm:flex-row sm:flex-nowrap sm:items-center sm:gap-2 sm:rounded-lg sm:px-2 sm:py-1.5",
                isActive
                  ? "border-primary bg-primary-soft"
                  : "border-border bg-card hover:border-primary/40"
              )}
            >
              <button
                type="button"
                aria-pressed={isActive}
                aria-label={`Filter entries by ${person.name}`}
                onClick={() => onSelectPerson(person.profileId)}
                className="flex w-full min-w-0 items-start gap-2.5 text-left focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:w-auto sm:flex-initial sm:items-center sm:gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold sm:mt-0 sm:size-5 sm:text-[10px]",
                    isActive
                      ? "bg-primary text-primary-foreground dark:bg-primary/20 dark:text-primary"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {profileInitial(person.name)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight sm:gap-0">
                  <span className="flex min-w-0 items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground sm:text-xs">
                      {person.name}
                    </span>
                    {(isPositive || isNegative || hasCashMove) && (
                      <CurrencyAmount
                        value={person.net}
                        signed
                        className={cn(
                          "shrink-0 text-sm font-semibold sm:hidden",
                          isPositive
                            ? "text-income"
                            : isNegative
                              ? "text-expense"
                              : "text-muted-foreground"
                        )}
                      />
                    )}
                  </span>
                  {ownChangePouch > 0 ? (
                    <>
                      <span
                        className="num-tabular break-words text-xs leading-snug text-muted-foreground sm:truncate sm:text-[10px] sm:leading-tight"
                        title={`Cash in ${formatPlain(person.cashIn)} · Own change from pouch ${formatPlain(ownChangePouch)} · Cash out ${formatPlain(person.cashOut)}`}
                      >
                        Collected {formatPlain(person.cashIn)} · Own change{" "}
                        {formatPlain(ownChangeTotal)}
                        {changeModeTag ? ` (${changeModeTag})` : ""}
                        {person.cashOut > 0
                          ? ` · Out ${formatPlain(person.cashOut)}`
                          : ""}
                      </span>
                      <span className="num-tabular break-words text-xs leading-snug font-medium text-primary sm:truncate sm:text-[10px] sm:leading-tight">
                        {person.cashOut === 0
                          ? `Drop ${formatPlain(person.cashIn)}, take ${formatPlain(ownChangePouch)} back`
                          : `Take ${formatPlain(ownChangePouch)} change from pouch`}
                      </span>
                    </>
                  ) : hasCashMove ? (
                    <span
                      className="num-tabular break-words text-xs leading-snug text-muted-foreground sm:truncate sm:text-[10px] sm:leading-tight"
                      title={`Cash in ${formatPlain(person.cashIn)} · Cash out ${formatPlain(person.cashOut)}`}
                    >
                      In {formatPlain(person.cashIn)} · Out{" "}
                      {formatPlain(person.cashOut)}
                    </span>
                  ) : hasPersonalUpi ? (
                    <span
                      className="num-tabular break-words text-xs leading-snug text-muted-foreground sm:truncate sm:text-[10px] sm:leading-tight"
                      title={`Own UPI expense ${formatPlain(personalUpiOut)} paid by ${person.name} — GPay back`}
                    >
                      Own UPI expense {formatPlain(personalUpiOut)}
                    </span>
                  ) : null}
                  {hasPersonalUpi && hasCashMove && (
                    <span
                      className="num-tabular break-words text-xs leading-snug font-medium text-udhari sm:truncate sm:text-[10px] sm:leading-tight"
                      title={`GPay back ${formatPlain(personalUpiOut)} to ${person.name}`}
                    >
                      Own change / UPI {formatPlain(personalUpiOut)} · GPay back
                    </span>
                  )}
                </span>
              </button>

              <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 sm:ml-0 sm:w-auto sm:shrink-0 sm:flex-nowrap sm:justify-end sm:gap-1.5 sm:border-t-0 sm:pt-0">
                <span className="flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:flex-nowrap">
                  {(isPositive || isNegative || hasCashMove) && (
                    <CurrencyAmount
                      value={person.net}
                      signed
                      className={cn(
                        "hidden text-xs font-semibold sm:inline",
                        isPositive
                          ? "text-income"
                          : isNegative
                            ? "text-expense"
                            : "text-muted-foreground"
                      )}
                    />
                  )}
                  {isNegative && (
                    <span className="text-xs leading-none whitespace-nowrap text-expense sm:text-[10px]">
                      Take from pouch
                    </span>
                  )}
                  {hasPersonalUpi && (
                    <span
                      className="num-tabular inline-flex items-center rounded-full border border-udhari/40 bg-udhari-soft px-2.5 py-1 text-xs leading-tight font-semibold whitespace-nowrap text-udhari sm:px-2 sm:py-0.5 sm:text-[11px]"
                      title={`GPay back ${formatPlain(personalUpiOut)} to ${person.name}`}
                    >
                      GPay back {formatPlain(personalUpiOut)}
                    </span>
                  )}
                </span>

                <div className="ml-auto flex shrink-0 items-center sm:ml-0">
                  {isPositive || isNegative || hasPersonalUpi || hasCashMove ? (
                    <button
                      type="button"
                      aria-pressed={handedOver}
                      aria-label={`${toggleLabel} — ${person.name}`}
                      onClick={() => onToggleHandedOver(person.profileId)}
                      className={cn(
                        "inline-flex h-10 min-h-[44px] shrink-0 items-center justify-center rounded-full border px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors motion-reduce:transition-none sm:h-6 sm:min-h-0 sm:px-2 sm:text-[11px]",
                        handedOver
                          ? "border-income/30 bg-income-soft text-income"
                          : "border-border bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                      )}
                    >
                      {toggleLabel}
                    </button>
                  ) : (
                    <span className="text-xs whitespace-nowrap text-muted-foreground sm:text-[11px]">
                      Net ₹0
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function formatPlain(value: number): string {
  return `₹${new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(value)}`;
}

