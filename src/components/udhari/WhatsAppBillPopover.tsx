"use client";

import * as React from "react";
import { Copy, ExternalLink, MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { BillScope } from "@/components/udhari/badges";
import { formatShortDate } from "@/lib/format";
import {
  formatUdhariMonthLabel,
  type UdhariBillCutoffBoundary,
} from "@/lib/udhari";
import type { UdhariBillCutoff } from "@/types/ledger";

export interface WhatsAppBillPopoverProps {
  billScope: BillScope;
  onSetBillScopeOverride: (v: { key: string; scope: BillScope } | null) => void;
  showCycleScope: boolean;
  isMonthlyCustomer: boolean;
  showMonthScope: boolean;
  cutoffBoundary: UdhariBillCutoffBoundary | null;
  activeCutoff: UdhariBillCutoff | null;
  activeMonthKey: string | null;
  billingMonths: string[];
  activeSummaryKey: string;
  whatsappText: string;
  onSetBillMonthOverride: (v: { key: string; monthKey: string } | null) => void;
  onChangeBillCutoffDate: (value: string) => void;
  onClearBillCutoff: () => void;
  onCopyWhatsApp: () => void;
  onOpenWhatsApp: () => void;
  hasUpdateCutoffHandler: boolean;
}

export function WhatsAppBillPopover({
  billScope,
  onSetBillScopeOverride: setBillScopeOverride,
  showCycleScope,
  isMonthlyCustomer,
  showMonthScope,
  cutoffBoundary,
  activeCutoff,
  activeMonthKey,
  billingMonths,
  activeSummaryKey,
  whatsappText,
  onSetBillMonthOverride: setBillMonthOverride,
  onChangeBillCutoffDate: handleChangeBillCutoffDate,
  onClearBillCutoff: handleClearBillCutoff,
  onCopyWhatsApp: handleCopyWhatsApp,
  onOpenWhatsApp: handleOpenWhatsApp,
  hasUpdateCutoffHandler,
}: WhatsAppBillPopoverProps) {
  const activeSummary = { key: activeSummaryKey };
  const onUpdateUdhariBillCutoff = hasUpdateCutoffHandler ? true : undefined;

  return (
                        <Popover>
                        <PopoverTrigger
                          render={
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-11 w-full text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:w-auto sm:text-xs"
                            >
                              <MessageSquareText
                                data-icon="inline-start"
                                strokeWidth={1.6}
                              />
                              <span>WhatsApp Bill</span>
                            </Button>
                          }
                        />
                        <PopoverContent
                          align="end"
                          collisionPadding={16}
                          className="max-h-[min(36rem,var(--available-height,calc(100dvh-2rem)))] w-[min(23rem,calc(100vw-1.5rem))] space-y-2.5 overflow-y-auto overscroll-contain p-3.5 sm:w-[25rem] sm:space-y-3"
                        >
                          <div className="flex flex-col gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              WhatsApp Bill
                            </span>
                            {(showCycleScope ||
                              showMonthScope ||
                              isMonthlyCustomer) && (
                              <ToggleGroup
                                value={[billScope]}
                                onValueChange={(vals) => {
                                  const next = vals[vals.length - 1];
                                  if (
                                    next === "since-cutoff" ||
                                    next === "cycle" ||
                                    next === "all" ||
                                    next === "month"
                                  ) {
                                    setBillScopeOverride({
                                      key: activeSummary.key,
                                      scope: next,
                                    });
                                  }
                                }}
                                spacing={0}
                                className="grid w-full grid-cols-2 gap-0.5 rounded-lg bg-muted p-0.5 sm:flex dark:bg-background"
                                aria-label="WhatsApp bill scope"
                              >
                                {cutoffBoundary?.isActive &&
                                  cutoffBoundary.cutoffDate && (
                                    <ToggleGroupItem
                                      value="since-cutoff"
                                      className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                    >
                                      Since{" "}
                                      {formatShortDate(cutoffBoundary.cutoffDate)}
                                    </ToggleGroupItem>
                                  )}
                                {showCycleScope && (
                                  <ToggleGroupItem
                                    value="cycle"
                                    className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                  >
                                    Current Unpaid
                                  </ToggleGroupItem>
                                )}
                                {showMonthScope && (
                                  <ToggleGroupItem
                                    value="month"
                                    className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                  >
                                    Month
                                  </ToggleGroupItem>
                                )}
                                <ToggleGroupItem
                                  value="all"
                                  className="h-9 flex-1 rounded-md border-0 px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7 sm:px-2"
                                >
                                  Full History
                                </ToggleGroupItem>
                              </ToggleGroup>
                            )}
                          </div>

                          {billScope === "month" &&
                            showMonthScope &&
                            activeMonthKey && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5">
                                <label
                                  htmlFor="udhari-bill-month"
                                  className="text-[11px] font-medium text-muted-foreground"
                                >
                                  Bill month
                                </label>
                                <select
                                  id="udhari-bill-month"
                                  aria-label="Bill month"
                                  value={activeMonthKey}
                                  onChange={(event) => {
                                    const monthKey = event.target.value;
                                    if (monthKey) {
                                      setBillMonthOverride({
                                        key: activeSummary.key,
                                        monthKey,
                                      });
                                    }
                                  }}
                                  className="h-11 rounded-md border border-border bg-card px-2 text-base text-foreground outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 sm:h-8 sm:text-xs"
                                >
                                  {billingMonths.map((monthKey) => (
                                    <option key={monthKey} value={monthKey}>
                                      {formatUdhariMonthLabel(monthKey)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              Bill sent till
                            </span>
                            <div className="flex items-center gap-1">
                              <input
                                type="date"
                                aria-label="Bill sent till date"
                                value={activeCutoff?.date ?? ""}
                                onChange={(event) =>
                                  handleChangeBillCutoffDate(event.target.value)
                                }
                                disabled={!onUpdateUdhariBillCutoff}
                                className="h-11 rounded-md border border-border bg-card px-2 text-base sm:h-8 sm:text-xs text-foreground outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:opacity-50"
                              />
                              {activeCutoff && onUpdateUdhariBillCutoff && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={handleClearBillCutoff}
                                  className="h-11 px-2 text-xs font-medium text-muted-foreground hover:text-foreground sm:h-8 sm:text-[11px]"
                                >
                                  Clear
                                </Button>
                              )}
                            </div>
                          </div>

                          <pre className="max-h-36 overflow-y-auto overscroll-contain rounded-lg border border-border bg-muted/50 p-3 font-sans text-xs whitespace-pre-wrap text-body-ink sm:max-h-56">
                            {whatsappText}
                          </pre>

                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleCopyWhatsApp}
                              className="h-10 flex-1 text-xs font-medium sm:h-8 sm:flex-none"
                            >
                              <Copy data-icon="inline-start" />
                              <span>Copy Bill</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={handleOpenWhatsApp}
                              className="h-10 flex-1 text-xs font-medium sm:h-8 sm:flex-none"
                            >
                              <ExternalLink data-icon="inline-start" />
                              <span>Open WhatsApp</span>
                            </Button>
                          </div>
                        </PopoverContent>
                        </Popover>

  );
}
