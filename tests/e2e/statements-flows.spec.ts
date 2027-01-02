import { test, expect, type Page } from "@playwright/test";
import {
  expectNoHorizontalOverflow,
  mountMockedApp,
  navFor,
  waitRaf,
} from "./fixtures";

async function openStatements(
  page: Page,
  options?: { theme?: "dark" | "light"; viewport?: { width: number; height: number } }
) {
  const mounted = await mountMockedApp(page, options);
  await navFor(page).getByRole("button", { name: /^Statements/ }).click();
  await expect(
    page.getByRole("region", { name: "Statement highlights" })
  ).toBeVisible();
  await waitRaf(page);
  return mounted;
}

test.describe("Statements interactive flows", () => {
  test("Sales | Received toggle, This Month | Paid Here toggle & DayAuditSheet cues", async ({
    page,
  }) => {
    await openStatements(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    // Sales | Received toggle in Income/Sales by Party card
    const incomeBasis = page.getByRole("group", { name: "Income basis" });
    await expect(incomeBasis).toBeVisible();
    await expect(incomeBasis.getByRole("button", { name: "Sales" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await incomeBasis.getByRole("button", { name: "Received" }).click();
    await expect(
      incomeBasis.getByRole("button", { name: "Received" })
    ).toHaveAttribute("aria-pressed", "true");
    // Received view shows prior-month Udhari collection cue for Khedekar Caterers
    await expect(page.getByText(/For Dec Udhari/i).first()).toBeVisible();

    // This Month | Paid Here toggle in Expenses by Category card
    const expenseBasis = page.getByRole("group", {
      name: "Expense timing basis",
    });
    await expect(expenseBasis).toBeVisible();
    await expect(
      expenseBasis.getByRole("button", { name: "This Month" })
    ).toHaveAttribute("aria-pressed", "true");
    await expenseBasis.getByRole("button", { name: "Paid Here" }).click();
    await expect(
      expenseBasis.getByRole("button", { name: "Paid Here" })
    ).toHaveAttribute("aria-pressed", "true");
    // Paid Here includes the ₹1,500 Rent paid on Jan 2 (even though it belongs to Dec P&L)
    await expect(page.getByText("Rent").first()).toBeVisible();

    // Expand "Detailed Analysis & Charts" to reach the Day-by-Day audit table
    const detailsToggle = page.getByRole("button", {
      name: /Detailed Analysis & Charts/i,
    });
    await detailsToggle.click();
    await expect(
      page.getByRole("heading", { name: "Daily Cashflow" })
    ).toBeVisible();

    // Open DayAuditSheet for Jan 2, 2027 and verify For Dec expense & For Dec Udhari payment cues
    const jan2Row = page
      .locator("table tbody tr")
      .filter({ hasText: /2 Jan/ })
      .first();
    await jan2Row.click();

    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(/Day Audit/i)).toBeVisible();
    await expect(drawer.getByText("For Dec", { exact: true })).toBeVisible();
    await expect(drawer.getByText(/For Dec Udhari/i)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    await expectNoHorizontalOverflow(page);
  });

  test("closed-month {Month} still unpaid today deep-link jumps to Udhari cohort", async ({
    page,
  }) => {
    await openStatements(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    // Walk back from Jan 2027 to closed month Dec 2026
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(
      page.getByRole("button", { name: /^Choose statement period:.*Dec/i })
    ).toBeVisible();

    // Deep-link button for live Dec unpaid cohort
    const deepLink = page.getByRole("button", {
      name: /Dec still unpaid today/i,
    });
    await expect(deepLink).toBeVisible();
    await deepLink.click();

    // Must land directly on Udhari with Dec 2026 cohort active
    const cohorts = page.getByRole("group", { name: "Month cohorts" });
    await expect(cohorts).toBeVisible();
    await expect(
      cohorts.getByRole("button", { name: /Dec 2026/i })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page
        .getByRole("region", { name: "Udhari overview" })
        .getByText(/Dec 2026 Unpaid/i)
        .filter({ visible: true })
        .first()
    ).toBeVisible();
  });

  test("A4 print emulation: no horizontal overflow, charts auto-expanded & print-only Online / UPI Register", async ({
    page,
  }) => {
    await openStatements(page, {
      theme: "light",
      viewport: { width: 1280, height: 860 },
    });

    // Detailed Analysis & Charts starts collapsed on screen
    await expect(
      page.getByRole("button", { name: /Detailed Analysis & Charts/i })
    ).toHaveAttribute("aria-expanded", "false");

    // Emulate @media print at A4 portrait width (~794px at 96dpi)
    await page.emulateMedia({ media: "print" });
    await page.setViewportSize({ width: 794, height: 1123 });
    await waitRaf(page);

    // Print CSS automatically expands Detailed Analysis & Charts
    await expect(
      page.getByRole("region", { name: "Daily cashflow chart" })
    ).toBeVisible();

    // Print-only Online / UPI Register appendix must appear
    await expect(
      page.getByRole("heading", { name: /Online \/ UPI Register/i })
    ).toBeVisible();

    // No horizontal overflow under A4 width
    await expectNoHorizontalOverflow(page);
  });

  test("mobile Statements (390×844) Light & Dark have zero horizontal overflow", async ({
    page,
  }) => {
    for (const theme of ["dark", "light"] as const) {
      await openStatements(page, {
        theme,
        viewport: { width: 390, height: 844 },
      });
      await expectNoHorizontalOverflow(page);
    }
  });
});
