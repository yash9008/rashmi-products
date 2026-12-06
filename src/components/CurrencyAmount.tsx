import * as React from "react";
import { cn } from "cn";

const inrNumberFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 2,
});

interface CurrencyAmountProps {
  value: number;
  signed?: boolean;
  /** Force a leading minus for positive expense figures in mixed-sign tables */
  forceMinus?: boolean;
  /**
   * "hero": for large 26px–36px focal figures (refined smaller muted ₹ prefix + harmonized sign)
   * "default": for body, KPI secondary, row, table, and drawer figures (crisp legible ₹)
   */
  variant?: "default" | "hero";
  className?: string;
  symbolClassName?: string;
}

export function CurrencyAmount({
  value,
  signed = false,
  forceMinus = false,
  variant = "default",
  className,
  symbolClassName,
}: CurrencyAmountProps) {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(safe * 100) / 100;
  const isZero = Object.is(rounded, -0) || rounded === 0;
  const isNegative = !isZero && (rounded < 0 || forceMinus);
  const showPlus = !isZero && signed && rounded > 0 && !forceMinus;
  const formattedDigits = inrNumberFormatter.format(
    isZero ? 0 : Math.abs(rounded)
  );

  const isHero = variant === "hero";

  return (
    <span
      className={cn(
        "num-tabular inline-flex items-baseline whitespace-nowrap",
        className
      )}
    >
      {isNegative && (
        <span
          className={cn(
            "mr-[0.04em]",
            isHero && "text-[0.82em] font-normal opacity-80"
          )}
        >
          −
        </span>
      )}
      {showPlus && (
        <span
          className={cn(
            "mr-[0.04em]",
            isHero && "text-[0.82em] font-normal opacity-80"
          )}
        >
          +
        </span>
      )}
      <span
        className={cn(
          isHero
            ? "mr-[0.08em] text-[0.68em] font-normal opacity-75"
            : "mr-[0.05em] text-[0.9em] font-normal opacity-85",
          symbolClassName
        )}
      >
        ₹
      </span>
      <span>{formattedDigits}</span>
    </span>
  );
}
