"use client";

import * as React from "react";
import { ArrowLeftRight, Wallet } from "lucide-react";
import { cn } from "cn";
import { ChangeGivenCard } from "@/components/ChangeGivenCard";
import { parseNumericInput } from "@/components/mobile-cashbook-helpers";
import { computeChangeFromReceived } from "@/lib/change-given";
import type { ChangeReimburseMode, EntryType, PaymentMode } from "@/types/ledger";

interface SettlementAdjustmentFieldsProps {
  entryType: EntryType;
  mode: PaymentMode;
  handledBy: string | null;
  amount: number;
  changeOpen: boolean;
  customerGaveRaw: string;
  changeGivenMode: PaymentMode;
  changeReimburseMode: ChangeReimburseMode;
  personalUpiExpense: boolean;
  onToggleChange: () => void;
  onChangeCustomerGaveRaw: (value: string) => void;
  onChangeGivenMode: (mode: PaymentMode) => void;
  onChangeReimburseMode: (mode: ChangeReimburseMode) => void;
  /** Edit flows: inline `Pocket of` picker inside the change card. */
  onChangeHandledBy?: (profileId: string | null) => void;
  onTogglePersonalUpiExpense: () => void;
  /** Hide the toggle for host layouts that park it in their own meta row. */
  showToggle?: boolean;
  /** Desktop-density card; false for touch-first phone rows. */
  compact?: boolean;
  /** Cap quick chips on tight phone rows. */
  maxChips?: number;
}

/**
 * Delivery Person Settlement controls.
 *
 * Cash income: `+ Change given` opens the compact `Customer gave (₹)` card
 * (change derived from the bill; `Paid change by` Cash | UPI; for a tagged
 * profile `Get ₹X back` From pouch | Via GPay). Untagged Pouch entries show a
 * quiet note explaining the box/UPI effect instead of a reimbursement toggle.
 * UPI expense: a single `Paid from own UPI (reimburse)` toggle, default OFF.
 */
export function SettlementAdjustmentFields({
  entryType,
  mode,
  handledBy,
  amount,
  changeOpen,
  customerGaveRaw,
  changeGivenMode,
  changeReimburseMode,
  personalUpiExpense,
  onToggleChange,
  onChangeCustomerGaveRaw,
  onChangeGivenMode,
  onChangeReimburseMode,
  onChangeHandledBy,
  onTogglePersonalUpiExpense,
  showToggle = true,
  compact = false,
  maxChips = 3,
}: SettlementAdjustmentFieldsProps) {
  const isIncome = entryType === "income";
  const isCashIncome = isIncome && mode === "cash";
  const hasProfile = handledBy !== null;
  const billAmount = Math.round(Math.max(0, amount) * 100) / 100;
  const parsedCustomerGave = parseNumericInput(customerGaveRaw);
  const changeValue =
    isCashIncome && changeOpen && parsedCustomerGave !== null
      ? computeChangeFromReceived(billAmount, parsedCustomerGave)
      : undefined;
  const canPersonalUpiExpense = !isIncome && mode === "upi" && hasProfile;

  if (isCashIncome) {
    return (
      <div className="flex flex-col gap-1.5">
        {showToggle && !changeOpen && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={false}
              onClick={onToggleChange}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-input bg-card px-2.5 text-xs font-medium whitespace-nowrap text-body-ink transition-colors hover:border-primary/40 hover:bg-surface-warm sm:h-7"
            >
              <ArrowLeftRight
                className="size-3 shrink-0"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>+ Change given</span>
            </button>
          </div>
        )}
        {changeOpen && (
          <ChangeGivenCard
            billAmount={billAmount}
            customerGaveRaw={customerGaveRaw}
            onChangeCustomerGaveRaw={onChangeCustomerGaveRaw}
            changeValue={changeValue}
            changeGivenMode={changeGivenMode}
            onChangeGivenMode={onChangeGivenMode}
            changeReimburseMode={changeReimburseMode}
            onChangeReimburseMode={onChangeReimburseMode}
            handledBy={handledBy}
            onChangeHandledBy={onChangeHandledBy}
            onClose={onToggleChange}
            compact={compact}
            maxChips={maxChips}
          />
        )}
      </div>
    );
  }

  if (canPersonalUpiExpense && showToggle) {
    return (
      <button
        type="button"
        aria-pressed={personalUpiExpense}
        onClick={onTogglePersonalUpiExpense}
        className={cn(
          "inline-flex h-9 w-fit items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors sm:h-7",
          personalUpiExpense
            ? "border-udhari/40 bg-udhari-soft text-udhari"
            : "border-input bg-card text-body-ink hover:border-primary/40 hover:bg-surface-warm"
        )}
      >
        <Wallet className="size-3 shrink-0" strokeWidth={1.6} aria-hidden="true" />
        <span>Paid from own UPI (reimburse)</span>
        <span
          className={cn(
            "rounded-full border px-1.5 py-0.5 text-[10px] leading-none",
            personalUpiExpense
              ? "border-udhari/40 bg-card font-semibold"
              : "border-border bg-card text-muted-foreground"
          )}
        >
          {personalUpiExpense ? "ON" : "OFF"}
        </span>
      </button>
    );
  }

  return null;
}
