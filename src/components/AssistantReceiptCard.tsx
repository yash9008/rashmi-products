"use client";

import {
  AlertTriangle,
  Check,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { formatShortDate } from "@/lib/format";
import type { AssistantFeedMessageState } from "@/lib/assistant/client-feed";
import type {
  AssistantCard,
  AssistantCardAction,
  AssistantCardTone,
  AssistantStatus,
} from "@/lib/assistant/types";

export interface AssistantReceiptCardProps {
  card: AssistantCard;
  messageState?: AssistantFeedMessageState;
  hasRateUpdateOffer?: boolean;
  busy?: boolean;
  busyActionKind?: AssistantCardAction["kind"];
  canViewCashbook?: boolean;
  canViewUdhari?: boolean;
  onAction: (action: AssistantCardAction) => void;
  onViewCashbook?: () => void;
  onViewUdhari?: () => void;
}

const STATUS_META: Record<
  AssistantStatus,
  { label: string; className: string }
> = {
  saved: {
    label: "Saved",
    className: "bg-income-soft text-income",
  },
  needs_confirmation: {
    label: "Needs confirmation",
    className: "bg-warning-soft text-warning",
  },
  answer: {
    label: "Answer",
    className: "bg-primary-soft text-primary",
  },
  memory_saved: {
    label: "Remembered",
    className: "bg-primary-soft text-primary",
  },
  error: {
    label: "Error",
    className: "bg-expense-soft text-expense",
  },
};

const UNDONE_META = {
  label: "Undone",
  className: "bg-muted text-muted-foreground",
};

const ACTION_BASE_CLASS =
  "inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium whitespace-nowrap transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50";

function actionClassName(kind: AssistantCardAction["kind"]): string {
  switch (kind) {
    case "confirm_backdate":
      return "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover";
    case "confirm_cash":
    case "confirm_upi":
    case "confirm_udhari":
      return "border border-primary-soft-border bg-primary-soft font-semibold text-primary hover:bg-primary-soft/70";
    case "move_to_udhari":
      return "border border-udhari/30 bg-card text-udhari hover:bg-udhari-soft";
    case "move_to_cash":
      return "border border-income/30 bg-card text-income hover:bg-income-soft";
    case "update_default_rate":
      return "border border-input bg-card text-body-ink hover:bg-surface-warm hover:text-foreground";
    case "undo":
    default:
      return "border border-input bg-card text-body-ink hover:bg-surface-warm hover:text-foreground";
  }
}

function toneTextClass(tone: AssistantCardTone | undefined, amount: number) {
  if (tone === "income") return "text-income";
  if (tone === "expense") return "text-expense";
  if (tone === "udhari") return "text-udhari";
  return amount < 0 ? "text-expense" : "text-foreground";
}

function totalTextClass(tone: AssistantCardTone | undefined) {
  if (tone === "income") return "text-income";
  if (tone === "expense") return "text-expense";
  if (tone === "udhari") return "text-udhari";
  return "text-foreground";
}

function formatCardDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  try {
    return formatShortDate(date);
  } catch {
    return date;
  }
}

/**
 * User-facing button copy for each action kind. The engine's own `label`
 * stays available via `title` (e.g. it carries the exact rate amount).
 */
function actionLabel(action: AssistantCardAction): string {
  const engineLabel = action.label?.trim();
  switch (action.kind) {
    case "confirm_cash":
    case "confirm_upi":
    case "confirm_udhari":
      // Udhari settlement confirmations carry the exact rupee total.
      if (engineLabel && engineLabel.includes("₹")) return engineLabel;
      return action.kind === "confirm_cash"
        ? "Save as Cash"
        : action.kind === "confirm_upi"
          ? "Save as UPI"
          : "Save as Udhari";
    case "confirm_backdate":
      return "Confirm backdate";
    case "move_to_udhari":
      return "Move to Udhari";
    case "move_to_cash":
      return "Move to Cash";
    case "update_default_rate":
      return "Update default rate";
    case "undo":
    default:
      return "Undo";
  }
}

export function AssistantReceiptCard({
  card,
  messageState,
  hasRateUpdateOffer = false,
  busy = false,
  busyActionKind,
  canViewCashbook = false,
  canViewUdhari = false,
  onAction,
  onViewCashbook,
  onViewUdhari,
}: AssistantReceiptCardProps) {
  const isUndone = messageState?.undone === true || card.badge === "Undo";
  const rateUpdated = messageState?.rateUpdated === true;
  const statusMeta = isUndone ? UNDONE_META : STATUS_META[card.status];

  let actions = card.actions.filter(
    (action) => !(action.kind === "update_default_rate" && rateUpdated)
  );
  if (
    hasRateUpdateOffer &&
    !rateUpdated &&
    card.status === "saved" &&
    !actions.some((action) => action.kind === "update_default_rate")
  ) {
    actions = [
      ...actions,
      { kind: "update_default_rate", label: "Update default rate" },
    ];
  }
  if (isUndone) actions = [];

  const displayTitle = isUndone ? "Undone" : card.title;
  const displaySubtitle =
    isUndone && card.subtitle
      ? `${card.subtitle} · removed from ledger`
      : card.subtitle;
  const showCardBadge = Boolean(
    card.badge && card.badge !== statusMeta.label && !isUndone
  );
  // Conversational answer cards (e.g. Android "chat") have no line items or
  // totals — render them as a calm reply bubble without date/total chrome.
  const isConversationalAnswer =
    card.status === "answer" && card.lines.length === 0;
  const showTotal =
    typeof card.totalAmount === "number" &&
    Number.isFinite(card.totalAmount) &&
    card.lines.length > 0;
  const totalLabel =
    card.totalTone === "udhari" ? "Udhari balance" : "Total";

  return (
    <article
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5 text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.03)] sm:p-4 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
        isUndone && "opacity-75"
      )}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide",
              statusMeta.className
            )}
          >
            {statusMeta.label}
          </span>
          {showCardBadge && (
            <span className="inline-flex items-center rounded-full border border-border bg-surface-warm px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              {card.badge}
            </span>
          )}
        </div>
        {!isConversationalAnswer && (
          <span className="num-tabular shrink-0 pt-0.5 text-[11px] font-medium text-muted-foreground">
            {formatCardDate(card.date)}
          </span>
        )}
      </header>

      <div className="flex flex-col gap-0.5">
        <h3
          className={cn(
            "leading-snug tracking-[-0.01em] break-words",
            isConversationalAnswer
              ? "text-[12px] font-medium text-muted-foreground"
              : "text-[15px] font-semibold text-foreground"
          )}
        >
          {displayTitle}
        </h3>
        {displaySubtitle && (
          <p
            className={cn(
              "break-words",
              isConversationalAnswer
                ? "text-[14px] leading-relaxed text-foreground"
                : "text-[12px] leading-snug text-muted-foreground"
            )}
          >
            {displaySubtitle}
          </p>
        )}
      </div>

      {card.lines.length > 0 && (
        <div className="flex flex-col divide-y divide-border/70 border-t border-border">
          {card.lines.map((line, index) => (
            <div
              key={`${line.label}-${index}`}
              className="flex items-baseline justify-between gap-3 py-2"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] leading-snug break-words text-foreground">
                  {line.label}
                </span>
                {line.detail && (
                  <span className="text-[11.5px] leading-snug break-words text-muted-foreground">
                    {line.detail}
                  </span>
                )}
              </div>
              {typeof line.amount === "number" &&
                Number.isFinite(line.amount) && (
                  <CurrencyAmount
                    value={line.amount}
                    className={cn(
                      "shrink-0 text-[13px] font-medium",
                      toneTextClass(line.tone, line.amount)
                    )}
                  />
                )}
            </div>
          ))}
        </div>
      )}

      {showTotal && (
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2.5">
          <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {totalLabel}
          </span>
          <CurrencyAmount
            value={card.totalAmount ?? 0}
            className={cn(
              "text-[17px] font-semibold tracking-[-0.02em]",
              totalTextClass(card.totalTone)
            )}
          />
        </div>
      )}

      {card.warning && (
        <div className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning-soft px-2.5 py-2 text-[12px] leading-relaxed text-warning">
          <AlertTriangle
            className="mt-0.5 size-3.5 shrink-0"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span className="break-words">{card.warning}</span>
        </div>
      )}

      {rateUpdated && (
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-income">
          <Check className="size-3.5 shrink-0" strokeWidth={1.8} />
          <span>Default rate updated</span>
        </div>
      )}

      {(actions.length > 0 || ((canViewCashbook || canViewUdhari) && !isUndone)) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-2.5">
          {actions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {actions.map((action) => {
                const isThisBusy = busy && busyActionKind === action.kind;
                const label = actionLabel(action);
                return (
                  <button
                    key={`${action.kind}-${action.label}`}
                    type="button"
                    disabled={busy}
                    onClick={() => onAction(action)}
                    title={
                      action.label && action.label !== label
                        ? action.label
                        : undefined
                    }
                    className={cn(ACTION_BASE_CLASS, actionClassName(action.kind))}
                  >
                    {isThisBusy && (
                      <Loader2
                        className="size-3.5 shrink-0 animate-spin"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    )}
                    <span>{label}</span>
                  </button>
                );
              })}
              {busy && (
                <span
                  role="status"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Saving…
                </span>
              )}
            </div>
          ) : (
            <span aria-hidden="true" />
          )}

          {(canViewCashbook || canViewUdhari) && !isUndone && (
            <div className="flex flex-wrap items-center gap-x-3">
              {canViewCashbook && onViewCashbook && (
                <button
                  type="button"
                  onClick={onViewCashbook}
                  className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:min-h-[30px]"
                >
                  <span>View in Cashbook</span>
                  <ChevronRight
                    className="size-3.5 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                </button>
              )}
              {canViewUdhari && onViewUdhari && (
                <button
                  type="button"
                  onClick={onViewUdhari}
                  className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:min-h-[30px]"
                >
                  <span>View in Udhari</span>
                  <ChevronRight
                    className="size-3.5 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
