"use client";

import * as React from "react";
import { cn } from "cn";
import { computePouchHandoff, profileInitial } from "@/lib/cash-profiles";
import { formatINR } from "@/lib/format";
import {
  computePouchHandoffTotals,
  formatPouchPersonCardModel,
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

  return (
    <section
      aria-label="Cash in Pocket · Pouch Handoff"
      className="mt-3 overflow-hidden rounded-2xl border border-border bg-card transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out)] sm:rounded-xl"
    >
      <div
        data-open={collapsed ? "true" : "false"}
        aria-hidden={!collapsed}
        inert={!collapsed}
        className="motion-collapsible"
      >
        <div className="motion-collapsible-inner">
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
              className="motion-press ml-auto inline-flex min-h-10 items-center rounded-md px-2 text-xs font-medium text-primary hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:min-h-6 sm:px-1 sm:text-[11px]"
            >
              Show
            </button>
          </div>
        </div>
      </div>

      <div
        data-open={collapsed ? "false" : "true"}
        aria-hidden={collapsed}
        inert={collapsed}
        className="motion-collapsible"
      >
        <div className="motion-collapsible-inner">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3.5 py-2 sm:px-3 sm:py-1.5">
            <h2 className="min-w-0 truncate text-xs font-semibold text-foreground sm:text-[11px]">
              {isToday ? "Today's Pouch Handoff" : "Pouch Handoff"}
            </h2>
            <div className="flex shrink-0 items-center gap-2">
              {totals.cashPeopleCount >= 2 && (
                <span
                  data-testid="pouch-handoff-total"
                  className={cn(
                    "num-tabular inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-medium whitespace-nowrap transition-colors duration-150 ease-[var(--ease-out)]",
                    totals.allCashSettled
                      ? totals.totalNet >= 0
                        ? "border-income/30 bg-income-soft/70 text-income"
                        : "border-expense/30 bg-expense-soft/70 text-expense"
                      : totals.hasAnyCashHandedOver
                        ? "border-border bg-muted/80 text-body-ink"
                        : totals.totalNet > 0
                          ? "border-income/30 bg-income-soft/70 text-income"
                          : totals.totalNet < 0
                            ? "border-expense/30 bg-expense-soft/70 text-expense"
                            : "border-border bg-muted/80 text-body-ink"
                  )}
                >
                  {totals.allCashSettled ? (
                    <>
                      <span>
                        {totals.totalNet > 0 ? "✓ In pouch" : "✓ Settled"}
                      </span>
                      <span>{formatINR(totals.totalNet, { signed: true })}</span>
                    </>
                  ) : totals.hasAnyCashHandedOver ? (
                    <>
                      <span>Left</span>
                      <span>
                        {formatINR(totals.pendingNet, { signed: true })}
                      </span>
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
                  {profiles.find((profile) => profile.id === activePersonFilter)
                    ?.name ?? activePersonFilter}
                </span>
              )}
              {canCollapseByDefault && (
                <button
                  type="button"
                  aria-expanded={true}
                  onClick={() => setExpanded(false)}
                  className="motion-press inline-flex min-h-10 items-center rounded-md px-2 text-xs font-medium text-primary hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:min-h-6 sm:px-1 sm:text-[11px]"
                >
                  Hide
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 p-2.5 sm:gap-1 sm:p-2">
            {people.map((person) => {
              const isActive = activePersonFilter === person.profileId;
              const handedOver = handedOverMap[person.profileId] === true;
              const model = formatPouchPersonCardModel(person);

              return (
                <div
                  key={person.profileId}
                  data-profile-card={person.profileId}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("button")) return;
                    onSelectPerson(person.profileId);
                  }}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-[background-color,border-color,opacity] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none sm:rounded-lg sm:px-2 sm:py-1",
                    isActive
                      ? "border-primary bg-primary-soft"
                      : "border-border bg-card hover:border-primary/40",
                    handedOver && "opacity-70"
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`Filter entries by ${person.name}`}
                    onClick={() => onSelectPerson(person.profileId)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:gap-1.5"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors duration-150 ease-[var(--ease-out)] sm:size-5 sm:text-[10px]",
                        isActive
                          ? "bg-primary text-primary-foreground dark:bg-primary/20 dark:text-primary"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {profileInitial(person.name)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
                      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                        <span className="truncate text-sm font-semibold text-foreground sm:text-xs sm:font-medium">
                          {person.name}
                        </span>
                        {model.mathLine && (
                          <span
                            className="num-tabular truncate text-[11px] text-muted-foreground"
                            title={model.ownChangeNote ?? undefined}
                          >
                            {model.mathLine}
                          </span>
                        )}
                      </span>
                      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span
                          className={cn(
                            "num-tabular text-xs font-semibold sm:text-[11px]",
                            model.actionKind === "put"
                              ? "text-income"
                              : model.actionKind === "take"
                                ? "text-expense"
                                : model.actionKind === "gpay_only"
                                  ? "text-udhari"
                                  : "text-muted-foreground"
                          )}
                        >
                          {model.actionLabel}
                        </span>
                        {model.gpayBack > 0 && (
                          <span
                            className="num-tabular inline-flex items-center rounded-full border border-udhari/40 bg-udhari-soft px-1.5 py-0.5 text-[10px] leading-none font-semibold whitespace-nowrap text-udhari"
                            title={`GPay back ${formatPlain(model.gpayBack)} to ${person.name}`}
                          >
                            GPay back {formatPlain(model.gpayBack)}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={handedOver}
                    aria-label={
                      handedOver
                        ? `${person.name} settled`
                        : `Mark ${person.name} settled`
                    }
                    onClick={() => onToggleHandedOver(person.profileId)}
                    className={cn(
                      "motion-press inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none motion-reduce:transition-none sm:h-6 sm:min-h-0 sm:px-2 sm:text-[11px]",
                      handedOver
                        ? "border-income/30 bg-income-soft text-income"
                        : "border-border bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                    )}
                  >
                    {handedOver ? "✓ Done" : "○ Done"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function formatPlain(value: number): string {
  return `₹${new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(value)}`;
}
