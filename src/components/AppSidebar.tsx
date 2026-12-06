"use client";

import * as React from "react";
import {
  AlertCircle,
  BookOpen,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Download,
  FileText,
  HardDrive,
  Lock,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react";
import { cn } from "cn";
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
import { formatINR, formatWeekdayShort } from "@/lib/format";
import { type DaySummary } from "@/types/ledger";
import { type SyncBackend, type SyncStatus } from "@/types/sync";

export type AppView = "daily" | "online" | "udhari" | "statements";

interface SidebarBodyProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  selectedDate: string;
  todayISO: string;
  onSelectDate: (date: string) => void;
  monthUpiNet?: number;
  statementBadgeLabel: string;
  totalUdhariPending: number;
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
  onNavigate?: () => void;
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

function SidebarBody({
  activeView,
  onChangeView,
  selectedDate,
  todayISO,
  onSelectDate,
  monthUpiNet = 0,
  statementBadgeLabel,
  totalUdhariPending,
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
  onNavigate,
}: SidebarBodyProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [syncOpen, setSyncOpen] = React.useState(false);
  const [backupOpen, setBackupOpen] = React.useState(false);
  const [confirmAction, setConfirmAction] = React.useState<"sample" | "clear" | null>(
    null
  );

  const syncDisplay = React.useMemo(() => {
    if (syncStatus === "syncing") {
      return {
        label: "Syncing…",
        dotClass: "bg-udhari",
        icon: <RefreshCw data-icon="inline-start" className="animate-spin text-muted-foreground" />,
      };
    }
    if (syncStatus === "error") {
      return {
        label: "Sync error",
        dotClass: "bg-expense",
        icon: <AlertCircle data-icon="inline-start" className="text-expense" />,
      };
    }
    if (syncStatus === "offline" || pendingSyncCount > 0) {
      return {
        label:
          pendingSyncCount > 0
            ? `Offline · ${pendingSyncCount}`
            : "Offline",
        dotClass: "bg-udhari",
        icon: <CloudOff data-icon="inline-start" className="text-udhari" />,
      };
    }
    if (syncBackend === "local") {
      return {
        label: "Local mode",
        dotClass: "bg-muted-foreground",
        icon: <HardDrive data-icon="inline-start" className="text-muted-foreground" />,
      };
    }
    return {
      label: "Synced",
      dotClass: "bg-income",
      icon: <Cloud data-icon="inline-start" className="text-income" />,
    };
  }, [syncStatus, syncBackend, pendingSyncCount]);

  const hasTodayRecorded =
    Boolean(todayISO) && recordedSummaries.some((d) => d.date === todayISO);

  return (
    <div className="flex h-full flex-col justify-between bg-sidebar text-sidebar-foreground">
      <div className="flex flex-col gap-6 px-3.5 py-4">
        {/* Brand */}
        <div className="flex items-center gap-2.5 px-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
            <BookOpen className="size-3.5" />
          </div>
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-[13px] font-semibold tracking-tight text-foreground">
              Rashmi Products
            </span>
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              Daily Cash Tally
            </span>
          </div>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary navigation" className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => {
              onChangeView("daily");
              onNavigate?.();
            }}
            className={cn(
              "flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-[13px] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
              activeView === "daily"
                ? "border-border bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(28,27,24,0.06)]"
                : "border-transparent font-medium text-body-ink hover:bg-card/60 hover:text-foreground"
            )}
          >
            <BookOpen className="size-4 shrink-0" />
            <span>Daily Cashbook</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("online");
              onNavigate?.();
            }}
            className={cn(
              "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[13px] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
              activeView === "online"
                ? "border-border bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(28,27,24,0.06)]"
                : "border-transparent font-medium text-body-ink hover:bg-card/60 hover:text-foreground"
            )}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <Smartphone className="size-4 shrink-0" />
              <span>Online / UPI</span>
            </span>
            {monthUpiNet !== 0 && (
              <span
                className={cn(
                  "num-tabular shrink-0 whitespace-nowrap text-[11px] font-medium",
                  monthUpiNet > 0 ? "text-income" : "text-muted-foreground"
                )}
              >
                {formatINR(monthUpiNet, { signed: true })}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("udhari");
              onNavigate?.();
            }}
            className={cn(
              "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[13px] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
              activeView === "udhari"
                ? "border-border bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(28,27,24,0.06)]"
                : "border-transparent font-medium text-body-ink hover:bg-card/60 hover:text-foreground"
            )}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <ReceiptText className="size-4 shrink-0" />
              <span>Udhari</span>
            </span>
            {totalUdhariPending > 0 && (
              <span
                className={cn(
                  "num-tabular shrink-0 whitespace-nowrap text-[11px] font-semibold",
                  activeView === "udhari" ? "text-udhari" : "text-udhari/90"
                )}
              >
                {formatINR(totalUdhariPending)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeView("statements");
              onNavigate?.();
            }}
            className={cn(
              "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[13px] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
              activeView === "statements"
                ? "border-border bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(28,27,24,0.06)]"
                : "border-transparent font-medium text-body-ink hover:bg-card/60 hover:text-foreground"
            )}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <FileText className="size-4 shrink-0" />
              <span>Statements</span>
            </span>
            <span className="num-tabular shrink-0 whitespace-nowrap text-[11px] font-medium text-muted-foreground">
              {statementBadgeLabel}
            </span>
          </button>
        </nav>

        {/* Cashbook / Online Days (only shown on Daily Cashbook & Online / UPI tabs) */}
        {(activeView === "daily" || activeView === "online") && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-2.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {activeView === "online" ? "Online / UPI Days" : "Cashbook Days"}
              </span>
            </div>

            <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
              {todayISO && !hasTodayRecorded && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectDate(todayISO);
                    onChangeView(activeView === "online" ? "online" : "daily");
                    onNavigate?.();
                  }}
                  className={cn(
                    "relative flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
                    selectedDate === todayISO
                      ? "bg-foreground/[0.065] font-semibold text-foreground"
                      : "text-body-ink hover:bg-foreground/[0.035] hover:text-foreground"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        selectedDate === todayISO
                          ? "bg-foreground"
                          : "bg-transparent"
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {formatWeekdayShort(todayISO)} · Today
                    </span>
                  </span>
                  <span className="num-tabular shrink-0 text-muted-foreground">
                    ₹0
                  </span>
                </button>
              )}

              {recordedSummaries.map((day) => {
                const isSelected = day.date === selectedDate;
                const isToday = Boolean(todayISO) && day.date === todayISO;
                const daySidebarNet =
                  activeView === "online" ? day.upiNet : day.cashDayNet;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => {
                      onSelectDate(day.date);
                      onChangeView(activeView === "online" ? "online" : "daily");
                      onNavigate?.();
                    }}
                    className={cn(
                      "relative flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
                      isSelected
                        ? "bg-foreground/[0.065] font-semibold text-foreground"
                        : "text-body-ink hover:bg-foreground/[0.035] hover:text-foreground"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isSelected ? "bg-foreground" : "bg-transparent"
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {formatWeekdayShort(day.date)}
                        {isToday ? " · Today" : ""}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "num-tabular shrink-0 font-medium",
                        daySidebarNet > 0
                          ? "text-income"
                          : "text-muted-foreground"
                      )}
                    >
                      {daySidebarNet === 0
                        ? "₹0"
                        : formatINR(daySidebarNet, { signed: true })}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Sync & Backup Utility */}
      <div className="flex flex-col gap-1 border-t border-sidebar-border px-3 py-2.5">
        <Popover open={syncOpen} onOpenChange={setSyncOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-between text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                <span className="flex items-center gap-2">
                  {syncDisplay.icon}
                  <span>{syncDisplay.label}</span>
                </span>
                <span
                  className={cn("size-1.5 rounded-full", syncDisplay.dotClass)}
                  aria-hidden="true"
                />
              </Button>
            }
          />
          <PopoverContent align="start" side="top" className="w-60 p-2.5">
            <PopoverHeader className="px-1 pb-1.5">
              <PopoverTitle className="text-xs font-semibold">
                {syncBackend === "supabase" ? "Supabase Cloud Sync" : "Local File Sync"}
              </PopoverTitle>
            </PopoverHeader>
            <div className="flex flex-col gap-2 px-1 pb-2 text-[11px] text-muted-foreground">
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
            </div>
            <div className="flex flex-col gap-0.5">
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
                  className={cn(syncStatus === "syncing" && "animate-spin")}
                />
                Sync Now
              </Button>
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
                  <Lock data-icon="inline-start" />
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
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                <DatabaseBackup data-icon="inline-start" />
                <span>Backup &amp; Data</span>
              </Button>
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
                <Download data-icon="inline-start" />
                Export JSON Backup
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload data-icon="inline-start" />
                Import JSON Backup
              </Button>
              <Separator className="my-1" />
              {confirmAction ? (
                <div className="flex flex-col gap-2 rounded-md border border-expense/30 bg-expense-soft/50 p-2">
                  <p className="text-[11px] font-medium text-foreground">
                    {confirmAction === "clear"
                      ? "Start a fresh empty ledger? This replaces all current ledger data."
                      : "Restore the 28 Nov diary sample? This replaces all current ledger data."}
                  </p>
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setConfirmAction(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 bg-expense px-2.5 text-xs text-white hover:bg-expense/90"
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
                    <RotateCcw data-icon="inline-start" />
                    Restore Diary Sample
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="justify-start text-expense hover:bg-expense-soft hover:text-expense"
                    onClick={() => setConfirmAction("clear")}
                  >
                    <Trash2 data-icon="inline-start" />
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
  return (
    <>
      <aside
        aria-label="Workspace navigation"
        className="no-print hidden w-[232px] shrink-0 border-r border-sidebar-border bg-sidebar md:block"
      >
        <div className="sticky top-0 h-screen">
          <SidebarBody {...props} />
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent side="left" className="w-[260px] p-0">
          <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
          <SidebarBody
            {...props}
            onNavigate={() => onMobileOpenChange(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}
