"use client";

import * as React from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Pencil,
  Trash2,
} from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  BranchPill,
  OrderQtyLabel,
  UdhariOrderStatus,
} from "@/components/udhari/badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatINR, formatShortDate } from "@/lib/format";
import {
  extractOrderBranch,
  formatUdhariMonthLabel,
  type computeUdhariCustomerSummaries,
  type UdhariGroupedTimelineEntry,
  type UdhariMonthGroup,
  type UdhariOrderGroup,
  type UdhariTimelineOrderItem,
} from "@/lib/udhari";
import type { UdhariOrder, UdhariPayment } from "@/types/ledger";

type UdhariSummary = ReturnType<typeof computeUdhariCustomerSummaries>[number];

export interface StatementTimelineProps {
  activeSummary: UdhariSummary;
  activeOrderById: Map<string, UdhariOrder>;
  groupedTimeline: UdhariGroupedTimelineEntry[];
  monthBuckets: UdhariMonthGroup[];
  useMonthSections: boolean;
  isMonthExpanded: (bucket: UdhariMonthGroup, isLatest: boolean) => boolean;
  onToggleMonthExpanded: (monthKey: string, next: boolean) => void;
  activeCustomerBranches: readonly string[];
  onOpenOrderPaymentBar: (orderId: string, remaining: number) => void;
  onOpenDayPaymentBar: (group: UdhariOrderGroup) => void;
  onEditOrder: (order: UdhariOrder) => void;
  onDeleteOrder: (id: string) => void;
  onDeletePayment: (id: string) => void;
  onInspectDate: (date: string) => void;
}

export function StatementTimeline({
  activeSummary,
  activeOrderById,
  groupedTimeline,
  monthBuckets,
  useMonthSections,
  isMonthExpanded,
  onToggleMonthExpanded: toggleMonthExpanded,
  activeCustomerBranches,
  onOpenOrderPaymentBar: handleOpenOrderPaymentBar,
  onOpenDayPaymentBar: handleOpenDayPaymentBar,
  onEditOrder,
  onDeleteOrder,
  onDeletePayment,
  onInspectDate,
}: StatementTimelineProps) {
  const renderOrderQty = (order: UdhariOrder) => <OrderQtyLabel order={order} />;

  const renderPaymentOrderTag = (payment: UdhariPayment) => {
    const order = payment.orderId
      ? activeOrderById.get(payment.orderId)
      : undefined;
    const label = order
      ? `For ${order.productName} · ${formatShortDate(order.date)}`
      : "On account";
    return (
      <Badge
        variant="outline"
        title={label}
        className={cn(
          "h-4.5 max-w-[190px] min-w-0 overflow-hidden px-1.5 text-[10px] font-medium",
          order
            ? "border-udhari/25 bg-udhari-soft/60 text-udhari"
            : "border-border bg-muted/60 text-muted-foreground"
        )}
      >
        <span className="block truncate">{label}</span>
      </Badge>
    );
  };

  const renderDesktopSettledDivider = () => (
    <TableRow className="border-b border-border/70 bg-surface-warm/70 hover:bg-surface-warm/70">
      <TableCell colSpan={6} className="py-1.5">
        <span className="flex items-center justify-center gap-2 text-[10px] font-medium text-income">
          <span className="h-px w-8 bg-income/25" aria-hidden="true" />
          Settled
          <span className="h-px w-8 bg-income/25" aria-hidden="true" />
        </span>
      </TableCell>
    </TableRow>
  );

  const renderDesktopOrderRow = (
    item: UdhariTimelineOrderItem,
    opts: { indented: boolean; showPay: boolean }
  ) => {
    const o = item.order;
    const isSettled = item.remaining <= 0;
    const { branch, restNote } = extractOrderBranch(
      o.note,
      activeCustomerBranches
    );
    return (
      <TableRow
        key={o.id}
        className={cn(
          "group border-b border-border/70 text-[13px] hover:bg-surface-warm",
          isSettled && "text-muted-foreground"
        )}
      >
        <TableCell className="py-2.5 pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
          {opts.indented ? null : formatShortDate(o.date)}
        </TableCell>
        <TableCell
          className={cn(
            "whitespace-normal",
            opts.indented ? "py-2" : "py-2.5"
          )}
        >
          <div
            className={cn(
              "flex min-w-0 flex-col",
              opts.indented && "ml-1.5 border-l border-border/60 pl-3"
            )}
          >
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "truncate font-medium",
                  isSettled ? "text-body-ink" : "text-foreground"
                )}
              >
                {o.productName}
              </span>
              {branch && <BranchPill branch={branch} />}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
              <OrderQtyLabel order={o} />
              {o.unitRate > 0 && (
                <span className="num-tabular whitespace-nowrap">
                  × {formatINR(o.unitRate)}/{o.unit}
                </span>
              )}
              {o.deliveryCharge !== undefined &&
                o.deliveryCharge > 0 && (
                  <span className="num-tabular whitespace-nowrap">
                    + {formatINR(o.deliveryCharge)} delivery
                  </span>
                )}
              {restNote && (
                <span className="min-w-0">· {restNote}</span>
              )}
              {isSettled && (
                <Badge
                  variant="secondary"
                  className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                >
                  Paid
                </Badge>
              )}
            </span>
          </div>
        </TableCell>
        <TableCell className="py-2.5 text-right">
          <CurrencyAmount
            value={o.amount}
            className="text-[13px] text-body-ink"
          />
        </TableCell>
        <TableCell className="py-2.5 text-right">
          <CurrencyAmount
            value={item.paidToward}
            className={cn(
              "text-[13px]",
              item.paidToward > 0
                ? "font-medium text-income"
                : "text-muted-foreground"
            )}
          />
        </TableCell>
        <TableCell className="py-2.5 text-right">
          <CurrencyAmount
            value={item.remaining}
            className={cn(
              "text-[13px]",
              isSettled
                ? "text-muted-foreground"
                : "font-semibold text-udhari"
            )}
          />
        </TableCell>
        <TableCell className="border-l border-border/70 py-2 pr-3 pl-2 text-right">
          <div className="flex items-center justify-end gap-1">
            {opts.showPay && !isSettled && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() =>
                  handleOpenOrderPaymentBar(o.id, item.remaining)
                }
                aria-label={`Pay ${formatINR(item.remaining)} for ${o.productName}`}
                className="num-tabular h-6.5 border-udhari/35 px-2 text-[11px] font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
              >
                Pay {formatINR(item.remaining)}
              </Button>
            )}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={opts.indented ? `Edit ${o.productName}` : "Edit order"}
              onClick={() => onEditOrder(o)}
              className="text-muted-foreground hover:bg-primary-soft hover:text-primary"
            >
              <Pencil strokeWidth={1.6} />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={
                opts.indented ? `Delete ${o.productName}` : "Delete order"
              }
              onClick={() => onDeleteOrder(o.id)}
              className="text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
            >
              <Trash2 strokeWidth={1.6} />
            </Button>
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const renderMonthHeaderButton = (
    bucket: UdhariMonthGroup,
    expanded: boolean,
    onToggle: () => void
  ) => (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left transition-colors hover:bg-surface-warm active:bg-muted focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:min-h-8"
    >
      <ChevronDown
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
          !expanded && "-rotate-90"
        )}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      <span className="text-[12px] font-semibold text-foreground">
        {formatUdhariMonthLabel(bucket.monthKey)}
      </span>
      <span className="num-tabular min-w-0 truncate text-[11px] text-muted-foreground">
        {bucket.orderDaysCount}{" "}
        {bucket.orderDaysCount === 1 ? "day" : "days"} ·{" "}
        {formatINR(bucket.totalBilled)} billed
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {bucket.isFullySettled ? (
          <Badge
            variant="secondary"
            className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
          >
            Paid
          </Badge>
        ) : bucket.totalRemaining > 0 ? (
          <span className="num-tabular text-[11px] font-semibold text-udhari">
            {formatINR(bucket.totalRemaining)} due
          </span>
        ) : null}
      </span>
    </button>
  );

  const renderMobileMonthHeader = (
    bucket: UdhariMonthGroup,
    expanded: boolean,
    onToggle: () => void
  ) => (
    <div className="rounded-xl border border-border/70 bg-surface-warm/80 px-2.5 py-1.5">
      {renderMonthHeaderButton(bucket, expanded, onToggle)}
    </div>
  );

  const renderDesktopMonthHeader = (
    bucket: UdhariMonthGroup,
    expanded: boolean,
    onToggle: () => void
  ) => (
    <TableRow className="border-b border-border/70 bg-surface-warm/70 hover:bg-surface-warm/70">
      <TableCell colSpan={6} className="px-3 py-1.5">
        {renderMonthHeaderButton(bucket, expanded, onToggle)}
      </TableCell>
    </TableRow>
  );

  return (
    <>
                {/* Stacked statement cards (< lg — calm, airy, zero horizontal clipping) */}
                <div className="flex flex-col gap-2.5 bg-surface-warm/30 p-3 sm:p-4 lg:hidden">
                  {(() => {
                    const renderEntry = (
                      entry: UdhariGroupedTimelineEntry,
                      idx: number,
                      list: UdhariGroupedTimelineEntry[]
                    ) => {
                    const entryRunningBalance =
                      entry.kind === "order-group"
                        ? entry.runningBalance
                        : entry.item.runningBalance;
                    const showSettledDivider =
                      entryRunningBalance === 0 &&
                      idx < list.length - 1;

                    if (entry.kind === "order-group") {
                      if (entry.items.length === 1) {
                        const item = entry.items[0];
                        const o = item.order;
                        const isSettled = item.remaining <= 0;
                        const { branch, restNote } = extractOrderBranch(
                          o.note,
                          activeCustomerBranches
                        );
                        return (
                          <React.Fragment key={o.id}>
                            <div className="rounded-2xl border border-border/80 bg-card px-3.5 py-3 shadow-[0_1px_2px_rgba(22,22,20,0.025)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <p
                                      className={cn(
                                        "truncate text-[13px] leading-5 font-medium",
                                        isSettled
                                          ? "text-body-ink"
                                          : "text-foreground"
                                      )}
                                    >
                                      {o.productName}
                                    </p>
                                    {branch && <BranchPill branch={branch} />}
                                  </div>
                                  <p className="num-tabular mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                    {formatShortDate(o.date)} ·{" "}
                                    <OrderQtyLabel order={o} />
                                    {o.unitRate > 0 ? (
                                      <>
                                        {" "}
                                        <span className="whitespace-nowrap">
                                          × {formatINR(o.unitRate)}/{o.unit}
                                        </span>
                                      </>
                                    ) : null}
                                    {o.deliveryCharge && o.deliveryCharge > 0 ? (
                                      <>
                                        {" "}
                                        <span className="whitespace-nowrap">
                                          · + {formatINR(o.deliveryCharge)} delivery
                                        </span>
                                      </>
                                    ) : null}
                                  </p>
                                  {restNote && (
                                    <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                      {restNote}
                                    </p>
                                  )}
                                </div>
                                <CurrencyAmount
                                  value={o.amount}
                                  className={cn(
                                    "shrink-0 text-[13px] font-medium",
                                    isSettled
                                      ? "text-muted-foreground"
                                      : "text-body-ink"
                                  )}
                                />
                              </div>

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
                                <UdhariOrderStatus
                                  paidToward={item.paidToward}
                                  remaining={item.remaining}
                                />
                                <div className="flex shrink-0 items-center gap-1">
                                  {item.remaining > 0 && (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        handleOpenOrderPaymentBar(
                                          o.id,
                                          item.remaining
                                        )
                                      }
                                      aria-label={`Pay ${formatINR(item.remaining)} for ${o.productName}`}
                                      className="num-tabular h-11 border-udhari/35 px-3 text-xs font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
                                    >
                                      Pay {formatINR(item.remaining)}
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label="Edit order"
                                    onClick={() => onEditOrder(o)}
                                    className="size-11 text-muted-foreground hover:bg-primary-soft hover:text-primary"
                                  >
                                    <Pencil className="size-4" strokeWidth={1.6} />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label="Delete order"
                                    onClick={() => onDeleteOrder(o.id)}
                                    className="size-11 text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                                  >
                                    <Trash2 className="size-4" strokeWidth={1.6} />
                                  </Button>
                                </div>
                              </div>
                            </div>
                            {showSettledDivider && (
                              <div className="flex items-center gap-2 px-2 py-0.5">
                                <span
                                  className="h-px flex-1 bg-income/25"
                                  aria-hidden="true"
                                />
                                <span className="text-[10px] font-medium text-income">
                                  Settled
                                </span>
                                <span
                                  className="h-px flex-1 bg-income/25"
                                  aria-hidden="true"
                                />
                              </div>
                            )}
                          </React.Fragment>
                        );
                      }

                      const group = entry;
                      const isDaySettled = group.totalRemaining <= 0;
                      const isDayPartial = group.totalRemaining > 0;
                      return (
                        <React.Fragment
                          key={`day-${group.date}-${group.items[0].order.id}`}
                        >
                          <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(22,22,20,0.025)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                            <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-surface-warm/50 px-3.5 py-2">
                              <span className="num-tabular text-[11px] font-medium text-muted-foreground">
                                {formatShortDate(group.date)} ·{" "}
                                {group.items.length} items
                              </span>
                              <CurrencyAmount
                                value={group.totalAmount}
                                className={cn(
                                  "text-[13px] font-semibold",
                                  isDaySettled
                                    ? "text-muted-foreground"
                                    : "text-foreground"
                                )}
                              />
                            </div>
                            <div className="divide-y divide-border/50 px-3.5">
                              {group.items.map((item) => {
                                const o = item.order;
                                const isItemSettled = item.remaining <= 0;
                                const { branch, restNote } = extractOrderBranch(
                                  o.note,
                                  activeCustomerBranches
                                );
                                return (
                                  <div
                                    key={o.id}
                                    className="flex items-start justify-between gap-3 py-2.5"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <p
                                          className={cn(
                                            "truncate text-[13px] leading-5 font-medium",
                                            isItemSettled
                                              ? "text-body-ink"
                                              : "text-foreground"
                                          )}
                                        >
                                          {o.productName}
                                        </p>
                                        {branch && <BranchPill branch={branch} />}
                                        {isItemSettled && isDayPartial && (
                                          <Badge
                                            variant="secondary"
                                            className="h-4.5 border-transparent bg-income-soft px-1.5 text-[10px] font-medium text-income"
                                          >
                                            Paid
                                          </Badge>
                                        )}
                                      </div>
                                      <p className="num-tabular mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                        <OrderQtyLabel order={o} />
                                        {o.unitRate > 0 ? (
                                          <>
                                            {" "}
                                            <span className="whitespace-nowrap">
                                              × {formatINR(o.unitRate)}/{o.unit}
                                            </span>
                                          </>
                                        ) : null}
                                        {o.deliveryCharge &&
                                        o.deliveryCharge > 0 ? (
                                          <>
                                            {" "}
                                            <span className="whitespace-nowrap">
                                              · + {formatINR(o.deliveryCharge)}{" "}
                                              delivery
                                            </span>
                                          </>
                                        ) : null}
                                      </p>
                                      {restNote && (
                                        <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                          {restNote}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-0.5">
                                      <CurrencyAmount
                                        value={o.amount}
                                        className={cn(
                                          "mr-0.5 text-[13px] font-medium",
                                          isItemSettled
                                            ? "text-muted-foreground"
                                            : "text-body-ink"
                                        )}
                                      />
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        aria-label={`Edit ${o.productName}`}
                                        onClick={() => onEditOrder(o)}
                                        className="size-11 text-muted-foreground hover:bg-primary-soft hover:text-primary"
                                      >
                                        <Pencil
                                          className="size-4"
                                          strokeWidth={1.6}
                                        />
                                      </Button>
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        aria-label={`Delete ${o.productName}`}
                                        onClick={() => onDeleteOrder(o.id)}
                                        className="size-11 text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                                      >
                                        <Trash2
                                          className="size-4"
                                          strokeWidth={1.6}
                                        />
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3.5 py-2.5">
                              <UdhariOrderStatus
                                paidToward={group.totalPaidToward}
                                remaining={group.totalRemaining}
                              />
                              {isDayPartial && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  onClick={() => handleOpenDayPaymentBar(group)}
                                  aria-label={`Pay ${formatINR(group.totalRemaining)} for ${formatShortDate(group.date)} (${group.items.length} items)`}
                                  className="num-tabular h-11 border-udhari/35 px-3 text-xs font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
                                >
                                  Pay {formatINR(group.totalRemaining)}
                                </Button>
                              )}
                            </div>
                          </div>
                          {showSettledDivider && (
                            <div className="flex items-center gap-2 px-2 py-0.5">
                              <span
                                className="h-px flex-1 bg-income/25"
                                aria-hidden="true"
                              />
                              <span className="text-[10px] font-medium text-income">
                                Settled
                              </span>
                              <span
                                className="h-px flex-1 bg-income/25"
                                aria-hidden="true"
                              />
                            </div>
                          )}
                        </React.Fragment>
                      );
                    }

                    const p = entry.item.payment;
                    return (
                      <React.Fragment key={p.id}>
                        <div className="rounded-2xl border border-income/20 bg-income-soft/45 px-3.5 py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] leading-5 font-medium text-income">
                                  Payment Received
                                </span>
                                <Badge
                                  variant="outline"
                                  className="h-4.5 bg-card px-1.5 text-[10px] font-medium text-muted-foreground"
                                >
                                  {p.mode === "upi" ? "UPI / GPay" : "Cash"}
                                </Badge>
                                {renderPaymentOrderTag(p)}
                              </div>
                              {p.note && (
                                <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                  {p.note}
                                </p>
                              )}
                            </div>
                            <CurrencyAmount
                              value={p.amount}
                              forceMinus
                              className="shrink-0 text-[13px] font-semibold text-income"
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onInspectDate(p.date)}
                              aria-label={`Open ${formatShortDate(p.date)} in Cashbook`}
                              className="inline-flex min-h-11 items-center text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            >
                              {formatShortDate(p.date)} Cashbook →
                            </button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label="Delete payment"
                              onClick={() => onDeletePayment(p.id)}
                              className="size-11 text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                            >
                              <Trash2 strokeWidth={1.6} />
                            </Button>
                          </div>
                        </div>
                        {showSettledDivider && (
                          <div className="flex items-center gap-2 px-2 py-0.5">
                            <span
                              className="h-px flex-1 bg-income/25"
                              aria-hidden="true"
                            />
                            <span className="text-[10px] font-medium text-income">
                              Settled
                            </span>
                            <span
                              className="h-px flex-1 bg-income/25"
                              aria-hidden="true"
                            />
                          </div>
                        )}
                      </React.Fragment>
                    );
                    };
                    return useMonthSections ? (
                      monthBuckets.map((bucket, bIdx) => {
                        const isLatest = bIdx === monthBuckets.length - 1;
                        const expanded = isMonthExpanded(bucket, isLatest);
                        return (
                          <div
                            key={`month-${bucket.monthKey}`}
                            className="flex flex-col gap-2.5"
                          >
                            {renderMobileMonthHeader(
                              bucket,
                              expanded,
                              () =>
                                toggleMonthExpanded(
                                  bucket.monthKey,
                                  !expanded
                                )
                            )}
                            {expanded &&
                              bucket.entries.map((entry, idx) =>
                                renderEntry(entry, idx, bucket.entries)
                              )}
                          </div>
                        );
                      })
                    ) : (
                      groupedTimeline.map((entry, idx) =>
                        renderEntry(entry, idx, groupedTimeline)
                      )
                    );
                  })()}
                </div>

                {/* Ledger table (>= lg) */}
                <div className="hidden min-w-0 flex-1 overflow-x-auto lg:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-border/70 bg-surface-warm hover:bg-surface-warm">
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[68px] pl-4"
                        >
                          Date
                        </TableHead>
                        <TableHead scope="col" className="metric-label h-9">
                          Particulars
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[84px] text-right"
                        >
                          Billed
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[80px] text-right"
                        >
                          Paid
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="metric-label h-9 w-[84px] text-right"
                        >
                          Left
                        </TableHead>
                        <TableHead
                          scope="col"
                          className="h-9 w-[168px] border-l border-border/70 pr-3 pl-2 text-right"
                        >
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(() => {
                        const renderEntry = (
                          entry: UdhariGroupedTimelineEntry,
                          idx: number,
                          list: UdhariGroupedTimelineEntry[]
                        ) => {
                        const entryRunningBalance =
                          entry.kind === "order-group"
                            ? entry.runningBalance
                            : entry.item.runningBalance;
                        const showSettledDivider =
                          entryRunningBalance === 0 &&
                          idx < list.length - 1;

                        if (entry.kind === "order-group") {
                          if (entry.items.length === 1) {
                            return (
                              <React.Fragment
                                key={entry.items[0].order.id}
                              >
                                {renderDesktopOrderRow(entry.items[0], {
                                  indented: false,
                                  showPay: true,
                                })}
                                {showSettledDivider &&
                                  renderDesktopSettledDivider()}
                              </React.Fragment>
                            );
                          }

                          const group = entry;
                          return (
                            <React.Fragment
                              key={`day-${group.date}-${group.items[0].order.id}`}
                            >
                              <TableRow className="border-b border-border/70 bg-surface-warm/60 text-[13px] hover:bg-surface-warm/60">
                                <TableCell className="py-2 pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
                                  {formatShortDate(group.date)}
                                </TableCell>
                                <TableCell className="py-2 whitespace-normal">
                                  <div className="flex flex-col">
                                    <span className="font-medium text-foreground">
                                      {group.items.length} items
                                    </span>
                                    <span className="text-[11px] leading-4 text-muted-foreground">
                                      Day total
                                    </span>
                                  </div>
                                </TableCell>
                                <TableCell className="py-2 text-right">
                                  <CurrencyAmount
                                    value={group.totalAmount}
                                    className="text-[13px] font-semibold text-foreground"
                                  />
                                </TableCell>
                                <TableCell className="py-2 text-right">
                                  <CurrencyAmount
                                    value={group.totalPaidToward}
                                    className={cn(
                                      "text-[13px]",
                                      group.totalPaidToward > 0
                                        ? "font-medium text-income"
                                        : "text-muted-foreground"
                                    )}
                                  />
                                </TableCell>
                                <TableCell className="py-2 text-right">
                                  <CurrencyAmount
                                    value={group.totalRemaining}
                                    className={cn(
                                      "text-[13px]",
                                      group.totalRemaining <= 0
                                        ? "text-muted-foreground"
                                        : "font-semibold text-udhari"
                                    )}
                                  />
                                </TableCell>
                                <TableCell className="border-l border-border/70 py-2 pr-3 pl-2 text-right">
                                  {group.totalRemaining > 0 && (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        handleOpenDayPaymentBar(group)
                                      }
                                      aria-label={`Pay ${formatINR(group.totalRemaining)} for ${formatShortDate(group.date)} (${group.items.length} items)`}
                                      className="num-tabular h-6.5 border-udhari/35 px-2 text-[11px] font-medium text-udhari hover:bg-udhari-soft hover:text-udhari"
                                    >
                                      Pay {formatINR(group.totalRemaining)}
                                    </Button>
                                  )}
                                </TableCell>
                              </TableRow>
                              {group.items.map((item) =>
                                renderDesktopOrderRow(item, {
                                  indented: true,
                                  showPay: false,
                                })
                              )}
                              {showSettledDivider &&
                                renderDesktopSettledDivider()}
                            </React.Fragment>
                          );
                        }

                        const p = entry.item.payment;
                        return (
                          <React.Fragment key={p.id}>
                            <TableRow className="group border-b border-border/70 bg-income-soft/50 text-[13px] hover:bg-income-soft/80">
                              <TableCell className="py-2.5 pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
                                {formatShortDate(p.date)}
                              </TableCell>
                              <TableCell className="py-2.5 whitespace-normal">
                                <div className="flex flex-col">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-income">
                                      Payment Received
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="h-4.5 bg-card px-1.5 text-[10px] font-medium text-muted-foreground"
                                    >
                                      {p.mode === "upi" ? "UPI / GPay" : "Cash"}
                                    </Badge>
                                    {renderPaymentOrderTag(p)}
                                    <button
                                      type="button"
                                      onClick={() => onInspectDate(p.date)}
                                      aria-label={`Open ${formatShortDate(p.date)} in Cashbook`}
                                      className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                    >
                                      Cashbook →
                                    </button>
                                  </div>
                                  {p.note && (
                                    <span className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                      {p.note}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="py-2.5 text-right text-muted-foreground">
                                —
                              </TableCell>
                              <TableCell className="py-2.5 text-right">
                                <CurrencyAmount
                                  value={p.amount}
                                  forceMinus
                                  className="text-[13px] font-semibold text-income"
                                />
                              </TableCell>
                              <TableCell className="py-2.5 text-right text-muted-foreground">
                                —
                              </TableCell>
                              <TableCell className="border-l border-border/70 py-2 pr-3 pl-2 text-right">
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="Delete payment"
                                  onClick={() => onDeletePayment(p.id)}
                                  className="text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
                                >
                                  <Trash2 strokeWidth={1.6} />
                                </Button>
                              </TableCell>
                            </TableRow>
                            {showSettledDivider && (
                              <TableRow className="border-b border-border/70 bg-surface-warm/70 hover:bg-surface-warm/70">
                                <TableCell colSpan={6} className="py-1.5">
                                  <span className="flex items-center justify-center gap-2 text-[10px] font-medium text-income">
                                    <span
                                      className="h-px w-8 bg-income/25"
                                      aria-hidden="true"
                                    />
                                    Settled
                                    <span
                                      className="h-px w-8 bg-income/25"
                                      aria-hidden="true"
                                    />
                                  </span>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                        };
                        return useMonthSections ? (
                          monthBuckets.map((bucket, bIdx) => {
                            const isLatest =
                              bIdx === monthBuckets.length - 1;
                            const expanded = isMonthExpanded(
                              bucket,
                              isLatest
                            );
                            return (
                              <React.Fragment
                                key={`month-${bucket.monthKey}`}
                              >
                                {renderDesktopMonthHeader(
                                  bucket,
                                  expanded,
                                  () =>
                                    toggleMonthExpanded(
                                      bucket.monthKey,
                                      !expanded
                                    )
                                )}
                                {expanded &&
                                  bucket.entries.map((entry, idx) =>
                                    renderEntry(entry, idx, bucket.entries)
                                  )}
                              </React.Fragment>
                            );
                          })
                        ) : (
                          groupedTimeline.map((entry, idx) =>
                            renderEntry(entry, idx, groupedTimeline)
                          )
                        );
                      })()}
                    </TableBody>
                  </Table>
                </div>

    </>
  );
}
