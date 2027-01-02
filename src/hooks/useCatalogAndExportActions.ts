"use client";

import * as React from "react";
import { toast } from "sonner";
import type { CatalogDefaultUpdate } from "@/components/ShopRatesSheet";
import type { CommitMutationFn } from "@/hooks/ledger-helpers";
import {
  formatCompactRangeLabel,
  formatMonthYear,
  formatShortDate,
  getDefaultEntryLabel,
  getTodayISO,
} from "@/lib/format";
import {
  CHANNEL_LABELS,
  collectUdhariPartyKeys,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  arePartyRatesEqual,
  normalizePartyRates,
} from "@/lib/party-rates";
import {
  createEmptyStore,
  createSampleStore,
  normalizeStore,
} from "@/lib/storage";
import { createSyncOp } from "@/lib/sync-client";
import type {
  CustomerChannel,
  LedgerStore,
  MonthlyStatement,
  PartyRateMap,
  ProductItem,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

export interface UseCatalogAndExportActionsParams {
  store: LedgerStore;
  storeRef: React.RefObject<LedgerStore>;
  commitMutation: CommitMutationFn;
  activeStatement: MonthlyStatement;
  todayISO: string;
  statementMode: "monthly" | "custom";
  statementMonth: string;
  setStatementMode: React.Dispatch<React.SetStateAction<"monthly" | "custom">>;
  setStatementMonth: React.Dispatch<React.SetStateAction<string>>;
  selectedDate: string;
  setSelectedDate: React.Dispatch<React.SetStateAction<string>>;
  setSelectedUdhariCustomer: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useCatalogAndExportActions({
  store,
  storeRef,
  commitMutation,
  activeStatement,
  todayISO,
  statementMode,
  statementMonth,
  setStatementMode,
  setStatementMonth,
  selectedDate,
  setSelectedDate,
  setSelectedUdhariCustomer,
}: UseCatalogAndExportActionsParams) {
  const handleSetPartyChannel = React.useCallback(
    (party: string, channel: CustomerChannel) => {
      const key = normalizePartyKey(party);
      if (!key) return;
      const current = storeRef.current;
      if (
        resolvePartyChannel(
          party,
          current.partyChannels,
          collectUdhariPartyKeys(current)
        ) === channel
      ) {
        return;
      }
      const partyChannels = {
        ...(current.partyChannels ?? {}),
        [key]: channel,
      };
      commitMutation(
        (prev) => ({ ...prev, partyChannels }),
        [createSyncOp("update_settings", { partyChannels })]
      );
      toast.success(`${party.trim()} · ${CHANNEL_LABELS[channel]}`, {
        description:
          channel === "wholesale"
            ? "Counted as a shop account in every split."
            : "Counted as a direct buyer in every split.",
      });
    },
    [commitMutation]
  );

  const handleSavePartyRates = React.useCallback(
    (nextPartyRates: PartyRateMap) => {
      const current = storeRef.current;
      const normalized = normalizePartyRates(nextPartyRates);
      if (arePartyRatesEqual(normalized, current.partyRates)) return;
      commitMutation(
        (prev) => ({ ...prev, partyRates: normalized }),
        [createSyncOp("update_settings", { partyRates: normalized })]
      );
    },
    [commitMutation]
  );

  const handleSaveCatalogDefaults = React.useCallback(
    (updates: CatalogDefaultUpdate[]) => {
      if (updates.length === 0) return;
      const current = storeRef.current;
      const updateMap = new Map<string, ProductItem>();
      const ops: SyncOperation[] = [];
      for (const { id, patch } of updates) {
        const sortOrder = current.products.findIndex((p) => p.id === id);
        if (sortOrder === -1) continue;
        const merged: ProductItem = { ...current.products[sortOrder], ...patch };
        if ("defaultPacketRate" in patch && patch.defaultPacketRate === undefined) {
          delete merged.defaultPacketRate;
        }
        if ("defaultPieceRate" in patch && patch.defaultPieceRate === undefined) {
          delete merged.defaultPieceRate;
        }
        if ("defaultKgRate" in patch && patch.defaultKgRate === undefined) {
          delete merged.defaultKgRate;
        }
        if (
          "directPacketRate" in patch &&
          patch.directPacketRate === undefined
        ) {
          delete merged.directPacketRate;
        }
        if (
          "directPieceRate" in patch &&
          patch.directPieceRate === undefined
        ) {
          delete merged.directPieceRate;
        }
        if ("directKgRate" in patch && patch.directKgRate === undefined) {
          delete merged.directKgRate;
        }
        updateMap.set(id, merged);
        ops.push(
          createSyncOp("upsert_product", { product: merged, sortOrder })
        );
      }
      if (ops.length === 0) return;
      commitMutation(
        (prev) => ({
          ...prev,
          products: prev.products.map((p) => updateMap.get(p.id) ?? p),
        }),
        ops
      );
    },
    [commitMutation]
  );

  const handleAddProduct = (product: Omit<ProductItem, "id">) => {
    const slug = product.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const id = `${slug || "item"}-${Math.random().toString(36).slice(2, 6)}`;
    const newProduct: ProductItem = { ...product, id };
    const sortOrder = storeRef.current.products.length;

    commitMutation(
      (prev) => ({
        ...prev,
        products: [...prev.products, newProduct],
      }),
      [createSyncOp("upsert_product", { product: newProduct, sortOrder })]
    );
    toast.success(`Added ${product.name}`);
  };

  const handleUpdateProduct = (id: string, patch: Partial<ProductItem>) => {
    const index = storeRef.current.products.findIndex((p) => p.id === id);
    if (index === -1) return;
    const updatedProduct: ProductItem = {
      ...storeRef.current.products[index],
      ...patch,
    };

    commitMutation(
      (prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === id ? updatedProduct : p)),
      }),
      [
        createSyncOp("upsert_product", {
          product: updatedProduct,
          sortOrder: index,
        }),
      ]
    );
  };

  const handleDeleteProduct = (id: string) => {
    if (storeRef.current.products.length <= 1) return;
    const index = storeRef.current.products.findIndex((p) => p.id === id);
    if (index === -1) return;
    const removed = storeRef.current.products[index];

    commitMutation(
      (prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== id),
      }),
      [createSyncOp("delete_product", { id })]
    );

    toast(`Removed ${removed.name}`, {
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            (prev) =>
              prev.products.some((p) => p.id === removed.id)
                ? prev
                : { ...prev, products: [...prev.products, removed] },
            [
              createSyncOp("upsert_product", {
                product: removed,
                sortOrder: index,
              }),
            ]
          );
        },
      },
    });
  };

  const handleExportStatementCSV = () => {
    const statement = activeStatement;
    const cell = (value: string | number) => {
      const text = String(value);
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const row = (values: Array<string | number>) => values.map(cell).join(",");

    const statusLabel =
      statement.status === "mtd"
        ? "Month to Date"
        : statement.status === "closed"
          ? "Closed Month"
          : statement.status === "upcoming"
            ? "Upcoming"
            : "Custom Range";
    const periodLabel =
      statement.mode === "monthly" && statement.yearMonth
        ? formatMonthYear(statement.yearMonth)
        : `${formatShortDate(statement.startDate)} – ${formatShortDate(statement.endDate)}`;
    const periodSlug =
      statement.mode === "monthly" && statement.yearMonth
        ? statement.yearMonth
        : `${statement.startDate}_${statement.endDate}`;

    const lines: string[] = [];
    lines.push(row(["Rashmi Products — Statement Export"]));
    lines.push("");
    lines.push(row(["Period"]));
    lines.push(row(["Statement", periodLabel]));
    lines.push(row(["Status", statusLabel]));
    lines.push(row(["Range", `${statement.startDate} to ${statement.endDate}`]));
    lines.push(row(["As of", statement.asOfDate]));
    lines.push(row(["Active days", statement.activeDaysCount]));
    lines.push("");
    lines.push(row(["Summary"]));
    lines.push(row(["Total inflow", statement.totalIncome]));
    lines.push(row(["Cash inflow", statement.cashIncome]));
    lines.push(row(["UPI inflow", statement.upiIncome]));
    lines.push(row(["Total outflow", statement.totalExpenses]));
    lines.push(row(["Cash outflow", statement.cashExpenses]));
    lines.push(row(["UPI outflow", statement.upiExpenses]));
    lines.push(row(["P&L expenses (earned)", statement.earnedExpenses]));
    if (statement.accrualExpensesIncluded > 0) {
      lines.push(
        row([
          "Expenses counted from other months",
          statement.accrualExpensesIncluded,
        ])
      );
    }
    if (statement.accrualExpensesExcluded > 0) {
      lines.push(
        row([
          "Expenses excluded (paid for another month)",
          statement.accrualExpensesExcluded,
        ])
      );
    }
    lines.push(row(["Net profit", statement.netProfit]));
    lines.push(
      row([
        "Profit margin %",
        statement.profitMarginPercent !== null
          ? statement.profitMarginPercent.toFixed(1)
          : "",
      ])
    );
    if (
      statement.udhariBilledThisMonth > 0 ||
      statement.linkedUdhariCollectedThisMonth > 0 ||
      statement.earnedExpenses !== statement.totalExpenses
    ) {
      lines.push(
        row(["Earned profit (P&L / incl. Udhari)", statement.earnedProfit])
      );
      if (statement.earnedProfitMarginPercent !== null) {
        lines.push(
          row([
            "Earned profit margin %",
            statement.earnedProfitMarginPercent.toFixed(1),
          ])
        );
      }
    }
    for (const item of statement.accrualIncludedItems) {
      lines.push(
        row([
          `Included in P&L: ${item.party} (paid ${item.paidDate})`,
          item.amount,
        ])
      );
    }
    for (const item of statement.accrualExcludedItems) {
      lines.push(
        row([
          `Excluded from P&L: ${item.party} (paid ${item.paidDate}, for ${item.accrualMonth})`,
          item.amount,
        ])
      );
    }
    lines.push("");
    lines.push(row(["Cash Reconciliation (Physical Drawer)"]));
    lines.push(row(["Opening cash", statement.openingCash]));
    lines.push(row(["+ Cash income", statement.cashIncome]));
    lines.push(row(["− Cash expenses", statement.cashExpenses]));
    lines.push(row(["+ Change via GPay", statement.totalUpiChangeReimbursed]));
    lines.push(row(["+ Cash added", statement.totalCashAdded]));
    lines.push(row(["− Deposited to Bank / Safe", statement.depositedToBank]));
    lines.push(row(["− Owner Draw", statement.ownerDrawTotal]));
    lines.push(row(["− Reimbursed to Pocket", statement.reimbursedToPocket]));
    lines.push(row(["± Count variance", statement.totalCountVariance]));
    lines.push(row(["Closing cash in hand", statement.closingCash]));
    lines.push(row(["Bank / UPI net", statement.upiNet]));
    lines.push("");
    lines.push(row(["Daily Statement"]));
    lines.push(
      row([
        "Date",
        "Cash In",
        "Cash Out",
        "Cash Net",
        "UPI In",
        "UPI Out",
        "UPI Net",
        "Total In",
        "Total Out",
        "Day Net",
        "Opening Cash",
        "Closing Cash",
        "Count Variance",
      ])
    );

    const recordedDayRows = statement.days.filter(
      (day) =>
        day.incomeCount > 0 ||
        day.expenseCount > 0 ||
        day.cashAdded > 0 ||
        day.cashDeposited > 0 ||
        day.openingSource === "manual" ||
        day.actualCashCount !== null
    );

    for (const day of recordedDayRows) {
      lines.push(
        row([
          day.date,
          day.cashIncome,
          day.cashExpenses,
          day.cashDayNet,
          day.upiIncome,
          day.upiExpenses,
          day.upiNet,
          day.totalIncome,
          day.totalExpenses,
          day.dayNet,
          day.openingCash,
          day.effectiveClosingCash,
          day.countVariance ?? "",
        ])
      );
    }

    lines.push(
      row([
        "TOTAL",
        statement.cashIncome,
        statement.cashExpenses,
        statement.cashNet,
        statement.upiIncome,
        statement.upiExpenses,
        statement.upiNet,
        statement.totalIncome,
        statement.totalExpenses,
        statement.netProfit,
        "",
        statement.closingCash,
        statement.totalCountVariance,
      ])
    );

    const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rashmi-statement-${periodSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${periodLabel} statement CSV (all channels)`);
  };

  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rashmi-products-cash-tally-${todayISO || "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded ledger JSON backup");
  };

  const handleImportJSON = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = normalizeStore(JSON.parse(text));
      if (!parsed) {
        toast.error("Invalid backup file format");
        return;
      }
      commitMutation(
        () => parsed,
        [createSyncOp("replace_store", { store: parsed })]
      );
      toast.success("Restored ledger from backup");
    } catch {
      toast.error("Could not read JSON backup file");
    }
  };

  const handleResetSample = () => {
    const prevSnapshot = storeRef.current;
    const prevDate = selectedDate;
    const prevMode = statementMode;
    const prevMonth = statementMonth;
    const sample = createSampleStore();

    commitMutation(
      () => sample,
      [createSyncOp("replace_store", { store: sample })]
    );
    setSelectedDate("2026-11-28");
    setStatementMode("monthly");
    setStatementMonth("2026-11");
    toast.success("Restored 28 Nov diary sample", {
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            () => prevSnapshot,
            [createSyncOp("replace_store", { store: prevSnapshot })]
          );
          setSelectedDate(prevDate);
          setStatementMode(prevMode);
          setStatementMonth(prevMonth);
        },
      },
    });
  };

  const handleClearAll = () => {
    const prevSnapshot = storeRef.current;
    const prevDate = selectedDate;
    const empty = createEmptyStore();

    commitMutation(
      () => empty,
      [createSyncOp("replace_store", { store: empty })]
    );
    setSelectedDate(todayISO || getTodayISO());
    toast("Started a fresh empty ledger", {
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            () => prevSnapshot,
            [createSyncOp("replace_store", { store: prevSnapshot })]
          );
          setSelectedDate(prevDate);
        },
      },
    });
  };

  return {
    handleSetPartyChannel,
    handleSavePartyRates,
    handleSaveCatalogDefaults,
    handleAddProduct,
    handleUpdateProduct,
    handleDeleteProduct,
    handleExportStatementCSV,
    handleExportJSON,
    handleImportJSON,
    handleResetSample,
    handleClearAll,
  };
}
