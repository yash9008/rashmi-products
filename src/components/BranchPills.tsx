"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { formatINR } from "@/lib/format";

export interface BranchPillsProps {
  branches: readonly string[];
  selectedBranch: string | null;
  /** Logged-today totals per branch; any branch with `> 0` shows `✓ ₹X`. */
  loggedTotals: Record<string, number>;
  onSelect: (branch: string) => void;
  /** Tighter pills for the desktop composer. */
  compact?: boolean;
  className?: string;
}

/**
 * Compact branch switcher for branch-configured Udhari customers (e.g. Yojak
 * Bhide). Branches already logged today carry a green `✓ ₹X` badge so the
 * remaining delivery run is obvious at a glance.
 */
export function BranchPills({
  branches,
  selectedBranch,
  loggedTotals,
  onSelect,
  compact = false,
  className,
}: BranchPillsProps) {
  if (branches.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="Branch"
      className={cn("flex flex-wrap items-center gap-1.5", className)}
    >
      {branches.map((branch) => {
        const active = selectedBranch === branch;
        const logged = loggedTotals[branch] ?? 0;
        return (
          <button
            key={branch}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(branch)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border font-medium transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-udhari/30 motion-reduce:transition-none",
              compact
                ? "min-h-[28px] px-2.5 text-[11px]"
                : "min-h-[40px] px-3 text-[12px]",
              active
                ? "border-udhari bg-udhari text-white shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:text-neutral-950"
                : "border-transparent bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
            )}
          >
            <span className="whitespace-nowrap">{branch}</span>
            {logged > 0 && (
              <span
                className={cn(
                  "num-tabular inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold whitespace-nowrap",
                  active
                    ? "bg-card/95 text-income"
                    : "bg-income-soft text-income"
                )}
              >
                <Check
                  className="size-2.5 shrink-0"
                  strokeWidth={2.6}
                  aria-hidden="true"
                />
                {formatINR(logged)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
