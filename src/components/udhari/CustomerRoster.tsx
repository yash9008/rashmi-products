"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  BilledAgoCue,
  CrossTabSearchCue,
  CustomerFilterToggle,
  CustomerStatusBadge,
  MonthlyBillingBadge,
  UdhariUnpaidMonthChips,
  getCustomerInitials,
  type CustomerFilter,
} from "@/components/udhari/badges";
import { Badge } from "@/components/ui/badge";
import { formatINR, formatMonthNameShort, formatShortDate } from "@/lib/format";
import { CHANNEL_LABELS, resolvePartyChannel } from "@/lib/party-channels";
import {
  resolveUdhariBillingCycle,
  type computeUdhariCustomerSummaries,
  type UdhariCustomerViewResult,
  type UdhariMonthCohort,
  type UdhariMonthCohortSummary,
} from "@/lib/udhari";
import {
  formatUdhariBilledAgoCue,
  lookupUdhariBillCutoff,
} from "@/lib/udhari-billed-cue";
import type {
  CustomerChannel,
  PaymentMode,
  UdhariBillCutoff,
  UdhariBillingCycle,
} from "@/types/ledger";

type UdhariSummary = ReturnType<typeof computeUdhariCustomerSummaries>[number];

export interface CustomerRosterSharedProps {
  filter: CustomerFilter;
  onFilterChange: (next: CustomerFilter) => void;
  filterCounts: { pending: number; cleared: number };
  customerView: UdhariCustomerViewResult;
  filteredSummaries: UdhariSummary[];
  activeSummaryKey: string | null;
  cohorts: UdhariMonthCohortSummary;
  activeMonthCohort: UdhariMonthCohort | null;
  effectiveMonthKey: string | null;
  currentYearMonth: string;
  todayISO: string;
  selectedDate: string;
  partyChannels?: Record<string, CustomerChannel>;
  udhariPartyKeys: Set<string>;
  udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  getCustomerRowLabel: (cust: UdhariSummary) => string;
  getSmartMonthUnpaid: (cust: UdhariSummary) => number;
  renderCustomerChannel: (
    customer: string,
    options?: { tightHitArea?: boolean }
  ) => React.ReactNode;
  onOpenCustomerDetail: (cust: UdhariSummary, openPayment?: boolean) => void;
  onSelectCustomer: (customer: string | null) => void;
  onSetPaymentScope: React.Dispatch<
    React.SetStateAction<{
      key: string;
      orderId: string;
      groupLabel?: string;
      groupRemaining?: number;
    } | null>
  >;
  onSetOverpaymentConfirm: React.Dispatch<
    React.SetStateAction<{ amount: number; excess: number } | null>
  >;
  onSetPaymentOpenForKey: (key: string | null) => void;
  onSetPaymentAmount: (v: string) => void;
  onSetPaymentMode: (m: PaymentMode) => void;
  onSetPaymentDate: (d: string) => void;
  onSetPaymentNote: (n: string) => void;
  railRef?: React.RefObject<HTMLUListElement | null>;
  railMask?: string;
}

export function MobileCustomerList(props: CustomerRosterSharedProps) {
  const {
    filter, onFilterChange: setFilter, filterCounts,
    customerView, filteredSummaries, cohorts, activeMonthCohort, effectiveMonthKey,
    currentYearMonth, todayISO, partyChannels, udhariPartyKeys,
    udhariBillCutoffs, udhariBillingCycles,
    getCustomerRowLabel, onOpenCustomerDetail: openCustomerDetail,
  } = props;
  const activeMonthShort = activeMonthCohort ? formatMonthNameShort(activeMonthCohort.yearMonth) : "";
  return (
        <div className="mx-4 mb-6 flex flex-col gap-3 sm:hidden">
          <div className="rounded-xl border border-border/70 bg-surface-warm p-1.5">
            <CustomerFilterToggle
              filter={filter}
              onChange={setFilter}
              counts={filterCounts}
            />
          </div>

          {customerView.isCrossTabSearch && <CrossTabSearchCue />}

          {filteredSummaries.length === 0 ? (
            <div className="rounded-2xl border border-border/70 bg-card px-4 py-8 text-center">
              <p className="text-[13px] font-medium text-foreground">
                No matching customers
              </p>
              <p className="mx-auto mt-1 max-w-xs text-[11px] leading-4 text-muted-foreground">
                Try switching tabs or clearing the search bar.
              </p>
            </div>
          ) : (
            <ul aria-label="Customers" className="space-y-2.5">
              {filteredSummaries.map((cust) => {
                const channelLabel =
                  CHANNEL_LABELS[
                    resolvePartyChannel(
                      cust.customer,
                      partyChannels,
                      udhariPartyKeys
                    )
                  ];
                const isMonthly =
                  resolveUdhariBillingCycle(
                    cust.customer,
                    udhariBillingCycles
                  ) === "monthly";
                const monthEntry = effectiveMonthKey
                  ? (cohorts.byCustomer[cust.key]?.byMonth[effectiveMonthKey] ??
                    null)
                  : null;
                const inMonthView = Boolean(effectiveMonthKey && monthEntry);
                const monthPending =
                  inMonthView && monthEntry !== null && monthEntry.unpaid > 0;
                const otherMonthsUnpaid =
                  inMonthView && monthEntry
                    ? Math.max(0, cust.balance - monthEntry.unpaid)
                    : 0;
                const showPay = effectiveMonthKey
                  ? monthPending
                  : cust.status === "pending";
                const billedAgoCue = formatUdhariBilledAgoCue({
                  balance: effectiveMonthKey
                    ? (monthEntry?.unpaid ?? 0)
                    : cust.balance,
                  isMonthly,
                  cutoff: lookupUdhariBillCutoff(
                    udhariBillCutoffs,
                    cust.customer
                  ),
                  todayISO,
                });
                return (
                  <li key={cust.key}>
                    <div className="relative rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(22,22,20,0.025)] transition-colors hover:border-border active:bg-surface-warm dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                      {/* Full-card tap target; the Pay pill sits above it so
                          it stays independently tappable. */}
                      <button
                        type="button"
                        onClick={() => openCustomerDetail(cust)}
                        aria-label={getCustomerRowLabel(cust)}
                        title={cust.customer}
                        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                      />
                      <div className="pointer-events-none relative z-[1] flex items-center gap-3 px-3.5 py-3">
                        <span
                          aria-hidden="true"
                          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold tracking-wide text-muted-foreground ring-1 ring-border/70"
                        >
                          {getCustomerInitials(cust.customer)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] leading-5 font-semibold break-words text-foreground">
                            {cust.customer}
                          </p>
                          <p className="num-tabular mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] leading-4 text-muted-foreground">
                            <span>
                              {cust.orderCount}{" "}
                              {cust.orderCount === 1 ? "order" : "orders"}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatShortDate(cust.lastActivityDate)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{channelLabel}</span>
                            {isMonthly && <MonthlyBillingBadge />}
                          </p>
                          {inMonthView && monthEntry ? (
                            monthPending ? (
                              <p className="num-tabular mt-1 text-[11px] leading-4 font-medium text-udhari">
                                {activeMonthShort} left{" "}
                                {formatINR(monthEntry.unpaid)}
                                {otherMonthsUnpaid > 0 && (
                                  <span className="font-normal text-muted-foreground">
                                    {" "}
                                    (+ {formatINR(otherMonthsUnpaid)} other
                                    months)
                                  </span>
                                )}
                              </p>
                            ) : (
                              <p className="num-tabular mt-1 text-[11px] leading-4 font-medium text-income">
                                {activeMonthShort} cleared ✓ ·{" "}
                                {formatINR(monthEntry.cleared)}
                              </p>
                            )
                          ) : (
                            cust.status === "pending" && (
                              <UdhariUnpaidMonthChips
                                cohort={cohorts.byCustomer[cust.key]}
                                currentYearMonth={currentYearMonth}
                                className="mt-1"
                              />
                            )
                          )}
                          <BilledAgoCue cue={billedAgoCue} className="mt-1" />
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1">
                            {inMonthView && monthEntry ? (
                              monthPending ? (
                                <CurrencyAmount
                                  value={monthEntry.unpaid}
                                  className="text-[15px] leading-none font-semibold text-udhari"
                                />
                              ) : (
                                <CurrencyAmount
                                  value={0}
                                  className="text-[15px] leading-none font-semibold text-income"
                                />
                              )
                            ) : cust.status === "pending" ? (
                              <CurrencyAmount
                                value={cust.balance}
                                className="text-[15px] leading-none font-semibold text-udhari"
                              />
                            ) : cust.status === "advance" ? (
                              <span className="num-tabular text-[12px] font-semibold whitespace-nowrap text-income">
                                {formatINR(Math.abs(cust.balance))} adv
                              </span>
                            ) : (
                              <span className="flex flex-col items-end leading-tight text-income">
                                <span className="text-[11px] font-medium">
                                  Settled
                                </span>
                                <CurrencyAmount
                                  value={0}
                                  className="text-[12px] font-semibold"
                                />
                              </span>
                            )}
                            <ChevronRight
                              className="size-4 shrink-0 text-muted-foreground/70"
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                          </div>
                          {showPay && (
                            <button
                              type="button"
                              onClick={() => openCustomerDetail(cust, true)}
                              aria-label={`Pay ${
                                inMonthView && monthEntry
                                  ? formatINR(monthEntry.unpaid)
                                  : formatINR(cust.balance)
                              } for ${cust.customer}`}
                              className="pointer-events-auto relative z-10 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-primary px-3.5 text-[12px] font-semibold text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] motion-reduce:transition-none"
                            >
                              Pay
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

  );
}

export function TabletCustomerRail(props: CustomerRosterSharedProps) {
  const {
    filter, onFilterChange: setFilter, filterCounts,
    customerView, filteredSummaries, activeSummaryKey, cohorts, activeMonthCohort, effectiveMonthKey,
    currentYearMonth, todayISO, selectedDate,
    udhariBillCutoffs, udhariBillingCycles, getCustomerRowLabel,
    getSmartMonthUnpaid, renderCustomerChannel, onSelectCustomer,
    onSetPaymentScope: setPaymentScope, onSetOverpaymentConfirm: setOverpaymentConfirm,
    onSetPaymentOpenForKey: setPaymentOpenForKey,
    onSetPaymentAmount: setPaymentAmount, onSetPaymentMode: setPaymentMode,
    onSetPaymentDate: setPaymentDate, onSetPaymentNote: setPaymentNote,
    railRef, railMask,
  } = props;
  const activeSummary = activeSummaryKey ? { key: activeSummaryKey } : null;
  const activeMonthShort = activeMonthCohort ? formatMonthNameShort(activeMonthCohort.yearMonth) : "";
  return (
          <div className="hidden overflow-hidden border-b border-border/70 sm:block lg:hidden">
            <div className="border-b border-border/70 bg-surface-warm px-4 py-2.5">
              <CustomerFilterToggle
                filter={filter}
                onChange={setFilter}
                counts={filterCounts}
              />
            </div>

            {customerView.isCrossTabSearch && (
              <CrossTabSearchCue className="px-4 pt-2" />
            )}

            {filteredSummaries.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-[13px] font-medium text-foreground">
                  No matching customers
                </p>
                <p className="mx-auto mt-1 max-w-xs text-[11px] leading-4 text-muted-foreground">
                  Try switching tabs or clearing the search bar.
                </p>
              </div>
            ) : (
              <ul
                ref={railRef}
                aria-label="Customers"
                style={{
                  maskImage: railMask,
                  WebkitMaskImage: railMask,
                }}
                className="flex snap-x scroll-pl-4 gap-2.5 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {filteredSummaries.map((cust) => {
                  const isSelected = activeSummary?.key === cust.key;
                  const isMonthly =
                    resolveUdhariBillingCycle(
                      cust.customer,
                      udhariBillingCycles
                    ) === "monthly";
                  const monthEntry = effectiveMonthKey
                    ? (cohorts.byCustomer[cust.key]?.byMonth[
                        effectiveMonthKey
                      ] ?? null)
                    : null;
                  const inMonthView = Boolean(effectiveMonthKey && monthEntry);
                  const monthPending =
                    inMonthView && monthEntry !== null && monthEntry.unpaid > 0;
                  const otherMonthsUnpaid =
                    inMonthView && monthEntry
                      ? Math.max(0, cust.balance - monthEntry.unpaid)
                      : 0;
                  const showPay = effectiveMonthKey
                    ? monthPending
                    : cust.status === "pending";
                  const billedAgoCue = formatUdhariBilledAgoCue({
                    balance: effectiveMonthKey
                      ? (monthEntry?.unpaid ?? 0)
                      : cust.balance,
                    isMonthly,
                    cutoff: lookupUdhariBillCutoff(
                      udhariBillCutoffs,
                      cust.customer
                    ),
                    todayISO,
                  });
                  return (
                    <li key={cust.key} className="snap-start">
                      <div
                        className={cn(
                          "relative flex w-[200px] flex-col rounded-2xl border transition-colors",
                          isSelected
                            ? "border-primary-soft-border bg-primary-soft/80"
                            : "border-border/80 bg-card hover:border-border hover:bg-surface-warm"
                        )}
                      >
                        {/* Full-card selection target; the channel tag below
                            sits above it so it stays independently tappable. */}
                        <button
                          type="button"
                          onClick={() => {
                            setOverpaymentConfirm(null);
                            setPaymentScope(null);
                            onSelectCustomer(cust.customer);
                          }}
                          aria-current={isSelected ? "true" : undefined}
                          aria-label={getCustomerRowLabel(cust)}
                          title={cust.customer}
                          className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                        />
                        <div className="pointer-events-none relative z-[1] flex flex-1 flex-col gap-2 px-3.5 py-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-wide transition-colors",
                                isSelected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground ring-1 ring-border/70"
                              )}
                            >
                              {getCustomerInitials(cust.customer)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[13px] leading-4",
                                  isSelected
                                    ? "font-semibold text-foreground"
                                    : "font-medium text-body-ink"
                                )}
                              >
                                {cust.customer}
                              </span>
                              <span className="num-tabular mt-0.5 block truncate text-[10px] leading-4 text-muted-foreground">
                                {cust.orderCount}{" "}
                                {cust.orderCount === 1 ? "order" : "orders"} ·{" "}
                                {formatShortDate(cust.lastActivityDate)}
                              </span>
                            </span>
                            <span className="relative z-10 inline-flex shrink-0 items-center gap-1">
                              {isMonthly && <MonthlyBillingBadge />}
                              {renderCustomerChannel(cust.customer)}
                            </span>
                          </div>
                          {inMonthView && monthEntry ? (
                            monthPending ? (
                              <span className="num-tabular text-[10px] leading-4 font-medium text-udhari">
                                {activeMonthShort} left{" "}
                                {formatINR(monthEntry.unpaid)}
                                {otherMonthsUnpaid > 0 && (
                                  <span className="font-normal text-muted-foreground">
                                    {" "}
                                    (+ {formatINR(otherMonthsUnpaid)} other
                                    months)
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="num-tabular text-[10px] leading-4 font-medium text-income">
                                {activeMonthShort} cleared ✓ ·{" "}
                                {formatINR(monthEntry.cleared)}
                              </span>
                            )
                          ) : (
                            cust.status === "pending" && (
                              <UdhariUnpaidMonthChips
                                cohort={cohorts.byCustomer[cust.key]}
                                currentYearMonth={currentYearMonth}
                              />
                            )
                          )}
                          <BilledAgoCue cue={billedAgoCue} />
                          <span className="mt-auto flex items-center justify-between gap-2 pt-0.5">
                            {showPay ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOverpaymentConfirm(null);
                                  setPaymentScope(null);
                                  onSelectCustomer(cust.customer);
                                  const smartAmt = getSmartMonthUnpaid(cust);
                                  setPaymentOpenForKey(cust.key);
                                  setPaymentAmount(
                                    String(
                                      smartAmt > 0 ? smartAmt : cust.balance
                                    )
                                  );
                                  setPaymentMode("cash");
                                  setPaymentDate(todayISO || selectedDate);
                                  setPaymentNote("");
                                  setTimeout(() => {
                                    document
                                      .getElementById("udhari-payment-form")
                                      ?.scrollIntoView({
                                        behavior: "smooth",
                                        block: "center",
                                      });
                                  }, 80);
                                }}
                                className="pointer-events-auto relative z-10 inline-flex h-11 min-w-11 items-center justify-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] motion-reduce:transition-none"
                              >
                                Pay
                              </button>
                            ) : inMonthView ? (
                              <Badge
                                variant="secondary"
                                className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                              >
                                Cleared
                              </Badge>
                            ) : (
                              <CustomerStatusBadge status={cust.status} />
                            )}
                            {inMonthView && monthEntry ? (
                              monthPending ? (
                                <CurrencyAmount
                                  value={monthEntry.unpaid}
                                  className="text-right text-[13px] font-semibold text-udhari"
                                />
                              ) : (
                                <CurrencyAmount
                                  value={0}
                                  className="text-right text-[13px] font-semibold text-income"
                                />
                              )
                            ) : cust.status === "pending" ? (
                              <CurrencyAmount
                                value={cust.balance}
                                className="text-right text-[13px] font-semibold text-udhari"
                              />
                            ) : cust.status === "advance" ? (
                              <span className="num-tabular text-[12px] font-semibold text-income">
                                {formatINR(Math.abs(cust.balance))} adv
                              </span>
                            ) : (
                              <CurrencyAmount
                                value={0}
                                className="text-[12px] font-medium text-muted-foreground"
                              />
                            )}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

  );
}

export function DesktopCustomerRoster(props: CustomerRosterSharedProps) {
  const {
    filter, onFilterChange: setFilter, filterCounts,
    customerView, filteredSummaries, activeSummaryKey, cohorts, activeMonthCohort, effectiveMonthKey,
    currentYearMonth, todayISO, udhariBillCutoffs, udhariBillingCycles,
    getCustomerRowLabel, renderCustomerChannel, onSelectCustomer,
    onSetPaymentScope: setPaymentScope, onSetOverpaymentConfirm: setOverpaymentConfirm,
  } = props;
  const activeSummary = activeSummaryKey ? { key: activeSummaryKey } : null;
  const activeMonthShort = activeMonthCohort ? formatMonthNameShort(activeMonthCohort.yearMonth) : "";
  return (
          <aside
            aria-label="Udhari customers"
            className="hidden min-h-0 flex-col bg-card lg:flex"
          >
            <div className="border-b border-border/70 bg-surface-warm px-4 py-3">
              <CustomerFilterToggle
                filter={filter}
                onChange={setFilter}
                counts={filterCounts}
              />
            </div>

            {customerView.isCrossTabSearch && (
              <CrossTabSearchCue className="px-4 pt-2 pb-1" />
            )}

            <div className="flex-1 overflow-y-auto">
              {filteredSummaries.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-14 text-center">
                  <p className="text-sm font-medium text-foreground">
                    No matching customers
                  </p>
                  <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                    Try switching tabs or clearing the search bar.
                  </p>
                </div>
              ) : (
                <ul className="flex flex-col divide-y divide-border/70">
                  {filteredSummaries.map((cust) => {
                    const isSelected = activeSummary?.key === cust.key;
                    const isMonthly =
                      resolveUdhariBillingCycle(
                        cust.customer,
                        udhariBillingCycles
                      ) === "monthly";
                    const monthEntry = effectiveMonthKey
                      ? (cohorts.byCustomer[cust.key]?.byMonth[
                          effectiveMonthKey
                        ] ?? null)
                      : null;
                    const inMonthView = Boolean(
                      effectiveMonthKey && monthEntry
                    );
                    const monthPending =
                      inMonthView &&
                      monthEntry !== null &&
                      monthEntry.unpaid > 0;
                    const otherMonthsUnpaid =
                      inMonthView && monthEntry
                        ? Math.max(0, cust.balance - monthEntry.unpaid)
                        : 0;
                    const billedAgoCue = formatUdhariBilledAgoCue({
                      balance: effectiveMonthKey
                        ? (monthEntry?.unpaid ?? 0)
                        : cust.balance,
                      isMonthly,
                      cutoff: lookupUdhariBillCutoff(
                        udhariBillCutoffs,
                        cust.customer
                      ),
                      todayISO,
                    });
                    return (
                      <li key={cust.key} className="relative">
                        <div
                          className={cn(
                            "relative flex items-center transition-colors",
                            isSelected
                              ? "bg-primary-soft/80"
                              : "hover:bg-surface-warm"
                          )}
                        >
                          {/* Stretched selection target: the whole row selects
                              the khata, while the channel tag in the metadata
                              row sits above it as its own button. */}
                          <button
                            type="button"
                            onClick={() => {
                              setOverpaymentConfirm(null);
                              setPaymentScope(null);
                              onSelectCustomer(cust.customer);
                            }}
                            aria-current={isSelected ? "true" : undefined}
                            aria-label={getCustomerRowLabel(cust)}
                            title={cust.customer}
                            className="absolute inset-0 z-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                          />
                          <div className="pointer-events-none relative z-[1] flex min-w-0 flex-1 items-center gap-2.5 px-3 py-3 xl:gap-3 xl:px-4">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-wide transition-colors xl:size-9",
                                isSelected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground ring-1 ring-border/70"
                              )}
                            >
                              {getCustomerInitials(cust.customer)}
                            </span>

                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[13px] leading-5",
                                  isSelected
                                    ? "font-semibold text-foreground"
                                    : "font-medium text-body-ink"
                                )}
                              >
                                {cust.customer}
                              </span>
                              <span className="num-tabular mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
                                <span className="whitespace-nowrap">
                                  {cust.orderCount}{" "}
                                  {cust.orderCount === 1 ? "order" : "orders"} ·{" "}
                                  {formatShortDate(cust.lastActivityDate)}
                                </span>
                                <span className="relative z-10 inline-flex shrink-0 items-center gap-1">
                                  {isMonthly && <MonthlyBillingBadge />}
                                  {renderCustomerChannel(cust.customer, {
                                    tightHitArea: true,
                                  })}
                                </span>
                              </span>
                              {inMonthView && monthEntry ? (
                                monthPending ? (
                                  <span className="num-tabular mt-1 block text-[10px] leading-4 font-medium text-udhari">
                                    {activeMonthShort} left{" "}
                                    {formatINR(monthEntry.unpaid)}
                                    {otherMonthsUnpaid > 0 && (
                                      <span className="font-normal text-muted-foreground">
                                        {" "}
                                        (+ {formatINR(otherMonthsUnpaid)}{" "}
                                        other months)
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="num-tabular mt-1 block whitespace-nowrap text-[10px] leading-4 font-medium text-income">
                                    {activeMonthShort} cleared ✓ ·{" "}
                                    {formatINR(monthEntry.cleared)}
                                  </span>
                                )
                              ) : (
                                cust.status === "pending" && (
                                  <UdhariUnpaidMonthChips
                                    cohort={cohorts.byCustomer[cust.key]}
                                    currentYearMonth={currentYearMonth}
                                    className="mt-1"
                                  />
                                )
                              )}
                              <BilledAgoCue
                                cue={billedAgoCue}
                                className="mt-1"
                              />
                            </span>

                            <span className="min-w-[64px] shrink-0 text-right">
                              {inMonthView && monthEntry ? (
                                monthPending ? (
                                  <CurrencyAmount
                                    value={monthEntry.unpaid}
                                    className="text-[13px] font-semibold text-udhari"
                                  />
                                ) : (
                                  <CurrencyAmount
                                    value={0}
                                    className="text-[13px] font-semibold text-income"
                                  />
                                )
                              ) : cust.status === "pending" ? (
                                <CurrencyAmount
                                  value={cust.balance}
                                  className="text-[13px] font-semibold text-udhari"
                                />
                              ) : cust.status === "advance" ? (
                                <span className="num-tabular text-[11px] font-medium text-income">
                                  {formatINR(Math.abs(cust.balance))} adv
                                </span>
                              ) : (
                                <Badge
                                  variant="secondary"
                                  className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                                >
                                  Paid
                                </Badge>
                              )}
                            </span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

  );
}