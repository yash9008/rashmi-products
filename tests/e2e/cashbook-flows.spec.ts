import { test, expect } from "@playwright/test";
import {
  buildE2EPull,
  expectNoHorizontalOverflow,
  mountMockedApp,
  waitRaf,
} from "./fixtures";

test.describe("Cashbook interactive flows (desktop)", () => {
  test("displays For Dec Udhari cue, For Dec expense badge, Prior-Month Bag pill & Credit given today band", async ({
    page,
  }) => {
    await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
      pull: buildE2EPull({ cashBoxMode: "monthly-reset" }),
    });

    // Prior-Month Bag pill (Dec 2026 cash closed at 1000+2400-800+600+3600-600 = ₹6,200)
    await expect(
      page.getByText(/Dec pouch open:/i).filter({ visible: true }).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Separate physical pouch/i).filter({ visible: true }).first()
    ).toBeVisible();

    // Linked Udhari payment on Jan 2 paying Dec order shows "For Dec Udhari"
    const incomeSection = page.locator(
      'section[aria-label="Income ledger column"]:visible'
    );
    await expect(incomeSection.getByText(/For Dec Udhari/i)).toBeVisible();

    // Expense assigned to Dec 2026 P&L shows amber "For Dec P&L" badge
    const expenseSection = page.locator(
      'section[aria-label="Expenses ledger column"]:visible'
    );
    await expect(expenseSection.getByText("For Dec P&L")).toBeVisible();

    // Grouped "Credit given today" band shows all 3 shops
    const creditBand = page.getByRole("group", { name: "Credit given today" });
    await expect(creditBand).toBeVisible();
    await expect(
      creditBand.getByText(/Credit given today · 3 shops/i)
    ).toBeVisible();
    await expect(creditBand.getByText("Khedekar Caterers")).toBeVisible();
    await expect(creditBand.getByText("Yojak Bhide")).toBeVisible();
    await expect(creditBand.getByText("Mai")).toBeVisible();
    await waitRaf(page);

    await expectNoHorizontalOverflow(page);
  });

  test("Cash | UPI | Udhari 3-way toggle + Yojak Bhide 3-branch pills", async ({
    page,
  }) => {
    const { pushedOps } = await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    const incomeCol = page.locator(
      'section[aria-label="Income ledger column"]:visible'
    );

    // 3-way toggle is present in desktop income composer
    const modeGroup = incomeCol.getByRole("group", { name: /payment mode|income mode/i }).first();
    await expect(modeGroup).toBeVisible();
    await expect(modeGroup.getByRole("button", { name: "Cash" })).toBeVisible();
    await expect(modeGroup.getByRole("button", { name: "UPI" })).toBeVisible();
    await expect(modeGroup.getByRole("button", { name: "Udhari" })).toBeVisible();

    // Switch to Udhari + type Yojak Bhide → 3 branch pills appear
    await modeGroup.getByRole("button", { name: "Udhari" }).click();
    const partyInput = incomeCol.getByLabel("Income party name");
    await partyInput.fill("Yojak Bhide");

    const branchGroup = incomeCol.getByRole("group", { name: "Branch" });
    await expect(branchGroup).toBeVisible();
    await expect(branchGroup.getByRole("button", { name: /Maruti Mandir/ })).toBeVisible();
    await expect(branchGroup.getByRole("button", { name: /Gokhale Naka/ })).toBeVisible();
    await expect(branchGroup.getByRole("button", { name: /Congress Bhavan/ })).toBeVisible();

    // Gokhale Naka already has ₹550 logged today in fixture
    await expect(
      branchGroup.getByRole("button", { name: /Gokhale Naka.*₹550/ })
    ).toBeVisible();

    // Select Congress Bhavan & verify it stays pressed (no unintended write yet)
    await branchGroup.getByRole("button", { name: /Congress Bhavan/ }).click();
    await expect(
      branchGroup.getByRole("button", { name: /Congress Bhavan/ })
    ).toHaveAttribute("aria-pressed", "true");
    expect(pushedOps.length).toBe(0);
  });

  test("Verify pouch cutoff modal guardrail & Dispatch Matrix sheet", async ({
    page,
  }) => {
    await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
      // Use continuous mode so Jan 2 carries opening from Jan 1 and exposes cutoff toggle
      pull: buildE2EPull({ cashBoxMode: "continuous" }),
    });

    // Click Verify pouch link in the metric strip (due since last count was Dec 15 = 18d ago)
    const verifyBtn = page.getByRole("button", { name: /Verify pouch/i }).first();
    await expect(verifyBtn).toBeVisible();
    await verifyBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // Cutoff toggle lets owner choose prior day vs today when cash carried + today has activity
    const cutoffToggle = dialog.getByRole("group", { name: "Pouch count cutoff" });
    await expect(cutoffToggle).toBeVisible();
    await cutoffToggle.getByRole("button").first().click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Open Dispatch Matrix sheet from sidebar/topbar
    await page.getByRole("button", { name: /Dispatch/i }).first().click();
    const dispatchDialog = page.getByRole("dialog");
    await expect(dispatchDialog).toBeVisible();
    await expect(dispatchDialog.getByText(/Daily Dispatch Matrix/i)).toBeVisible();
    await expect(dispatchDialog.getByText("Anand Sweets").first()).toBeVisible();
    await expect(dispatchDialog.getByRole("button", { name: "Close dispatch" })).toBeVisible();
    await dispatchDialog.getByRole("button", { name: "Close dispatch" }).click();
    await expect(dispatchDialog).toBeHidden();
  });

  test("Expense Split helper: Samartha ₹3,294 → Cash ₹1,500 + auto-filled UPI ₹1,794, standard rows, totals & Undo", async ({
    page,
  }) => {
    const { pushedOps, pushRequests } = await mountMockedApp(page, {
      theme: "light",
      viewport: { width: 1280, height: 860 },
    });

    const expenseCol = page.locator(
      'section[aria-label="Expenses ledger column"]:visible'
    );

    // Expense composer only: Income column must NOT expose a Split toggle.
    const incomeCol = page.locator(
      'section[aria-label="Income ledger column"]:visible'
    );
    await expect(
      incomeCol.getByRole("button", { name: "Split", exact: true })
    ).toHaveCount(0);
    await expect(
      expenseCol.getByRole("button", { name: "Split", exact: true })
    ).toBeVisible();

    await expenseCol.getByLabel("Expense label").fill("Samartha");
    await expenseCol.getByLabel("Expense amount").fill("3294");

    // Toggle Split on: 2 leg rows (Cash default + UPI default), no 3rd leg yet.
    await expenseCol.getByRole("button", { name: "Split", exact: true }).click();
    const panel = expenseCol.getByTestId("split-expense-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel("Split total bill")).toHaveValue("3294");
    await expect(panel.getByLabel("Leg 1 amount")).toBeVisible();
    await expect(panel.getByLabel("Leg 2 amount")).toBeVisible();
    await expect(panel.getByLabel("Leg 3 amount")).toHaveCount(0);
    // Split legs include UPI, so the Own-UPI toggle lights up even while the
    // top-level mode toggle is still on its default Cash.
    await expect(
      expenseCol.getByRole("button", { name: /Own UPI \(reimburse\)/i })
    ).toBeVisible();

    // Leg 1 = Cash ₹1,500 → Leg 2 (UPI) auto-fills exact remainder ₹1,794.
    await expect(
      panel
        .getByRole("group", { name: "Leg 1 payment mode" })
        .getByRole("button", { name: "Cash" })
    ).toHaveAttribute("aria-pressed", "true");
    await panel.getByLabel("Leg 1 amount").fill("1500");
    await expect(panel.getByLabel("Leg 2 amount")).toHaveValue("1794");
    await expect(
      panel
        .getByRole("group", { name: "Leg 2 payment mode" })
        .getByRole("button", { name: "UPI" })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByText("Remaining: ₹0")).toBeVisible();

    // Optional 3rd leg can be added and removed; 2-leg remainder stays intact.
    await panel.getByRole("button", { name: /Add 3rd leg/i }).click();
    await expect(panel.getByLabel("Leg 3 amount")).toBeVisible();
    await panel.getByRole("button", { name: "Remove leg 3" }).click();
    await expect(panel.getByLabel("Leg 3 amount")).toHaveCount(0);
    await expect(panel.getByLabel("Leg 2 amount")).toHaveValue("1794");

    // Submit: both standard expense rows are created in one atomic sync batch.
    await expenseCol.getByRole("button", { name: "Add", exact: true }).click();
    await expect
      .poll(
        () =>
          pushedOps.filter(
            (op) =>
              op.kind === "upsert_entry" &&
              op.entry.type === "expense" &&
              op.entry.party === "Samartha"
          ).length
      )
      .toBe(2);

    const samarthaUpserts = pushedOps.filter(
      (op) =>
        op.kind === "upsert_entry" &&
        op.entry.type === "expense" &&
        op.entry.party === "Samartha"
    );
    expect(
      samarthaUpserts.map((op) =>
        op.kind === "upsert_entry"
          ? { mode: op.entry.mode, amount: op.entry.amount }
          : null
      )
    ).toEqual(
      expect.arrayContaining([
        { mode: "cash", amount: 1500 },
        { mode: "upi", amount: 1794 },
      ])
    );
    // Both legs landed in the same push request (atomic batch).
    expect(
      pushRequests.some(
        (request) =>
          request.operations.filter(
            (op) =>
              op.kind === "upsert_entry" &&
              op.entry.type === "expense" &&
              op.entry.party === "Samartha"
          ).length === 2
      )
    ).toBe(true);

    // Both rows render as normal ledger rows under the same vendor name.
    const samarthaRows = expenseCol.locator("li").filter({ hasText: "Samartha" });
    await expect(samarthaRows).toHaveCount(2);
    await expect(samarthaRows.filter({ hasText: "1,500" })).toHaveCount(1);
    const samarthaUpiRow = samarthaRows.filter({ hasText: "1,794" });
    await expect(samarthaUpiRow).toHaveCount(1);
    await expect(
      samarthaUpiRow.getByText("UPI", { exact: true }).first()
    ).toBeVisible();

    // Day totals: fixture had Cash ₹2,000 expenses; +1,500 Cash = ₹3,500,
    // +1,794 UPI = ₹1,794 (total ₹5,294).
    const overview = page.locator('section[aria-label="Daily cash overview"]');
    await expect(
      overview.getByText(/Cash ₹3,500/).filter({ visible: true }).first()
    ).toBeVisible();
    await expect(
      overview.getByText(/UPI ₹1,794/).filter({ visible: true }).first()
    ).toBeVisible();
    await expect(
      overview.getByText("₹5,294").filter({ visible: true }).first()
    ).toBeVisible();

    // Undo toast atomically removes both split legs; pre-existing rows remain.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(samarthaRows).toHaveCount(0);
    await expect.poll(() =>
      pushedOps.filter(
        (op) => op.kind === "delete_entry" && op.id.startsWith("entry-")
      ).length
    ).toBe(2);
    await expect(expenseCol.getByText("Dal", { exact: true }).first()).toBeVisible();
    await expect(expenseCol.getByText("Rent", { exact: true }).first()).toBeVisible();
    await expect(
      overview.getByText(/UPI ₹1,794/).filter({ visible: true }).first()
    ).toHaveCount(0);
  });
});

test.describe("Cashbook mobile sheets (390×844)", () => {
  test("Add Income with mandatory items, saved rate, Repeat last & Add Expense with For month accrual", async ({
    page,
  }) => {
    const { pushedOps } = await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 390, height: 844 },
    });
    await expectNoHorizontalOverflow(page);

    // Open Mobile Add Income sheet (sticky footer button labeled "Income")
    await page.getByRole("button", { name: /^Income$/ }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();

    // Tap party chip "Anand Sweets" (touch-first flow collapses quick-picks & loads saved rates)
    await sheet.getByRole("button", { name: "Anand Sweets" }).click();
    await waitRaf(page);

    // Repeat last shortcut appears for Anand Sweets (previous Puranpoli 10 pkt @ ₹120)
    const repeatBtn = sheet.getByRole("button", { name: /Repeat last/i });
    await expect(repeatBtn).toBeVisible();
    await repeatBtn.click();

    // Auto-summed total displays ₹1,200
    await expect(
      sheet.getByRole("button", { name: "Edit round-off total" })
    ).toContainText(/1,200/);

    // Save Income entry ("Save ₹1,200")
    await sheet.getByRole("button", { name: /^Save\b/i }).click();
    await expect.poll(() =>
      pushedOps.some(
        (op) => op.kind === "upsert_entry" && op.entry.type === "income"
      )
    ).toBe(true);
    const incomeOp = pushedOps.find(
      (op) => op.kind === "upsert_entry" && op.entry.type === "income"
    );
    if (incomeOp?.kind === "upsert_entry") {
      expect(incomeOp.entry.party).toBe("Anand Sweets");
      expect(incomeOp.entry.amount).toBe(1200);
      expect(incomeOp.entry.items?.length).toBeGreaterThanOrEqual(1);
    }

    // Open Mobile Add Expense sheet & select "Last month" accrual
    await page.getByRole("button", { name: /^Expense$/ }).click();
    const expSheet = page.getByRole("dialog");
    await expect(expSheet).toBeVisible();

    await expSheet.getByRole("button", { name: "मजुरी" }).click();
    await expSheet.getByLabel("Expense amount").fill("2500");

    // Pick "Last month (Dec)" in For month (P&L) accrual picker
    await expSheet.getByRole("button", { name: /Last month \(Dec\)/i }).click();

    await expSheet.getByRole("button", { name: /^Save\b/i }).click();
    await expect.poll(() =>
      pushedOps.some(
        (op) =>
          op.kind === "upsert_entry" &&
          op.entry.type === "expense" &&
          op.entry.party === "मजुरी"
      )
    ).toBe(true);
    const expOp = pushedOps.find(
      (op) =>
        op.kind === "upsert_entry" &&
        op.entry.type === "expense" &&
        op.entry.party === "मजुरी"
    );
    if (expOp?.kind === "upsert_entry") {
      expect(expOp.entry.accrualMonth).toBe("2026-12");
      expect(expOp.entry.amount).toBe(2500);
    }

    await expectNoHorizontalOverflow(page);
  });

  test("mobile Cashbook light mode has zero horizontal overflow", async ({
    page,
  }) => {
    await mountMockedApp(page, {
      theme: "light",
      viewport: { width: 390, height: 844 },
    });
    await expectNoHorizontalOverflow(page);
  });
});
