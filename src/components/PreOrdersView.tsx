"use client";

import * as React from "react";
import {
  Ban,
  Copy,
  MessageSquareText,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChannelBadge } from "@/components/LedgerWorkspace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatINR, formatShortDate, parseISODate, toISODate } from "@/lib/format";
import {
  collectUdhariPartyKeys,
  resolvePartyChannel,
} from "@/lib/party-channels";
import { formatSaleLineItemSummary } from "@/lib/party-rates";
import {
  aggregateKitchenPrep,
  buildMarathiKitchenPrepText,
  buildMarathiPreOrderReceipt,
  computePreOrderBalance,
  computePreOrderKpis,
  formatPreOrderDateLabel,
  type KitchenPrepItem,
} from "@/lib/preorders";
import {
  buildPreOrdersScheduleRail,
  countActivePreOrdersByChannel,
  matchesScheduleSelection,
  type ScheduleRailSelection,
} from "@/lib/preorders-rail";
import type {
  CustomerChannel,
  LedgerStore,
  PreOrder,
  PreOrderSettlementMode,
  ProductUnit,
} from "@/types/ledger";

type QueueStatusFilter = "active" | "delivered" | "cancelled" | "all";
type ActiveStatus = "booked" | "preparing" | "ready";

interface PreOrdersViewProps {
  store: LedgerStore;
  todayISO: string;
  search: string;
  onSearchChange?: (value: string) => void;
  onOpenNewPreOrder?: () => void;
  onEditPreOrder: (order: PreOrder) => void;
  onDeletePreOrder: (id: string) => void;
  onCancelPreOrder: (id: string) => void;
  onSetPreOrderStatus: (id: string, status: ActiveStatus) => void;
  onDeliverPreOrder: (
    order: PreOrder,
    settlementMode: PreOrderSettlementMode
  ) => void;
}

const ACTIVE_STATUS_STEPS: ReadonlyArray<{
  id: ActiveStatus;
  label: string;
}> = [
  { id: "booked", label: "Booked" },
  { id: "preparing", label: "Preparing" },
  { id: "ready", label: "Ready" },
];

function resolveOrderChannel(
  order: PreOrder,
  store: LedgerStore,
  udhariPartyKeys: Set<string>
): CustomerChannel {
  if (order.channel === "wholesale" || order.channel === "direct") {
    return order.channel;
  }
  return resolvePartyChannel(
    order.customer,
    store.partyChannels,
    udhariPartyKeys
  );
}

function buildWhatsAppUrl(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  const normalized =
    digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

function formatUnitLabel(unit: ProductUnit): string {
  if (unit === "pkt") return "pkt";
  if (unit === "kg") return "kg";
  return "pc";
}

function compareQueueOrders(a: PreOrder, b: PreOrder): number {
  if (a.deliveryDate !== b.deliveryDate) {
    return a.deliveryDate.localeCompare(b.deliveryDate);
  }
  const slotA = a.deliverySlot ?? "";
  const slotB = b.deliverySlot ?? "";
  if (slotA !== slotB) {
    if (!slotA) return 1;
    if (!slotB) return -1;
    return slotA.localeCompare(slotB);
  }
  return a.createdAt.localeCompare(b.createdAt);
}

function matchesOrderSearch(order: PreOrder, query: string): boolean {
  if (!query) return true;
  const haystack = [
    order.customer,
    order.phone ?? "",
    order.campaign ?? "",
    order.deliverySlot ?? "",
    order.note ?? "",
    ...order.items.map((item) => item.productName),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

const LG_QUERY = "(min-width: 1024px)";
function subscribeLg(onChange: () => void) {
  const mql = window.matchMedia(LG_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}
const getLgSnapshot = () => window.matchMedia(LG_QUERY).matches;
const getServerLgSnapshot = () => false;

function useIsLgUp() {
  return React.useSyncExternalStore(
    subscribeLg,
    getLgSnapshot,
    getServerLgSnapshot
  );
}

function addDaysISO(dateStr: string, days: number): string {
  const dt = parseISODate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return toISODate(dt);
}

function formatRailDateLabel(date: string, todayISO: string): string {
  if (todayISO && date === todayISO) {
    return `Today · ${formatShortDate(date)}`;
  }
  if (todayISO && date === addDaysISO(todayISO, 1)) {
    return `Tomorrow · ${formatShortDate(date)}`;
  }
  return formatShortDate(date);
}

function isSameSelection(
  a: ScheduleRailSelection,
  b: ScheduleRailSelection
): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "date" && b.kind === "date") return a.date === b.date;
  if (a.kind === "campaign" && b.kind === "campaign") {
    return a.campaignKey === b.campaignKey;
  }
  return true;
}

type RailValueTone = "udhari" | "income" | "expense" | "muted";

const railSectionLabelClass =
  "px-3 pt-2.5 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase";

function ScheduleRailRow({
  label,
  sublabel,
  value,
  valueTone,
  active,
  onSelect,
}: {
  label: string;
  sublabel: string;
  value: string;
  valueTone: RailValueTone;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors motion-reduce:transition-none",
        active ? "bg-primary-soft" : "hover:bg-surface-warm/70"
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-xs font-medium text-foreground">
          {label}
        </span>
        <span className="num-tabular truncate text-[10.5px] leading-tight text-muted-foreground">
          {sublabel}
        </span>
      </span>
      <span
        className={cn(
          "num-tabular shrink-0 text-[11.5px] font-semibold whitespace-nowrap",
          valueTone === "udhari"
            ? "text-udhari"
            : valueTone === "income"
              ? "text-income"
              : valueTone === "expense"
                ? "text-expense"
                : "text-muted-foreground"
        )}
      >
        {value}
      </span>
    </button>
  );
}

function TickerStatusPill({
  label,
  tone,
}: {
  label: string;
  tone: "udhari" | "income";
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-semibold whitespace-nowrap",
        tone === "udhari"
          ? "border-udhari/30 bg-udhari-soft text-udhari"
          : "border-income/30 bg-income-soft text-income"
      )}
    >
      {label}
    </span>
  );
}

function StatusBadge({ status }: { status: PreOrder["status"] }) {
  if (status === "delivered") {
    return (
      <Badge
        variant="secondary"
        className="h-5 border-transparent bg-income-soft px-2 text-[10px] font-medium text-income"
      >
        Delivered
      </Badge>
    );
  }
  if (status === "cancelled") {
    return (
      <Badge
        variant="secondary"
        className="h-5 border-transparent bg-expense-soft px-2 text-[10px] font-medium text-expense"
      >
        Cancelled
      </Badge>
    );
  }
  return null;
}

function StatusProgression({
  order,
  onSetStatus,
}: {
  order: PreOrder;
  onSetStatus: (id: string, status: ActiveStatus) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Pre-order status"
      className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-0.5 dark:bg-background"
    >
      {ACTIVE_STATUS_STEPS.map((step) => {
        const active = order.status === step.id;
        return (
          <button
            key={step.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSetStatus(order.id, step.id)}
            className={cn(
              "h-11 rounded-[6px] px-3 text-[11px] font-medium whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none sm:h-7 sm:px-2 sm:text-[10px]",
              active
                ? "bg-card text-primary shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {step.label}
          </button>
        );
      })}
    </div>
  );
}

function DeliverPopover({
  order,
  onDeliver,
  compact = false,
}: {
  order: PreOrder;
  onDeliver: (order: PreOrder, mode: PreOrderSettlementMode) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const balance = computePreOrderBalance(order);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant={balance > 0 ? "default" : "outline"}
            className={cn(
              "h-8 px-2.5 text-[11px] font-medium",
              compact && "h-11 text-xs",
              balance === 0 &&
                "border-income/40 bg-income-soft text-income hover:bg-income-soft/80 hover:text-income"
            )}
          >
            {balance > 0 ? "Deliver" : "Mark Delivered"}
          </Button>
        }
      />
      <PopoverContent align="end" className="w-[min(17rem,calc(100vw-2rem))] p-3">
        <PopoverHeader className="gap-1">
          <PopoverTitle className="text-xs font-semibold text-foreground">
            {balance > 0
              ? `Settle ${formatINR(balance)} on delivery`
              : "Fully paid in advance"}
          </PopoverTitle>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {balance > 0
              ? "Choose how the balance is collected. This posts today's linked entry."
              : "Mark delivered with zero Cashbook or Udhari entries — no double-counting."}
          </p>
        </PopoverHeader>

        {balance > 0 ? (
          <div className="flex flex-col gap-1.5">
            {(
              [
                { mode: "cash" as const, label: "Cash", hint: "Cashbook income" },
                { mode: "upi" as const, label: "UPI", hint: "Cashbook UPI income" },
                {
                  mode: "udhari" as const,
                  label: "Udhari",
                  hint: "Adds balance to customer Khata",
                },
              ] as const
            ).map((option) => (
              <button
                key={option.mode}
                type="button"
                onClick={() => {
                  onDeliver(order, option.mode);
                  setOpen(false);
                }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:border-primary/50 hover:bg-primary-soft sm:min-h-0"
              >
                <span className="text-xs font-medium text-foreground">
                  {option.label}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {option.hint}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onDeliver(order, "cash");
              setOpen(false);
            }}
            className="h-11 w-full text-xs font-semibold sm:h-9"
          >
            Mark Delivered
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ConfirmPopover({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
  destructive = false,
}: {
  trigger: React.ReactElement;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent align="end" className="w-[min(17rem,calc(100vw-2rem))] p-3">
        <PopoverHeader className="gap-1">
          <PopoverTitle className="text-xs font-semibold text-foreground">
            {title}
          </PopoverTitle>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {description}
          </p>
        </PopoverHeader>
        <div className="flex items-center justify-end gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setOpen(false)}
            className="h-11 text-xs sm:h-9"
          >
            Keep
          </Button>
          <Button
            type="button"
            size="sm"
            variant={destructive ? "destructive" : "default"}
            onClick={() => {
              onConfirm();
              setOpen(false);
            }}
            className="h-11 text-xs sm:h-9"
          >
            {confirmLabel}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function KitchenPrepTile({
  item,
  marathiName,
}: {
  item: KitchenPrepItem;
  marathiName?: string;
}) {
  return (
    <div className="flex flex-col justify-between rounded-2xl border border-border/70 bg-surface-warm/75 px-3 py-2.5 transition-colors hover:bg-surface-warm sm:rounded-lg dark:bg-surface-warm/40 dark:hover:bg-surface-warm/60">
      <div className="min-w-0">
        <p
          className="truncate text-xs font-medium text-foreground"
          title={item.productName}
        >
          {item.productName}
        </p>
        {marathiName && (
          <p className="marathi-cue mt-0.5 truncate text-[11px] text-muted-foreground">
            {marathiName}
          </p>
        )}
      </div>
      <div className="num-tabular mt-2 flex items-baseline justify-between gap-1.5">
        <div className="flex items-baseline gap-1">
          <span className="text-[22px] leading-none font-semibold tracking-[-0.02em] text-foreground">
            {item.totalQty}
          </span>
          <span className="text-[11px] font-medium text-muted-foreground">
            {formatUnitLabel(item.unit)}
          </span>
        </div>
        <span className="shrink-0 rounded-full bg-card/85 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          {item.orderCount} ord
        </span>
      </div>
    </div>
  );
}

export function PreOrdersView({
  store,
  todayISO,
  search,
  onSearchChange,
  onOpenNewPreOrder,
  onEditPreOrder,
  onDeletePreOrder,
  onCancelPreOrder,
  onSetPreOrderStatus,
  onDeliverPreOrder,
}: PreOrdersViewProps) {
  const orders = React.useMemo(() => store.preOrders ?? [], [store.preOrders]);
  const udhariPartyKeys = React.useMemo(
    () =>
      collectUdhariPartyKeys({
        udhariOrders: store.udhariOrders,
        udhariPayments: store.udhariPayments,
        knownUdhariCustomers: store.knownUdhariCustomers,
      }),
    [store.udhariOrders, store.udhariPayments, store.knownUdhariCustomers]
  );

  const kpis = React.useMemo(
    () => computePreOrderKpis(orders, store.partyChannels, udhariPartyKeys),
    [orders, store.partyChannels, udhariPartyKeys]
  );

  const [campaignFilter, setCampaignFilter] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] =
    React.useState<QueueStatusFilter>("active");
  const [prepDateFilter, setPrepDateFilter] = React.useState<string>("all");
  // Desktop (`lg:`+) Delivery Schedule rail selection; tablet/mobile keep the
  // existing campaign + status filter bar below.
  const [scheduleSelection, setScheduleSelection] =
    React.useState<ScheduleRailSelection>({ kind: "all_active" });

  const rail = React.useMemo(
    () => buildPreOrdersScheduleRail(orders, todayISO),
    [orders, todayISO]
  );

  const isLgUp = useIsLgUp();

  const campaignRowsVisible =
    rail.campaigns.length > 1 ||
    rail.campaigns.some((campaign) => campaign.campaignKey !== "general");

  // If the bucket the user selected disappears (last order delivered,
  // cancelled, or deleted), fall back to `All upcoming` instead of leaving
  // the rail unhighlighted and the queue/prep stuck empty.
  const effectiveScheduleSelection: ScheduleRailSelection =
    React.useMemo(() => {
      switch (scheduleSelection.kind) {
        case "overdue":
          return rail.overdueCount > 0
            ? scheduleSelection
            : { kind: "all_active" };
        case "date":
          return rail.upcomingDates.some(
            (row) => row.date === scheduleSelection.date
          )
            ? scheduleSelection
            : { kind: "all_active" };
        case "campaign":
          return campaignRowsVisible &&
            rail.campaigns.some(
              (campaign) =>
                campaign.campaignKey === scheduleSelection.campaignKey
            )
            ? scheduleSelection
            : { kind: "all_active" };
        case "cancelled":
          return rail.cancelledCount > 0
            ? scheduleSelection
            : { kind: "all_active" };
        default:
          return scheduleSelection;
      }
    }, [scheduleSelection, rail, campaignRowsVisible]);

  // At `lg+` the Delivery Schedule rail owns filtering, so prep follows the
  // effective rail selection; below `lg` the local filter state stays put.
  const effectivePrepDateFilter = isLgUp
    ? effectiveScheduleSelection.kind === "date"
      ? effectiveScheduleSelection.date
      : "all"
    : prepDateFilter;

  const effectiveCampaignFilter = isLgUp
    ? effectiveScheduleSelection.kind === "campaign"
      ? effectiveScheduleSelection.label
      : "all"
    : campaignFilter;

  const selectSchedule = (next: ScheduleRailSelection) => {
    setScheduleSelection(next);
    // Keep Kitchen Prep in sync with the rail: a date narrows prep to that
    // day, a campaign narrows prep to that campaign, and any other selection
    // resets prep to all upcoming orders.
    if (next.kind === "date") {
      setPrepDateFilter(next.date);
      setCampaignFilter("all");
    } else if (next.kind === "campaign") {
      setPrepDateFilter("all");
      setCampaignFilter(next.label);
    } else {
      setPrepDateFilter("all");
      setCampaignFilter("all");
    }
  };

  const campaigns = React.useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const order of orders) {
      const name = order.campaign?.trim() || "General";
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(name);
    }
    return result.sort((a, b) => a.localeCompare(b));
  }, [orders]);

  const queue = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    const campaignKey =
      campaignFilter === "all" ? null : campaignFilter.toLowerCase();
    return orders
      .filter((order) => {
        if (campaignKey) {
          const orderCampaign = (order.campaign?.trim() || "General").toLowerCase();
          if (orderCampaign !== campaignKey) return false;
        }
        if (statusFilter === "active") {
          if (order.status === "delivered" || order.status === "cancelled") {
            return false;
          }
        } else if (statusFilter === "delivered") {
          if (order.status !== "delivered") return false;
        } else if (statusFilter === "cancelled") {
          if (order.status !== "cancelled") return false;
        }
        return matchesOrderSearch(order, query);
      })
      .sort(compareQueueOrders);
  }, [orders, campaignFilter, statusFilter, search]);

  const desktopQueue = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders
      .filter((order) =>
        matchesScheduleSelection(order, effectiveScheduleSelection, todayISO)
      )
      .filter((order) => matchesOrderSearch(order, query))
      .sort(compareQueueOrders);
  }, [orders, effectiveScheduleSelection, search, todayISO]);

  const activeQueue = isLgUp ? desktopQueue : queue;

  const activeOrders = React.useMemo(
    () =>
      orders.filter(
        (order) =>
          order.status !== "delivered" && order.status !== "cancelled"
      ),
    [orders]
  );

  const activeChannelCounts = React.useMemo(
    () =>
      countActivePreOrdersByChannel(
        activeOrders,
        store.partyChannels,
        udhariPartyKeys
      ),
    [activeOrders, store.partyChannels, udhariPartyKeys]
  );

  const dueTodayCount = React.useMemo(
    () =>
      todayISO
        ? activeOrders.filter((order) => order.deliveryDate === todayISO)
            .length
        : 0,
    [activeOrders, todayISO]
  );

  const dateTabs = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of activeOrders) {
      counts.set(order.deliveryDate, (counts.get(order.deliveryDate) ?? 0) + 1);
    }
    const dates = Array.from(counts.keys())
      .filter((date) => !todayISO || date >= todayISO)
      .sort()
      .slice(0, 3);
    if (
      effectivePrepDateFilter !== "all" &&
      !dates.includes(effectivePrepDateFilter)
    ) {
      dates.push(effectivePrepDateFilter);
    }
    return dates.map((date) => ({
      date,
      count: counts.get(date) ?? 0,
    }));
  }, [activeOrders, todayISO, effectivePrepDateFilter]);

  const prepItems = React.useMemo(
    () =>
      aggregateKitchenPrep(orders, {
        deliveryDate: effectivePrepDateFilter,
        campaign: effectiveCampaignFilter,
        includeDelivered: false,
      }),
    [orders, effectivePrepDateFilter, effectiveCampaignFilter]
  );

  const topPrep = prepItems[0] ?? null;
  const slotCount = React.useMemo(() => {
    const slots = new Set<string>();
    for (const order of activeOrders) {
      if (
        effectivePrepDateFilter !== "all" &&
        order.deliveryDate !== effectivePrepDateFilter
      ) {
        continue;
      }
      if (
        effectiveCampaignFilter !== "all" &&
        (order.campaign?.trim() || "General").toLowerCase() !==
          effectiveCampaignFilter.toLowerCase()
      ) {
        continue;
      }
      const slot = order.deliverySlot?.trim();
      if (slot) slots.add(slot);
    }
    return slots.size;
  }, [activeOrders, effectivePrepDateFilter, effectiveCampaignFilter]);

  const productMarathiByKey = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const product of store.products ?? []) {
      if (!product.marathiName) continue;
      map.set(product.id.trim().toLowerCase(), product.marathiName);
      map.set(product.name.trim().toLowerCase(), product.marathiName);
    }
    return map;
  }, [store.products]);

  const getMarathiName = (item: KitchenPrepItem): string | undefined => {
    const id = item.productId?.trim().toLowerCase();
    if (id && productMarathiByKey.has(id)) return productMarathiByKey.get(id);
    const name = item.productName.trim().toLowerCase();
    return productMarathiByKey.get(name);
  };

  const handleCopyPrep = async () => {
    const text = buildMarathiKitchenPrepText(
      prepItems,
      effectivePrepDateFilter === "all"
        ? "सर्व आगामी ऑर्डर"
        : formatPreOrderDateLabel(effectivePrepDateFilter),
      effectiveCampaignFilter === "all" ? undefined : effectiveCampaignFilter
    );
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied Marathi prep list", {
        description:
          prepItems.length > 0
            ? `${prepItems.length} ${prepItems.length === 1 ? "item" : "items"} · ready for WhatsApp`
            : "No active prep items in this view",
      });
    } catch {
      toast.error("Could not access clipboard");
    }
  };

  const handleWhatsApp = async (order: PreOrder) => {
    const text = buildMarathiPreOrderReceipt(order);
    const phone = order.phone?.trim() ?? "";
    if (phone.replace(/\D/g, "").length >= 10) {
      window.open(
        buildWhatsAppUrl(phone, text),
        "_blank",
        "noopener,noreferrer"
      );
      toast.success(`Opening WhatsApp for ${order.customer}`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied Marathi message for ${order.customer}`);
    } catch {
      toast.error("Could not access clipboard");
    }
  };

  const renderActions = (order: PreOrder, compact: boolean) => {
    const isActive =
      order.status !== "delivered" && order.status !== "cancelled";
    const iconButtonClass = compact ? "size-11" : "size-8";
    return (
      <div
        className={cn(
          "flex flex-wrap items-center gap-1",
          compact ? "justify-start" : "justify-end"
        )}
      >
        {isActive && (
          <>
            <DeliverPopover
              order={order}
              onDeliver={onDeliverPreOrder}
              compact={compact}
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`Send WhatsApp message to ${order.customer}`}
              title="WhatsApp Marathi message"
              onClick={() => void handleWhatsApp(order)}
              className={cn(
                iconButtonClass,
                "text-muted-foreground hover:bg-income-soft hover:text-income"
              )}
            >
              <MessageSquareText strokeWidth={1.6} />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`Edit pre-order for ${order.customer}`}
              title="Edit"
              onClick={() => onEditPreOrder(order)}
              className={cn(
                iconButtonClass,
                "text-muted-foreground hover:bg-primary-soft hover:text-primary"
              )}
            >
              <Pencil strokeWidth={1.6} />
            </Button>
            <ConfirmPopover
              trigger={
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Cancel pre-order for ${order.customer}`}
                  title="Cancel pre-order"
                  className={cn(
                    iconButtonClass,
                    "text-muted-foreground hover:bg-udhari-soft hover:text-udhari"
                  )}
                >
                  <Ban strokeWidth={1.6} />
                </Button>
              }
              title="Cancel this pre-order?"
              description="The order is marked cancelled and leaves kitchen prep. Any advance already logged in the Cashbook stays untouched."
              confirmLabel="Cancel Order"
              onConfirm={() => onCancelPreOrder(order.id)}
            />
          </>
        )}
        {order.status === "delivered" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleWhatsApp(order)}
            className={cn(
              "h-8 gap-1.5 px-2.5 text-[11px] font-medium",
              compact && "h-11 text-xs"
            )}
          >
            <MessageSquareText data-icon="inline-start" strokeWidth={1.6} />
            <span>WhatsApp Receipt</span>
          </Button>
        )}
        <ConfirmPopover
          trigger={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`Delete pre-order for ${order.customer}`}
              title="Delete pre-order"
              className={cn(
                iconButtonClass,
                "text-muted-foreground/70 hover:bg-expense-soft hover:text-expense"
              )}
            >
              <Trash2 strokeWidth={1.6} />
            </Button>
          }
          title="Delete this pre-order?"
          description="This removes only the pre-order record. Cashbook entries and Udhari orders already posted are kept."
          confirmLabel="Delete"
          destructive
          onConfirm={() => onDeletePreOrder(order.id)}
        />
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background pb-36 sm:pb-0">
      <section
        aria-label="Pre-order overview"
        className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[24px]">
              Pre-Orders
            </h1>
            <span className="marathi-cue text-[11px] font-medium text-muted-foreground">
              आगाऊ ऑर्डर
            </span>
          </div>
          <span className="num-tabular hidden text-[11px] text-muted-foreground sm:inline">
            {kpis.totalOrders} booked · {kpis.pendingCount} pending ·{" "}
            {kpis.deliveredCount} delivered
          </span>
        </div>

        {/* Calm Slice-style mobile hero (< sm): centered active count + two stat cards */}
        <div className="mt-3 sm:hidden">
          <div className="rounded-2xl border border-border bg-card px-4 py-4 text-center shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <span className="metric-label">Active Orders</span>
            <div className="mt-1.5 flex items-baseline justify-center gap-1.5">
              <span className="num-tabular text-[34px] leading-none font-semibold tracking-[-0.03em] text-foreground">
                {activeOrders.length}
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                {activeOrders.length === 1 ? "order" : "orders"}
              </span>
            </div>
            {dueTodayCount > 0 && (
              <div className="mt-2.5 flex justify-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-udhari-soft px-2.5 py-1 text-[11px] font-semibold text-udhari">
                  <span
                    className="size-1.5 rounded-full bg-udhari"
                    aria-hidden="true"
                  />
                  Due Today · {dueTodayCount}
                </span>
              </div>
            )}
            <p className="num-tabular mt-2 text-[11px] leading-4 text-muted-foreground">
              {kpis.totalOrders} booked · Total {formatINR(kpis.totalBooked)}
              {topPrep
                ? ` · ${topPrep.totalQty} ${formatUnitLabel(topPrep.unit)} prep`
                : ""}
            </p>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <span className="metric-label">Pending Value</span>
              <div className="mt-1.5">
                <CurrencyAmount
                  value={kpis.totalBalanceDue}
                  className={cn(
                    "text-[18px] leading-none font-semibold tracking-[-0.02em]",
                    kpis.totalBalanceDue > 0
                      ? "text-udhari"
                      : "text-muted-foreground"
                  )}
                />
              </div>
              <span className="num-tabular mt-1.5 block text-[11px] leading-4 text-muted-foreground">
                {kpis.pendingCount} pending{" "}
                {kpis.pendingCount === 1 ? "order" : "orders"}
              </span>
            </div>
            <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <span className="metric-label">Advance &amp; Collected</span>
              <div className="mt-1.5">
                <CurrencyAmount
                  value={kpis.totalCollected}
                  className={cn(
                    "text-[18px] leading-none font-semibold tracking-[-0.02em]",
                    kpis.totalCollected > 0
                      ? "text-income"
                      : "text-muted-foreground"
                  )}
                />
              </div>
              <span className="mt-1.5 block text-[11px] leading-4 text-muted-foreground">
                Synced to Cashbook
              </span>
            </div>
          </div>
        </div>

        {/* Unified 4-column hairline KPI bar (sm..lg tablet) */}
        <div className="mt-4 hidden grid-cols-2 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:grid lg:hidden dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="col-span-2 min-w-0 border-b border-border/70 bg-surface-warm/65 px-4 py-3.5 sm:px-5 sm:py-4 lg:col-span-1 lg:border-r lg:border-b-0 dark:bg-surface-warm/40">
            <span className="metric-label">Total Booked</span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={kpis.totalBooked}
                variant="hero"
                className="text-[26px] leading-none font-semibold tracking-[-0.025em] text-foreground sm:text-[28px]"
              />
            </div>
            <span className="num-tabular mt-2 block text-[11px] text-muted-foreground">
              {kpis.totalOrders} {kpis.totalOrders === 1 ? "order" : "orders"} ·{" "}
              {kpis.shopCount} shops · {kpis.directCount} direct
            </span>
          </div>

          <div className="min-w-0 border-r border-b border-border/70 px-4 py-3.5 sm:px-5 sm:py-4 lg:border-b-0">
            <span className="metric-label">Advance &amp; Collected (जमा)</span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={kpis.totalCollected}
                className={cn(
                  "text-[22px] leading-none font-semibold tracking-[-0.02em]",
                  kpis.totalCollected > 0
                    ? "text-income"
                    : "text-muted-foreground"
                )}
              />
            </div>
            <span className="mt-2 block text-[11px] text-muted-foreground">
              Synced to Cashbook · cash/UPI only
            </span>
          </div>

          <div className="min-w-0 border-b border-border/70 px-4 py-3.5 sm:px-5 sm:py-4 lg:border-r lg:border-b-0">
            <span className="metric-label">Balance on Delivery</span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={kpis.totalBalanceDue}
                className={cn(
                  "text-[22px] leading-none font-semibold tracking-[-0.02em]",
                  kpis.totalBalanceDue > 0
                    ? "text-udhari"
                    : "text-muted-foreground"
                )}
              />
            </div>
            <span className="num-tabular mt-2 block text-[11px] text-muted-foreground">
              {kpis.pendingCount} pending{" "}
              {kpis.pendingCount === 1 ? "order" : "orders"}
            </span>
          </div>

          <div className="col-span-2 min-w-0 px-4 py-3.5 sm:px-5 sm:py-4 lg:col-span-1">
            <span className="metric-label">Kitchen Target</span>
            <div className="num-tabular mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.02em] text-foreground">
              {topPrep
                ? `${topPrep.totalQty} ${formatUnitLabel(topPrep.unit)}`
                : "—"}
            </div>
            <span className="mt-2 block text-[11px] text-muted-foreground">
              {topPrep
                ? `${topPrep.productName} · ${slotCount} ${
                    slotCount === 1 ? "slot" : "slots"
                  }`
                : "No active prep"}
            </span>
          </div>
        </div>

        {/* Desktop Pre-Orders Ticker — one slim hairline bar at lg+: warm
            pending-delivery hero cell plus advance/balance/kitchen cells.
            TopBar owns the primary `+ New Pre-Order` CTA on desktop. Mobile
            hero and tablet bar stay as-is. */}
        <div className="mt-4 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] lg:divide-x lg:divide-border/70">
          <div className="flex min-w-0 flex-col justify-center gap-1 bg-surface-warm/65 px-3.5 py-3 xl:px-4 dark:bg-surface-warm/40">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="metric-label shrink-0 whitespace-nowrap">
                Pending Delivery
              </span>
              {rail.dueTodayCount > 0 ? (
                <TickerStatusPill
                  label={`${rail.dueTodayCount} today`}
                  tone="udhari"
                />
              ) : rail.activeCount === 0 ? (
                <TickerStatusPill label="All clear" tone="income" />
              ) : null}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="num-tabular text-[25px] leading-none font-semibold tracking-[-0.025em] text-foreground">
                {rail.activeCount}
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                {rail.activeCount === 1 ? "order" : "orders"}
              </span>
            </div>
            <span className="num-tabular truncate text-[10.5px] leading-tight text-muted-foreground">
              Booked {formatINR(rail.activeBookedTotal)} ·{" "}
              {activeChannelCounts.shopCount}{" "}
              {activeChannelCounts.shopCount === 1 ? "shop" : "shops"} ·{" "}
              {activeChannelCounts.directCount} direct
            </span>
          </div>

          <div className="flex min-w-0 flex-col justify-center gap-1 px-3.5 py-3 xl:px-4">
            <span
              title="Advance & Collected (जमा)"
              className="metric-label truncate"
            >
              Advance &amp; Collected (जमा)
            </span>
            <CurrencyAmount
              value={kpis.totalCollected}
              className={cn(
                "text-[19px] leading-none font-semibold tracking-[-0.02em]",
                kpis.totalCollected > 0
                  ? "text-income"
                  : "text-muted-foreground"
              )}
            />
            <span className="truncate text-[10.5px] leading-tight text-muted-foreground">
              Synced to Cashbook
            </span>
          </div>

          <div className="flex min-w-0 flex-col justify-center gap-1 px-3.5 py-3 xl:px-4">
            <span
              title="Balance on Delivery"
              className="metric-label truncate"
            >
              Balance on Delivery
            </span>
            <CurrencyAmount
              value={kpis.totalBalanceDue}
              className={cn(
                "text-[19px] leading-none font-semibold tracking-[-0.02em]",
                kpis.totalBalanceDue > 0
                  ? "text-udhari"
                  : "text-muted-foreground"
              )}
            />
            <span className="num-tabular truncate text-[10.5px] leading-tight text-muted-foreground">
              {kpis.pendingCount} pending{" "}
              {kpis.pendingCount === 1 ? "order" : "orders"}
            </span>
          </div>

          <div className="flex min-w-0 flex-col justify-center gap-1 px-3.5 py-3 xl:px-4">
            <span title="Kitchen Target" className="metric-label truncate">
              Kitchen Target
            </span>
            <div className="num-tabular text-[19px] leading-none font-semibold tracking-[-0.02em] text-foreground">
              {topPrep
                ? `${topPrep.totalQty} ${formatUnitLabel(topPrep.unit)}`
                : "—"}
            </div>
            <span className="truncate text-[10.5px] leading-tight text-muted-foreground">
              {topPrep
                ? `${topPrep.productName} · ${slotCount} ${
                    slotCount === 1 ? "slot" : "slots"
                  }`
                : "No active prep"}
            </span>
          </div>
        </div>

        {/* De-boxed campaign & status filter bar (hidden at lg+ where the
            Delivery Schedule rail owns desktop filtering) */}
        <div className="mt-4 flex flex-col gap-2.5 lg:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Campaign
            </span>
            {["all", ...campaigns].map((campaign) => {
              const active =
                campaignFilter.toLowerCase() === campaign.toLowerCase();
              const label = campaign === "all" ? "All" : campaign;
              return (
                <button
                  key={campaign}
                  type="button"
                  onClick={() => setCampaignFilter(campaign)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border border-transparent px-3 py-1 text-[11px] font-medium transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none sm:min-h-0 sm:px-2.5",
                    active
                      ? "bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                      : "bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
            <ToggleGroup
              value={[statusFilter]}
              onValueChange={(vals) => {
                const next = vals[vals.length - 1];
                if (
                  next === "active" ||
                  next === "delivered" ||
                  next === "cancelled" ||
                  next === "all"
                ) {
                  setStatusFilter(next);
                }
              }}
              spacing={0}
              className="grid w-full grid-cols-4 rounded-lg bg-muted p-0.5 dark:bg-background sm:flex sm:w-auto"
              aria-label="Filter pre-orders by status"
            >
              {(
                [
                  { id: "active", label: "Active" },
                  { id: "delivered", label: "Delivered" },
                  { id: "cancelled", label: "Cancelled" },
                  { id: "all", label: "All" },
                ] as const
              ).map((option) => (
                <ToggleGroupItem
                  key={option.id}
                  value={option.id}
                  className="h-11 rounded-md border-0 px-3 text-[11px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] sm:h-7 sm:px-2.5"
                >
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <div className="relative w-full min-w-0 sm:max-w-64">
              <Search
                strokeWidth={1.6}
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder="Search customer, item, slot..."
                aria-label="Search pre-orders"
                readOnly={!onSearchChange}
                className="h-11 border-transparent bg-muted/65 pr-2.5 pl-8 text-base hover:bg-muted focus-visible:border-primary focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-primary/25 sm:h-8 sm:text-xs"
              />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-4 mb-6 flex flex-col gap-3 sm:mx-6 lg:flex-row lg:items-start lg:gap-4">
        {/* Desktop Delivery Schedule rail (lg+ only) */}
        <aside
            aria-label="Delivery schedule"
            className="hidden w-[256px] shrink-0 flex-col self-start overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.03)] lg:flex xl:w-[272px] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3 py-2">
              <h2 className="min-w-0 truncate text-xs font-semibold text-foreground">
                Delivery Schedule
              </h2>
              <span className="num-tabular inline-flex shrink-0 items-center rounded-full border border-border bg-card px-2 py-0.5 text-[10.5px] leading-none font-medium whitespace-nowrap text-muted-foreground">
                {rail.activeCount} open
              </span>
            </div>

            <div className="flex flex-col py-1">
              <ScheduleRailRow
                label="All upcoming"
                sublabel={`${rail.activeCount} ${
                  rail.activeCount === 1 ? "order" : "orders"
                }${
                  rail.overdueCount > 0
                    ? ` · ${rail.overdueCount} overdue`
                    : ""
                }`}
                value={formatINR(rail.activeBalanceDue)}
                valueTone={rail.activeBalanceDue > 0 ? "udhari" : "muted"}
                active={isSameSelection(effectiveScheduleSelection, {
                  kind: "all_active",
                })}
                onSelect={() => selectSchedule({ kind: "all_active" })}
              />
              {rail.overdueCount > 0 && (
                <ScheduleRailRow
                  label="Overdue"
                  sublabel={`${rail.overdueCount} ${
                    rail.overdueCount === 1 ? "order" : "orders"
                  } past delivery date`}
                  value={formatINR(rail.overdueBalanceDue)}
                  valueTone="expense"
                  active={isSameSelection(effectiveScheduleSelection, {
                    kind: "overdue",
                  })}
                  onSelect={() => selectSchedule({ kind: "overdue" })}
                />
              )}
              {rail.upcomingDates.length > 0 && (
                <>
                  <span className={railSectionLabelClass}>Dates</span>
                  {rail.upcomingDates.map((row) => (
                    <ScheduleRailRow
                      key={row.date}
                      label={formatRailDateLabel(row.date, todayISO)}
                      sublabel={`${row.count} ${
                        row.count === 1 ? "order" : "orders"
                      }${
                        row.readyCount > 0
                          ? ` · ${row.readyCount} ready`
                          : ""
                      }`}
                      value={formatINR(row.balanceDue)}
                      valueTone={row.balanceDue > 0 ? "udhari" : "muted"}
                      active={isSameSelection(effectiveScheduleSelection, {
                        kind: "date",
                        date: row.date,
                      })}
                      onSelect={() =>
                        selectSchedule({ kind: "date", date: row.date })
                      }
                    />
                  ))}
                </>
              )}
            </div>

            {(rail.campaigns.length > 1 ||
              rail.campaigns.some((c) => c.campaignKey !== "general")) && (
              <div className="flex flex-col border-t border-border/70 py-1">
                <span className={railSectionLabelClass}>Campaigns</span>
                {rail.campaigns.map((campaign) => (
                  <ScheduleRailRow
                    key={campaign.campaignKey}
                    label={campaign.label}
                    sublabel={`${campaign.count} ${
                      campaign.count === 1 ? "order" : "orders"
                    }`}
                    value={formatINR(campaign.balanceDue)}
                    valueTone={campaign.balanceDue > 0 ? "udhari" : "muted"}
                    active={isSameSelection(effectiveScheduleSelection, {
                      kind: "campaign",
                      campaignKey: campaign.campaignKey,
                      label: campaign.label,
                    })}
                    onSelect={() =>
                      selectSchedule({
                        kind: "campaign",
                        campaignKey: campaign.campaignKey,
                        label: campaign.label,
                      })
                    }
                  />
                ))}
              </div>
            )}

            <div className="flex flex-col border-t border-border/70 py-1">
              <ScheduleRailRow
                label="Delivered"
                sublabel={`${rail.deliveredCount} ${
                  rail.deliveredCount === 1 ? "order" : "orders"
                } completed`}
                value={String(rail.deliveredCount)}
                valueTone="income"
                active={isSameSelection(effectiveScheduleSelection, {
                  kind: "delivered",
                })}
                onSelect={() => selectSchedule({ kind: "delivered" })}
              />
              {rail.cancelledCount > 0 && (
                <ScheduleRailRow
                  label="Cancelled"
                  sublabel={`${rail.cancelledCount} ${
                    rail.cancelledCount === 1 ? "order" : "orders"
                  }`}
                  value={String(rail.cancelledCount)}
                  valueTone="muted"
                  active={isSameSelection(effectiveScheduleSelection, {
                    kind: "cancelled",
                  })}
                  onSelect={() => selectSchedule({ kind: "cancelled" })}
                />
              )}
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {orders.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card px-6 py-14 text-center shadow-[0_1px_2px_rgba(22,22,20,0.04)] sm:rounded-lg">
                <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <PackageCheck className="size-5" strokeWidth={1.6} />
                </div>
                <h2 className="mt-4 text-base font-medium text-foreground">
                  No pre-orders yet
                </h2>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
                  Book festival and bulk orders ahead of time, track advances
                  and balances, and copy a ready kitchen prep list in Marathi.
                </p>
                {onOpenNewPreOrder && (
                  <Button
                    type="button"
                    size="sm"
                    variant={isLgUp ? "outline" : "default"}
                    onClick={onOpenNewPreOrder}
                    className="mt-5 h-9 text-xs font-medium"
                  >
                    <Plus data-icon="inline-start" strokeWidth={1.6} />
                    <span>New Pre-Order</span>
                  </Button>
                )}
              </div>
            ) : (
              <>
          {/* Kitchen Prep Target card */}
          <section
            aria-label="Kitchen prep target"
            className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:rounded-xl dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface-warm/65 px-5 py-4 dark:bg-surface-warm/40">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                  Kitchen Prep Target
                </h2>
                <span className="marathi-cue text-[11px] text-muted-foreground">
                  उत्पादन यादी
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopyPrep()}
                className="h-11 gap-1.5 px-2.5 text-[11px] font-medium sm:h-8"
              >
                <Copy data-icon="inline-start" strokeWidth={1.6} />
                <span>Copy Marathi Prep List</span>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 px-5 py-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => setPrepDateFilter("all")}
                aria-pressed={prepDateFilter === "all"}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-transparent px-3 py-1 text-[11px] font-medium transition-colors sm:min-h-0",
                  prepDateFilter === "all"
                    ? "bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                    : "bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                )}
              >
                All Upcoming
              </button>
              {dateTabs.map((tab) => {
                const active = prepDateFilter === tab.date;
                return (
                  <button
                    key={tab.date}
                    type="button"
                    onClick={() => setPrepDateFilter(tab.date)}
                    aria-pressed={active}
                    className={cn(
                      "num-tabular inline-flex min-h-11 items-center gap-1.5 rounded-full border border-transparent px-3 py-1 text-[11px] font-medium transition-colors sm:min-h-0",
                      active
                        ? "bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)]"
                        : "bg-muted/75 text-body-ink hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <span>{formatPreOrderDateLabel(tab.date)}</span>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10px]",
                        active
                          ? "bg-primary-foreground/15 text-primary-foreground"
                          : "bg-card/80 text-muted-foreground"
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-4 sm:p-5">
              {prepItems.length === 0 ? (
                <p className="py-5 text-center text-xs text-muted-foreground">
                  No active prep items for this date and campaign.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-6">
                  {prepItems.map((item) => (
                    <KitchenPrepTile
                      key={`${item.productKey}::${item.unit}`}
                      item={item}
                      marathiName={getMarathiName(item)}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Delivery & Collection Queue card */}
          <section
            aria-label="Delivery and collection queue"
            className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:rounded-xl dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface-warm/65 px-5 py-4 dark:bg-surface-warm/40">
              <div>
                <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                  Delivery &amp; Collection Queue
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Sorted by delivery date and slot · {activeQueue.length}{" "}
                  {activeQueue.length === 1 ? "order" : "orders"} shown
                </p>
              </div>
              <div className="hidden items-center gap-1.5 lg:flex">
                <div className="relative w-48 xl:w-64">
                  <Search
                    strokeWidth={1.6}
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={search}
                    onChange={(e) => onSearchChange?.(e.target.value)}
                    placeholder="Search customer, item, slot..."
                    aria-label="Search pre-orders"
                    readOnly={!onSearchChange}
                    className="h-8 border-transparent bg-muted/65 pr-2.5 pl-8 text-xs hover:bg-muted focus-visible:border-primary focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-primary/25"
                  />
                </div>
                {search && onSearchChange && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => onSearchChange("")}
                    className="h-8 gap-1 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" strokeWidth={1.6} />
                    <span>Clear</span>
                  </Button>
                )}
              </div>
            </div>

            {activeQueue.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-[13px] font-medium text-foreground">
                  No pre-orders match these filters
                </p>
                <p className="mx-auto mt-1 max-w-xs text-[11px] leading-4 text-muted-foreground">
                  <span className="lg:hidden">
                    Switch the status or campaign filter, or clear the search
                    bar.
                  </span>
                  <span className="hidden lg:inline">
                    Pick a different Delivery Schedule row or clear the search
                    bar.
                  </span>
                </p>
              </div>
            ) : (
              <>
                {/* Desktop table (xl+ — at 1024 the left rail leaves too
                    little width for six columns, so stacked cards take over) */}
                <div className="hidden overflow-x-auto xl:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-border/70 bg-surface-warm/60 hover:bg-surface-warm/60 dark:bg-surface-warm/25">
                        <TableHead className="metric-label h-9 w-[112px] pl-4">
                          Delivery
                        </TableHead>
                        <TableHead className="metric-label h-9 min-w-[190px]">
                          Customer &amp; Status
                        </TableHead>
                        <TableHead className="metric-label h-9 min-w-[200px]">
                          Items
                        </TableHead>
                        <TableHead className="metric-label h-9 w-[108px] text-right">
                          Order / Adv
                        </TableHead>
                        <TableHead className="metric-label h-9 w-[96px] text-right">
                          Balance
                        </TableHead>
                        <TableHead className="metric-label h-9 w-[210px] pr-4 text-right">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeQueue.map((order) => {
                        const balance = computePreOrderBalance(order);
                        const channel = resolveOrderChannel(
                          order,
                          store,
                          udhariPartyKeys
                        );
                        const isActive =
                          order.status !== "delivered" &&
                          order.status !== "cancelled";
                        return (
                          <TableRow
                            key={order.id}
                            className={cn(
                              "border-b border-border/70 text-[13px] last:border-b-0 hover:bg-surface-warm/60",
                              order.status === "cancelled" &&
                                "opacity-65"
                            )}
                          >
                            <TableCell className="py-3.5 pl-4 align-top">
                              <div className="num-tabular text-xs font-medium text-foreground">
                                {formatPreOrderDateLabel(order.deliveryDate)}
                              </div>
                              <div className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                                {order.deliverySlot || "No slot"}
                              </div>
                              {order.campaign && (
                                <div className="mt-1 text-[10px] font-medium text-primary">
                                  {order.campaign}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="py-3.5 align-top whitespace-normal">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-medium text-foreground">
                                  {order.customer}
                                </span>
                                <ChannelBadge channel={channel} />
                              </div>
                              {order.phone && (
                                <div className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                                  {order.phone}
                                </div>
                              )}
                              <div className="mt-1.5">
                                {isActive ? (
                                  <StatusProgression
                                    order={order}
                                    onSetStatus={onSetPreOrderStatus}
                                  />
                                ) : (
                                  <StatusBadge status={order.status} />
                                )}
                              </div>
                              {order.note && (
                                <div className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted-foreground">
                                  {order.note}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="py-3.5 align-top whitespace-normal">
                              <div className="text-[12px] leading-5 text-body-ink">
                                {formatSaleLineItemSummary(order.items) ||
                                  "No items"}
                              </div>
                              {order.deliveryCharge !== undefined &&
                                order.deliveryCharge > 0 && (
                                  <div className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                                    + {formatINR(order.deliveryCharge)} delivery
                                  </div>
                                )}
                            </TableCell>
                            <TableCell className="py-3.5 text-right align-top">
                              <CurrencyAmount
                                value={order.totalAmount}
                                className="text-[13px] font-semibold text-foreground"
                              />
                              <div className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                                Adv{" "}
                                <span className="text-income">
                                  {formatINR(order.advanceAmount)}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="py-3.5 text-right align-top">
                              {order.status === "cancelled" ? (
                                <span className="text-[11px] text-muted-foreground">
                                  —
                                </span>
                              ) : order.status === "delivered" ? (
                                <>
                                  <span className="num-tabular text-[13px] font-medium text-income">
                                    ₹0
                                  </span>
                                  {order.balanceSettlementMode === "udhari" &&
                                    (order.balanceAmount ?? 0) > 0 && (
                                      <div className="num-tabular mt-0.5 text-[10px] text-udhari">
                                        Udhari{" "}
                                        {formatINR(order.balanceAmount ?? 0)}
                                      </div>
                                    )}
                                </>
                              ) : (
                                <CurrencyAmount
                                  value={balance}
                                  className={cn(
                                    "text-[13px] font-semibold",
                                    balance > 0
                                      ? "text-udhari"
                                      : "text-income"
                                  )}
                                />
                              )}
                            </TableCell>
                            <TableCell className="py-3.5 pr-4 text-right align-top">
                              {renderActions(order, false)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Stacked cards below xl (calm hairline cards, zero clipping) */}
                <div className="flex flex-col gap-2.5 p-3 xl:hidden">
                  {activeQueue.map((order) => {
                    const balance = computePreOrderBalance(order);
                    const channel = resolveOrderChannel(
                      order,
                      store,
                      udhariPartyKeys
                    );
                    const isActive =
                      order.status !== "delivered" &&
                      order.status !== "cancelled";
                    return (
                      <div
                        key={order.id}
                        className={cn(
                          "space-y-3 rounded-2xl border border-border/80 bg-card p-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.025)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]",
                          order.status === "cancelled" && "opacity-65"
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="num-tabular text-xs font-medium text-foreground">
                              {formatPreOrderDateLabel(order.deliveryDate)}
                              {order.deliverySlot ? ` · ${order.deliverySlot}` : ""}
                            </div>
                            {order.campaign && (
                              <div className="mt-0.5 text-[10px] font-medium text-primary">
                                {order.campaign}
                              </div>
                            )}
                          </div>
                          {!isActive && <StatusBadge status={order.status} />}
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium break-words text-foreground">
                              {order.customer}
                            </span>
                            <ChannelBadge channel={channel} />
                          </div>
                          {order.phone && (
                            <div className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                              {order.phone}
                            </div>
                          )}
                          {isActive && (
                            <div className="mt-2">
                              <StatusProgression
                                order={order}
                                onSetStatus={onSetPreOrderStatus}
                              />
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg border border-border bg-surface-warm px-3 py-2 text-xs">
                          <p className="break-words text-body-ink">
                            {formatSaleLineItemSummary(order.items) ||
                              "No items"}
                          </p>
                          {order.deliveryCharge !== undefined &&
                            order.deliveryCharge > 0 && (
                              <p className="num-tabular mt-0.5 text-[11px] text-muted-foreground">
                                + {formatINR(order.deliveryCharge)} delivery
                              </p>
                            )}
                          {order.note && (
                            <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                              {order.note}
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                              Order
                            </span>
                            <CurrencyAmount
                              value={order.totalAmount}
                              className="mt-0.5 text-[13px] font-semibold text-foreground"
                            />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                              Advance
                            </span>
                            <CurrencyAmount
                              value={order.advanceAmount}
                              className="mt-0.5 text-[13px] font-semibold text-income"
                            />
                          </div>
                          <div className="min-w-0 text-right">
                            <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                              Balance
                            </span>
                            {order.status === "cancelled" ? (
                              <span className="num-tabular mt-0.5 block text-[13px] text-muted-foreground">
                                —
                              </span>
                            ) : order.status === "delivered" ? (
                              <span className="num-tabular mt-0.5 block text-[13px] font-semibold text-income">
                                ₹0
                              </span>
                            ) : (
                              <CurrencyAmount
                                value={balance}
                                className={cn(
                                  "mt-0.5 text-[13px] font-semibold",
                                  balance > 0 ? "text-udhari" : "text-income"
                                )}
                              />
                            )}
                          </div>
                        </div>

                        {renderActions(order, true)}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
              </>
            )}
          </div>
      </div>

      {/* Floating primary CTA pinned above the mobile bottom tab bar (< sm) */}
      {onOpenNewPreOrder && (
        <div
          className="pointer-events-none fixed inset-x-0 z-40 px-4 sm:hidden"
          style={{
            bottom: "calc(3.5rem + env(safe-area-inset-bottom, 0px) + 0.75rem)",
          }}
        >
          <Button
            type="button"
            onClick={onOpenNewPreOrder}
            className="pointer-events-auto h-12 min-h-[48px] w-full rounded-xl text-sm font-semibold shadow-[0_10px_28px_-10px_rgba(22,22,20,0.45)] motion-reduce:transition-none"
          >
            <Plus data-icon="inline-start" strokeWidth={1.8} />
            <span>New Pre-Order</span>
          </Button>
        </div>
      )}
    </div>
  );
}
