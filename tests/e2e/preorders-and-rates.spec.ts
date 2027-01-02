import { test, expect } from "@playwright/test";
import {
  expectNoHorizontalOverflow,
  mountMockedApp,
  navFor,
  waitRaf,
} from "./fixtures";

test.describe("Pre-Orders & Shop Rates", () => {
  test("create pre-order, inspect Kitchen Prep list, and progress Booked → Preparing → Ready → Deliver", async ({
    page,
  }) => {
    const { pushedOps } = await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    await navFor(page).getByRole("button", { name: /^Pre-Orders/ }).click();
    await expect(
      page.getByRole("region", { name: "Kitchen prep target" })
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Delivery and collection queue" })
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // Kitchen Prep Target shows aggregated items from active fixture pre-orders
    const prepCard = page.getByRole("region", { name: "Kitchen prep target" });
    await expect(prepCard.getByText("Puranpoli")).toBeVisible();
    await expect(prepCard.getByText("Ukdiche Modak")).toBeVisible();

    // Create a new pre-order
    await page.getByRole("button", { name: /New Pre-Order/i }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await dialog
      .getByRole("group", { name: "Recent customers" })
      .getByRole("button", { name: /Anand Sweets/i })
      .click();
    await dialog.getByLabel("Puranpoli quantity").fill("5");
    await dialog.getByLabel("Advance paid").fill("200");
    await dialog.locator('button[type="submit"]').click();

    await expect.poll(() =>
      pushedOps.some((op) => op.kind === "upsert_pre_order")
    ).toBe(true);
    await expect(dialog).toBeHidden();

    // Status progression on existing "Anand Sweets" booked order (po-1)
    const queue = page.getByRole("region", {
      name: "Delivery and collection queue",
    });
    const orderCard = queue.locator("tr").filter({ hasText: "Morning box" }).first();
    const statusGroup = orderCard.getByRole("group", {
      name: "Pre-order status",
    });

    await statusGroup.getByRole("button", { name: "Preparing" }).click();
    await expect(
      statusGroup.getByRole("button", { name: "Preparing" })
    ).toHaveAttribute("aria-pressed", "true");

    await statusGroup.getByRole("button", { name: "Ready" }).click();
    await expect(
      statusGroup.getByRole("button", { name: "Ready" })
    ).toHaveAttribute("aria-pressed", "true");

    // Deliver with Cash balance settlement
    await orderCard.getByRole("button", { name: /^Deliver$/i }).click();
    await page.getByRole("button", { name: /^Cash/i }).first().click();

    await expect.poll(() =>
      pushedOps.some(
        (op) =>
          op.kind === "upsert_pre_order" &&
          op.order.id === "po-1" &&
          op.order.status === "delivered"
      )
    ).toBe(true);

    await waitRaf(page);
    await expectNoHorizontalOverflow(page);
  });

  test("ShopRatesSheet edits 2-tier Shop/Direct catalog defaults & per-shop custom rate", async ({
    page,
  }) => {
    const { pushedOps } = await mountMockedApp(page, {
      theme: "dark",
      viewport: { width: 1280, height: 860 },
    });

    // Open Shop Rates sheet from sidebar
    await page.getByRole("button", { name: /^Shop Rates$/i }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Shop Rates/i).first()).toBeVisible();

    // Switch to Catalog defaults tab/mode to edit 2-tier Shop / Direct default rates
    await dialog.getByRole("button", { name: /Catalog defaults/i }).click();
    const shopRateInput = dialog.getByLabel("Puranpoli Shop rate per pkt");
    const directRateInput = dialog.getByLabel("Puranpoli Direct rate per pkt");
    await expect(shopRateInput).toBeVisible();
    await expect(directRateInput).toBeVisible();

    await shopRateInput.fill("125");
    await directRateInput.fill("145");
    await dialog.getByRole("button", { name: /^Save/i }).first().click();

    await expect.poll(() =>
      pushedOps.some((op) => op.kind === "upsert_product")
    ).toBe(true);
    const productOp = pushedOps.find((op) => op.kind === "upsert_product");
    if (productOp?.kind === "upsert_product") {
      expect(productOp.product.defaultPacketRate).toBe(125);
      expect(productOp.product.directPacketRate).toBe(145);
    }

    // Switch to Anand Sweets and edit per-shop custom rate
    await dialog.getByRole("button", { name: /Anand Sweets/i }).first().click();
    const customInput = dialog.getByLabel(
      /Puranpoli rate per pkt for Anand Sweets/i
    );
    await expect(customInput).toBeVisible();
    await customInput.fill("118");
    await dialog.getByRole("button", { name: /^Save/i }).first().click();

    await expect.poll(() =>
      pushedOps.some(
        (op) => op.kind === "update_settings" && Boolean(op.partyRates)
      )
    ).toBe(true);
    const rateOp = pushedOps.find(
      (op) => op.kind === "update_settings" && Boolean(op.partyRates)
    );
    if (rateOp?.kind === "update_settings") {
      expect(rateOp.partyRates?.["anand sweets"]?.puranpoli?.pkt).toBe(118);
    }
  });
});
