"use client";

import * as React from "react";
import { AlertCircle, Check, Plus, X } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatINR } from "@/lib/format";
import type { computeUdhariCustomerSummaries } from "@/lib/udhari";
import type { PaymentMode } from "@/types/ledger";

type UdhariSummary = ReturnType<typeof computeUdhariCustomerSummaries>[number];

export interface PaymentBarProps {
  activeSummary: UdhariSummary;
  scopedOrderItem: UdhariSummary["timeline"][number] | null;
  scopedScopeLabel: string | null;
  scopedLeftAmount: number;
  smartMonthUnpaid: number;
  fullPaymentTarget: number;
  activeMonthShort: string;
  todayISO: string;
  paymentAmount: string;
  onChangePaymentAmount: (v: string) => void;
  paymentMode: PaymentMode;
  onChangePaymentMode: (m: PaymentMode) => void;
  paymentDate: string;
  onChangePaymentDate: (d: string) => void;
  paymentNote: string;
  onChangePaymentNote: (n: string) => void;
  overpaymentConfirm: { amount: number; excess: number } | null;
  onSetOverpaymentConfirm: React.Dispatch<
    React.SetStateAction<{ amount: number; excess: number } | null>
  >;
  onCommitPayment: (amount: number) => void;
  onSwitchToOnAccountScope: () => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function PaymentBar({
  activeSummary,
  scopedOrderItem,
  scopedScopeLabel,
  scopedLeftAmount,
  smartMonthUnpaid,
  fullPaymentTarget,
  activeMonthShort,
  todayISO,
  paymentAmount,
  onChangePaymentAmount: setPaymentAmount,
  paymentMode,
  onChangePaymentMode: setPaymentMode,
  paymentDate,
  onChangePaymentDate: setPaymentDate,
  paymentNote,
  onChangePaymentNote: setPaymentNote,
  overpaymentConfirm,
  onSetOverpaymentConfirm: setOverpaymentConfirm,
  onCommitPayment: commitPayment,
  onSwitchToOnAccountScope: switchToOnAccountScope,
  onClose: closePaymentBar,
  onSubmit: handlePaymentSubmit,
}: PaymentBarProps) {
  return (
                    <form
                      id="udhari-payment-form"
                      onSubmit={handlePaymentSubmit}
                      className="motion-panel-enter mt-3.5 rounded-lg border border-border/80 bg-surface-warm/70 p-3 sm:p-3.5 dark:bg-background/35"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                        <span className="metric-label">Record payment</span>
                        {scopedOrderItem ? (
                          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-[11px] leading-4 text-muted-foreground">
                            <Badge
                              variant="outline"
                              title={`For: ${scopedScopeLabel ?? ""}`}
                              className="h-5 max-w-full min-w-0 overflow-hidden border-udhari/35 bg-udhari-soft px-1.5 text-[10px] font-medium text-udhari"
                            >
                              <span className="block truncate">
                                For: {scopedScopeLabel}
                              </span>
                            </Badge>
                            <span className="num-tabular whitespace-nowrap">
                              {formatINR(scopedLeftAmount)} left
                            </span>
                            <button
                              type="button"
                              onClick={switchToOnAccountScope}
                              aria-label="Switch to on-account lump sum"
                              className="font-medium whitespace-nowrap text-primary hover:underline hover:underline-offset-2"
                            >
                              On account
                            </button>
                          </div>
                        ) : (
                          <span className="min-w-0 text-[11px] leading-4 text-muted-foreground">
                            On account — settles the oldest unpaid order first.
                          </span>
                        )}
                      </div>

                      {(smartMonthUnpaid > 0 && !scopedOrderItem) ||
                      fullPaymentTarget > 0 ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {smartMonthUnpaid > 0 && !scopedOrderItem && (
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentAmount(String(smartMonthUnpaid));
                                setOverpaymentConfirm(null);
                              }}
                              className={cn(
                                "inline-flex min-h-[44px] items-center rounded-full border px-3 text-[11px] font-semibold whitespace-nowrap transition-colors sm:min-h-7",
                                Number(paymentAmount) === smartMonthUnpaid
                                  ? "border-udhari bg-udhari-soft text-udhari"
                                  : "border-udhari/35 bg-udhari-soft/70 text-udhari hover:bg-udhari-soft"
                              )}
                            >
                              Clear {activeMonthShort} (
                              {formatINR(smartMonthUnpaid)})
                            </button>
                          )}
                          {fullPaymentTarget > 0 &&
                            (smartMonthUnpaid > 0 && !scopedOrderItem ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentAmount(String(fullPaymentTarget));
                                  setOverpaymentConfirm(null);
                                }}
                                className={cn(
                                  "inline-flex min-h-[44px] items-center rounded-full border px-3 text-[11px] font-medium whitespace-nowrap transition-colors sm:min-h-7",
                                  Number(paymentAmount) === fullPaymentTarget
                                    ? "border-primary/30 bg-primary-soft text-primary"
                                    : "border-border bg-card text-primary hover:bg-primary-soft"
                                )}
                              >
                                Full ({formatINR(fullPaymentTarget)})
                              </button>
                            ) : (
                              Number(paymentAmount) !== fullPaymentTarget && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentAmount(String(fullPaymentTarget))
                                  }
                                  className="inline-flex min-h-[44px] items-center px-2 text-[11px] font-medium whitespace-nowrap text-primary hover:underline hover:underline-offset-2 sm:min-h-7"
                                >
                                  Full ({formatINR(fullPaymentTarget)})
                                </button>
                              )
                            ))}
                        </div>
                      ) : null}

                      <div className="mt-2.5 grid grid-cols-2 gap-2.5 lg:grid-cols-[176px_auto_146px_minmax(0,1fr)] lg:items-end">
                        <div className="col-span-2 space-y-1 lg:col-span-1">
                          <label
                            htmlFor="udhari-pay-amount"
                            className="block text-[11px] font-medium text-muted-foreground"
                          >
                            Amount
                          </label>
                          <div className="relative">
                            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                              ₹
                            </span>
                            <Input
                              id="udhari-pay-amount"
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={paymentAmount}
                              onChange={(e) => {
                                setPaymentAmount(e.target.value);
                                setOverpaymentConfirm(null);
                              }}
                              placeholder="0"
                              className="num-tabular h-11 bg-card pl-6 text-right text-base font-semibold sm:h-9 sm:text-[15px]"
                              autoFocus
                            />
                          </div>
                        </div>

                        <div className="col-span-1 space-y-1">
                          <span className="block text-[11px] font-medium text-muted-foreground">
                            Mode
                          </span>
                          <ToggleGroup
                            value={[paymentMode]}
                            onValueChange={(vals) => {
                              const next = vals[vals.length - 1];
                              if (next === "cash" || next === "upi")
                                setPaymentMode(next);
                            }}
                            spacing={0}
                            className="rounded-lg bg-muted p-0.5 dark:bg-background"
                            aria-label="Payment mode"
                          >
                            <ToggleGroupItem
                              value="cash"
                              className="h-11 rounded-md border-0 px-2.5 text-[13px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-8 sm:text-xs"
                            >
                              Cash
                            </ToggleGroupItem>
                            <ToggleGroupItem
                              value="upi"
                              className="h-11 rounded-md border-0 px-2.5 text-[13px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-8 sm:text-xs"
                            >
                              UPI / GPay
                            </ToggleGroupItem>
                          </ToggleGroup>
                        </div>

                        <div className="col-span-1 space-y-1 lg:w-[146px]">
                          <label
                            htmlFor="udhari-pay-date"
                            className="block text-[11px] font-medium text-muted-foreground"
                          >
                            Date
                          </label>
                          <Input
                            id="udhari-pay-date"
                            type="date"
                            value={paymentDate}
                            max={todayISO || undefined}
                            onChange={(e) =>
                              setPaymentDate(
                                todayISO && e.target.value > todayISO
                                  ? todayISO
                                  : e.target.value
                              )
                            }
                            className="h-11 bg-card text-base sm:h-9 sm:text-xs"
                          />
                        </div>

                        <div className="col-span-2 space-y-1 lg:col-span-1">
                          <label
                            htmlFor="udhari-pay-note"
                            className="block text-[11px] font-medium text-muted-foreground"
                          >
                            Note
                          </label>
                          <Input
                            id="udhari-pay-note"
                            value={paymentNote}
                            onChange={(e) => setPaymentNote(e.target.value)}
                            placeholder="Optional note..."
                            className="h-11 bg-card text-base sm:h-9 sm:text-xs"
                          />
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={closePaymentBar}
                          className="h-11 text-xs font-medium text-muted-foreground sm:h-8"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          className="h-11 flex-1 px-3 text-[13px] font-semibold sm:h-8 sm:flex-none sm:text-xs sm:font-medium"
                        >
                          <Check data-icon="inline-start" />
                          <span>Save Payment</span>
                        </Button>
                      </div>

                      {overpaymentConfirm && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-udhari/35 bg-udhari-soft px-3 py-2.5">
                          <span className="num-tabular min-w-0 flex-1 text-[11px] leading-4 text-foreground">
                            {formatINR(overpaymentConfirm.amount)} exceeds
                            balance due ({formatINR(activeSummary.balance)}) by{" "}
                            {formatINR(overpaymentConfirm.excess)} advance.
                          </span>
                          <div className="flex items-center gap-1.5">
                            {activeSummary.balance > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-11 border-udhari/35 bg-card px-3 text-xs sm:h-7 sm:px-2.5 sm:text-[11px]"
                                onClick={() => {
                                  setPaymentAmount(
                                    String(activeSummary.balance)
                                  );
                                  setOverpaymentConfirm(null);
                                }}
                              >
                                Use Exact ({formatINR(activeSummary.balance)})
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              className="h-11 px-3 text-xs sm:h-7 sm:px-2.5 sm:text-[11px]"
                              onClick={() =>
                                commitPayment(overpaymentConfirm.amount)
                              }
                            >
                              Confirm Advance
                            </Button>
                          </div>
                        </div>
                      )}
                    </form>

  );
}
