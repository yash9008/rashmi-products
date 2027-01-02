import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBillingDayQueue,
  canRestoreCustomerBillCutoff,
  formatLastBilledAge,
  getCustomerBillCutoff,
  isSameBillCutoff,
  orderBillingDayQueue,
  restoreCustomerBillCutoff,
  setCustomerBillCutoff,
} from "@/lib/billing-runner";
import {
  buildCustomerWhatsAppBill,
  computeUdhariCustomerSummaries,
  getLatestTimelineCutoff,
  resolveBillCutoffBoundary,
} from "@/lib/udhari";
import type {
  UdhariBillCutoff,
  UdhariCustomerSummary,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";

function makeOrder(
  id: string,
  date: string,
  customer: string,
  amount: number,
  options?: {
    createdAt?: string;
    productName?: string;
  }
): UdhariOrder {
  return {
    id,
    date,
    customer,
    productName: options?.productName ?? "Puranpoli",
    quantity: 1,
    unit: "pkt",
    unitRate: amount,
    amount,
    createdAt: options?.createdAt ?? `${date}T09:00:00.000Z`,
  };
}

function makePayment(
  id: string,
  date: string,
  customer: string,
  amount: number,
  createdAt?: string
): UdhariPayment {
  return {
    id,
    date,
    customer,
    amount,
    mode: "cash",
    ledgerEntryId: `entry-${id}`,
    createdAt: createdAt ?? `${date}T10:00:00.000Z`,
  };
}

function summaryByKey(
  summaries: UdhariCustomerSummary[],
  key: string
): UdhariCustomerSummary {
  const found = summaries.find((summary) => summary.key === key);
  assert.ok(found, `expected summary for ${key}`);
  return found;
}

const CUTOFF_DEC20: UdhariBillCutoff = {
  date: "2026-12-20",
  createdAt: "2026-12-20T05:00:00.000Z",
};

test("adversarial: Monthly customers and ₹0 settled customers are excluded even with existing cutoffs/orders", () => {
  const orders: UdhariOrder[] = [
    makeOrder("o-khedekar", "2026-12-20", "Khedekar Caterers", 1080),
    makeOrder("o-yojak-dec", "2026-12-31", "Yojak Bhide", 1100),
    makeOrder("o-yojak-jan", "2027-01-02", "Yojak Bhide", 550),
    makeOrder("o-patil", "2026-12-15", "Patil Snacks", 600),
    makeOrder("o-mai", "2027-01-02", "Mai", 270),
  ];
  const payments: UdhariPayment[] = [
    makePayment("p-patil", "2026-12-20", "Patil Snacks", 600),
    makePayment("p-mai-advance", "2027-01-02", "Mai", 500),
  ];
  const summaries = computeUdhariCustomerSummaries(orders, payments);

  const cutoffs: Record<string, UdhariBillCutoff> = {
    "khedekar caterers": CUTOFF_DEC20,
    "yojak bhide": {
      date: "2026-12-31",
      createdAt: "2026-12-31T05:00:00.000Z",
    },
    "patil snacks": {
      date: "2026-12-20",
      createdAt: "2026-12-20T09:00:00.000Z",
    },
    mai: {
      date: "2027-01-01",
      createdAt: "2027-01-01T04:00:00.000Z",
    },
  };

  const queue = buildBillingDayQueue({
    summaries,
    udhariBillCutoffs: cutoffs,
    // Keys are intentionally raw/mixed-case to prove normalization.
    udhariBillingCycles: {
      " Yojak Bhide ": "monthly",
      "Khedekar Caterers": "regular",
    },
  });

  assert.deepEqual(
    queue.map((row) => row.key),
    ["khedekar caterers"]
  );
  assert.equal(queue[0].balance, 1080);
  assert.equal(queue[0].customer, "Khedekar Caterers");

  // Sanity-check the excluded account states actually exist in the fixture.
  assert.equal(summaryByKey(summaries, "patil snacks").balance, 0);
  assert.equal(summaryByKey(summaries, "mai").balance, -230);
  assert.equal(summaryByKey(summaries, "yojak bhide").balance, 1650);
});

test("adversarial: sorting puts never-billed first, then oldest-billed, tie-breaking by highest pending balance", () => {
  const orders: UdhariOrder[] = [
    makeOrder("o-zara", "2026-12-01", "Zara Never High", 900),
    makeOrder("o-aarav", "2026-12-01", "Aarav Never Low", 200),
    makeOrder("o-meera", "2026-12-01", "Meera Old Big", 700),
    makeOrder("o-kiran", "2026-12-01", "Kiran Old Small", 100),
    makeOrder("o-rohan", "2026-12-20", "Rohan New High", 5000),
  ];
  const summaries = computeUdhariCustomerSummaries(orders, []);

  const queue = buildBillingDayQueue({
    summaries,
    udhariBillCutoffs: {
      "meera old big": {
        date: "2026-12-01",
        createdAt: "2026-12-01T05:00:00.000Z",
      },
      "kiran old small": {
        date: "2026-12-01",
        createdAt: "2026-12-01T06:00:00.000Z",
      },
      "rohan new high": {
        date: "2026-12-20",
        createdAt: "2026-12-20T05:00:00.000Z",
      },
    },
  });

  assert.deepEqual(
    queue.map((row) => row.customer),
    [
      "Zara Never High",
      "Aarav Never Low",
      "Meera Old Big",
      "Kiran Old Small",
      "Rohan New High",
    ]
  );
  assert.equal(queue[0].lastBilledDate, null);
  assert.equal(queue[4].balance, 5000);
});

test("adversarial: undo restores exact prior cutoff and deletes key when none existed, leaving other customers untouched", () => {
  const priorKhedekar: UdhariBillCutoff = {
    date: "2026-12-20",
    createdAt: "2026-12-20T05:00:00.123Z",
  };
  const priorMai: UdhariBillCutoff = {
    date: "2026-12-15",
    createdAt: "2026-12-15T04:00:00.000Z",
  };
  const latest: UdhariBillCutoff = {
    date: "2027-01-02",
    createdAt: "2027-01-02T05:00:00.000Z",
  };
  const initial: Record<string, UdhariBillCutoff> = {
    "khedekar caterers": priorKhedekar,
    mai: priorMai,
  };
  const initialSnapshot = structuredClone(initial);

  // Existing cutoff: mark then undo restores the exact previous timestamp.
  const marked = setCustomerBillCutoff(initial, "Khedekar Caterers", latest);
  assert.deepEqual(initial, initialSnapshot, "input map must never be mutated");
  assert.deepEqual(marked["khedekar caterers"], latest);
  assert.deepEqual(marked.mai, priorMai);

  const restored = restoreCustomerBillCutoff(
    marked,
    "Khedekar Caterers",
    getCustomerBillCutoff(initial, "khedekar caterers")
  );
  assert.deepEqual(restored, initialSnapshot);
  assert.equal(
    restored["khedekar caterers"].createdAt,
    "2026-12-20T05:00:00.123Z"
  );
  assert.deepEqual(restored.mai, priorMai);

  // No prior cutoff: undo removes the customer's key without touching others.
  const withoutMai: Record<string, UdhariBillCutoff> = {
    "khedekar caterers": priorKhedekar,
  };
  const markedMai = setCustomerBillCutoff(withoutMai, "mai", latest);
  assert.ok("mai" in markedMai);
  assert.deepEqual(markedMai["khedekar caterers"], priorKhedekar);

  const undoneMai = restoreCustomerBillCutoff(markedMai, "Mai", null);
  assert.equal("mai" in undoneMai, false);
  assert.deepEqual(undoneMai, withoutMai);
  assert.deepEqual(markedMai.mai, latest, "earlier map must stay immutable");
});

test("adversarial: cutoff capture preserves same-day later orders and never mutates ledger entries or FIFO balances", () => {
  const orders: UdhariOrder[] = [
    makeOrder("o-1", "2027-01-02", "Khedekar Caterers", 100, {
      productName: "Puranpoli",
      createdAt: "2027-01-02T04:10:00.000Z",
    }),
    makeOrder("o-2", "2027-01-02", "Khedekar Caterers", 60, {
      productName: "Theple",
      createdAt: "2027-01-02T06:30:00.000Z",
    }),
  ];
  const payments: UdhariPayment[] = [
    makePayment(
      "p-1",
      "2027-01-02",
      "Khedekar Caterers",
      40,
      "2027-01-02T05:00:00.000Z"
    ),
  ];
  const summaries = computeUdhariCustomerSummaries(orders, payments);
  const ordersSnapshot = structuredClone(orders);
  const paymentsSnapshot = structuredClone(payments);
  const summariesSnapshot = structuredClone(summaries);

  const queue = buildBillingDayQueue({
    summaries,
    udhariBillCutoffs: {},
  });
  assert.equal(queue.length, 1);
  const row = queue[0];
  assert.equal(row.balance, 120);

  // The captured cutoff uses the real timestamp of the newest event, not a
  // manual end-of-day marker that would swallow a later same-day order.
  const latest = getLatestTimelineCutoff(row.summary);
  assert.ok(latest);
  assert.deepEqual(latest, {
    date: "2027-01-02",
    createdAt: "2027-01-02T06:30:00.000Z",
  });

  // A morning cutoff must keep the later same-day order visible on the next bill.
  const morningCutoff: UdhariBillCutoff = {
    date: "2027-01-02",
    createdAt: "2027-01-02T04:10:00.000Z",
  };
  const boundary = resolveBillCutoffBoundary(row.summary, morningCutoff);
  assert.equal(boundary.isActive, true);
  assert.equal(boundary.startIndex, 1);
  const bill = buildCustomerWhatsAppBill(
    row.summary,
    "since-cutoff",
    morningCutoff
  );
  assert.ok(bill.includes("Theple"), "later same-day order stays on the bill");
  assert.equal(
    bill.includes("Puranpoli"),
    false,
    "the earlier billed order stays behind the cutoff"
  );

  // Simulate marking billed, then undoing: ledger orders, payments, and FIFO
  // order allocations must be untouched.
  const marked = setCustomerBillCutoff({}, "Khedekar Caterers", latest);
  const undone = restoreCustomerBillCutoff(marked, "Khedekar Caterers", null);
  assert.deepEqual(undone, {});
  assert.deepEqual(orders, ordersSnapshot);
  assert.deepEqual(payments, paymentsSnapshot);
  assert.deepEqual(summaries, summariesSnapshot);
  const recomputed = computeUdhariCustomerSummaries(orders, payments);
  assert.deepEqual(recomputed, summariesSnapshot);

  const orderItems = recomputed[0].timeline.filter(
    (item) => item.kind === "order"
  );
  assert.equal(orderItems.length, 2);
  assert.equal(orderItems[0].kind === "order" && orderItems[0].remaining, 60);
  assert.equal(orderItems[0].kind === "order" && orderItems[0].paidToward, 40);
  assert.equal(orderItems[1].kind === "order" && orderItems[1].remaining, 60);
});

test("adversarial: undo guard refuses to overwrite a newer cutoff changed after Copy Bill", () => {
  const copiedCutoff: UdhariBillCutoff = {
    date: "2027-01-02",
    createdAt: "2027-01-02T05:00:00.000Z",
  };
  const newerCutoff: UdhariBillCutoff = {
    date: "2027-01-02",
    createdAt: "2027-01-02T07:30:00.000Z",
  };
  const previousCutoff: UdhariBillCutoff = {
    date: "2026-12-20",
    createdAt: "2026-12-20T05:00:00.000Z",
  };

  assert.equal(isSameBillCutoff(copiedCutoff, { ...copiedCutoff }), true);
  assert.equal(isSameBillCutoff(copiedCutoff, newerCutoff), false);
  assert.equal(isSameBillCutoff(null, null), false);

  // Unchanged cutoff → Undo is allowed and restores the exact previous cutoff.
  const unchangedMap = { "khedekar caterers": copiedCutoff };
  assert.equal(
    canRestoreCustomerBillCutoff(
      unchangedMap,
      "Khedekar Caterers",
      copiedCutoff
    ),
    true
  );

  // A newer cutoff synced or edited after Copy Bill → Undo must keep it.
  const changedMap = { "khedekar caterers": newerCutoff };
  assert.equal(
    canRestoreCustomerBillCutoff(
      changedMap,
      "Khedekar Caterers",
      copiedCutoff
    ),
    false
  );
  const nextMap = canRestoreCustomerBillCutoff(
    changedMap,
    "Khedekar Caterers",
    copiedCutoff
  )
    ? restoreCustomerBillCutoff(changedMap, "Khedekar Caterers", previousCutoff)
    : changedMap;
  assert.deepEqual(nextMap["khedekar caterers"], newerCutoff);
  assert.deepEqual(changedMap["khedekar caterers"], newerCutoff);
});

test("session order stays stable as rows advance cutoffs, appending newly due rows", () => {
  const orders: UdhariOrder[] = [
    makeOrder("o-khedekar", "2026-12-20", "Khedekar Caterers", 1080),
    makeOrder("o-mai", "2027-01-02", "Mai", 270),
  ];
  const summaries = computeUdhariCustomerSummaries(orders, []);
  const initialQueue = buildBillingDayQueue({
    summaries,
    udhariBillCutoffs: {
      "khedekar caterers": CUTOFF_DEC20,
    },
  });
  assert.deepEqual(
    initialQueue.map((row) => row.key),
    ["mai", "khedekar caterers"]
  );
  const sessionOrder = initialQueue.map((row) => row.key);

  // Mai is copied: fresh sorting would now put Khedekar (older cutoff) first,
  // but the open sheet keeps Mai first for the whole session.
  const freshQueue = buildBillingDayQueue({
    summaries,
    udhariBillCutoffs: {
      "khedekar caterers": CUTOFF_DEC20,
      mai: {
        date: "2027-01-02",
        createdAt: "2027-01-02T04:40:00.000Z",
      },
    },
  });
  assert.deepEqual(
    freshQueue.map((row) => row.key),
    ["khedekar caterers", "mai"]
  );
  assert.deepEqual(
    orderBillingDayQueue(freshQueue, sessionOrder).map((row) => row.key),
    ["mai", "khedekar caterers"]
  );

  // A customer appearing mid-session appends after the stable rows.
  const augmentedQueue = [
    ...freshQueue,
    {
      ...freshQueue[0],
      key: "new customer",
      customer: "New Customer",
    },
  ];
  assert.deepEqual(
    orderBillingDayQueue(augmentedQueue, sessionOrder).map((row) => row.key),
    ["mai", "khedekar caterers", "new customer"]
  );
});

test("last-billed age formatting is calm and stable across today and old dates", () => {
  assert.equal(formatLastBilledAge(null, "2027-01-02"), "Never billed");
  assert.equal(formatLastBilledAge("2027-01-02", "2027-01-02"), "Billed today");
  assert.equal(
    formatLastBilledAge("2027-01-01", "2027-01-02"),
    "Billed yesterday"
  );
  assert.equal(formatLastBilledAge("2026-12-20", "2027-01-02"), "Billed 13d ago");
});
