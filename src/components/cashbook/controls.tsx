"use client";

import * as React from "react";
import { cn } from "cn";
import { ToggleGroupItem } from "@/components/ui/toggle-group";
import { SlidingToggleGroup } from "@/components/ui/sliding-segmented";
import { CHANNEL_LABELS } from "@/lib/party-channels";
import type { CustomerChannel, PaymentMode } from "@/types/ledger";
import type { IncomeMode } from "@/components/cashbook/types";

export interface PartyChannelControls {
  /** Explicit overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised keys of every Udhari account — they resolve `Shop` by default. */
  udhariPartyKeys?: Set<string>;
  /** Persists one party's channel through the page's sync mutation. */
  onSetPartyChannel?: (party: string, channel: CustomerChannel) => void;
}

/**
 * One channel map for every ledger on screen.
 *
 * Channel state travels through context rather than props because other
 * modules (Udhari sheets, Statements surfaces) mount this workspace without
 * owning the store; a single provider in the page keeps the Cashbook, Udhari
 * and Statements reading the same overrides.
 */
export const PartyChannelContext = React.createContext<PartyChannelControls>(
  {}
);

export function usePartyChannelControls(): PartyChannelControls {
  return React.useContext(PartyChannelContext);
}

/**
 * Compact `Shop | Direct` segmented control (DESIGN.md: `--muted` track,
 * `p-0.5`, `--radius-sm` inner items, one active segment on `--card`).
 */
const SEGMENT_ITEM_CLASS =
  "h-6 rounded-[6px] border-0 px-1.5 text-[11px] font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.08)] active:scale-[0.98]";

export function ChannelToggle({
  channel,
  onChange,
  ariaLabel = "Party channel",
  className,
  itemClassName,
}: {
  channel: CustomerChannel;
  onChange: (next: CustomerChannel) => void;
  ariaLabel?: string;
  className?: string;
  /** Extra classes for each segment — the composer passes touch-sized mobile rules. */
  itemClassName?: string;
}) {
  return (
    <SlidingToggleGroup
      value={[channel]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "wholesale" || next === "direct") onChange(next);
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="wholesale"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        {CHANNEL_LABELS.wholesale}
      </ToggleGroupItem>
      <ToggleGroupItem
        value="direct"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        {CHANNEL_LABELS.direct}
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );
}

/**
 * Compact `Cash | UPI` segmented control, matching `ChannelToggle`'s visual
 * spec exactly (`--muted` track, `p-0.5`, `--radius-sm` items, `h-6`,
 * `text-[11px]`) so a mixed ledger's two toggles read as one control family.
 */
export function PaymentModeToggle({
  mode,
  onChange,
  ariaLabel = "Payment mode",
  className,
  itemClassName,
}: {
  mode: PaymentMode;
  onChange: (next: PaymentMode) => void;
  ariaLabel?: string;
  className?: string;
  /** Extra classes for each segment — the composer passes touch-sized mobile rules. */
  itemClassName?: string;
}) {
  return (
    <SlidingToggleGroup
      value={[mode]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "cash" || next === "upi") onChange(next);
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="cash"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        Cash
      </ToggleGroupItem>
      <ToggleGroupItem
        value="upi"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        UPI
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );
}

/** Income payment modes: Cash, UPI, or native Udhari (credit order). */

/**
 * Compact `Cash | UPI | Udhari` segmented control for the income composer,
 * matching `PaymentModeToggle`'s visual spec.
 */
export function IncomeModeToggle({
  mode,
  onChange,
  ariaLabel = "Income payment mode",
  className,
  itemClassName,
}: {
  mode: IncomeMode;
  onChange: (next: IncomeMode) => void;
  ariaLabel?: string;
  className?: string;
  /** Extra classes for each segment — the composer passes touch-sized mobile rules. */
  itemClassName?: string;
}) {
  return (
    <SlidingToggleGroup
      value={[mode]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "cash" || next === "upi" || next === "udhari") {
          onChange(next);
        }
      }}
      spacing={0}
      className={cn(
        "shrink-0 rounded-lg bg-muted p-0.5 dark:bg-background",
        className
      )}
      aria-label={ariaLabel}
    >
      <ToggleGroupItem
        value="cash"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        Cash
      </ToggleGroupItem>
      <ToggleGroupItem
        value="upi"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        UPI
      </ToggleGroupItem>
      <ToggleGroupItem
        value="udhari"
        className={cn(SEGMENT_ITEM_CLASS, itemClassName)}
      >
        Udhari
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );
}

export function UpiBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-primary-soft-border bg-primary-soft px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-primary",
        className
      )}
    >
      UPI
    </span>
  );
}

/**
 * Subtle clickable `Shop` / `Direct` badge on a named income party. Clicking
 * flips the party's channel everywhere (Cashbook, register, Udhari, Statements)
 * through one `partyChannels` override.
 */
export function ChannelBadge({
  channel,
  onToggle,
  className,
  tightHitArea = false,
}: {
  channel: CustomerChannel;
  onToggle?: () => void;
  className?: string;
  /** Keeps the tap target to the visible pill (compact desktop roster rows). */
  tightHitArea?: boolean;
}) {
  const next = channel === "wholesale" ? "direct" : "wholesale";
  const label = CHANNEL_LABELS[channel];
  const nextLabel = CHANNEL_LABELS[next];
  // One quiet neutral pill for both channels: the badge is a fixable label,
  // not a status. Tinting one channel and not the other made `Shop` read as a
  // state worth noticing beside the `UPI` and `Udhari` badges, which are.
  // No resting border — only a whisper-subtle fill — so real status badges
  // keep their weight; the hover/focus state still reads as a control.
  const badgeClass = cn(
    "inline-flex shrink-0 items-center rounded-full border border-transparent bg-muted/45 px-1.5 py-px text-[10px] font-normal whitespace-nowrap text-muted-foreground transition-colors dark:bg-muted/50",
    className
  );
  // A read-only badge stays a span: a button that does nothing is a trap for
  // keyboard and screen-reader users.
  if (!onToggle) {
    return <span className={cn(badgeClass, "pointer-events-none")}>{label}</span>;
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      title={`${label} · tap to mark ${nextLabel}`}
      aria-label={`Channel: ${label}. Switch to ${nextLabel}`}
      // The visual pill stays compact, while the pseudo-element extends the
      // click/tap target so the toggle never becomes a pixel hunt. Parent
      // rows that set `pointer-events-none` only re-enable this button; compact
      // desktop roster rows opt out of the invisible slop via `tightHitArea`
      // so an adjacent row-center click still selects the customer.
      className={cn(
        badgeClass,
        "pointer-events-auto relative transition-[scale,color,background-color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.95] hover:border-primary/40 hover:bg-primary-soft hover:text-primary focus-visible:z-10 focus-visible:border-primary/40 focus-visible:bg-primary-soft focus-visible:text-primary",
        !tightHitArea &&
          "after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']"
      )}
    >
      {label}
    </button>
  );
}


export function ProfileTag({ name }: { name: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-normal whitespace-nowrap text-muted-foreground/85">
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50"
      />
      {name}
    </span>
  );
}

