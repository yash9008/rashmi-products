import { test, expect, type Page } from "@playwright/test";
import {
  buildE2EPull,
  expectNoHorizontalOverflow,
  mountMockedApp,
  navFor,
  parkMouse,
  waitRaf,
} from "./fixtures";

async function openUdhari(
  page: Page,
  options?: { theme?: "dark" | "light"; viewport?: { width: number; height: number } }
) {
  const mounted = await mountMockedApp(page, options);
  await navFor(page).getByRole("button", { name: /^Udhari/ }).click();
  await expect(page.getByRole("group", { name: "Month cohorts" })).toBeVisible();
  await waitRaf(page);
  return mounted;
}

test.describe("Udhari flows (desktop)", () => {
  test("Yojak Bhide row selects reliably; Shop pill keeps only its visible hit area", async ({
    page,
  }) => {
    const { pushedOps } = await openUdhari(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    const customerList = page.getByRole("complementary", {
      name: "Udhari customers",
    });
    const detail = page.getByRole("region", {
      name: "Customer accumulation statement",
    });
    const yojakRow = customerList.getByRole("button", {
      name: /View Yojak Bhide khata/i,
    });
    const yojakItem = customerList.locator("ul > li").filter({
      has: page.getByText("Yojak Bhide", { exact: true }),
    });
    const yojakShopBadge = yojakItem.getByRole("button", {
      name: /Channel: Shop\. Switch to Direct/,
    });
    const channelOps = () =>
      pushedOps.filter(
        (op) =>
          op.kind === "update_settings" &&
          op.partyChannels?.["yojak bhide"] === "direct"
      );

    // Baseline: select a different customer first.
    await customerList
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();
    await expect(
      detail.getByRole("heading", { name: "Khedekar Caterers" })
    ).toBeVisible();

    // Default click targets the row center — previously intercepted by the
    // Shop pill hit-slop and toggled the channel instead of selecting Yojak.
    await yojakRow.click();
    await expect(detail.getByRole("heading", { name: "Yojak Bhide" })).toBeVisible();
    await expect(
      detail.getByRole("button", { name: /Channel: Shop\. Switch to Direct/ })
    ).toBeVisible();
    expect(channelOps()).toHaveLength(0);

    // Edge 1: 3px above the visible pill used to fall inside its invisible
    // `after:-inset-y-1.5` hit target. It must now select the row.
    await customerList
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();
    const badgeBox = await yojakShopBadge.boundingBox();
    expect(badgeBox).not.toBeNull();
    if (badgeBox) {
      await page.mouse.click(
        badgeBox.x + badgeBox.width / 2,
        badgeBox.y - 3
      );
    }
    await expect(detail.getByRole("heading", { name: "Yojak Bhide" })).toBeVisible();
    expect(channelOps()).toHaveLength(0);

    // Edge 2: the non-interactive Monthly badge must let the click fall through
    // to row selection (no dead pointer-events zone around the channel pill).
    await customerList
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();
    const monthlyBadgeBox = await yojakItem
      .getByText("Monthly", { exact: true })
      .boundingBox();
    expect(monthlyBadgeBox).not.toBeNull();
    if (monthlyBadgeBox) {
      await page.mouse.click(
        monthlyBadgeBox.x + monthlyBadgeBox.width / 2,
        monthlyBadgeBox.y + monthlyBadgeBox.height / 2
      );
    }
    await expect(detail.getByRole("heading", { name: "Yojak Bhide" })).toBeVisible();
    expect(channelOps()).toHaveLength(0);

    // The tightened pill itself still works as its own toggle target.
    await yojakItem
      .getByRole("button", { name: /Channel: Shop\. Switch to Direct/ })
      .click();
    await expect(
      detail.getByRole("button", { name: /Channel: Direct\. Switch to Shop/ })
    ).toBeVisible();
    await expect.poll(() => channelOps().length).toBe(1);
  });

  test("Billed Xd ago cue shows on Regular cards only and never blocks row selection", async ({
    page,
  }) => {
    const pull = buildE2EPull();
    if (pull.changes.settings) {
      pull.changes.settings.udhariBillCutoffs = {
        "khedekar caterers": {
          date: "2026-12-19",
          createdAt: "2026-12-19T12:00:00.000Z",
        },
        "yojak bhide": {
          date: "2026-12-20",
          createdAt: "2026-12-20T12:00:00.000Z",
        },
      };
    }
    await mountMockedApp(page, {
      pull,
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });
    await navFor(page).getByRole("button", { name: /^Udhari/ }).click();
    await expect(
      page.getByRole("group", { name: "Month cohorts" })
    ).toBeVisible();
    await waitRaf(page);

    const customerList = page.getByRole("complementary", {
      name: "Udhari customers",
    });
    const detail = page.getByRole("region", {
      name: "Customer accumulation statement",
    });
    const khedekarItem = customerList.locator("ul > li").filter({
      has: page.getByText("Khedekar Caterers", { exact: true }),
    });
    const yojakItem = customerList.locator("ul > li").filter({
      has: page.getByText("Yojak Bhide", { exact: true }),
    });

    // Regular customer with seeded cutoff (Dec 19 → Jan 2 = 14d).
    const cue = khedekarItem.getByText("Billed 14d ago", { exact: true });
    await expect(cue).toBeVisible();
    // Monthly customer (Yojak Bhide) also has a cutoff seeded, but stays hidden.
    await expect(yojakItem.getByText(/^Billed /)).toHaveCount(0);
    await expect(customerList.getByText(/^Billed /)).toHaveCount(1);

    // Rows still select normally, and clicking directly on the cue pill
    // (pointer-events-none) falls through to the row selection button.
    await customerList
      .getByRole("button", { name: /View Yojak Bhide khata/i })
      .click();
    await expect(
      detail.getByRole("heading", { name: "Yojak Bhide" })
    ).toBeVisible();
    const cueBox = await cue.boundingBox();
    expect(cueBox).not.toBeNull();
    if (cueBox) {
      await page.mouse.click(
        cueBox.x + cueBox.width / 2,
        cueBox.y + cueBox.height / 2
      );
    }
    await expect(
      detail.getByRole("heading", { name: "Khedekar Caterers" })
    ).toBeVisible();
  });

  test("month cohort pills, Pending/Cleared toggle, cross-tab search & month chips", async ({
    page,
  }) => {
    await openUdhari(page, { theme: "dark", viewport: { width: 1280, height: 860 } });

    const cohorts = page.getByRole("group", { name: "Month cohorts" });
    await expect(cohorts.getByRole("button", { name: /All Unpaid/i })).toBeVisible();
    await expect(cohorts.getByRole("button", { name: /Dec 2026/i })).toBeVisible();
    await expect(cohorts.getByRole("button", { name: /Jan 2027/i })).toBeVisible();

    const overview = page.getByRole("region", { name: "Udhari overview" });
    const customerList = page.getByRole("complementary", { name: "Udhari customers" });

    // Filter to Dec 2026 cohort: overview switches to Dec 2026 Unpaid; Khedekar & Yojak show
    await cohorts.getByRole("button", { name: /Dec 2026/i }).click();
    await expect(
      overview.getByText(/Dec 2026 Unpaid/i).filter({ visible: true }).first()
    ).toBeVisible();
    await expect(customerList.getByText("Khedekar Caterers")).toBeVisible();
    await expect(customerList.getByText("Yojak Bhide")).toBeVisible();
    // Mai only has a Jan order, so excluded in Dec cohort
    await expect(customerList.getByText("Mai")).toBeHidden();

    // Back to All Unpaid
    await cohorts.getByRole("button", { name: /All Unpaid/i }).click();
    await expect(customerList.getByText("Mai")).toBeVisible();

    // Pending | Cleared toggle
    const filterTabs = customerList.getByRole("group", { name: "Filter customers" });
    await expect(filterTabs.getByRole("button", { name: /Pending \(3\)/ })).toBeVisible();
    await expect(filterTabs.getByRole("button", { name: /Cleared \(1\)/ })).toBeVisible();

    // Cross-tab search: while on Pending, searching cleared customer "Patil Snacks" still finds it
    const searchInput = page.getByPlaceholder(/Search customer/i).first();
    await searchInput.fill("Patil");
    await expect(
      customerList.getByText(/Showing matches across Pending & Cleared/i)
    ).toBeVisible();
    await expect(customerList.getByText("Patil Snacks")).toBeVisible();

    // Clear search and switch explicitly to Cleared tab
    await searchInput.fill("");
    await filterTabs.getByRole("button", { name: /Cleared \(1\)/ }).click();
    await expect(customerList.getByText("Patil Snacks")).toBeVisible();
    await expect(customerList.getByText("Khedekar Caterers")).toBeHidden();

    // Switch back to Pending and verify per-customer month chips on Khedekar Caterers
    await filterTabs.getByRole("button", { name: /Pending \(3\)/ }).click();
    await customerList
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();
    const detail = page.getByRole("region", {
      name: "Customer accumulation statement",
    });
    await expect(detail.getByText("Dec ₹600")).toBeVisible();
    await expect(detail.getByText("Jan ₹480")).toBeVisible();

    await expectNoHorizontalOverflow(page);
    await parkMouse(page);
    await expect(page).toHaveScreenshot("udhari-desktop-dark.png");
  });

  test("FIFO-guarded Clear {Month} & Full quick-fill payment recording", async ({
    page,
  }) => {
    const { pushedOps } = await openUdhari(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    const cohorts = page.getByRole("group", { name: "Month cohorts" });
    const customerList = page.getByRole("complementary", { name: "Udhari customers" });

    // Select Khedekar Caterers while in Jan 2027 cohort: Dec is still unpaid, so
    // FIFO guard must hide "Clear Jan" so user cannot accidentally skip Dec.
    await cohorts.getByRole("button", { name: /Jan 2027/i }).click();
    await customerList
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();

    const detail = page.getByRole("region", {
      name: "Customer accumulation statement",
    });
    await detail.getByRole("button", { name: /^Record Payment$/ }).click();
    await expect(detail.getByRole("button", { name: /Clear Jan/i })).toHaveCount(0);
    await expect(detail.getByLabel("Amount")).toHaveValue("1080");

    // Switch to Dec 2026 cohort: no earlier unpaid month → BOTH Clear Dec (₹600) & Full (₹1,080) appear
    await cohorts.getByRole("button", { name: /Dec 2026/i }).click();
    await expect(detail.getByRole("button", { name: /Clear Dec \(₹600\)/ })).toBeVisible();
    await expect(detail.getByRole("button", { name: /Full \(₹1,080\)/ })).toBeVisible();
    await detail.getByRole("button", { name: /Clear Dec \(₹600\)/ }).click();

    // Record payment via UPI
    await detail
      .getByRole("group", { name: "Payment mode" })
      .getByRole("button", { name: /UPI/i })
      .click();
    await detail.getByRole("button", { name: /^Save Payment$/i }).click();

    // Dec is cleared; remaining balance drops from ₹1,080 → ₹480
    await expect.poll(() =>
      pushedOps.some((op) => op.kind === "upsert_udhari_payment")
    ).toBe(true);
    const paymentOp = pushedOps.find((op) => op.kind === "upsert_udhari_payment");
    if (paymentOp?.kind === "upsert_udhari_payment") {
      expect(paymentOp.payment.amount).toBe(600);
      expect(paymentOp.payment.mode).toBe("upi");
      expect(paymentOp.linkedEntry.amount).toBe(600);
      expect(paymentOp.linkedEntry.mode).toBe("upi");
    }
    // Dec 2026 cohort updates immediately (Khedekar moves to Cleared, Yojak remains Pending)
    await expect(
      customerList.getByRole("button", { name: /Cleared \(2\)/ })
    ).toBeVisible();
    // Switch to Jan 2027 cohort → Khedekar still owes ₹480
    await cohorts.getByRole("button", { name: /Jan 2027/i }).click();
    await customerList
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();
    await expect(detail.getByText(/₹\s*480/).first()).toBeVisible();
  });

  test("multi-item UdhariOrderSheet add, delete & Undo", async ({ page }) => {
    const { pushedOps } = await openUdhari(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    // Open New Order drawer
    await page.getByRole("button", { name: /^New Order$/i }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Pick customer via quick chip
    await dialog
      .getByRole("group", { name: "Recent customers" })
      .getByRole("button", { name: "Mai" })
      .click();

    // First item: Puranpoli x 2, queue it via "Add another item"
    await dialog.getByRole("button", { name: /Puranpoli/i }).first().click();
    const qtyInput = dialog.locator('input[inputmode="decimal"]').first();
    await qtyInput.fill("2");
    await dialog.getByRole("button", { name: /Add another item/i }).click();
    await expect(dialog.getByText(/Queued items \(1\)/i)).toBeVisible();

    // Second item: Theple x 3
    await dialog.getByRole("button", { name: /Theple/i }).first().click();
    await dialog.locator('input[inputmode="decimal"]').first().fill("3");

    // Save both queued orders
    await dialog.locator('button[type="submit"]').click();

    await expect.poll(() =>
      pushedOps.filter((op) => op.kind === "upsert_udhari_order").length
    ).toBeGreaterThanOrEqual(2);
    await expect(dialog).toBeHidden();

    // Select Mai and delete an order, then click Undo
    await page
      .getByRole("complementary", { name: "Udhari customers" })
      .getByRole("button", { name: /View Mai khata/i })
      .click();
    const detail = page.getByRole("region", {
      name: "Customer accumulation statement",
    });
    const deleteBtns = detail.getByRole("button", { name: /^Delete/ });
    const countBefore = await deleteBtns.count();
    await deleteBtns.first().click();

    // Undo toast restores the deleted order
    const undoBtn = page.getByRole("button", { name: "Undo" });
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await expect(detail.getByRole("button", { name: /^Delete/ })).toHaveCount(
      countBefore
    );
  });

  test("Marathi WhatsApp Bill popover scopes (Current Unpaid / Month / Full History)", async ({
    page,
  }) => {
    await openUdhari(page, { theme: "dark", viewport: { width: 1280, height: 860 } });

    // Select Yojak Bhide (monthly billing cycle → exposes Month scope too).
    // Default center click must select the row even with the rich metadata.
    await page
      .getByRole("complementary", { name: "Udhari customers" })
      .getByRole("button", { name: /View Yojak Bhide khata/i })
      .click();

    const detail = page.getByRole("region", {
      name: "Customer accumulation statement",
    });
    await detail.getByRole("button", { name: /WhatsApp Bill/i }).click();

    // Monthly customer (Yojak Bhide) shows Month | Full History scopes + branch subtotal
    const scopeGroup = page.getByRole("group", { name: "WhatsApp bill scope" });
    await expect(scopeGroup).toBeVisible();
    await expect(scopeGroup.getByRole("button", { name: "Month" })).toBeVisible();
    await expect(scopeGroup.getByRole("button", { name: "Full History" })).toBeVisible();
    await expect(page.locator('[aria-label="Bill month"]')).toBeVisible();
    await expect(page.getByText(/नमस्कार Yojak Bhide जी/)).toBeVisible();
    await expect(page.getByText(/शाखानिहाय: Gokhale Naka ₹550/)).toBeVisible();

    // Switch to Full History scope
    await scopeGroup.getByRole("button", { name: "Full History" }).click();
    await expect(page.getByText(/नमस्कार Yojak Bhide जी/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Copy Bill/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // Regular customer (Khedekar Caterers) exposes Month | Full History, and
    // once a Bill sent till cutoff is set it also exposes the carry-forward scope
    await page
      .getByRole("complementary", { name: "Udhari customers" })
      .getByRole("button", { name: /View Khedekar Caterers khata/i })
      .click();
    await detail.getByRole("button", { name: /WhatsApp Bill/i }).click();
    await expect(
      scopeGroup.getByRole("button", { name: "Month" })
    ).toBeVisible();
    await expect(
      scopeGroup.getByRole("button", { name: "Full History" })
    ).toBeVisible();
    await expect(page.getByText(/नमस्कार Khedekar Caterers जी/)).toBeVisible();

    // Set "Bill sent till" to 2026-12-20 → both carry-forward Since 20 Dec & Current Unpaid scopes activate
    await page.getByLabel("Bill sent till date").fill("2026-12-20");
    await expect(
      scopeGroup.getByRole("button", { name: "Since 20 Dec" })
    ).toBeVisible();
    await expect(
      scopeGroup.getByRole("button", { name: "Current Unpaid" })
    ).toBeVisible();
    await expect(page.getByText(/20 डिसेंबरपर्यंतची बाकी: ₹1,000/)).toBeVisible();
  });

  test("Billing Day Runner lists Regular dues, copies bill with cutoff push, and Undo restores prior cutoff", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const pull = buildE2EPull();
    const priorCutoff = {
      date: "2026-12-20",
      createdAt: "2026-12-20T05:00:00.000Z",
    };
    if (pull.changes.settings) {
      pull.changes.settings = {
        ...pull.changes.settings,
        udhariBillCutoffs: { "khedekar caterers": priorCutoff },
      };
    }

    const { pushedOps } = await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
      pull,
    });
    await navFor(page).getByRole("button", { name: /^Udhari/ }).click();
    await expect(
      page.getByRole("group", { name: "Month cohorts" })
    ).toBeVisible();

    // Count reflects only pending Regular accounts (Khedekar + Mai);
    // Monthly Yojak Bhide and settled Patil Snacks are excluded.
    const billingBtn = page.getByRole("button", { name: /^Billing Day \(2\)$/ });
    await expect(billingBtn).toBeVisible();
    await billingBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const rows = dialog
      .getByRole("list", { name: "Billing Day customers" })
      .getByRole("listitem");
    await expect(rows).toHaveCount(2);
    // Never-billed Mai sorts ahead of previously-billed Khedekar.
    await expect(rows.nth(0)).toContainText("Mai");
    await expect(rows.nth(1)).toContainText("Khedekar Caterers");
    await expect(dialog.getByText("Yojak Bhide")).toHaveCount(0);
    await expect(dialog.getByText("Patil Snacks")).toHaveCount(0);
    await expect(dialog.getByText("0 of 2 billed")).toBeVisible();

    const khedekarRow = rows.nth(1);
    await khedekarRow.getByRole("button", { name: /Preview/i }).click();
    const preview = khedekarRow.locator("pre");
    await expect(preview).toContainText("नमस्कार Khedekar Caterers जी");
    await expect(preview).toContainText(
      /20 डिसेंबरपर्यंतची बाकी: ₹1,000/
    );
    await khedekarRow.getByRole("button", { name: /Hide preview/i }).click();

    await khedekarRow.getByRole("button", { name: /Copy Bill/i }).click();
    await expect(khedekarRow.getByText("Billed ✓")).toBeVisible();
    await expect(dialog.getByText("1 of 2 billed")).toBeVisible();

    const cutoffOps = () =>
      pushedOps.filter(
        (op) =>
          op.kind === "update_settings" &&
          op.udhariBillCutoffs !== undefined
      );
    await expect.poll(() => cutoffOps().length).toBe(1);
    const markOp = cutoffOps()[0];
    expect(
      markOp.kind === "update_settings"
        ? markOp.udhariBillCutoffs?.["khedekar caterers"]
        : undefined
    ).toEqual({
      date: "2027-01-02",
      createdAt: "2027-01-02T05:00:00.000Z",
    });
    expect(
      markOp.kind === "update_settings"
        ? markOp.udhariBillCutoffs?.mai
        : undefined
    ).toBeUndefined();

    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText()
    );
    expect(clipboardText).toContain("नमस्कार Khedekar Caterers जी");
    expect(clipboardText).toContain("Theple");
    expect(clipboardText).toContain("4 पाकीट (8 नग)");
    expect(clipboardText).toContain("₹480");

    // Copy advances the stored cutoff, but the row's Preview and a second Copy
    // must still produce the full itemized bill (not a 0-item stripped bill).
    await khedekarRow.getByRole("button", { name: /Preview/i }).click();
    const postCopyPreview = khedekarRow.locator("pre");
    await expect(postCopyPreview).toContainText("Theple");
    await expect(postCopyPreview).toContainText("4 पाकीट (8 नग)");
    await expect(postCopyPreview).toContainText("₹480");
    await expect(postCopyPreview).toContainText(/बाकी रक्कम|एकूण बाकी/);
    await expect(postCopyPreview).not.toContainText("नवीन बिल नाही");

    const opsBeforeSecondCopy = cutoffOps().length;
    await khedekarRow.getByRole("button", { name: /Copy Bill/i }).click();
    await expect
      .poll(() => cutoffOps().length)
      .toBeGreaterThan(opsBeforeSecondCopy);
    const secondClipboardText = await page.evaluate(() =>
      navigator.clipboard.readText()
    );
    expect(secondClipboardText).toContain("Theple");
    expect(secondClipboardText).toContain("4 पाकीट (8 नग)");
    expect(secondClipboardText).toContain("₹480");

    const opsBeforeUndo = cutoffOps().length;
    await khedekarRow.getByRole("button", { name: /^Undo$/ }).click();
    await expect(khedekarRow.getByText("Billed ✓")).toHaveCount(0);
    await expect(dialog.getByText("0 of 2 billed")).toBeVisible();
    await expect
      .poll(() => cutoffOps().length)
      .toBeGreaterThan(opsBeforeUndo);
    const undoOp = cutoffOps()[cutoffOps().length - 1];
    expect(
      undoOp.kind === "update_settings"
        ? undoOp.udhariBillCutoffs?.["khedekar caterers"]
        : undefined
    ).toEqual(priorCutoff);
    expect(
      undoOp.kind === "update_settings"
        ? undoOp.udhariBillCutoffs
        : undefined
    ).toEqual({ "khedekar caterers": priorCutoff });

    // Stable row order: copying Mai (row 1) advances its cutoff to today, but
    // it stays in row 1 instead of being yanked underneath Khedekar.
    const maiRow = rows.nth(0);
    await maiRow.getByRole("button", { name: /Copy Bill/i }).click();
    await expect(maiRow.getByText("Billed ✓")).toBeVisible();
    await expect(dialog.getByText("1 of 2 billed")).toBeVisible();
    await expect(rows.nth(0)).toContainText("Mai");
    await expect(rows.nth(0).getByText("Billed ✓")).toBeVisible();
    await expect(rows.nth(1)).toContainText("Khedekar Caterers");

    // Closing and reopening starts a fresh session: progress, Billed ✓, Undo
    // and preview state all reset, and the fresh queue order is re-snapshotted.
    await maiRow.getByRole("button", { name: /Preview/i }).click();
    await expect(rows.nth(0).locator("pre")).toContainText("Mai");
    await expect(rows.nth(0).locator("pre")).toContainText("Theple");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await billingBtn.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("0 of 2 billed")).toBeVisible();
    await expect(dialog.getByText("Billed ✓")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: /^Undo$/ })).toHaveCount(0);
    await expect(dialog.locator("pre")).toHaveCount(0);
    // Khedekar's restored 20 Dec cutoff is now older than Mai's today cutoff.
    await expect(rows.nth(0)).toContainText("Khedekar Caterers");
    await expect(rows.nth(1)).toContainText("Mai");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});

test.describe("Udhari mobile master-detail (390×844)", () => {
  for (const theme of ["dark", "light"] as const) {
    test(`mobile drill-in & back flow (${theme})`, async ({ page }) => {
      await openUdhari(page, {
        theme,
        viewport: { width: 390, height: 844 },
      });

      await expectNoHorizontalOverflow(page);
      await parkMouse(page);
      await expect(page).toHaveScreenshot(`udhari-mobile-${theme}.png`);

      // Tap a customer card to drill into detail view
      const list = page.locator('ul[aria-label="Customers"]:visible');
      await list
        .getByRole("button", { name: /View Khedekar Caterers khata/i })
        .click();

      const backBtn = page.getByRole("button", { name: /All Customers/i });
      await expect(backBtn).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Customer accumulation statement" })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Return to customer list
      await backBtn.click();
      await expect(list).toBeVisible();
      await expectNoHorizontalOverflow(page);
    });
  }
});
