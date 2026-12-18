import type { ProductItem } from "@/types/ledger";

/**
 * Ordering helpers for the product catalog UI: the four daily products always
 * lead, with the rest (Shakarpali, Ladu, custom products) after them.
 */

export const DAILY_PRODUCT_IDS = [
  "puranpoli",
  "ukdiche-modak",
  "telpoli",
  "theple",
] as const;

function matchesDailyId(product: ProductItem, dailyId: string): boolean {
  const id = product.id.trim().toLowerCase();
  if (id === dailyId) return true;
  const name = product.name.trim().toLowerCase().replace(/\s+/g, " ");
  return name === dailyId.replace(/-/g, " ");
}

export function partitionDailyProducts(products: ProductItem[]): {
  daily: ProductItem[];
  extras: ProductItem[];
} {
  if (!Array.isArray(products) || products.length === 0) {
    return { daily: [], extras: [] };
  }

  const daily: ProductItem[] = [];
  const seen = new Set<string>();
  for (const dailyId of DAILY_PRODUCT_IDS) {
    const match = products.find(
      (p) => p && !seen.has(p.id) && matchesDailyId(p, dailyId)
    );
    if (match) {
      daily.push(match);
      seen.add(match.id);
    }
  }

  // Unknown catalog with no seeded daily products: fall back to the first 4.
  if (daily.length === 0) {
    const firstFour = products.slice(0, 4);
    const firstIds = new Set(firstFour.map((p) => p.id));
    return {
      daily: firstFour,
      extras: products.filter((p) => !firstIds.has(p.id)),
    };
  }

  return {
    daily,
    extras: products.filter((p) => !seen.has(p.id)),
  };
}

/** All products in display order: daily products first, then the rest. */
export function orderProductsDailyFirst(products: ProductItem[]): ProductItem[] {
  const { daily, extras } = partitionDailyProducts(products);
  return [...daily, ...extras];
}
