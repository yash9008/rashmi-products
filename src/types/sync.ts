import {
  type CashAddedSource,
  type CashBoxMode,
  type CashDepositedTarget,
  type CashProfile,
  type CustomerChannel,
  type LedgerEntry,
  type LedgerStore,
  type PartyRateMap,
  type PouchSettlement,
  type PreOrder,
  type ProductItem,
  type UdhariBillCutoff,
  type UdhariBillingCycle,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";

export type SyncBackend = "supabase" | "local";

export type SyncStatus = "idle" | "syncing" | "synced" | "offline" | "error";

export interface SyncRowMeta {
  updatedAt: string;
  clientUpdatedAt: number;
  deletedAt: string | null;
}

export interface SyncLedgerEntryRow extends LedgerEntry, SyncRowMeta {
  date: string;
}

export interface SyncDayReconciliationRow extends SyncRowMeta {
  date: string;
  openingCashOverride: number | null;
  cashAdded: number;
  cashAddedSource?: CashAddedSource;
  cashDeposited: number;
  cashDepositedTarget?: CashDepositedTarget;
  pouchSaved?: number | null;
  pouchHandedOver?: Record<string, boolean>;
  actualCashCount: number | null;
  note?: string;
}

export interface SyncProductRow extends ProductItem, SyncRowMeta {
  sortOrder: number;
}

export interface SyncUdhariOrderRow extends UdhariOrder, SyncRowMeta {}

export interface SyncUdhariPaymentRow extends UdhariPayment, SyncRowMeta {}

export interface SyncPreOrderRow extends PreOrder, SyncRowMeta {}

export interface SyncPouchSettlementRow extends PouchSettlement, SyncRowMeta {}

export interface SyncSettingsRow {
  cashBoxMode: CashBoxMode;
  pouchDailyTarget?: number;
  pouchStartDate?: string;
  knownIncomeParties: string[];
  knownExpenseLabels: string[];
  knownUdhariCustomers: string[];
  /**
   * Channel overrides keyed by `normalizePartyKey(name)`. `undefined` means
   * "not reported by this client" (older Android build) and must never wipe
   * the stored map.
   */
  partyChannels?: Record<string, CustomerChannel>;
  /**
   * Per-shop saved product rates keyed by `normalizePartyKey(party)`.
   * `undefined` means "not reported by this client" (older Android build) and
   * must never wipe the stored map.
   */
  partyRates?: PartyRateMap;
  /**
   * Per-customer WhatsApp bill cutoffs keyed by `normalizeCustomerKey(name)`.
   * `undefined` means "not reported by this client" (older Android build) and
   * must never wipe the stored map.
   */
  udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
  /**
   * Per-customer billing cycles keyed by `normalizeCustomerKey(name)`.
   * `undefined` means "not reported by this client" (older build) and must
   * never wipe the stored map.
   */
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  /** Cashbook profiles (absent from older clients; never wipes stored list). */
  profiles?: CashProfile[];
  updatedAt: string;
  clientUpdatedAt: number;
}

export type SyncOperation =
  | {
      kind: "upsert_entry";
      opId: string;
      clientTs: number;
      date: string;
      entry: LedgerEntry;
      linkedUdhariPayment?: UdhariPayment;
    }
  | {
      kind: "delete_entry";
      opId: string;
      clientTs: number;
      id: string;
      date: string;
      linkedUdhariPaymentId?: string;
    }
  | {
      kind: "upsert_day_reconciliation";
      opId: string;
      clientTs: number;
      date: string;
      openingCashOverride: number | null;
      cashAdded: number;
      cashAddedSource?: CashAddedSource;
      cashDeposited: number;
      cashDepositedTarget?: CashDepositedTarget;
      pouchSaved?: number | null;
      pouchHandedOver?: Record<string, boolean>;
      actualCashCount: number | null;
      note?: string;
    }
  | {
      kind: "upsert_product";
      opId: string;
      clientTs: number;
      product: ProductItem;
      sortOrder?: number;
    }
  | {
      kind: "delete_product";
      opId: string;
      clientTs: number;
      id: string;
    }
  | {
      kind: "upsert_udhari_order";
      opId: string;
      clientTs: number;
      order: UdhariOrder;
    }
  | {
      kind: "delete_udhari_order";
      opId: string;
      clientTs: number;
      id: string;
    }
  | {
      kind: "upsert_pre_order";
      opId: string;
      clientTs: number;
      order: PreOrder;
    }
  | {
      kind: "delete_pre_order";
      opId: string;
      clientTs: number;
      id: string;
    }
  | {
      kind: "upsert_udhari_payment";
      opId: string;
      clientTs: number;
      payment: UdhariPayment;
      linkedEntry: LedgerEntry;
    }
  | {
      kind: "delete_udhari_payment";
      opId: string;
      clientTs: number;
      paymentId: string;
      ledgerEntryIds: string[];
    }
  | {
      kind: "update_settings";
      opId: string;
      clientTs: number;
      cashBoxMode?: CashBoxMode;
      pouchDailyTarget?: number;
      pouchStartDate?: string;
      knownIncomeParties?: string[];
      knownExpenseLabels?: string[];
      knownUdhariCustomers?: string[];
      /** Omitted entirely by older clients; never wipes the stored map. */
      partyChannels?: Record<string, CustomerChannel>;
      /** Omitted entirely by older clients; never wipes the stored map. */
      partyRates?: PartyRateMap;
      /** Omitted entirely by older clients; whole-map replacement when present. */
      udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
      /** Omitted entirely by older clients; never wipes the stored map. */
      udhariBillingCycles?: Record<string, UdhariBillingCycle>;
      /** Omitted entirely by older clients; never wipes the stored list. */
      profiles?: CashProfile[];
    }
  | {
      kind: "upsert_pouch_settlement";
      opId: string;
      clientTs: number;
      settlement: PouchSettlement;
    }
  | {
      kind: "delete_pouch_settlement";
      opId: string;
      clientTs: number;
      yearMonth: string;
    }
  | {
      kind: "replace_store";
      opId: string;
      clientTs: number;
      store: LedgerStore;
    };

export interface SyncPullChanges {
  ledgerEntries: SyncLedgerEntryRow[];
  dayReconciliations: SyncDayReconciliationRow[];
  products: SyncProductRow[];
  udhariOrders: SyncUdhariOrderRow[];
  udhariPayments: SyncUdhariPaymentRow[];
  preOrders?: SyncPreOrderRow[];
  pouchSettlements?: SyncPouchSettlementRow[];
  settings: SyncSettingsRow | null;
}

export interface SyncPullResponse {
  backend: SyncBackend;
  mode: "full" | "delta";
  cursor: string;
  isEmpty?: boolean;
  changes: SyncPullChanges;
}

export interface SyncPushRequest {
  deviceId: string;
  operations: SyncOperation[];
}

export interface SyncPushResponse {
  ok: true;
  backend: SyncBackend;
  appliedCount: number;
  cursor: string;
}

export interface AuthSessionResponse {
  backend: SyncBackend;
  pinRequired: boolean;
  authenticated: boolean;
  deviceLabel: string | null;
  /** True when unlocked with the demo PIN — browser-only sample ledger. */
  demo?: boolean;
  misconfigured?: boolean;
}
