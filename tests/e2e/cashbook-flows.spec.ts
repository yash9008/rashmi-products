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
