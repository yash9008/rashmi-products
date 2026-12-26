"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "cn";
import { ByProfilePill } from "@/components/Profiles";
import { parseNumericInput } from "@/components/mobile-cashbook-helpers";
import { getCustomerGaveQuickChips } from "@/lib/change-given";
import { formatINR } from "@/lib/format";
import type { ChangeReimburseMode, PaymentMode } from "@/types/ledger";

interface ChangeGivenCardProps {
  billAmount: number;
  /** Raw text in the `Customer gave (₹)` input. */
  customerGaveRaw: string;
  onChangeCustomerGaveRaw: (raw: string) => void;
  /** Derived change handed back; `undefined` when underpaid or invalid. */
  changeValue: number | undefined;
  changeGivenMode: PaymentMode;
  onChangeGivenMode: (mode: PaymentMode) => void;
  changeReimburseMode: ChangeReimburseMode;
  onChangeReimburseMode: (mode: ChangeReimburseMode) => void;
  /** Profile id of the person giving change, or `null` for untagged Pouch. */
  handledBy: string | null;
  /** Edit flows render an inline `Pocket of` selector inside the card. */
  onChangeHandledBy?: (profileId: string | null) => void;
  /** Closes the card and clears the entered customer-gave amount. */
  onClose: () => void;
  /** Desktop-density card vs touch-density phone card. */
  compact?: boolean;
  /** Cap quick chips on tight phone rows (default 3). */
  maxChips?: number;
}

function ChangeSegmented<T extends string>({
  value,
  options,
  onChange,
  compact,
  ariaLabel,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  compact: boolean;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background"
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-md font-medium whitespace-nowrap transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
              compact ? "h-6 px-2 text-[11px]" : "h-8 px-2.5 text-[12px]",
              active
                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Single compact "Customer gave (₹)" card shared by the phone entry sheet and
 * the desktop composer / edit forms. Shows the derived change pill, 1-tap
 * quick round-up chips, and single-line `Paid change by` / `Get ₹X back` rows
 * (plus an inline `Pocket of` picker when editing an entry).
 */
export function ChangeGivenCard({
  billAmount,
  customerGaveRaw,
  onChangeCustomerGaveRaw,
  changeValue,
  changeGivenMode,
  onChangeGivenMode,
  changeReimburseMode,
  onChangeReimburseMode,
  handledBy,
  onChangeHandledBy,
  onClose,
  compact = false,
  maxChips = 3,
}: ChangeGivenCardProps) {
  const parsedCustomerGave = parseNumericInput(customerGaveRaw);
  const underpaid =
    parsedCustomerGave !== null &&
    parsedCustomerGave > 0 &&
    parsedCustomerGave <= billAmount;
  const chips = getCustomerGaveQuickChips(billAmount).slice(
    0,
    Math.max(1, maxChips)
  );
  const hasProfile = handledBy !== null;
  const shopGave =
    Math.round((billAmount + (changeValue ?? 0)) * 100) / 100;

  const labelClass =
    "text-[10px] leading-none font-semibold tracking-[0.06em] text-muted-foreground uppercase";

  return (
    <div
      className={cn(
        "rounded-xl border border-primary/35 bg-primary-soft/35",
        compact ? "p-2" : "p-2.5"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={labelClass}>Customer gave (₹)</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {changeValue !== undefined && (
            <span className="num-tabular inline-flex items-center rounded-full border border-income/25 bg-income-soft px-2 py-0.5 text-[11px] leading-none font-semibold text-income">
              Change {formatINR(changeValue)}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Clear and close change given"
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-card hover:text-foreground active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
              compact ? "size-6" : "size-8"
            )}
          >
            <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-1.5">
        <label
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-input bg-card px-2.5 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15",
            compact ? "h-7" : "h-10"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "font-semibold text-muted-foreground",
              compact ? "text-[13px]" : "text-[15px]"
            )}
          >
            ₹
          </span>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={customerGaveRaw}
            onChange={(e) => onChangeCustomerGaveRaw(e.target.value)}
            placeholder="500"
            aria-label="Customer gave in rupees"
            className={cn(
              "num-tabular h-full min-w-0 flex-1 bg-transparent text-right font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
              compact ? "text-xs" : "text-base"
            )}
          />
        </label>
        <div
          role="group"
          aria-label="Quick customer gave amounts"
          className="flex shrink-0 items-center gap-1"
        >
          {chips.map((chip) => {
            const active = parsedCustomerGave === chip;
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeCustomerGaveRaw(String(chip))}
                className={cn(
                  "num-tabular inline-flex shrink-0 items-center justify-center rounded-full border font-medium whitespace-nowrap transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none",
                  compact
                    ? "h-6 px-2 text-[11px]"
                    : "h-8 px-2.5 text-[12px]",
                  active
                    ? "border-primary bg-primary-soft font-semibold text-primary"
                    : "border-input bg-card text-body-ink hover:border-primary/40 hover:text-foreground"
                )}
              >
                ₹{chip}
              </button>
            );
          })}
        </div>
      </div>

      {underpaid && (
        <p className="num-tabular mt-1 text-[11px] leading-tight text-muted-foreground">
          Enter an amount above {formatINR(billAmount)}
        </p>
      )}

      {changeValue !== undefined && (
        <div className="mt-2 flex flex-col gap-1.5">
          {onChangeHandledBy && (
            <div className="flex items-center justify-between gap-2">
              <span className={labelClass}>Pocket of</span>
              <ByProfilePill
                valueId={handledBy}
                onChange={onChangeHandledBy}
                allowUnassigned
                compact
                mode="cash"
                entryType="income"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className={labelClass}>Paid change by</span>
            <ChangeSegmented
              value={changeGivenMode}
              onChange={onChangeGivenMode}
              compact={compact}
              ariaLabel="Paid change by"
              options={[
                { value: "cash", label: "Cash" },
                { value: "upi", label: "UPI" },
              ]}
            />
          </div>

          {hasProfile ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className={cn(labelClass, "num-tabular")}>
                  Get {formatINR(changeValue)} back
                </span>
                <ChangeSegmented
                  value={changeReimburseMode}
                  onChange={onChangeReimburseMode}
                  compact={compact}
                  ariaLabel="Reimbursement mode"
                  options={[
                    { value: "pouch", label: "From pouch" },
                    { value: "upi", label: "Via GPay" },
                  ]}
                />
              </div>
              <p className="num-tabular text-[11px] leading-tight text-muted-foreground">
                {changeReimburseMode === "pouch"
                  ? `Drop ${formatINR(shopGave)}, take ${formatINR(changeValue)} back → Pouch +${formatINR(billAmount)}`
                  : `Drop full ${formatINR(shopGave)} in pouch, GPay back ${formatINR(changeValue)}`}
              </p>
            </>
          ) : (
            <p className="num-tabular text-[11px] leading-tight text-muted-foreground">
              {changeGivenMode === "upi"
                ? `Business UPI sent ${formatINR(changeValue)}: Pouch +${formatINR(shopGave)} · UPI −${formatINR(changeValue)} (no one to reimburse)`
                : `Cash change came from the box: Pouch +${formatINR(billAmount)} (no one to reimburse)`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
