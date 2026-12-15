"use client";

import * as React from "react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { computePouchHandoff, profileInitial } from "@/lib/cash-profiles";
import type { CashProfile, LedgerEntry } from "@/types/ledger";

interface PouchHandoffStripProps {
  profiles: CashProfile[];
  entries: LedgerEntry[];
  pouchHandedOver?: Record<string, boolean>;
  activePersonFilter: string | null;
  onToggleHandedOver: (profileId: string) => void;
  onSelectPerson: (profileId: string) => void;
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
}: PouchHandoffStripProps) {
  const people = React.useMemo(
    () => computePouchHandoff(entries, profiles),
    [entries, profiles]
  );

  if (people.length === 0) return null;

  const handedOverMap = pouchHandedOver ?? {};

  return (
    <section
      aria-label="Cash in Pocket · Pouch Handoff"
      className="mt-3 rounded-lg border border-border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-surface-warm px-3.5 py-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-[11px] font-semibold tracking-[0.06em] text-foreground uppercase">
            Cash in Pocket · Today&apos;s Pouch Handoff
          </h2>
          <span className="text-[11px] text-muted-foreground">
            Cash only · UPI excluded
          </span>
        </div>
        {activePersonFilter && (
          <span className="text-[11px] font-medium text-primary">
            Filtered ·{" "}
            {profiles.find((profile) => profile.id === activePersonFilter)?.name ??
              activePersonFilter}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 p-2.5 lg:grid-cols-3">
        {people.map((person) => {
          const isActive = activePersonFilter === person.profileId;
          const handedOver = handedOverMap[person.profileId] === true;
          const isPositive = person.net > 0;
          const isNegative = person.net < 0;
          const toggleLabel = isPositive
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
                "flex min-w-0 flex-col gap-2 rounded-lg border p-2.5 transition-colors sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch",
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
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {profileInitial(person.name)}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">
                      {person.name}
                    </span>
                    <span className="num-tabular text-[10px] leading-tight text-muted-foreground">
                      In {formatPlain(person.cashIn)} · Out{" "}
                      {formatPlain(person.cashOut)}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <CurrencyAmount
                    value={person.net}
                    signed
                    className={cn(
                      "text-sm font-semibold",
                      isPositive
                        ? "text-income"
                        : isNegative
                          ? "text-expense"
                          : "text-muted-foreground"
                    )}
                  />
                  {isNegative && (
                    <span className="text-[10px] leading-none text-expense">
                      Take from pouch
                    </span>
                  )}
                </span>
              </button>

              <div className="flex shrink-0 items-center sm:justify-end lg:justify-start">
                {isPositive || isNegative ? (
                  <button
                    type="button"
                    aria-pressed={handedOver}
                    aria-label={`${toggleLabel} — ${person.name}`}
                    onClick={() => onToggleHandedOver(person.profileId)}
                    className={cn(
                      "inline-flex h-7 w-full items-center justify-center rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors lg:w-auto",
                      handedOver
                        ? "border-income/30 bg-income-soft text-income"
                        : "border-border bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                    )}
                  >
                    {toggleLabel}
                  </button>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    Net ₹0
                  </span>
                )}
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
