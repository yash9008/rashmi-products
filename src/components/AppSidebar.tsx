"use client";

import * as React from "react";
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Download,
  FlaskConical,
  HandCoins,
  HardDrive,
  IndianRupee,
  Lock,
  MessageSquareText,
  Moon,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { cn } from "cn";
import { BrandLogo } from "@/components/BrandLogo";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ProfileMenu } from "@/components/Profiles";
import { useTheme } from "@/components/ThemeProvider";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  formatDisplayDate,
  formatINR,
  formatSidebarDayParts,
  groupSidebarDaysByMonth,
} from "@/lib/format";
import { type DaySummary } from "@/types/ledger";
import { type SyncBackend, type SyncStatus } from "@/types/sync";

export type AppView =
  | "assistant"
  | "daily"
  | "udhari"
  | "preorders"
  | "statements";

interface SidebarBodyProps {
  activeView: AppView;
  demoMode?: boolean;
  onChangeView: (view: AppView) => void;
  selectedDate: string;
  todayISO: string;
  onSelectDate: (date: string) => void;
  statementBadgeLabel: string;
  totalUdhariPending: number;
  pendingPreOrdersCount?: number;
  recordedSummaries: DaySummary[];
  syncStatus: SyncStatus;
  syncBackend: SyncBackend | null;
  lastSyncedAt: number | null;
  pendingSyncCount: number;
  pinRequired: boolean;
  onManualSync: () => void;
  onLockSession: () => void;
  onExportJSON: () => void;
  onImportJSON: (file: File) => void;
  onResetSample: () => void;
  onClearAll: () => void;
  onOpenShopRates?: () => void;
  onNavigate?: () => void;
  /** Desktop (`lg:`) rail expansion state for Daily Cashbook, Udhari, Pre-Orders + Statements. */
  desktopRailExpanded?: boolean;
  /** Toggles between the compact 56px icon rail and the full 232px sidebar. */
  onToggleDesktopRail?: () => void;
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return "Not synced yet";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return "Recently";
  }
}

const activePillShadow =
  "shadow-[0_1px_2px_rgba(22,22,20,0.06),0_0_0_1px_rgba(22,22,20,0.06)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_0_0_1px_rgba(255,255,255,0.06)]";

const sectionLabelClass =
  "px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-muted";

/**
 * The `Today` word on a rail day row. It sits outside the truncating date span
 * and never shrinks, so the marker survives at 232px while the date ellipsizes
 * — the reverse of the old ` · Today` suffix, which the UPI chip and the net
 * figure used to eat whole. Title case at 10px keeps the word whole in the
 * ~100px a row leaves beside `UPI +₹300`; uppercase with wide tracking cost
 * the date its last character.
 */
const todayMarkerClass =
  "shrink-0 text-[10px] font-semibold text-sidebar-muted";

const railUtilityClass =
  "flex w-full shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-normal text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring [&_svg:not([class*='size-'])]:size-3.5";

function SidebarBody({
  activeView,
  demoMode = false,
  onChangeView,
  selectedDate,
  todayISO,
  onSelectDate,
  statementBadgeLabel,
  totalUdhariPending,
  pendingPreOrdersCount = 0,
  recordedSummaries,
  syncStatus,
  syncBackend,
  lastSyncedAt,
  pendingSyncCount,
  pinRequired,
  onManualSync,
  onLockSession,
  onExportJSON,
  onImportJSON,
  onResetSample,
  onClearAll,
  onOpenShopRates,
  onNavigate,
  desktopRailExpanded = false,
  onToggleDesktopRail,
}: SidebarBodyProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const { isDark, toggleTheme } = useTheme();
  const [syncOpen, setSyncOpen] = React.useState(false);
  const [backupOpen, setBackupOpen] = React.useState(false);
  const [confirmAction, setConfirmAction] = React.useState<
    "sample" | "clear" | null
  >(null);

  const syncDisplay = React.useMemo(() => {
    if (demoMode) {
      return {
        label: "Demo · Sample data",
        icon: (
          <FlaskConical
            data-icon="inline-start"
            strokeWidth={1.6}
            className="text-udhari"
          />
        ),
      };
    }
    if (syncStatus === "syncing") {
      return {
        label: "Syncing…",
        icon: (
          <RefreshCw
            data-icon="inline-start"
            strokeWidth={1.6}
            className="animate-spin text-sidebar-muted"
          />
        ),
      };
    }
    if (syncStatus === "error") {
      return {
        label: "Sync error",
        icon: (
          <AlertCircle
            data-icon="inline-start"
            strokeWidth={1.6}
            className="text-expense"
          />
        ),
      };
    }
    if (syncStatus === "offline" || pendingSyncCount > 0) {
      return {
        label:
          pendingSyncCount > 0 ? `Offline · ${pendingSyncCount}` : "Offline",
        icon: (
          <CloudOff
            data-icon="inline-start"
            strokeWidth={1.6}
            className="text-udhari"
          />
        ),
      };
    }
    if (syncBackend === "local") {
      return {
        label: "Local storage",
        icon: (
          <HardDrive
            data-icon="inline-start"
            strokeWidth={1.6}
            className="text-sidebar-muted"
          />
        ),
      };
    }
    return {
      label: "Cloud synced",
      icon: (
        <Cloud
          data-icon="inline-start"
          strokeWidth={1.6}
          className="text-income"
        />
      ),
    };
  }, [demoMode, syncStatus, syncBackend, pendingSyncCount]);

  const sidebarDayItems = React.useMemo(() => {
    const items: Array<{
      date: string;
      cashDayNet: number;
      upiIncome: number;
      upiExpenses: number;
      upiNet: number;
      isUnrecorded: boolean;
    }> = recordedSummaries.map((day) => ({
      date: day.date,
      cashDayNet: day.cashDayNet,
      upiIncome: day.upiIncome,
      upiExpenses: day.upiExpenses,
      upiNet: day.upiNet,
      isUnrecorded: false,
    }));
    if (todayISO && !recordedSummaries.some((d) => d.date === todayISO)) {
      items.push({
        date: todayISO,
        cashDayNet: 0,
        upiIncome: 0,
        upiExpenses: 0,
        upiNet: 0,
        isUnrecorded: true,
      });
    }
    items.sort((a, b) => b.date.localeCompare(a.date));
    return items;
  }, [recordedSummaries, todayISO]);

  const sidebarDayGroups = React.useMemo(
    () => groupSidebarDaysByMonth(sidebarDayItems, todayISO),
    [sidebarDayItems, todayISO]
  );

  const navItemClass = (isActive: boolean) =>
    cn(
      "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
      isActive
        ? cn("bg-sidebar-active font-medium text-sidebar-active-foreground", activePillShadow)
        : "font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    );

  const navIconClass = (isActive: boolean) =>
    cn(
      "size-4 shrink-0",
      isActive ? "text-sidebar-active-foreground" : "text-sidebar-muted"
    );

  return (
    <div className="flex h-full flex-col justify-between bg-sidebar text-sidebar-foreground">
      <div className="flex min-h-0 flex-1 flex-col gap-5 px-3 py-4">
        {/* Brand */}
        <div className="flex shrink-0 items-center gap-2.5 px-2">
          <BrandLogo className="size-8 rounded-lg shadow-[0_1px_2px_rgba(0,0,0,0.28)]" />
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-sidebar-title">
              Rashmi Products
            </span>
            <span className="truncate text-[11px] font-normal text-sidebar-muted">
              Daily Cash Tally
            </span>
          </div>
          {(activeView === "daily" ||
            activeView === "udhari" ||
            activeView === "preorders" ||
            activeView === "statements") &&
            desktopRailExpanded &&
            onToggleDesktopRail && (
              <button
                type="button"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                onClick={onToggleDesktopRail}
                className="ml-auto hidden size-7 shrink-0 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring lg:inline-flex"
              >
                <PanelLeftClose className="size-4" strokeWidth={1.6} />
              </button>
            )}
        </div>

        {/* Primary Navigation */}
        <nav
          aria-label="Primary navigation"
          className="flex shrink-0 flex-col gap-0.5"
        >
          <span className={cn(sectionLabelClass, "pb-1.5")}>Menu</span>

          <button
            type="button"
            onClick={() => {
              onChangeView("assistant");
              onNavigate?.();
            }}
            className={navItemClass(activeView === "assistant")}
            aria-current={activeView === "assistant" ? "page" : undefined}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <MessageSquareText
                className={navIconClass(activeView === "assistant")}
                strokeWidth={1.6}
              />
              <span>Assistant</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("daily");
              onNavigate?.();
            }}
            className={navItemClass(activeView === "daily")}
            aria-current={activeView === "daily" ? "page" : undefined}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <BookOpen
                className={navIconClass(activeView === "daily")}
                strokeWidth={1.6}
              />
              <span>Daily Cashbook</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("udhari");
              onNavigate?.();
            }}
            className={navItemClass(activeView === "udhari")}
            aria-current={activeView === "udhari" ? "page" : undefined}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <HandCoins
                className={navIconClass(activeView === "udhari")}
                strokeWidth={1.6}
              />
              <span>Udhari</span>
            </span>
            {totalUdhariPending > 0 && (
              <CurrencyAmount
                value={totalUdhariPending}
                className={cn(
                  "shrink-0 text-xs font-medium",
                  activeView === "udhari"
                    ? "text-sidebar-active-foreground"
                    : "text-udhari"
                )}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("preorders");
              onNavigate?.();
            }}
            className={navItemClass(activeView === "preorders")}
            aria-current={activeView === "preorders" ? "page" : undefined}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <PackageCheck
                className={navIconClass(activeView === "preorders")}
                strokeWidth={1.6}
              />
              <span>Pre-Orders</span>
            </span>
            {pendingPreOrdersCount > 0 && (
              <span
                className={cn(
                  "num-tabular shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                  activeView === "preorders"
                    ? "bg-sidebar-active-foreground/15 text-sidebar-active-foreground"
                    : "bg-udhari-soft text-udhari dark:bg-udhari/15"
                )}
              >
                {pendingPreOrdersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("statements");
              onNavigate?.();
            }}
            className={navItemClass(activeView === "statements")}
            aria-current={activeView === "statements" ? "page" : undefined}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <BarChart3
                className={navIconClass(activeView === "statements")}
                strokeWidth={1.6}
              />
              <span>Statements</span>
            </span>
            <span
              className={cn(
                "num-tabular shrink-0 whitespace-nowrap text-xs font-normal",
                activeView === "statements"
                  ? "text-sidebar-active-foreground"
                  : "text-sidebar-muted"
              )}
            >
              {statementBadgeLabel}
            </span>
          </button>
        </nav>

        {/* Contextual Days List (Daily Cashbook only) */}
        {activeView === "daily" && (
          <div className="flex min-h-0 flex-1 flex-col gap-1 border-t border-sidebar-border/80 pt-4">
            <div className="flex items-center justify-between pb-1.5">
              <span className={sectionLabelClass}>Recent Days</span>
            </div>

            <div className="relative flex min-h-0 flex-1 flex-col">
              {/* The rail is dark chrome, so the default light scrollbar reads as
                  a bright bar jammed against the amounts. Thin it and tone the
                  thumb to the rail itself; scoped to this list only. */}
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain pb-5 [scrollbar-color:var(--sidebar-border)_transparent] [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sidebar-border [&:hover::-webkit-scrollbar-thumb]:bg-sidebar-accent">
                {sidebarDayGroups.map((group) => (
                  <React.Fragment key={group.yearMonth}>
                    <div className="shrink-0 px-2.5 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-muted first:pt-0.5">
                      {group.label}
                    </div>
                    {group.days.map((day) => {
                      const isSelected = day.date === selectedDate;
                      const isToday =
                        Boolean(todayISO) && day.date === todayISO;
                      const daySidebarNet = day.cashDayNet;
                      const hasUpiMarker =
                        day.upiIncome > 0 || day.upiExpenses > 0;
                      const { day: dayNumber, weekday } =
                        formatSidebarDayParts(day.date);
                      return (
                        <button
                          key={day.date}
                          type="button"
                          title={formatDisplayDate(day.date)}
                          aria-current={isToday ? "date" : undefined}
                          onClick={() => {
                            onSelectDate(day.date);
                            onChangeView("daily");
                            onNavigate?.();
                          }}
                          className={cn(
                            "flex shrink-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring md:py-1.5",
                            isSelected
                              ? cn("bg-sidebar-active font-medium text-sidebar-active-foreground", activePillShadow)
                              : "font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={cn(
                                "num-tabular inline-block w-5 shrink-0 text-right font-medium",
                                isSelected
                                  ? "text-sidebar-active-foreground"
                                  : "text-sidebar-foreground"
                              )}
                            >
                              {dayNumber}
                            </span>
                            <span
                              className={cn(
                                "shrink-0",
                                isSelected
                                  ? "text-sidebar-active-foreground/85"
                                  : "text-sidebar-muted"
                              )}
                            >
                              {weekday}
                            </span>
                            {isToday && (
                              <span className={todayMarkerClass}>
                                <span aria-hidden="true">· </span>Today
                              </span>
                            )}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {/* A day can carry a large online payment and still net
                                ₹0 cash (5 Dec: a ₹42,784 UPI supplier payment). The
                                cash figure stays the row's number, but the marker
                                stops that day reading as empty. */}
                            {hasUpiMarker && (
                              <span
                                className="rounded-sm border border-sidebar-muted/40 px-1 py-px text-[10px] font-semibold tracking-wider text-sidebar-muted"
                                title={`UPI net ${formatINR(day.upiNet, { signed: true })}`}
                              >
                                UPI
                              </span>
                            )}
                            {day.isUnrecorded ? (
                              <span className="num-tabular shrink-0 text-xs font-normal text-sidebar-muted">
                                ₹0
                              </span>
                            ) : (
                              <CurrencyAmount
                                value={daySidebarNet}
                                signed
                                className={cn(
                                  "shrink-0 text-xs font-normal",
                                  daySidebarNet > 0
                                    ? "text-income"
                                    : daySidebarNet < 0
                                      ? "text-expense"
                                      : "text-sidebar-muted"
                                )}
                              />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-sidebar to-transparent"
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Sync & Backup Utility */}
      <div className="flex shrink-0 flex-col gap-0.5 border-t border-sidebar-border px-2.5 py-2.5">
        <div className="pb-1.5">
          <ProfileMenu variant="sidebar" />
        </div>
        {onOpenShopRates && (
          <button
            type="button"
            onClick={() => {
              onOpenShopRates();
              onNavigate?.();
            }}
            className={railUtilityClass}
          >
            <IndianRupee data-icon="inline-start" strokeWidth={1.6} />
            <span>Shop Rates</span>
          </button>
        )}
        <Popover open={syncOpen} onOpenChange={setSyncOpen}>
          <PopoverTrigger
            render={
              <button type="button" className={railUtilityClass}>
                {syncDisplay.icon}
                <span>{syncDisplay.label}</span>
              </button>
            }
          />
          <PopoverContent align="start" side="top" className="w-60 p-2.5">
            <PopoverHeader className="px-1 pb-1.5">
              <PopoverTitle className="text-xs font-semibold">
                {demoMode
                  ? "Demo Mode · Sample Data"
                  : syncBackend === "supabase"
                    ? "Supabase Cloud Sync"
                    : "Local File Sync"}
              </PopoverTitle>
            </PopoverHeader>
            <div className="flex flex-col gap-2 px-1 pb-2 text-xs text-muted-foreground">
              {demoMode ? (
                <p className="leading-relaxed">
                  Sample data stays in this browser only. The live ledger and
                  database are never touched.
                </p>
              ) : (
                <>
              <div className="flex items-center justify-between">
                <span>Last synced</span>
                <span className="num-tabular font-medium text-foreground">
                  {formatSyncTime(lastSyncedAt)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Pending changes</span>
                <span className="num-tabular font-medium text-foreground">
                  {pendingSyncCount}
                </span>
              </div>
                </>
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              {!demoMode && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={syncStatus === "syncing"}
                  className="justify-start"
                  onClick={() => {
                    onManualSync();
                    setSyncOpen(false);
                  }}
                >
                  <RefreshCw
                    data-icon="inline-start"
                    strokeWidth={1.6}
                    className={cn(syncStatus === "syncing" && "animate-spin")}
                  />
                  Sync Now
                </Button>
              )}
              {pinRequired && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-start text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setSyncOpen(false);
                    onLockSession();
                  }}
                >
                  <Lock data-icon="inline-start" strokeWidth={1.6} />
                  Lock / Sign Out
                </Button>
              )}
            </div>
          </PopoverContent>
        </Popover>

        <Popover
          open={backupOpen}
          onOpenChange={(nextOpen) => {
            setBackupOpen(nextOpen);
            if (!nextOpen) setConfirmAction(null);
          }}
        >
          <PopoverTrigger
            render={
              <button type="button" className={railUtilityClass}>
                <DatabaseBackup data-icon="inline-start" strokeWidth={1.6} />
                <span>Backup &amp; Data</span>
              </button>
            }
          />
          <PopoverContent align="start" side="top" className="w-60 p-2">
            <PopoverHeader className="px-1.5 pb-1">
              <PopoverTitle className="text-xs font-semibold">
                Local Storage Backup
              </PopoverTitle>
            </PopoverHeader>
            <div className="flex flex-col gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => {
                  onExportJSON();
                  setBackupOpen(false);
                }}
              >
                <Download data-icon="inline-start" strokeWidth={1.6} />
                Export JSON Backup
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload data-icon="inline-start" strokeWidth={1.6} />
                Import JSON Backup
              </Button>
              <Separator className="my-1" />
              {confirmAction ? (
                <div className="flex flex-col gap-2 rounded-lg border border-expense/30 bg-expense-soft/60 p-2.5">
                  <p className="text-xs font-normal text-foreground">
                    {confirmAction === "clear"
                      ? "Start a fresh empty ledger? This replaces all current data."
                      : "Restore the 28 Nov diary sample? This replaces all current data."}
                  </p>
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setConfirmAction(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      className="bg-expense text-white dark:text-background hover:bg-expense/90"
                      onClick={() => {
                        if (confirmAction === "clear") {
                          onClearAll();
                        } else {
                          onResetSample();
                        }
                        setConfirmAction(null);
                        setBackupOpen(false);
                      }}
                    >
                      Confirm
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="justify-start"
                    onClick={() => setConfirmAction("sample")}
                  >
                    <RotateCcw data-icon="inline-start" strokeWidth={1.6} />
                    Restore Diary Sample
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="justify-start text-expense hover:bg-expense-soft hover:text-expense"
                    onClick={() => setConfirmAction("clear")}
                  >
                    <Trash2 data-icon="inline-start" strokeWidth={1.6} />
                    Start Fresh Empty Ledger
                  </Button>
                </>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onImportJSON(file);
                  e.target.value = "";
                  setBackupOpen(false);
                }
              }}
            />
          </PopoverContent>
        </Popover>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          className={railUtilityClass}
        >
          <Moon className="size-3.5 dark:hidden" strokeWidth={1.6} />
          <Sun className="hidden size-3.5 dark:block" strokeWidth={1.6} />
          <span className="dark:hidden">Dark mode</span>
          <span className="hidden dark:inline">Light mode</span>
        </button>
      </div>
    </div>
  );
}

const compactRailButtonClass = (isActive: boolean) =>
  cn(
    "relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
    isActive
      ? cn("bg-sidebar-active text-sidebar-active-foreground", activePillShadow)
      : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
  );

interface CompactSidebarRailProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  totalUdhariPending: number;
  pendingPreOrdersCount: number;
  statementBadgeLabel: string;
  onOpenShopRates?: () => void;
  onToggleDesktopRail: () => void;
}

/**
 * 56px desktop (`lg:`) icon rail shown by default on the Daily Cashbook,
 * Udhari, Pre-Orders and Statements tabs so the 3-pane layout has room on a
 * 13" laptop.
 * Every control carries a title and accessible label; pressing Expand restores
 * the full 232px sidebar.
 */
function CompactSidebarRail({
  activeView,
  onChangeView,
  totalUdhariPending,
  pendingPreOrdersCount,
  statementBadgeLabel,
  onOpenShopRates,
  onToggleDesktopRail,
}: CompactSidebarRailProps) {
  const { isDark, toggleTheme } = useTheme();
  const navItems: Array<{
    id: AppView;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    dot?: boolean;
    badgeCount?: number;
  }> = [
    { id: "assistant", label: "Assistant", icon: MessageSquareText },
    { id: "daily", label: "Daily Cashbook", icon: BookOpen },
    {
      id: "udhari",
      label:
        totalUdhariPending > 0
          ? `Udhari · ${formatINR(totalUdhariPending)} pending`
          : "Udhari",
      icon: HandCoins,
      dot: totalUdhariPending > 0,
    },
    {
      id: "preorders",
      label:
        pendingPreOrdersCount > 0
          ? `Pre-Orders · ${pendingPreOrdersCount} pending`
          : "Pre-Orders",
      icon: PackageCheck,
      badgeCount: pendingPreOrdersCount,
    },
    {
      id: "statements",
      label: `Statements · ${statementBadgeLabel}`,
      icon: BarChart3,
    },
  ];

  return (
    <div className="flex h-full flex-col items-center justify-between bg-sidebar text-sidebar-foreground">
      <div className="flex min-h-0 flex-1 flex-col items-center gap-4 px-1.5 py-4">
        <BrandLogo className="size-8 shrink-0 rounded-lg shadow-[0_1px_2px_rgba(0,0,0,0.28)]" />
        <nav
          aria-label="Primary navigation"
          className="flex shrink-0 flex-col items-center gap-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
                onClick={() => onChangeView(item.id)}
                className={compactRailButtonClass(isActive)}
              >
                <Icon
                  className="size-[18px]"
                  strokeWidth={isActive ? 1.9 : 1.6}
                />
                {item.dot && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-udhari"
                  />
                )}
                {item.badgeCount !== undefined && item.badgeCount > 0 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "num-tabular absolute -top-0.5 -right-0.5 inline-flex min-w-4 items-center justify-center rounded-full px-1 py-0.5 text-[9px] leading-none font-semibold",
                      isActive
                        ? "bg-primary text-primary-foreground ring-1 ring-sidebar-border"
                        : "bg-udhari-soft text-udhari dark:bg-udhari/15"
                    )}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex shrink-0 flex-col items-center gap-1 border-t border-sidebar-border px-1.5 py-2.5">
        {onOpenShopRates && (
          <button
            type="button"
            title="Shop Rates"
            aria-label="Shop Rates"
            onClick={onOpenShopRates}
            className={compactRailButtonClass(false)}
          >
            <IndianRupee
              className="size-[18px]"
              strokeWidth={1.6}
              aria-hidden="true"
            />
          </button>
        )}
        <button
          type="button"
          title={isDark ? "Switch to light mode" : "Switch to dark mode"}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={toggleTheme}
          className={compactRailButtonClass(false)}
        >
          <Moon
            className="size-[18px] dark:hidden"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <Sun
            className="hidden size-[18px] dark:block"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          title="Expand sidebar"
          aria-label="Expand sidebar"
          onClick={onToggleDesktopRail}
          className={compactRailButtonClass(false)}
        >
          <PanelLeftOpen
            className="size-[18px]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}

interface AppSidebarProps extends Omit<SidebarBodyProps, "onNavigate"> {
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

export function AppSidebar({
  mobileOpen,
  onMobileOpenChange,
  ...props
}: AppSidebarProps) {
  // Default to the compact 56px icon rail on the Daily Cashbook, Udhari,
  // Pre-Orders and Statements tabs at `lg:`+. Expanding is opt-in via
  // in-memory React state (resets on reload); the mobile drawer and every
  // other tab keep the full 232px sidebar untouched.
  const [desktopRailExpanded, setDesktopRailExpanded] = React.useState(false);
  const usesDesktopRail =
    props.activeView === "daily" ||
    props.activeView === "udhari" ||
    props.activeView === "preorders" ||
    props.activeView === "statements";
  const compactDesktopRail = usesDesktopRail && !desktopRailExpanded;
  // Four tabs keep every label whole at 375px (Pre-Orders stays reachable from
  // the sidebar drawer, where it carries its pending badge).
  const mobileTabs: Array<{
    id: AppView;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badgeDot?: boolean;
  }> = [
    { id: "assistant", label: "Assistant", icon: MessageSquareText },
    { id: "daily", label: "Cashbook", icon: BookOpen },
    {
      id: "udhari",
      label: "Udhari",
      icon: HandCoins,
      badgeDot: props.totalUdhariPending > 0,
    },
    { id: "statements", label: "Statements", icon: BarChart3 },
  ];

  return (
    <>
      <aside
        aria-label="Workspace navigation"
        className={cn(
          "no-print hidden shrink-0 border-r border-sidebar-border bg-sidebar md:block",
          compactDesktopRail ? "w-[232px] lg:w-[56px]" : "w-[232px]"
        )}
      >
        <div className="pt-safe pb-safe sticky top-0 h-screen">
          <div className={cn("h-full", compactDesktopRail && "lg:hidden")}>
            <SidebarBody
              {...props}
              desktopRailExpanded={desktopRailExpanded}
              onToggleDesktopRail={
                usesDesktopRail
                  ? () => setDesktopRailExpanded((prev) => !prev)
                  : undefined
              }
            />
          </div>
          {compactDesktopRail && (
            <div className="hidden h-full lg:block">
              <CompactSidebarRail
                activeView={props.activeView}
                onChangeView={props.onChangeView}
                totalUdhariPending={props.totalUdhariPending}
                pendingPreOrdersCount={props.pendingPreOrdersCount ?? 0}
                statementBadgeLabel={props.statementBadgeLabel}
                onOpenShopRates={props.onOpenShopRates}
                onToggleDesktopRail={() => setDesktopRailExpanded(true)}
              />
            </div>
          )}
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          className="w-[264px] border-sidebar-border bg-sidebar p-0 [&_[data-slot=sheet-close]]:text-sidebar-muted [&_[data-slot=sheet-close]]:hover:text-sidebar-title"
        >
          <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
          <SidebarBody
            {...props}
            onNavigate={() => onMobileOpenChange(false)}
          />
        </SheetContent>
      </Sheet>

      {/* Fade rows passing under the mobile tab bar instead of a hard slice. */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none fixed inset-x-0 z-30 h-6 bg-gradient-to-t from-background to-transparent print:hidden md:hidden"
        style={{ bottom: "calc(3.5rem + env(safe-area-inset-bottom, 0px))" }}
      />

      {/* Mobile Native Bottom Tab Bar (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="chrome-translucent no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/85 backdrop-blur-md dark:bg-card/85 md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="grid h-14 grid-cols-4 px-2">
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = props.activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => props.onChangeView(tab.id)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] transition-[scale,color] duration-150 ease-[var(--ease-out)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring",
                  isActive
                    ? "font-semibold text-primary"
                    : "font-normal text-muted-foreground"
                )}
              >
                <span
                  className={cn(
                    "relative inline-flex items-center justify-center rounded-md px-3.5 py-1 transition-[scale,background-color,color] duration-180 ease-[var(--ease-out)]",
                    isActive ? "bg-primary-soft scale-100" : "scale-[0.96]"
                  )}
                >
                  <Icon
                    className="size-[18px]"
                    strokeWidth={isActive ? 1.9 : 1.6}
                  />
                  {tab.badgeDot && (
                    <span
                      className="absolute top-0.5 right-2.5 size-1.5 rounded-full bg-udhari"
                      aria-hidden="true"
                    />
                  )}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
