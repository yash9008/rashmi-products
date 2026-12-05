import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  let dryRun = false;
  let filePath = path.join(process.cwd(), "data", "ledger.json");
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--file" && argv[i + 1]) {
      filePath = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { dryRun, filePath };
}

function dayHasMeaningfulReconciliation(day) {
  return (
    day.openingCashOverride !== null && day.openingCashOverride !== undefined ||
    (Number(day.cashAdded) || 0) !== 0 ||
    Boolean(day.cashAddedSource) ||
    (Number(day.cashDeposited) || 0) !== 0 ||
    Boolean(day.cashDepositedTarget) ||
    (typeof day.pouchSaved === "number" &&
      Number.isFinite(day.pouchSaved) &&
      day.pouchSaved >= 0) ||
    (day.actualCashCount !== null && day.actualCashCount !== undefined) ||
    (typeof day.note === "string" && day.note.trim().length > 0)
  );
}

async function main() {
  loadEnvFile(path.join(process.cwd(), ".env.local"));
  const { dryRun, filePath } = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(filePath)) {
    console.error(`Ledger file not found: ${filePath}`);
    process.exit(1);
  }

  const rawText = fs.readFileSync(filePath, "utf8");
  const store = JSON.parse(rawText);
  if (!store || store.version !== 1 || typeof store.days !== "object" || store.days === null) {
    console.error("Invalid ledger JSON format (expected version === 1 and days object)");
    process.exit(1);
  }

  const nowIso = new Date().toISOString();
  const clientTs =
    typeof store.updatedAt === "number" && Number.isFinite(store.updatedAt) && store.updatedAt > 0
      ? Math.round(store.updatedAt)
      : Date.now();

  const products = (Array.isArray(store.products) ? store.products : []).map((p, idx) => ({
    id: p.id,
    name: p.name,
    marathi_name: p.marathiName ?? null,
    default_unit: p.defaultUnit === "pc" ? "pc" : "pkt",
    allowed_units: Array.isArray(p.allowedUnits) && p.allowedUnits.length > 0 ? p.allowedUnits : ["pkt", "pc"],
    pieces_per_packet: p.piecesPerPacket ?? null,
    default_packet_rate: p.defaultPacketRate ?? null,
    default_piece_rate: p.defaultPieceRate ?? null,
    sort_order: idx,
    updated_at: nowIso,
    client_updated_at: clientTs,
    deleted_at: null,
    updated_by_device: "migration-script",
  }));

  const dayReconciliations = [];
  const ledgerEntries = [];

  for (const [dateKey, day] of Object.entries(store.days)) {
    if (!day || typeof day !== "object") continue;
    const date = day.date || dateKey;

    if (dayHasMeaningfulReconciliation(day)) {
      dayReconciliations.push({
        date,
        opening_cash_override: day.openingCashOverride ?? null,
        cash_added: Number(day.cashAdded) || 0,
        cash_added_source: day.cashAddedSource ?? null,
        cash_deposited: Number(day.cashDeposited) || 0,
        cash_deposited_target: day.cashDepositedTarget ?? null,
        pouch_saved:
          typeof day.pouchSaved === "number" &&
          Number.isFinite(day.pouchSaved) &&
          day.pouchSaved >= 0
            ? Math.round(day.pouchSaved * 100) / 100
            : null,
        actual_cash_count: day.actualCashCount ?? null,
        note: typeof day.note === "string" && day.note.trim() ? day.note.trim() : null,
        updated_at: nowIso,
        client_updated_at: clientTs,
        deleted_at: null,
        updated_by_device: "migration-script",
      });
    }

    const entries = Array.isArray(day.entries) ? day.entries : [];
    for (const e of entries) {
      ledgerEntries.push({
        id: e.id,
        date,
        type: e.type === "expense" ? "expense" : "income",
        party: typeof e.party === "string" ? e.party : "",
        note: typeof e.note === "string" && e.note.trim() ? e.note.trim() : null,
        amount: Number(e.amount),
        mode: e.mode === "upi" ? "upi" : "cash",
        udhari_payment_id: e.udhariPaymentId ?? null,
        created_at: e.createdAt || nowIso,
        updated_at: nowIso,
        client_updated_at: clientTs,
        deleted_at: null,
        updated_by_device: "migration-script",
      });
    }
  }

  const udhariOrders = (Array.isArray(store.udhariOrders) ? store.udhariOrders : []).map((o) => ({
    id: o.id,
    date: o.date,
    customer: o.customer,
    product_id: o.productId ?? null,
    product_name: o.productName,
    quantity: Number(o.quantity),
    unit: o.unit === "pc" ? "pc" : "pkt",
    pieces_per_packet: o.piecesPerPacket ?? null,
    unit_rate: Number(o.unitRate) || 0,
    amount: Number(o.amount),
    note: typeof o.note === "string" && o.note.trim() ? o.note.trim() : null,
    created_at: o.createdAt || nowIso,
    updated_at: nowIso,
    client_updated_at: clientTs,
    deleted_at: null,
    updated_by_device: "migration-script",
  }));

  const udhariPayments = (Array.isArray(store.udhariPayments) ? store.udhariPayments : []).map((p) => ({
    id: p.id,
    date: p.date,
    customer: p.customer,
    amount: Number(p.amount),
    mode: p.mode === "upi" ? "upi" : "cash",
    note: typeof p.note === "string" && p.note.trim() ? p.note.trim() : null,
    ledger_entry_id: p.ledgerEntryId,
    created_at: p.createdAt || nowIso,
    updated_at: nowIso,
    client_updated_at: clientTs,
    deleted_at: null,
    updated_by_device: "migration-script",
  }));

  const pouchSettlements = Object.values(
    store.pouchSettlements && typeof store.pouchSettlements === "object"
      ? store.pouchSettlements
      : {}
  ).map((s) => ({
    year_month: s.yearMonth,
    settled_date: s.settledDate,
    rent_amount: Number(s.rentAmount) || 0,
    labour_amount: Number(s.labourAmount) || 0,
    other_amount: Number(s.otherAmount) || 0,
    leftover_action: s.leftoverAction ?? null,
    shortfall_source: s.shortfallSource ?? null,
    note: typeof s.note === "string" && s.note.trim() ? s.note.trim() : null,
    created_at: s.createdAt || nowIso,
    updated_at: nowIso,
    client_updated_at: clientTs,
    deleted_at: null,
    updated_by_device: "migration-script",
  }));

  const settings = {
    id: "default",
    cash_box_mode:
      store.cashBoxMode === "daily-zero" ||
      store.cashBoxMode === "continuous" ||
      store.cashBoxMode === "monthly-reset"
        ? store.cashBoxMode
        : "monthly-reset",
    pouch_daily_target:
      typeof store.pouchDailyTarget === "number" && Number.isFinite(store.pouchDailyTarget)
        ? store.pouchDailyTarget
        : 3000,
    pouch_start_date:
      typeof store.pouchStartDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(store.pouchStartDate)
        ? store.pouchStartDate
        : "2026-12-01",
    known_income_parties: Array.isArray(store.knownIncomeParties) ? store.knownIncomeParties : [],
    known_expense_labels: Array.isArray(store.knownExpenseLabels) ? store.knownExpenseLabels : [],
    known_udhari_customers: Array.isArray(store.knownUdhariCustomers) ? store.knownUdhariCustomers : [],
    updated_at: nowIso,
    client_updated_at: clientTs,
    updated_by_device: "migration-script",
  };

  const summary = {
    products: products.length,
    day_reconciliations: dayReconciliations.length,
    ledger_entries: ledgerEntries.length,
    udhari_orders: udhariOrders.length,
    udhari_payments: udhariPayments.length,
    pouch_settlements: pouchSettlements.length,
    ledger_settings: 1,
  };

  console.log(`Source file: ${filePath}`);
  console.log(`Mode: ${dryRun ? "DRY RUN" : "LIVE MIGRATION"}`);
  console.table(summary);

  if (dryRun) {
    console.log("Dry run complete. No changes written to Supabase.");
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment or .env.local");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const steps = [
    { table: "products", rows: products, conflict: "id" },
    { table: "day_reconciliations", rows: dayReconciliations, conflict: "date" },
    { table: "ledger_entries", rows: ledgerEntries, conflict: "id" },
    { table: "udhari_orders", rows: udhariOrders, conflict: "id" },
    { table: "udhari_payments", rows: udhariPayments, conflict: "id" },
    { table: "pouch_settlements", rows: pouchSettlements, conflict: "year_month" },
    { table: "ledger_settings", rows: [settings], conflict: "id" },
  ];

  for (const step of steps) {
    if (step.rows.length === 0) continue;
    const { error } = await supabase
      .from(step.table)
      .upsert(step.rows, { onConflict: step.conflict });
    if (error) {
      console.error(`Failed migrating ${step.table}: ${error.message}`);
      process.exit(1);
    }
    console.log(`Upserted ${step.rows.length} row(s) into ${step.table}`);
  }

  console.log("Migration to Supabase completed successfully.");
}

main().catch((err) => {
  console.error("Unexpected migration error:", err);
  process.exit(1);
});
