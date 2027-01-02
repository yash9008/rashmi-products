"use client";

import * as React from "react";
import { ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { partyMonogram } from "@/components/mobile-cashbook-helpers";
import { Button } from "@/components/ui/button";
import {
  isMonthlyUdhariCustomer,
  useIsSmUp,
  type ModeFilter,
} from "@/components/cashbook/types";
import { formatINR } from "@/lib/format";
import {
  extractOrderBranch,
  formatCompactOrderItemLabel,
  normalizeDeliveryCharge,
  resolveCustomerBranches,
  type UdhariDayCustomerGroup,
} from "@/lib/udhari";
import type { UdhariBillingCycle, UdhariOrder } from "@/types/ledger";

export interface CreditGivenTodayBandProps {
  effectiveModeFilter: ModeFilter;
  filteredDayUdhariOrders: UdhariOrder[];
  dayUdhariGroups: UdhariDayCustomerGroup[];
  dayUdhariTotal: number;
  expandedCreditKeys: Set<string>;
  expandedCreditBranchKeys: Set<string>;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  onToggleCreditGroup: (key: string) => void;
  onToggleCreditBranch: (key: string) => void;
  onDeleteUdhariOrder: (id: string) => void;
  onOpenCustomerUdhari: (customer: string) => void;
}

export function CreditGivenTodayBand({
  effectiveModeFilter,
  filteredDayUdhariOrders,
  dayUdhariGroups,
  dayUdhariTotal,
  expandedCreditKeys,
  expandedCreditBranchKeys,
  udhariBillingCycles,
  onToggleCreditGroup,
  onToggleCreditBranch,
  onDeleteUdhariOrder,
  onOpenCustomerUdhari,
}: CreditGivenTodayBandProps) {
  const isSmUp = useIsSmUp();
  const toggleCreditGroup = onToggleCreditGroup;
  const toggleCreditBranch = onToggleCreditBranch;

  const renderCreditOrderLine = (
    order: UdhariOrder,
    customerBranches: readonly string[]
  ) => {
    const { restNote } = extractOrderBranch(order.note, customerBranches);
    const delivery = normalizeDeliveryCharge(order.deliveryCharge);
    const metaParts: string[] = [];
    if (restNote) metaParts.push(restNote);
    if (delivery !== undefined) {
      metaParts.push(`+${formatINR(delivery)} delivery`);
    }
    return (
      <li
        key={order.id}
        className="flex items-center justify-between gap-2 px-3 py-2"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-foreground">
            {formatCompactOrderItemLabel(order)}
          </div>
          {metaParts.length > 0 && (
            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {metaParts.join(" · ")}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <CurrencyAmount
            value={order.amount}
            className="text-xs font-medium text-foreground"
          />
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={`Delete credit order for ${order.customer}`}
            onClick={() => onDeleteUdhariOrder(order.id)}
            className="text-muted-foreground hover:bg-expense-soft hover:text-expense"
          >
            <Trash2 strokeWidth={1.6} />
          </Button>
        </div>
      </li>
    );
  };


  if (effectiveModeFilter === "upi" || filteredDayUdhariOrders.length === 0) {
    return null;
  }
  const groups = dayUdhariGroups;
  return (
      <div
        role="group"
        aria-label="Credit given today"
        className="border-t border-udhari/30 bg-card"
      >
        <div className="flex items-baseline justify-between gap-2 border-b border-udhari/15 bg-udhari-soft/50 px-4 py-2.5 sm:px-5 dark:bg-udhari/10">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="size-1.5 shrink-0 rounded-full bg-udhari"
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-foreground">
              Credit given today · {groups.length}{" "}
              {groups.length === 1 ? "shop" : "shops"}
            </span>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              · separate from cash drawer
            </span>
          </div>
          <CurrencyAmount
            value={dayUdhariTotal}
            className="shrink-0 text-sm font-semibold text-udhari"
          />
        </div>

        <ul className="divide-y divide-udhari/15">
          {groups.map((group) => {
            const isExpanded = expandedCreditKeys.has(group.customerKey);
            const customerBranches = resolveCustomerBranches(group.customer);
            return (
              <li key={group.customerKey} className="min-w-0">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleCreditGroup(group.customerKey)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-[background-color,scale] duration-150 ease-[var(--ease-out)] active:scale-[0.995] hover:bg-surface-warm/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:px-5"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-udhari/25 bg-udhari-soft text-xs font-semibold text-udhari">
                    {partyMonogram(group.customer)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span
                        title={group.customer}
                        className="truncate text-sm font-medium text-foreground"
                      >
                        {group.customer}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <CurrencyAmount
                          value={group.totalAmount}
                          className="text-sm font-semibold text-udhari"
                        />
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                            isExpanded && "rotate-180"
                          )}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {group.itemSummary}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full bg-udhari-soft px-1.5 py-0.5 text-[10px] leading-none font-semibold text-udhari">
                        Udhari
                      </span>
                      {group.hasBranches ? (
                        <span className="text-[11px] text-muted-foreground">
                          · {group.branches.length}{" "}
                          {group.branches.length === 1 ? "branch" : "branches"}
                        </span>
                      ) : group.orders.length > 1 ? (
                        <span className="text-[11px] text-muted-foreground">
                          · {group.orders.length} items
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>

                <div
                  data-open={isExpanded ? "true" : "false"}
                  aria-hidden={!isExpanded}
                  inert={!isExpanded}
                  className="motion-collapsible"
                >
                  <div className="motion-collapsible-inner">
                    <div
                      className={cn(
                        "mb-3 overflow-hidden rounded-xl border border-border bg-surface-warm",
                        isSmUp ? "mr-5 ml-[52px]" : "mx-3 ml-[52px]"
                      )}
                    >
                      {group.hasBranches ? (
                        <div className="divide-y divide-border/70">
                          {group.branches.map((branch) => {
                            const branchKey = `${group.customerKey}::${branch.label}`;
                            const branchExpanded =
                              expandedCreditBranchKeys.has(branchKey);
                            return (
                              <div key={branchKey}>
                                <button
                                  type="button"
                                  aria-expanded={branchExpanded}
                                  onClick={() => toggleCreditBranch(branchKey)}
                                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-card/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      <span className="truncate text-[13px] font-medium text-foreground">
                                        {branch.label}
                                      </span>
                                      <ChevronDown
                                        className={cn(
                                          "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                                          branchExpanded && "rotate-180"
                                        )}
                                        strokeWidth={1.6}
                                        aria-hidden="true"
                                      />
                                    </span>
                                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                      {branch.itemSummary}
                                    </span>
                                  </span>
                                  <CurrencyAmount
                                    value={branch.totalAmount}
                                    className="shrink-0 text-sm font-medium text-foreground"
                                  />
                                </button>
                                <div
                                  data-open={branchExpanded ? "true" : "false"}
                                  aria-hidden={!branchExpanded}
                                  inert={!branchExpanded}
                                  className="motion-collapsible"
                                >
                                  <div className="motion-collapsible-inner">
                                    <ul className="divide-y divide-border/50 border-t border-border/60 bg-card/40">
                                      {branch.orders.map((order) =>
                                        renderCreditOrderLine(
                                          order,
                                          customerBranches
                                        )
                                      )}
                                    </ul>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <ul className="divide-y divide-border/60">
                          {group.orders.map((order) =>
                            renderCreditOrderLine(order, customerBranches)
                          )}
                        </ul>
                      )}
                      <div className="border-t border-border/70 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => onOpenCustomerUdhari(group.customer)}
                          className="text-xs font-medium text-udhari transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          Open Khata →
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    );

}
