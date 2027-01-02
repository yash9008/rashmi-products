import { formatINR, formatShortDate, shiftDate } from "@/lib/format";
import {
  collectUdhariPartyKeys,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  resolvePartyProductRate,
  sumSaleLineItems,
} from "@/lib/party-rates";
import { findLatestPouchCheckpoint } from "@/lib/pouch-checkpoint";
import { getCashBoxChangeOffset } from "@/lib/cash-profiles";
import {
  computeUdhariCustomerSummaries,
  computeUdhariOrderAmount,
  computeUdhariTotals,
  formatOrderQtyLabel,
  normalizeDeliveryCharge,
} from "@/lib/udhari";
import type {
  AssistantCard,
  AssistantCardAction,
  AssistantCardLine,
  AssistantCardTone,
  AssistantDraftAction,
  AssistantEntryRef,
  AssistantMemory,
  AssistantRateUpdateOffer,
  AssistantRecentEntry,
  AssistantRecentMessage,
  AssistantResponse,
  AssistantStoreSnapshot,
  ParsedExpensePart,
  ParsedIntent,
  ParsedUdhariPaymentItem,
} from "@/lib/assistant/types";
import type {
  DayRecord,
  LedgerEntry,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  ProductUnit,
  SaleLineItem,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

/* ----------------------------- Public context ---------------------------- */

export interface EvaluateContext {
  /** Client's IST today, YYYY-MM-DD. */
  today: string;
  snapshot: AssistantStoreSnapshot;
  operatorProfileId?: string;
  operatorName?: string;
  recentMessages?: AssistantRecentMessage[];
  /** Set when the user confirmed a backdated entry before a verified pouch. */
  confirmedBackdate?: boolean;
  /** Deterministic test hooks. */
  now?: () => Date;
  idFactory?: (prefix: string) => string;
}

export type ShopPaymentHabit =
  | "always_cash"
  | "always_udhari"
  | "mixed"
  | "new";

/* -------------------------------- Helpers -------------------------------- */

function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundToPaise(value: number): number {
  return Math.round(value * 100) / 100;
}

function computeLineAmountPaiseSafe(quantity: number, unitRate: number): number {
  const qtyMilli = Math.round(quantity * 1000);
  const ratePaise = Math.round(unitRate * 100);
  return Math.round((qtyMilli * ratePaise) / 1000) / 100;
}

function sumAmounts(amounts: number[]): number {
  let paise = 0;
  for (const amount of amounts) {
    if (typeof amount === "number" && Number.isFinite(amount)) {
      paise += Math.round(amount * 100);
    }
  }
  return paise / 100;
}

function roundQuantityForUnit(quantity: number, unit: ProductUnit): number {
  if (unit === "kg") {
    const rounded = Math.round(quantity * 1000) / 1000;
    return Math.abs(rounded) < 1e-9 ? 0 : rounded;
  }
  return Math.round(quantity);
}

function normalizeText(raw: string): string {
  return raw
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function compactText(raw: string): string {
  return normalizeText(raw).replace(/\s+/g, "");
}

function phoneticKey(input: string): string {
  let s = compactText(input);
  if (!s) return "";
  // Only latin phonetic folding; Devanagari passes through untouched.
  if (/^[a-z0-9]+$/.test(s)) {
    s = s
      .replace(/aa/g, "a")
      .replace(/ee/g, "i")
      .replace(/oo/g, "u")
      .replace(/ph/g, "f")
      .replace(/ch/g, "c")
      .replace(/sh/g, "s")
      .replace(/th/g, "t")
      .replace(/ea/g, "i")
      .replace(/(.)\1+/g, "$1");
  }
  return s;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function isValidUnit(value: unknown): value is ProductUnit {
  return value === "pkt" || value === "pc" || value === "kg";
}

function productsOf(snapshot: AssistantStoreSnapshot): ProductItem[] {
  return snapshot.products ?? [];
}

function recentEntriesOf(snapshot: AssistantStoreSnapshot) {
  return snapshot.recentEntries ?? [];
}

function ordersOf(snapshot: AssistantStoreSnapshot): UdhariOrder[] {
  return snapshot.udhariOrders ?? [];
}

function paymentsOf(snapshot: AssistantStoreSnapshot): UdhariPayment[] {
  return snapshot.udhariPayments ?? [];
}

function nowMs(ctx: EvaluateContext): number {
  const ms = ctx.now ? ctx.now().getTime() : Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : 1;
}

function nowIso(ctx: EvaluateContext): string {
  return ctx.now ? ctx.now().toISOString() : new Date().toISOString();
}

let localIdCounter = 0;

function nextId(prefix: string, ctx: EvaluateContext): string {
  if (ctx.idFactory) return ctx.idFactory(prefix);
  localIdCounter += 1;
  const uuid =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : `${nowMs(ctx).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${uuid}-${localIdCounter}`;
}

function opBase(ctx: EvaluateContext): { opId: string; clientTs: number } {
  return { opId: nextId("aop", ctx), clientTs: nowMs(ctx) };
}

/* ------------------------------ Date helpers ------------------------------ */

export function resolveEntryDate(
  parsed: Pick<ParsedIntent, "explicitDate" | "dateOffsetDays">,
  today: string
): string {
  if (!isValidIsoDate(today)) return today;
  if (isValidIsoDate(parsed.explicitDate)) return parsed.explicitDate;
  if (
    typeof parsed.dateOffsetDays === "number" &&
    Number.isFinite(parsed.dateOffsetDays)
  ) {
    return shiftDate(today, Math.trunc(parsed.dateOffsetDays));
  }
  return today;
}

/* --------------------------- Product resolution --------------------------- */

const PRODUCT_ALIASES: Record<string, string[]> = {
  puranpoli: ["puranpoli", "purampuli", "puran poli", "पुरणपोळी", "पुरण पोळी"],
  telpoli: ["telpoli", "tel poli", "तेलपोळी", "तेल पोळी"],
  theple: ["theple", "tipli", "thepli", "थेपले", "थेपली"],
  "ukdiche-modak": [
    "ukdiche modak",
    "ukadiche modak",
    "modak",
    "उकडीचे मोदक",
    "मोदक",
  ],
  shakarpali: ["shakarpali", "shakar pali", "शंकरपाळी", "शकरपाळी"],
  ladu: ["ladu", "ladoo", "laddoo", "laddu", "लाडू"],
};

function aliasesForProduct(product: ProductItem): string[] {
  const aliases = new Set<string>();
  aliases.add(product.id);
  aliases.add(product.name);
  if (product.marathiName) aliases.add(product.marathiName);
  const idCompact = compactText(product.id);
  const nameCompact = compactText(product.name);
  for (const [key, list] of Object.entries(PRODUCT_ALIASES)) {
    const keyCompact = compactText(key);
    const matchesKey =
      keyCompact === idCompact ||
      keyCompact === nameCompact ||
      list.some((alias) => compactText(alias) === nameCompact);
    if (matchesKey) {
      for (const alias of list) aliases.add(alias);
    }
  }
  return Array.from(aliases).filter((alias) => compactText(alias).length > 0);
}

/**
 * Match a free-form product name (English / Marathi / Roman alias / typo)
 * against the product catalog. Returns null when nothing is a confident
 * unique match.
 */
export function resolveProduct(
  rawName: string,
  products: ProductItem[]
): ProductItem | null {
  if (typeof rawName !== "string") return null;
  const raw = rawName.trim();
  if (!raw || products.length === 0) return null;

  const rawNorm = normalizeText(raw);
  const rawCompact = compactText(raw);
  const rawPhon = phoneticKey(raw);
  if (!rawCompact) return null;

  let best: { product: ProductItem; score: number } | null = null;
  let secondBestScore = 0;
  let tied = false;

  for (const product of products) {
    const aliases = aliasesForProduct(product);
    let score = 0;

    for (const alias of aliases) {
      const aliasNorm = normalizeText(alias);
      const aliasCompact = compactText(alias);
      if (!aliasCompact) continue;

      if (aliasNorm === rawNorm || aliasCompact === rawCompact) {
        score = Math.max(score, 100);
        continue;
      }
      const aliasPhon = phoneticKey(alias);
      if (aliasPhon && aliasPhon === rawPhon && aliasCompact.length >= 3) {
        score = Math.max(score, 92);
        continue;
      }
      if (
        aliasCompact.length >= 3 &&
        rawCompact.length >= 3 &&
        (aliasCompact.includes(rawCompact) || rawCompact.includes(aliasCompact))
      ) {
        const shorter = Math.min(aliasCompact.length, rawCompact.length);
        const longer = Math.max(aliasCompact.length, rawCompact.length);
        score = Math.max(score, 65 + (shorter / longer) * 25);
        continue;
      }
      const maxLen = Math.max(aliasCompact.length, rawCompact.length);
      const dist = levenshtein(aliasCompact, rawCompact);
      const threshold = maxLen <= 4 ? 1 : maxLen <= 8 ? 2 : 3;
      if (dist <= threshold) {
        const sim = 1 - dist / maxLen;
        if (sim >= 0.7) {
          score = Math.max(score, 45 + sim * 40);
        }
      }
    }

    if (score <= 0) continue;
    if (!best || score > best.score + 0.001) {
      if (best) secondBestScore = Math.max(secondBestScore, best.score);
      best = { product, score };
      tied = false;
    } else if (Math.abs(score - best.score) <= 0.001 && best.product.id !== product.id) {
      secondBestScore = Math.max(secondBestScore, score);
      tied = true;
    } else if (best.product.id !== product.id) {
      secondBestScore = Math.max(secondBestScore, score);
    }
  }

  if (!best || tied) return null;
  // Ambiguous substring/fuzzy root (e.g. "poli" / "पोळी" matching both
  // Puranpoli and Telpoli): refuse to guess when two distinct products score
  // closely below exact/phonetic confidence.
  if (best.score < 92 && secondBestScore >= 65 && best.score - secondBestScore < 8) {
    return null;
  }
  return best.product;
}

/* ---------------------------- Party resolution ---------------------------- */

const PARTY_ALIAS_RULES: Array<{ pattern: RegExp; preferred: string[] }> = [
  {
    pattern: /anand|aanand|आनंद/i,
    preferred: ["Anand Sweets", "Anand Sweets (आनंद)", "आनंद"],
  },
  {
    pattern: /suruchi|suruci|सुरुची/i,
    preferred: ["Suruchi Sweets", "Suruchi Sweets (सुरुची)", "सुरुची"],
  },
  { pattern: /hanuman|दादा/i, preferred: ["Hanuman Corner"] },
  { pattern: /hotel\s*samarth|हॉटेल\s*समर्थ/i, preferred: ["Hotel Samarth"] },
  {
    pattern: /^(samartha|samarth|समर्थ)$/i,
    preferred: ["समर्थ", "Samartha", "Samarth"],
  },
];

function collectPartyCandidates(snapshot: AssistantStoreSnapshot): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (name: unknown) => {
    if (typeof name !== "string") return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const key = normalizeText(trimmed);
    if (!key || seen.has(key)) return;
    seen.add(key);
    candidates.push(trimmed);
  };

  for (const name of snapshot.knownIncomeParties ?? []) add(name);
  for (const name of snapshot.knownExpenseLabels ?? []) add(name);
  for (const name of snapshot.knownUdhariCustomers ?? []) add(name);
  for (const order of ordersOf(snapshot)) add(order.customer);
  for (const payment of paymentsOf(snapshot)) add(payment.customer);
  for (const item of recentEntriesOf(snapshot)) add(item.entry?.party);
  return candidates;
}

/**
 * Resolve a spoken party name against known shops, expense labels, Udhari
 * customers and recent counterparties. Handles exact/case-insensitive matches,
 * shared token matching, phonetic folding, small typos and a few known
 * shorthand aliases ("anand suit", "suruchi", "samartha").
 */
export function resolveParty(
  rawName: string,
  snapshot: AssistantStoreSnapshot
): string | null {
  if (typeof rawName !== "string") return null;
  const raw = rawName.trim();
  if (!raw) return null;
  const candidates = collectPartyCandidates(snapshot);
  if (candidates.length === 0) return null;

  const rawNorm = normalizeText(raw);
  const rawCompact = compactText(raw);
  const rawPhon = phoneticKey(raw);

  // 1. Exact normalized match.
  for (const candidate of candidates) {
    if (normalizeText(candidate) === rawNorm) return candidate;
  }

  // 2. Known shorthand / phonetic rules.
  for (const rule of PARTY_ALIAS_RULES) {
    if (!rule.pattern.test(raw)) continue;
    for (const preferred of rule.preferred) {
      const prefNorm = normalizeText(preferred);
      const match = candidates.find(
        (candidate) =>
          normalizeText(candidate) === prefNorm ||
          compactText(candidate) === compactText(preferred)
      );
      if (match) return match;
    }
  }

  // 3. Similarity scoring.
  let best: { name: string; score: number } | null = null;
  let tied = false;
  let fullRawTokenMatchCount = 0;

  for (const candidate of candidates) {
    const candNorm = normalizeText(candidate);
    if (!candNorm) continue;
    const candCompact = compactText(candidate);
    const candPhon = phoneticKey(candidate);
    let score = 0;

    if (candNorm === rawNorm || candCompact === rawCompact) {
      score = 100;
    } else if (candPhon && candPhon === rawPhon) {
      score = 94;
    } else {
      const rawTokens = rawNorm.split(" ").filter(Boolean);
      const candTokens = candNorm.split(" ").filter(Boolean);
      let matchedRawTokens = 0;
      let sharedChars = 0;
      for (const rt of rawTokens) {
        for (const ct of candTokens) {
          const rtPhon = phoneticKey(rt);
          const ctPhon = phoneticKey(ct);
          const tokenMatch =
            rt === ct ||
            (rtPhon.length >= 3 && rtPhon === ctPhon) ||
            (Math.min(rt.length, ct.length) >= 4 &&
              levenshtein(rt, ct) <= 1);
          if (tokenMatch) {
            matchedRawTokens += 1;
            sharedChars += Math.min(rt.length, ct.length);
            break;
          }
        }
      }
      if (rawTokens.length > 0 && matchedRawTokens === rawTokens.length) {
        fullRawTokenMatchCount += 1;
      }
      if (sharedChars > 0) {
        const unionSize = new Set([...rawTokens, ...candTokens]).size;
        const tokenRatio = matchedRawTokens / Math.max(1, unionSize);
        score = Math.max(score, Math.min(88, 55 + tokenRatio * 33));
      }

      const maxLen = Math.max(rawCompact.length, candCompact.length);
      if (maxLen >= 4) {
        const dist = levenshtein(rawCompact, candCompact);
        const threshold = maxLen <= 5 ? 1 : maxLen <= 9 ? 2 : 3;
        if (dist <= threshold) {
          const sim = 1 - dist / maxLen;
          if (sim >= 0.7) {
            score = Math.max(score, 50 + sim * 40);
          }
        }
      }
    }

    if (score < 60) continue;
    if (!best || score > best.score + 0.001) {
      best = { name: candidate, score };
      tied = false;
    } else if (Math.abs(score - best.score) <= 0.001 && best.name !== candidate) {
      tied = true;
    }
  }

  // If the entire spoken input is a generic token/prefix shared by 2+ known
  // shops (e.g. "Sweets" or "Shri"), refuse to guess a single party.
  if (best && best.score < 94 && fullRawTokenMatchCount >= 2) return null;
  if (!best || tied) return null;
  return best.name;
}

/* ------------------------ Shop payment habit check ------------------------ */

/**
 * Classify a shop's payment habit from its actual sales + Udhari history.
 * Linked Udhari collection entries are ignored so repayments never inflate the
 * shop's Cash count. Thresholds: >= 3 orders with >= 90% Cash => always_cash;
 * >= 3 with >= 90% Udhari => always_udhari; 0 orders => new; else mixed.
 */
export function computeShopPaymentHabit(
  party: string,
  snapshot: AssistantStoreSnapshot
): ShopPaymentHabit {
  const key = normalizePartyKey(party);
  if (!key) return "new";

  let cashCount = 0;
  let upiCount = 0;
  let udhariCount = 0;

  for (const item of recentEntriesOf(snapshot)) {
    const entry = item?.entry;
    if (!entry || entry.type !== "income") continue;
    if (entry.udhariPaymentId) continue;
    if (normalizePartyKey(entry.party) !== key) continue;
    if (entry.mode === "cash") cashCount += 1;
    else upiCount += 1;
  }

  for (const order of ordersOf(snapshot)) {
    if (!order) continue;
    if (normalizePartyKey(order.customer) === key) udhariCount += 1;
  }

  const total = cashCount + upiCount + udhariCount;
  if (total === 0) return "new";
  if (total >= 3 && cashCount / total >= 0.9) return "always_cash";
  if (total >= 3 && udhariCount / total >= 0.9) return "always_udhari";
  return "mixed";
}

/* ------------------------- Udhari / pouch helpers ------------------------- */

function getCustomerUdhariSummary(
  customer: string,
  snapshot: AssistantStoreSnapshot,
  asOfDate?: string
) {
  const summaries = computeUdhariCustomerSummaries(
    ordersOf(snapshot),
    paymentsOf(snapshot),
    asOfDate
  );
  const key = normalizePartyKey(customer);
  return summaries.find((summary) => summary.key === key) ?? null;
}

export function getVerifiedPouchCutoff(
  snapshot: AssistantStoreSnapshot,
  today: string
) {
  const reconciliations = snapshot.reconciliations ?? [];
  if (reconciliations.length === 0) return null;
  const days: Record<
    string,
    { date: string; actualCashCount: number | null }
  > = {};
  for (const item of reconciliations) {
    if (!item || typeof item.date !== "string") continue;
    days[item.date] = { date: item.date, actualCashCount: item.actualCashCount };
  }
  return findLatestPouchCheckpoint(
    days,
    today,
    0,
    snapshot.cashBoxMode ?? "continuous"
  );
}

/* --------------------------- Operator resolution -------------------------- */

function resolveOperatorId(
  raw: string | undefined,
  snapshot: AssistantStoreSnapshot
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw.trim();
  if (!clean) return undefined;
  const lower = clean.toLowerCase();
  const profiles = snapshot.profiles ?? [];
  for (const profile of profiles) {
    if (profile.id.trim().toLowerCase() === lower) return profile.id;
  }
  for (const profile of profiles) {
    if (profile.name.trim().toLowerCase() === lower) return profile.id;
  }
  const slug = lower
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || clean;
}

function defaultOperatorId(ctx: EvaluateContext): string | undefined {
  return (
    resolveOperatorId(ctx.operatorProfileId, ctx.snapshot) ??
    resolveOperatorId(ctx.operatorName, ctx.snapshot)
  );
}

function profileDisplayName(
  id: string | undefined,
  snapshot: AssistantStoreSnapshot
): string | undefined {
  if (!id) return undefined;
  const profile = (snapshot.profiles ?? []).find((p) => p.id === id);
  return profile ? profile.name : id;
}

/* ---------------------------- Rate lookup helpers ------------------------- */

function buildDaysForRateLookup(
  snapshot: AssistantStoreSnapshot
): Record<string, DayRecord> {
  const days: Record<string, DayRecord> = {};
  for (const item of recentEntriesOf(snapshot)) {
    if (!item || !item.entry || typeof item.date !== "string") continue;
    if (!days[item.date]) {
      days[item.date] = {
        date: item.date,
        entries: [],
        openingCashOverride: null,
        cashAdded: 0,
        cashDeposited: 0,
        actualCashCount: null,
      };
    }
    days[item.date].entries.push(item.entry);
  }
  return days;
}

function lookupRateForItem(
  party: string,
  product: ProductItem,
  unit: ProductUnit,
  snapshot: AssistantStoreSnapshot
): { rate: number | undefined; source: string } {
  const udhariPartyKeys = collectUdhariPartyKeys({
    udhariOrders: snapshot.udhariOrders,
    udhariPayments: snapshot.udhariPayments,
    knownUdhariCustomers: snapshot.knownUdhariCustomers,
  });
  return resolvePartyProductRate({
    party,
    product,
    unit,
    channel: resolvePartyChannel(
      party,
      snapshot.partyChannels,
      udhariPartyKeys
    ),
    partyRates: snapshot.partyRates ?? ({} as PartyRateMap),
    days: buildDaysForRateLookup(snapshot),
    udhariOrders: ordersOf(snapshot),
  });
}

/* --------------------------- Response builders ---------------------------- */

function errorResponse(
  reply: string,
  date: string,
  title = "Assistant error"
): AssistantResponse {
  return {
    status: "error",
    reply,
    ops: [],
    card: {
      status: "error",
      title,
      subtitle: reply,
      date,
      lines: [],
      actions: [],
    },
  };
}

interface ConfirmationArgs {
  reply: string;
  date: string;
  title: string;
  subtitle?: string;
  party?: string;
  badge?: string;
  lines?: AssistantCardLine[];
  totalAmount?: number;
  totalTone?: AssistantCardTone;
  warning?: string;
  actions?: AssistantCardAction[];
  pendingDraft: ParsedIntent;
}

function confirmationResponse(args: ConfirmationArgs): AssistantResponse {
  const card: AssistantCard = {
    status: "needs_confirmation",
    title: args.title,
    ...(args.subtitle ? { subtitle: args.subtitle } : {}),
    date: args.date,
    ...(args.party ? { party: args.party } : {}),
    ...(args.badge ? { badge: args.badge } : {}),
    lines: args.lines ?? [],
    ...(typeof args.totalAmount === "number"
      ? { totalAmount: args.totalAmount, totalTone: args.totalTone ?? "neutral" }
      : {}),
    ...(args.warning ? { warning: args.warning } : {}),
    actions: args.actions ?? [],
  };
  return {
    status: "needs_confirmation",
    reply: args.reply,
    ops: [],
    card,
    pendingDraft: args.pendingDraft,
  };
}

function futureDateResponse(
  parsed: ParsedIntent,
  date: string,
  today: string
): AssistantResponse {
  const warning = `Future date ${date} is not allowed — entries can only be filed for ${today} or earlier.`;
  return confirmationResponse({
    reply: warning,
    date,
    title: "Future date not allowed",
    warning,
    pendingDraft: parsed,
    badge: "Future date",
  });
}

function wasBackdateConfirmed(parsed: ParsedIntent, ctx: EvaluateContext): boolean {
  const draft = parsed as AssistantDraftAction;
  return (
    ctx.confirmedBackdate === true ||
    draft.confirmedBackdate === true ||
    draft.confirmed === true
  );
}

/**
 * Gate a ready-to-save mutation behind the verified pouch cutoff. A backdated
 * entry on/before the latest verified pouch count NEVER auto-saves unless the
 * user explicitly confirmed it.
 */
function finalizeMutation(args: {
  response: AssistantResponse;
  parsed: ParsedIntent;
  date: string;
  ctx: EvaluateContext;
}): AssistantResponse {
  const { response, parsed, date, ctx } = args;
  const checkpoint = getVerifiedPouchCutoff(ctx.snapshot, ctx.today);
  if (!checkpoint) return response;
  const backdated = date < ctx.today && date <= checkpoint.verifiedDate;
  if (!backdated) return response;

  if (!wasBackdateConfirmed(parsed, ctx)) {
    const warning = `Backdated entry (${date}) falls on/before the last verified pouch count (${checkpoint.verifiedDate} · ${formatINR(checkpoint.verifiedAmount)}). Saving will change the verified pouch — confirm to continue.`;
    const card = response.card;
    return {
      status: "needs_confirmation",
      reply: warning,
      ops: [],
      pendingDraft: parsed,
      card: {
        status: "needs_confirmation",
        title: "Confirm backdated entry",
        subtitle: card?.subtitle ?? "This date is before the verified pouch count",
        date,
        ...(card?.party ? { party: card.party } : {}),
        badge: "Backdated",
        lines: card?.lines ?? [],
        ...(typeof card?.totalAmount === "number"
          ? { totalAmount: card.totalAmount, totalTone: card.totalTone ?? "neutral" }
          : {}),
        warning,
        actions: [{ kind: "confirm_backdate", label: "Save anyway" }],
      },
    };
  }

  if (!response.card) return response;
  return {
    ...response,
    card: {
      ...response.card,
      warning: `Saved on a backdated date before the verified pouch count (${checkpoint.verifiedDate}). You may need to re-verify the pouch.`,
    },
  };
}

function rateOfferAction(
  offer: AssistantRateUpdateOffer
): AssistantCardAction {
  return {
    kind: "update_default_rate",
    label: `Save ${formatINR(offer.rate)} as default rate`,
    payload: {
      party: offer.party,
      productId: offer.productId,
      productName: offer.productName,
      unit: offer.unit,
      rate: offer.rate,
    },
  };
}

/* ----------------------------- Sale handling ----------------------------- */

interface ResolvedSaleItem {
  product: ProductItem;
  quantity: number;
  unit: ProductUnit;
  unitRate: number;
  amount: number;
  piecesPerPacket?: number;
  rateFromOverride: boolean;
  baselineRate?: number;
}

function canonicalPendingSaleDraft(
  parsed: ParsedIntent,
  party?: string,
  items?: ResolvedSaleItem[]
): ParsedIntent {
  const draft: ParsedIntent = {
    ...parsed,
    paymentMode: parsed.paymentMode ?? null,
  };
  if (party) draft.party = party;
  if (items && items.length > 0) {
    draft.items = items.map((item) => ({
      product: item.product.name,
      quantity: item.quantity,
      unit: item.unit,
      ...(item.rateFromOverride ? { rateOverride: item.unitRate } : {}),
    }));
  }
  return draft;
}

function saleCardLines(
  items: ResolvedSaleItem[],
  deliveryCharge: number | undefined,
  tone: AssistantCardTone
): AssistantCardLine[] {
  const lines: AssistantCardLine[] = items.map((item) => ({
    label: `${formatOrderQtyLabel({
      quantity: item.quantity,
      unit: item.unit,
      piecesPerPacket: item.piecesPerPacket,
    })} ${item.product.name}`,
    detail: `${formatINR(item.unitRate)}/${item.unit}`,
    amount: item.amount,
    tone,
  }));
  if (deliveryCharge && deliveryCharge > 0) {
    lines.push({
      label: "Delivery",
      amount: deliveryCharge,
      tone,
    });
  }
  return lines;
}

function handleSale(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  date: string
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const products = productsOf(snapshot);
  const rawItems = parsed.items ?? [];

  // Route money-with-no-items for a party with pending Udhari to payment.
  if (rawItems.length === 0) {
    if (parsed.intent === "cash_sale" && parsed.party) {
      const resolvedParty = resolveParty(parsed.party, snapshot) ?? parsed.party.trim();
      const amount =
        typeof parsed.totalAmount === "number" && parsed.totalAmount > 0
          ? roundMoney(parsed.totalAmount)
          : undefined;
      const summary = getCustomerUdhariSummary(resolvedParty, snapshot, date);
      if (amount && summary && summary.balance > 0) {
        return handleUdhariPayment(
          {
            ...parsed,
            intent: "udhari_payment",
            party: resolvedParty,
            totalAmount: amount,
            paymentMode:
              parsed.paymentMode === "cash" || parsed.paymentMode === "upi"
                ? parsed.paymentMode
                : null,
          },
          ctx,
          date
        );
      }
    }
    return confirmationResponse({
      reply:
        parsed.intent === "cash_sale" && parsed.party
          ? `${parsed.party} ke liye kaunsa product, kitni quantity aur rate? (No items found, and no pending Udhari to settle.)`
          : "Kaunsa product, kitni quantity aur rate?",
      date,
      title: "Items needed",
      party: parsed.party,
      pendingDraft: canonicalPendingSaleDraft(parsed),
      warning: "Product items missing",
    });
  }

  if (!parsed.party || !parsed.party.trim()) {
    return confirmationResponse({
      reply: "Kis customer/shop ke liye sale hai?",
      date,
      title: "Customer needed",
      pendingDraft: canonicalPendingSaleDraft(parsed),
    });
  }
  const party = resolveParty(parsed.party, snapshot) ?? parsed.party.trim();

  const resolvedItems: ResolvedSaleItem[] = [];
  let rateUpdateOffer: AssistantRateUpdateOffer | undefined;

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem.product !== "string") {
      return confirmationResponse({
        reply: "Product ka naam clear nahi hai — dobara bhejein.",
        date,
        title: "Product needed",
        party,
        pendingDraft: canonicalPendingSaleDraft(parsed, party, resolvedItems),
      });
    }
    const product = resolveProduct(rawItem.product, products);
    if (!product) {
      return confirmationResponse({
        reply: `Product "${rawItem.product}" catalog mein nahi mila — kaunsa product hai?`,
        date,
        title: "Unknown product",
        party,
        pendingDraft: canonicalPendingSaleDraft(parsed, party, resolvedItems),
        warning: `Unknown product: ${rawItem.product}`,
      });
    }
    if (
      isValidUnit(rawItem.unit) &&
      Array.isArray(product.allowedUnits) &&
      product.allowedUnits.length > 0 &&
      !product.allowedUnits.includes(rawItem.unit)
    ) {
      const allowedText = product.allowedUnits.join("/");
      return confirmationResponse({
        reply: `${product.name} is sold in ${allowedText} (not ${rawItem.unit}) — please confirm the quantity in ${allowedText}.`,
        date,
        title: "Unsupported unit",
        party,
        pendingDraft: canonicalPendingSaleDraft(parsed, party, resolvedItems),
        warning: `${product.name} only supports ${allowedText}, not ${rawItem.unit}`,
      });
    }
    const unit: ProductUnit = isValidUnit(rawItem.unit)
      ? rawItem.unit
      : product.defaultUnit;
    const quantity = roundQuantityForUnit(
      typeof rawItem.quantity === "number" && Number.isFinite(rawItem.quantity)
        ? rawItem.quantity
        : 0,
      unit
    );
    if (!(quantity > 0)) {
      return confirmationResponse({
        reply: `${product.name} ki quantity sahi nahi hai — kitni ${unit}?`,
        date,
        title: "Quantity needed",
        party,
        pendingDraft: canonicalPendingSaleDraft(parsed, party, resolvedItems),
      });
    }

    const lookup = lookupRateForItem(party, product, unit, snapshot);
    const baselineRate =
      typeof lookup.rate === "number" && lookup.rate > 0
        ? roundToPaise(lookup.rate)
        : undefined;
    const overrideRate =
      typeof rawItem.rateOverride === "number" &&
      Number.isFinite(rawItem.rateOverride) &&
      rawItem.rateOverride > 0
        ? roundToPaise(rawItem.rateOverride)
        : undefined;
    const unitRate = overrideRate ?? baselineRate;

    if (unitRate === undefined || !(unitRate > 0)) {
      const missingDraft = canonicalPendingSaleDraft(parsed, party, [
        ...resolvedItems,
        {
          product,
          quantity,
          unit,
          unitRate: 0,
          amount: 0,
          rateFromOverride: false,
        },
      ]);
      return confirmationResponse({
        reply: `Rate missing for ${product.name} (${unit})${party ? ` for ${party}` : ""} — rate kitna hai?`,
        date,
        title: "Rate needed",
        party,
        pendingDraft: missingDraft,
        warning: `No saved or default rate for ${product.name} (${unit})`,
      });
    }

    const rateFromOverride = overrideRate !== undefined;
    if (
      !rateUpdateOffer &&
      rateFromOverride &&
      overrideRate !== baselineRate
    ) {
      rateUpdateOffer = {
        party,
        productId: product.id,
        productName: product.name,
        unit,
        rate: overrideRate,
      };
    }

    const piecesPerPacket =
      unit === "pkt" &&
      typeof product.piecesPerPacket === "number" &&
      product.piecesPerPacket > 0
        ? Math.round(product.piecesPerPacket)
        : undefined;

    resolvedItems.push({
      product,
      quantity,
      unit,
      unitRate,
      amount: computeLineAmountPaiseSafe(quantity, unitRate),
      piecesPerPacket,
      rateFromOverride,
      baselineRate,
    });
  }

  const deliveryCharge = normalizeDeliveryCharge(parsed.deliveryCharge);
  const total = sumAmounts([
    ...resolvedItems.map((item) => item.amount),
    ...(deliveryCharge ? [deliveryCharge] : []),
  ]);
  if (!(total > 0)) {
    return errorResponse("Total amount zero nikla — rates/quantities check karein.", date);
  }

  const pendingDraft = canonicalPendingSaleDraft(parsed, party, resolvedItems);

  // Refuse auto-save when the user explicitly stated a rupee total that
  // disagrees with the item-level rate × quantity (+ delivery) sum.
  const spokenTotal = parseAmountValue(parsed.totalAmount);
  if (spokenTotal !== undefined && spokenTotal > 0) {
    const spokenPaise = Math.round(roundMoney(spokenTotal) * 100);
    const computedPaise = Math.round(roundMoney(total) * 100);
    const diffPaise = spokenPaise - computedPaise;
    if (diffPaise !== 0) {
      const absDiff = Math.abs(diffPaise) / 100;
      const warning = `Total mismatch of ${formatINR(absDiff)}: items add up to ${formatINR(total)} but spoken total is ${formatINR(spokenPaise / 100)}. Please check quantity, rate, or total before saving.`;
      return confirmationResponse({
        reply: warning,
        date,
        title: "Total mismatch",
        subtitle: `${party} · items ${formatINR(total)} vs spoken ${formatINR(spokenPaise / 100)}`,
        party,
        badge: `Mismatch ${formatINR(absDiff)}`,
        lines: saleCardLines(resolvedItems, deliveryCharge, "neutral"),
        totalAmount: total,
        totalTone: "neutral",
        warning,
        pendingDraft,
      });
    }
  }

  // Decide sale mode.
  let chosenMode: "cash" | "upi" | "udhari" | null = null;
  let autoPicked = false;
  if (parsed.intent === "udhari_order") {
    chosenMode = "udhari";
  } else if (parsed.paymentMode === "cash" || parsed.paymentMode === "upi") {
    chosenMode = parsed.paymentMode;
  } else if (parsed.paymentMode === "udhari") {
    chosenMode = "udhari";
  } else {
    const habit = computeShopPaymentHabit(party, snapshot);
    if (habit === "always_cash") {
      chosenMode = "cash";
      autoPicked = true;
    } else if (habit === "always_udhari") {
      chosenMode = "udhari";
      autoPicked = true;
    } else {
      const cardLines = saleCardLines(resolvedItems, deliveryCharge, "neutral");
      return confirmationResponse({
        reply: `${party} ke liye payment mode kya hai — Cash, UPI ya Udhari?`,
        date,
        title: "Payment mode needed",
        subtitle: `${party} · ${formatINR(total)}`,
        party,
        lines: cardLines,
        totalAmount: total,
        totalTone: "neutral",
        badge: "Confirm mode",
        actions: [
          { kind: "confirm_cash", label: "Cash", payload: { paymentMode: "cash" } },
          { kind: "confirm_upi", label: "UPI", payload: { paymentMode: "upi" } },
          { kind: "confirm_udhari", label: "Udhari", payload: { paymentMode: "udhari" } },
        ],
        pendingDraft,
      });
    }
  }

  if (chosenMode === "cash" || chosenMode === "upi") {
    return saveCashSale({
      parsed,
      ctx,
      date,
      party,
      items: resolvedItems,
      deliveryCharge,
      total,
      mode: chosenMode,
      autoPicked,
      rateUpdateOffer,
    });
  }

  return saveUdhariSale({
    parsed,
    ctx,
    date,
    party,
    items: resolvedItems,
    deliveryCharge,
    autoPicked,
    rateUpdateOffer,
  });
}

function saveCashSale(args: {
  parsed: ParsedIntent;
  ctx: EvaluateContext;
  date: string;
  party: string;
  items: ResolvedSaleItem[];
  deliveryCharge: number | undefined;
  total: number;
  mode: PaymentMode;
  autoPicked: boolean;
  rateUpdateOffer: AssistantRateUpdateOffer | undefined;
}): AssistantResponse {
  const {
    parsed,
    ctx,
    date,
    party,
    items,
    deliveryCharge,
    total,
    mode,
    autoPicked,
    rateUpdateOffer,
  } = args;
  const entryId = nextId("entry", ctx);
  const createdAt = nowIso(ctx);
  const lineItems: SaleLineItem[] = items.map((item) => ({
    productId: item.product.id,
    productName: item.product.name,
    quantity: item.quantity,
    unit: item.unit,
    ...(item.piecesPerPacket ? { piecesPerPacket: item.piecesPerPacket } : {}),
    unitRate: item.unitRate,
    amount: item.amount,
  }));
  const noteParts: string[] = [];
  if (parsed.note?.trim()) noteParts.push(parsed.note.trim());
  if (deliveryCharge && deliveryCharge > 0) {
    noteParts.push(`Delivery ${formatINR(deliveryCharge)}`);
  }
  const noteText = noteParts.join(" · ") || undefined;
  const handledBy = defaultOperatorId(ctx);

  const entry: LedgerEntry = {
    id: entryId,
    type: "income",
    party,
    ...(noteText ? { note: noteText } : {}),
    amount: total,
    mode,
    items: lineItems,
    ...(handledBy ? { handledBy } : {}),
    createdAt,
  };

  const ops: SyncOperation[] = [
    {
      kind: "upsert_entry",
      ...opBase(ctx),
      date,
      entry,
    },
  ];
  const entryRefs: AssistantEntryRef[] = [
    { kind: "ledger_entry", id: entryId, date, party, amount: total, mode },
  ];

  const actions: AssistantCardAction[] = [
    { kind: "undo", label: "Undo" },
    { kind: "move_to_udhari", label: "Move to Udhari" },
  ];
  if (rateUpdateOffer) actions.push(rateOfferAction(rateUpdateOffer));

  const modeLabel = mode === "upi" ? "UPI" : "Cash";
  const card: AssistantCard = {
    status: "saved",
    title: `${modeLabel} sale saved`,
    subtitle: `${party} · ${formatShortDate(date)}${autoPicked ? ` · auto-picked (${modeLabel} habit)` : ""}`,
    date,
    party,
    badge: autoPicked ? `${modeLabel} · auto` : modeLabel,
    lines: saleCardLines(items, deliveryCharge, "income"),
    totalAmount: total,
    totalTone: "income",
    actions,
  };
  const reply = `Saved ${formatINR(total)} ${modeLabel} sale for ${party}${autoPicked ? ` (auto-picked from habit)` : ""}.`;

  return finalizeMutation({
    response: {
      status: "saved",
      reply,
      ops,
      card,
      entryRefs,
      ...(rateUpdateOffer ? { rateUpdateOffer } : {}),
    },
    parsed,
    date,
    ctx,
  });
}

function saveUdhariSale(args: {
  parsed: ParsedIntent;
  ctx: EvaluateContext;
  date: string;
  party: string;
  items: ResolvedSaleItem[];
  deliveryCharge: number | undefined;
  autoPicked: boolean;
  rateUpdateOffer: AssistantRateUpdateOffer | undefined;
}): AssistantResponse {
  const {
    parsed,
    ctx,
    date,
    party,
    items,
    deliveryCharge,
    autoPicked,
    rateUpdateOffer,
  } = args;
  const createdAt = nowIso(ctx);
  const ops: SyncOperation[] = [];
  const entryRefs: AssistantEntryRef[] = [];

  items.forEach((item, index) => {
    const orderId = nextId("uord", ctx);
    const itemDelivery = index === 0 ? deliveryCharge : undefined;
    const amount = roundMoney(item.amount + (itemDelivery ?? 0));
    const order: UdhariOrder = {
      id: orderId,
      date,
      customer: party,
      productId: item.product.id,
      productName: item.product.name,
      quantity: item.quantity,
      unit: item.unit,
      ...(item.piecesPerPacket ? { piecesPerPacket: item.piecesPerPacket } : {}),
      unitRate: item.unitRate,
      ...(itemDelivery && itemDelivery > 0 ? { deliveryCharge: itemDelivery } : {}),
      amount,
      ...(parsed.note?.trim() ? { note: parsed.note.trim() } : {}),
      createdAt,
    };
    ops.push({ kind: "upsert_udhari_order", ...opBase(ctx), order });
    entryRefs.push({
      kind: "udhari_order",
      id: orderId,
      date,
      party,
      amount,
    });
  });

  const finalTotal = sumAmounts(entryRefs.map((ref) => ref.amount));
  const actions: AssistantCardAction[] = [
    { kind: "undo", label: "Undo" },
    { kind: "move_to_cash", label: "Move to Cash" },
  ];
  if (rateUpdateOffer) actions.push(rateOfferAction(rateUpdateOffer));

  const card: AssistantCard = {
    status: "saved",
    title: "Udhari order saved",
    subtitle: `${party} · ${formatShortDate(date)}${autoPicked ? " · auto-picked (Udhari habit)" : ""}`,
    date,
    party,
    badge: autoPicked ? "Udhari · auto" : "Udhari",
    lines: saleCardLines(items, deliveryCharge, "udhari"),
    totalAmount: finalTotal,
    totalTone: "udhari",
    actions,
  };
  const reply = `Udhari order saved for ${party} · ${formatINR(finalTotal)}${autoPicked ? " (auto-picked from habit)" : ""}.`;

  return finalizeMutation({
    response: {
      status: "saved",
      reply,
      ops,
      card,
      entryRefs,
      ...(rateUpdateOffer ? { rateUpdateOffer } : {}),
    },
    parsed,
    date,
    ctx,
  });
}

/* -------------------------- Udhari payment handler ------------------------ */

interface OpenUdhariOrder {
  order: UdhariOrder;
  remaining: number;
}

function getOpenUdhariOrders(
  customer: string,
  snapshot: AssistantStoreSnapshot,
  asOfDate?: string
): {
  summary: ReturnType<typeof getCustomerUdhariSummary>;
  openOrders: OpenUdhariOrder[];
} {
  const summary = getCustomerUdhariSummary(customer, snapshot, asOfDate);
  const openOrders: OpenUdhariOrder[] = [];
  if (summary) {
    for (const item of summary.timeline) {
      if (item.kind !== "order") continue;
      if (!(item.remaining > 0)) continue;
      openOrders.push({
        order: item.order,
        remaining: roundMoney(item.remaining),
      });
    }
  }
  return { summary, openOrders };
}

function describeOpenUdhariOrder(order: UdhariOrder): string {
  return `${formatOrderQtyLabel(order)} ${order.productName}`;
}

function orderMatchesUdhariProduct(
  order: UdhariOrder,
  rawProduct: string,
  products: ProductItem[]
): boolean {
  const target = resolveProduct(rawProduct, products);
  if (target) {
    return productMatchesLine(order.productId, order.productName, target, products);
  }
  // Snapshot may omit the catalog — fall back to canonical alias matching.
  const rawCompact = compactText(rawProduct);
  if (!rawCompact) return false;
  for (const [key, aliases] of Object.entries(PRODUCT_ALIASES)) {
    const keyCompact = compactText(key);
    const matchesRaw =
      rawCompact === keyCompact ||
      aliases.some((alias) => {
        const aliasCompact = compactText(alias);
        if (!aliasCompact) return false;
        if (aliasCompact === rawCompact) return true;
        return (
          aliasCompact.length >= 3 &&
          rawCompact.length >= 3 &&
          (aliasCompact.includes(rawCompact) || rawCompact.includes(aliasCompact))
        );
      });
    if (!matchesRaw) continue;
    if (compactText(order.productId ?? "") === keyCompact) return true;
    const orderNameCompact = compactText(order.productName);
    if (orderNameCompact === keyCompact) return true;
    if (
      aliases.some((alias) => {
        const aliasCompact = compactText(alias);
        return (
          aliasCompact === orderNameCompact ||
          (aliasCompact.length >= 3 && orderNameCompact.includes(aliasCompact))
        );
      })
    ) {
      return true;
    }
  }
  return false;
}

function orderMatchesUdhariQuantity(order: UdhariOrder, quantity: number): boolean {
  if (!Number.isFinite(quantity) || quantity <= 0) return true;
  if (Math.abs(order.quantity - quantity) < 1e-9) return true;
  if (
    order.unit === "pkt" &&
    typeof order.piecesPerPacket === "number" &&
    order.piecesPerPacket > 0 &&
    Math.abs(order.quantity * order.piecesPerPacket - quantity) < 1e-9
  ) {
    return true;
  }
  return false;
}

interface UdhariPaymentAllocation {
  party: string;
  amount: number;
  mode: "cash" | "upi" | null;
  orderId?: string;
  detail?: string;
}

function handleUdhariPayment(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  existingDate?: string
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const date = existingDate ?? resolveEntryDate(parsed, ctx.today);
  const products = productsOf(snapshot);

  const entriesList = Array.isArray(parsed.udhariPayments)
    ? parsed.udhariPayments.filter(
        (entry): entry is ParsedUdhariPaymentItem =>
          Boolean(entry) &&
          typeof entry.party === "string" &&
          entry.party.trim().length > 0
      )
    : [];
  const hasEntriesList = entriesList.length > 0;

  const rawParty = parsed.party?.trim();
  if (!hasEntriesList && !rawParty) {
    return confirmationResponse({
      reply: "Kis customer ne payment diya?",
      date,
      title: "Customer needed",
      pendingDraft: { ...parsed, paymentMode: parsed.paymentMode ?? null },
    });
  }

  const topMode: "cash" | "upi" | null =
    parsed.paymentMode === "cash" || parsed.paymentMode === "upi"
      ? parsed.paymentMode
      : null;
  const topProduct =
    parsed.udhariProduct?.trim() || parsed.items?.[0]?.product?.trim() || undefined;
  const topQuantity =
    typeof parsed.udhariQuantity === "number" &&
    Number.isFinite(parsed.udhariQuantity) &&
    parsed.udhariQuantity > 0
      ? parsed.udhariQuantity
      : parsed.items?.[0]?.quantity !== undefined &&
          Number.isFinite(parsed.items[0].quantity) &&
          parsed.items[0].quantity > 0
        ? parsed.items[0].quantity
        : undefined;

  const rawEntries: ParsedUdhariPaymentItem[] = hasEntriesList
    ? entriesList
    : [
        {
          party: rawParty!,
          ...(typeof parsed.totalAmount === "number"
            ? { totalAmount: parsed.totalAmount }
            : {}),
          ...(parsed.settleFull === true ? { settleFull: true } : {}),
          ...(topProduct ? { product: topProduct } : {}),
          ...(topQuantity !== undefined ? { quantity: topQuantity } : {}),
          paymentMode: topMode,
        },
      ];

  const allocations: UdhariPaymentAllocation[] = [];
  const zeroParties: string[] = [];
  let anyDerived = false;

  for (const entry of rawEntries) {
    const party = resolveParty(entry.party, snapshot) ?? entry.party.trim();
    const productRaw =
      typeof entry.product === "string" ? entry.product.trim() : "";
    const quantityRaw =
      typeof entry.quantity === "number" &&
      Number.isFinite(entry.quantity) &&
      entry.quantity > 0
        ? entry.quantity
        : undefined;
    const hasProductFilter = Boolean(productRaw) || quantityRaw !== undefined;
    const entryMode: "cash" | "upi" | null =
      entry.paymentMode === "cash" || entry.paymentMode === "upi"
        ? entry.paymentMode
        : topMode;
    const explicitAmount =
      typeof entry.totalAmount === "number" &&
      Number.isFinite(entry.totalAmount) &&
      entry.totalAmount > 0 &&
      entry.settleFull !== true &&
      !hasProductFilter
        ? roundMoney(entry.totalAmount)
        : undefined;

    if (explicitAmount !== undefined) {
      allocations.push({
        party,
        amount: explicitAmount,
        mode: entryMode,
        ...(entry.orderId ? { orderId: entry.orderId } : {}),
      });
      continue;
    }

    const { summary, openOrders } = getOpenUdhariOrders(party, snapshot, date);

    if (entry.settleFull === true) {
      const balance = summary?.balance ?? 0;
      if (balance <= 0) {
        zeroParties.push(party);
        continue;
      }
      anyDerived = true;
      const openSummary = openOrders
        .map((item) => describeOpenUdhariOrder(item.order))
        .join(", ");
      allocations.push({
        party,
        amount: roundMoney(balance),
        mode: entryMode,
        ...(openSummary ? { detail: openSummary } : {}),
      });
      continue;
    }

    if (hasProductFilter) {
      let candidates = openOrders.filter((item) =>
        productRaw
          ? orderMatchesUdhariProduct(item.order, productRaw, products)
          : true
      );
      if (quantityRaw !== undefined) {
        candidates = candidates.filter((item) =>
          orderMatchesUdhariQuantity(item.order, quantityRaw)
        );
      }
      if (candidates.length === 0) {
        const filterLabel = [
          productRaw,
          quantityRaw !== undefined ? `${quantityRaw} qty` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const openLines: AssistantCardLine[] = openOrders.map((item) => ({
          label: describeOpenUdhariOrder(item.order),
          detail: `${formatINR(item.remaining)} remaining`,
          amount: item.remaining,
          tone: "udhari" as const,
        }));
        if (openLines.length === 0) {
          openLines.push({
            label: "No open Udhari orders",
            detail: `${party} has no pending Udhari`,
            amount: 0,
            tone: "neutral",
          });
        }
        const openText = openOrders
          .map(
            (item) =>
              `${describeOpenUdhariOrder(item.order)} (${formatINR(item.remaining)} remaining)`
          )
          .join(", ");
        const reply =
          openOrders.length > 0
            ? `No pending ${filterLabel || "matching"} Udhari for ${party}. Open orders: ${openText}.`
            : `${party} has no open Udhari orders matching ${filterLabel || "that request"} (₹0).`;
        return confirmationResponse({
          reply,
          subtitle: party,
          date,
          title: "No matching Udhari order",
          party,
          badge: "Udhari",
          lines: openLines,
          warning: "No matching open Udhari order — nothing was saved.",
          actions: [],
          pendingDraft: {
            ...parsed,
            ...(hasEntriesList ? {} : { party }),
            paymentMode: parsed.paymentMode ?? null,
          },
        });
      }
      anyDerived = true;
      for (const candidate of candidates) {
        allocations.push({
          party,
          amount: roundMoney(candidate.remaining),
          mode: entryMode,
          orderId: candidate.order.id,
          detail: describeOpenUdhariOrder(candidate.order),
        });
      }
      continue;
    }

    return confirmationResponse({
      reply: `${party} ne kitna amount diya?`,
      date,
      title: "Amount needed",
      party,
      pendingDraft: {
        ...parsed,
        ...(hasEntriesList ? {} : { party }),
        paymentMode: parsed.paymentMode ?? null,
      },
    });
  }

  if (allocations.length === 0) {
    if (zeroParties.length > 0) {
      const reply =
        zeroParties.length === 1
          ? `${zeroParties[0]} has no pending Udhari (₹0).`
          : `${zeroParties.join(", ")} have no pending Udhari (₹0).`;
      const lines: AssistantCardLine[] = zeroParties.map((party) => ({
        label: party,
        detail: "No pending Udhari",
        amount: 0,
        tone: "neutral" as const,
      }));
      return {
        status: "answer",
        reply,
        ops: [],
        card: {
          status: "answer",
          title: "No pending Udhari",
          subtitle: zeroParties.join(", "),
          date,
          ...(zeroParties.length === 1 ? { party: zeroParties[0] } : {}),
          badge: "Udhari",
          lines,
          totalAmount: 0,
          totalTone: "udhari",
          actions: [],
        },
      };
    }
    return confirmationResponse({
      reply: "Kis customer ne kitna amount diya?",
      date,
      title: "Amount needed",
      pendingDraft: { ...parsed, paymentMode: parsed.paymentMode ?? null },
    });
  }

  const totalAmount = sumAmounts(allocations.map((item) => item.amount));
  const distinctParties = new Set(
    allocations.map((item) => normalizePartyKey(item.party))
  );

  if (anyDerived) {
    const resolvedItems: ParsedUdhariPaymentItem[] = allocations.map(
      (item) => ({
        party: item.party,
        totalAmount: item.amount,
        ...(item.orderId ? { orderId: item.orderId } : {}),
        paymentMode: null,
      })
    );
    const pendingDraft: ParsedIntent = {
      intent: "udhari_payment",
      ...(typeof parsed.dateOffsetDays === "number"
        ? { dateOffsetDays: parsed.dateOffsetDays }
        : {}),
      ...(parsed.explicitDate ? { explicitDate: parsed.explicitDate } : {}),
      ...(parsed.note ? { note: parsed.note } : {}),
      paymentMode: null,
      ...(allocations.length === 1
        ? {
            party: allocations[0].party,
            totalAmount: allocations[0].amount,
          }
        : {}),
      udhariPayments: resolvedItems,
    };
    const lines: AssistantCardLine[] = allocations.map((item) => ({
      label: item.party,
      ...(item.detail ? { detail: item.detail } : {}),
      amount: item.amount,
      tone: "udhari" as const,
    }));
    for (const party of zeroParties) {
      lines.push({
        label: party,
        detail: "No pending Udhari (₹0)",
        amount: 0,
        tone: "neutral",
      });
    }
    const isSingleParty = distinctParties.size === 1;
    const title = isSingleParty
      ? "Confirm Udhari settlement"
      : "Confirm Udhari settlements";
    const reply = isSingleParty
      ? `${allocations[0].party} pending Udhari ${formatINR(totalAmount)} — confirm Cash or UPI to save.`
      : `${distinctParties.size} customers' Udhari total ${formatINR(totalAmount)} — confirm Cash or UPI to save.`;
    return confirmationResponse({
      reply,
      date,
      title,
      subtitle: `${isSingleParty ? allocations[0].party : `${distinctParties.size} customers`} · ${formatINR(totalAmount)}`,
      ...(isSingleParty ? { party: allocations[0].party } : {}),
      badge: "Udhari settlement",
      lines,
      totalAmount,
      totalTone: "udhari",
      actions: [
        {
          kind: "confirm_cash",
          label: `Save ${formatINR(totalAmount)} Cash`,
          payload: { paymentMode: "cash" },
        },
        {
          kind: "confirm_upi",
          label: `Save ${formatINR(totalAmount)} UPI`,
          payload: { paymentMode: "upi" },
        },
      ],
      pendingDraft,
    });
  }

  const createdAt = nowIso(ctx);
  const handledBy = defaultOperatorId(ctx);
  const note = parsed.note?.trim() || undefined;
  const defaultMode: PaymentMode =
    parsed.paymentMode === "upi" ? "upi" : "cash";
  const ops: SyncOperation[] = [];
  const entryRefs: AssistantEntryRef[] = [];
  const savedModes: PaymentMode[] = [];

  for (const allocation of allocations) {
    const mode: PaymentMode =
      allocation.mode === "upi"
        ? "upi"
        : allocation.mode === "cash"
          ? "cash"
          : defaultMode;
    savedModes.push(mode);
    const paymentId = nextId("upay", ctx);
    const ledgerEntryId = nextId("entry", ctx);

    const payment: UdhariPayment = {
      id: paymentId,
      date,
      customer: allocation.party,
      amount: allocation.amount,
      mode,
      ...(note ? { note } : {}),
      ...(allocation.orderId ? { orderId: allocation.orderId } : {}),
      ledgerEntryId,
      createdAt,
    };

    const linkedEntry: LedgerEntry = {
      id: ledgerEntryId,
      type: "income",
      party: allocation.party,
      note: note ? `Udhari · ${note}` : "Udhari payment",
      amount: allocation.amount,
      mode,
      udhariPaymentId: paymentId,
      ...(handledBy ? { handledBy } : {}),
      createdAt,
    };

    ops.push({
      kind: "upsert_udhari_payment",
      ...opBase(ctx),
      payment,
      linkedEntry,
    });
    entryRefs.push({
      kind: "udhari_payment",
      id: paymentId,
      date,
      party: allocation.party,
      amount: allocation.amount,
      mode,
      linkedEntryId: ledgerEntryId,
    });
  }

  if (allocations.length === 1) {
    const allocation = allocations[0];
    const mode = savedModes[0];
    const summary = getCustomerUdhariSummary(allocation.party, snapshot, date);
    const previousBalance = summary?.balance ?? 0;
    const newBalance = roundMoney(previousBalance - allocation.amount);

    const lines: AssistantCardLine[] = [
      {
        label: `${allocation.party} se payment`,
        detail: mode === "upi" ? "UPI" : "Cash",
        amount: allocation.amount,
        tone: "income",
      },
      {
        label: "Previous Udhari",
        amount: previousBalance,
        tone: "neutral",
      },
      {
        label:
          newBalance > 0
            ? "Remaining Udhari"
            : newBalance < 0
              ? "Advance"
              : "Udhari settled",
        amount: Math.abs(newBalance),
        tone: "udhari",
      },
    ];

    const card: AssistantCard = {
      status: "saved",
      title: "Udhari payment recorded",
      subtitle: `${allocation.party} · ${formatINR(allocation.amount)} · ${mode === "upi" ? "UPI" : "Cash"}`,
      date,
      party: allocation.party,
      badge: "Udhari payment",
      lines,
      totalAmount: Math.max(newBalance, 0),
      totalTone: "udhari",
      actions: [{ kind: "undo", label: "Undo" }],
    };

    const reply =
      newBalance < 0
        ? `Recorded ${formatINR(allocation.amount)} ${mode === "upi" ? "UPI" : "Cash"} from ${allocation.party}. Advance now ${formatINR(Math.abs(newBalance))}.`
        : `Recorded ${formatINR(allocation.amount)} ${mode === "upi" ? "UPI" : "Cash"} from ${allocation.party}. Remaining Udhari: ${formatINR(Math.max(newBalance, 0))}.`;

    return finalizeMutation({
      response: {
        status: "saved",
        reply,
        ops,
        card,
        entryRefs,
      },
      parsed,
      date,
      ctx,
    });
  }

  const combinedLines: AssistantCardLine[] = allocations.map(
    (allocation, index) => ({
      label: allocation.party,
      detail: `${savedModes[index] === "upi" ? "UPI" : "Cash"}${allocation.detail ? ` · ${allocation.detail}` : ""}`,
      amount: allocation.amount,
      tone: "income" as const,
    })
  );
  for (const party of zeroParties) {
    combinedLines.push({
      label: party,
      detail: "No pending Udhari (₹0)",
      amount: 0,
      tone: "neutral",
    });
  }

  const card: AssistantCard = {
    status: "saved",
    title: "Udhari payments recorded",
    subtitle: `${distinctParties.size} customers · ${formatINR(totalAmount)}`,
    date,
    badge: `Udhari · ${allocations.length}`,
    lines: combinedLines,
    totalAmount,
    totalTone: "income",
    actions: [{ kind: "undo", label: "Undo" }],
  };
  const reply = `Recorded ${formatINR(totalAmount)} Udhari payments from ${distinctParties.size} customers.`;

  return finalizeMutation({
    response: {
      status: "saved",
      reply,
      ops,
      card,
      entryRefs,
    },
    parsed,
    date,
    ctx,
  });
}

/* ----------------------------- Expense handler ---------------------------- */

function parseAmountValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.replace(/[₹,\s]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function handleExpense(parsed: ParsedIntent, ctx: EvaluateContext): AssistantResponse {
  const snapshot = ctx.snapshot;
  const date = resolveEntryDate(parsed, ctx.today);

  const rawParty = parsed.party?.trim();
  if (!rawParty) {
    return confirmationResponse({
      reply: "Kis vendor/label ka kharcha hai?",
      date,
      title: "Expense label needed",
      pendingDraft: { ...parsed, paymentMode: parsed.paymentMode ?? null },
    });
  }
  const party = resolveParty(rawParty, snapshot) ?? rawParty;

  let parts: ParsedExpensePart[] = Array.isArray(parsed.expenseParts)
    ? parsed.expenseParts
    : [];
  if (parts.length === 0) {
    const total = parseAmountValue(parsed.totalAmount);
    if (total !== undefined && total > 0) {
      if (parsed.paymentMode === "cash" || parsed.paymentMode === "upi") {
        parts = [{ amount: roundMoney(total), mode: parsed.paymentMode }];
      } else if (parsed.paymentMode === null || parsed.paymentMode === undefined) {
        return confirmationResponse({
          reply: `${party} ka ${formatINR(total)} kharcha Cash ya UPI se diya?`,
          date,
          title: "Expense mode needed",
          subtitle: `${party} · ${formatINR(total)}`,
          party,
          lines: [{ label: party, amount: roundMoney(total), tone: "expense" }],
          totalAmount: roundMoney(total),
          totalTone: "expense",
          actions: [
            { kind: "confirm_cash", label: "Cash", payload: { paymentMode: "cash" } },
            { kind: "confirm_upi", label: "UPI", payload: { paymentMode: "upi" } },
          ],
          pendingDraft: { ...parsed, party, paymentMode: null },
        });
      } else {
        return confirmationResponse({
          reply: "Expense ke liye Cash ya UPI mode batayein.",
          date,
          title: "Expense mode needed",
          party,
          pendingDraft: { ...parsed, party, paymentMode: null },
        });
      }
    } else {
      return confirmationResponse({
        reply: `${party} ka kitna amount aur Cash/UPI/parts kaise?`,
        date,
        title: "Expense details needed",
        party,
        pendingDraft: { ...parsed, party, paymentMode: parsed.paymentMode ?? null },
      });
    }
  }

  let remainderCount = 0;
  let knownSumPaise = 0;
  for (const part of parts) {
    if (!part) continue;
    if (part.amount === "remainder") {
      remainderCount += 1;
      continue;
    }
    const numeric = parseAmountValue(part.amount);
    if (numeric === undefined || !(numeric > 0)) {
      return confirmationResponse({
        reply: "Ek expense part ka amount sahi nahi hai — amounts check karein.",
        date,
        title: "Invalid expense split",
        party,
        pendingDraft: { ...parsed, party },
      });
    }
    knownSumPaise += Math.round(roundMoney(numeric) * 100);
  }

  if (remainderCount > 1) {
    return confirmationResponse({
      reply: "Sirf ek hi \"remainder\" part ho sakta hai — split dobara batayein.",
      date,
      title: "Invalid expense split",
      party,
      pendingDraft: { ...parsed, party },
    });
  }

  const totalInput = parseAmountValue(parsed.totalAmount);
  const hasTotal = totalInput !== undefined && totalInput > 0;
  let finalTotalPaise = 0;

  if (remainderCount === 0) {
    if (hasTotal) {
      const totalPaise = Math.round(roundMoney(totalInput) * 100);
      const diffPaise = totalPaise - knownSumPaise;
      if (diffPaise !== 0) {
        const absDiff = Math.abs(diffPaise) / 100;
        const direction = diffPaise > 0 ? "short" : "over";
        const warning = `Split mismatch of ${formatINR(absDiff)}: parts add up to ${formatINR(knownSumPaise / 100)} but total is ${formatINR(totalPaise / 100)} (${direction} by ${formatINR(absDiff)}). Fix the split or total before saving.`;
        return confirmationResponse({
          reply: warning,
          date,
          title: "Split mismatch",
          subtitle: `${party} · total ${formatINR(totalPaise / 100)} vs parts ${formatINR(knownSumPaise / 100)}`,
          party,
          badge: `Mismatch ${formatINR(absDiff)}`,
          lines: parts.map((part) => ({
            label: `${party} · ${part.mode === "cash" ? "Cash" : "UPI"}${part.by ? ` · ${part.by}` : ""}`,
            amount: parseAmountValue(part.amount),
            tone: "expense" as const,
          })),
          totalAmount: totalPaise / 100,
          totalTone: "expense",
          warning,
          pendingDraft: { ...parsed, party },
        });
      }
      finalTotalPaise = totalPaise;
    } else {
      finalTotalPaise = knownSumPaise;
    }
  } else {
    if (!hasTotal) {
      return confirmationResponse({
        reply: `${party} ka total bill kitna tha? (Remainder nikalne ke liye total chahiye.)`,
        date,
        title: "Total needed for remainder",
        party,
        pendingDraft: { ...parsed, party },
        lines: parts.map((part) => ({
          label: `${part.mode === "cash" ? "Cash" : "UPI"}${part.by ? ` · ${part.by}` : ""}`,
          amount: parseAmountValue(part.amount),
          tone: "expense" as const,
        })),
      });
    }
    const totalPaise = Math.round(roundMoney(totalInput) * 100);
    const remainderPaise = totalPaise - knownSumPaise;
    if (remainderPaise <= 0) {
      const absDiff = Math.abs(remainderPaise) / 100;
      const warning =
        remainderPaise === 0
          ? `Remainder is ₹0 — parts already add up to the total ${formatINR(totalPaise / 100)}. Remove "remainder" or fix the split (discrepancy ${formatINR(absDiff)}).`
          : `Parts exceed total by ${formatINR(absDiff)} (parts ${formatINR(knownSumPaise / 100)} vs total ${formatINR(totalPaise / 100)}); remainder would be ${formatINR(remainderPaise / 100)}. Fix the split before saving.`;
      return confirmationResponse({
        reply: warning,
        date,
        title: "Invalid remainder",
        subtitle: `${party} · ${formatINR(totalPaise / 100)} total`,
        party,
        badge: `Mismatch ${formatINR(absDiff)}`,
        lines: parts.map((part) => ({
          label:
            part.amount === "remainder"
              ? "Remainder"
              : `${part.mode === "cash" ? "Cash" : "UPI"}${part.by ? ` · ${part.by}` : ""}`,
          amount: parseAmountValue(part.amount),
          tone: "expense" as const,
        })),
        totalAmount: totalPaise / 100,
        totalTone: "expense",
        warning,
        pendingDraft: { ...parsed, party },
      });
    }
    finalTotalPaise = totalPaise;
  }

  if (!(finalTotalPaise > 0)) {
    return errorResponse("Expense amount zero nikla — amounts check karein.", date);
  }

  const remainderAmountPaise =
    remainderCount === 1 ? finalTotalPaise - knownSumPaise : 0;
  const createdAt = nowIso(ctx);
  const defaultOperator = defaultOperatorId(ctx);
  const ops: SyncOperation[] = [];
  const entryRefs: AssistantEntryRef[] = [];
  const cardLines: AssistantCardLine[] = [];

  let resolvedPartSumPaise = 0;

  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (!part) continue;
    const mode = part.mode;
    if (mode !== "cash" && mode !== "upi") {
      return confirmationResponse({
        reply: `Expense part ${index + 1} ka mode Cash ya UPI batayein.`,
        date,
        title: "Expense mode needed",
        party,
        pendingDraft: { ...parsed, party },
      });
    }

    let partAmountPaise = 0;
    if (part.amount === "remainder") {
      partAmountPaise = remainderAmountPaise;
    } else {
      const numeric = parseAmountValue(part.amount);
      if (numeric === undefined || !(numeric > 0)) {
        return errorResponse("Expense part amount invalid hai.", date);
      }
      partAmountPaise = Math.round(roundMoney(numeric) * 100);
    }
    if (!(partAmountPaise > 0)) {
      return confirmationResponse({
        reply: `Expense part ${index + 1} ka amount positive hona chahiye.`,
        date,
        title: "Invalid expense split",
        party,
        pendingDraft: { ...parsed, party },
      });
    }
    resolvedPartSumPaise += partAmountPaise;

    if (part.directFromPouch && part.personalUpi) {
      return confirmationResponse({
        reply: "Direct-from-pouch aur personal UPI dono ek saath nahi ho sakte — kaun paid?",
        date,
        title: "Clarify payment source",
        party,
        pendingDraft: { ...parsed, party },
      });
    }
    if (part.personalUpi && mode !== "upi") {
      return confirmationResponse({
        reply: "Personal UPI sirf UPI expense par lagta hai (Cash par nahi).",
        date,
        title: "Clarify payment source",
        party,
        pendingDraft: { ...parsed, party },
      });
    }

    const handledBy = part.directFromPouch
      ? undefined
      : part.by
        ? resolveOperatorId(part.by, snapshot)
        : defaultOperator;

    if (part.personalUpi && !handledBy) {
      return confirmationResponse({
        reply: "Personal UPI ke liye person ka naam chahiye — kisne apne GPay se diya?",
        date,
        title: "Person needed for personal UPI",
        party,
        pendingDraft: { ...parsed, party },
      });
    }

    const amount = partAmountPaise / 100;
    const entryId = nextId("entry", ctx);
    const noteText =
      (typeof part.note === "string" && part.note.trim()) ||
      (typeof parsed.note === "string" && parsed.note.trim()) ||
      undefined;

    const entry: LedgerEntry = {
      id: entryId,
      type: "expense",
      party,
      ...(noteText ? { note: noteText } : {}),
      amount,
      mode,
      ...(handledBy ? { handledBy } : {}),
      ...(part.personalUpi === true ? { personalUpi: true } : {}),
      createdAt,
    };

    ops.push({ kind: "upsert_entry", ...opBase(ctx), date, entry });
    entryRefs.push({
      kind: "ledger_entry",
      id: entryId,
      date,
      party,
      amount,
      mode,
    });

    const payerName = profileDisplayName(handledBy, snapshot);
    const detailBits: string[] = [mode === "upi" ? "UPI" : "Cash"];
    if (part.personalUpi) detailBits.push("Personal UPI");
    if (part.directFromPouch) detailBits.push("Pouch");
    if (payerName) detailBits.push(payerName);
    cardLines.push({
      label: part.note?.trim() || party,
      detail: detailBits.join(" · "),
      amount,
      tone: "expense",
    });
  }

  if (resolvedPartSumPaise !== finalTotalPaise) {
    return confirmationResponse({
      reply: `Split mismatch of ${formatINR(Math.abs(finalTotalPaise - resolvedPartSumPaise) / 100)} — parts don't add up to the total.`,
      date,
      title: "Split mismatch",
      party,
      pendingDraft: { ...parsed, party },
    });
  }

  const total = finalTotalPaise / 100;
  const rowCount = ops.length;
  const card: AssistantCard = {
    status: "saved",
    title: "Expense saved",
    subtitle: `${party} · ${formatShortDate(date)}${rowCount > 1 ? ` · ${rowCount} rows` : ""}`,
    date,
    party,
    badge: rowCount > 1 ? `Expense · ${rowCount} rows` : "Expense",
    lines: cardLines,
    totalAmount: total,
    totalTone: "expense",
    actions: [{ kind: "undo", label: "Undo" }],
  };
  const reply = `Expense saved for ${party}: ${formatINR(total)}${rowCount > 1 ? ` (${rowCount} rows)` : ""}.`;

  return finalizeMutation({
    response: {
      status: "saved",
      reply,
      ops,
      card,
      entryRefs,
    },
    parsed,
    date,
    ctx,
  });
}

/* -------------------------- Previous-entry patch -------------------------- */

function findLastEntryRefs(
  recentMessages?: AssistantRecentMessage[]
): AssistantEntryRef[] {
  if (!Array.isArray(recentMessages)) return [];
  for (let i = recentMessages.length - 1; i >= 0; i -= 1) {
    const message = recentMessages[i];
    if (
      message &&
      message.role === "assistant" &&
      Array.isArray(message.entryRefs) &&
      message.entryRefs.length > 0
    ) {
      return message.entryRefs;
    }
  }
  return [];
}

function findEntryInSnapshot(
  snapshot: AssistantStoreSnapshot,
  id: string
): { date: string; entry: LedgerEntry } | null {
  for (const item of recentEntriesOf(snapshot)) {
    if (item?.entry && item.entry.id === id) {
      const date = isValidIsoDate(item.date)
        ? item.date
        : item.entry.createdAt.slice(0, 10);
      return { date, entry: item.entry };
    }
  }
  return null;
}

function findOrderInSnapshot(
  snapshot: AssistantStoreSnapshot,
  id: string
): UdhariOrder | null {
  return ordersOf(snapshot).find((order) => order.id === id) ?? null;
}

function findPaymentInSnapshot(
  snapshot: AssistantStoreSnapshot,
  id: string
): UdhariPayment | null {
  return paymentsOf(snapshot).find((payment) => payment.id === id) ?? null;
}

function findLinkedEntryForPayment(
  snapshot: AssistantStoreSnapshot,
  payment: UdhariPayment,
  ref?: AssistantEntryRef
): LedgerEntry {
  const byPaymentLedgerId = findEntryInSnapshot(snapshot, payment.ledgerEntryId);
  if (byPaymentLedgerId) return byPaymentLedgerId.entry;
  if (ref?.linkedEntryId) {
    const byRef = findEntryInSnapshot(snapshot, ref.linkedEntryId);
    if (byRef) return byRef.entry;
  }
  for (const item of recentEntriesOf(snapshot)) {
    if (item?.entry?.udhariPaymentId === payment.id) return item.entry;
  }
  return {
    id: payment.ledgerEntryId,
    type: "income",
    party: payment.customer,
    note: payment.note ? `Udhari · ${payment.note}` : "Udhari payment",
    amount: payment.amount,
    mode: payment.mode,
    udhariPaymentId: payment.id,
    createdAt: payment.createdAt,
  };
}

function entryRefFromOrder(order: UdhariOrder): AssistantEntryRef {
  return {
    kind: "udhari_order",
    id: order.id,
    date: order.date,
    party: order.customer,
    amount: order.amount,
  };
}

function entryRefFromPayment(
  snapshot: AssistantStoreSnapshot,
  payment: UdhariPayment
): AssistantEntryRef {
  const linkedEntry = findLinkedEntryForPayment(snapshot, payment);
  return {
    kind: "udhari_payment",
    id: payment.id,
    date: payment.date,
    party: payment.customer,
    amount: payment.amount,
    mode: payment.mode,
    linkedEntryId: linkedEntry.id,
  };
}

function findEntryRefById(
  snapshot: AssistantStoreSnapshot,
  id: string
): AssistantEntryRef | null {
  for (const item of recentEntriesOf(snapshot)) {
    if (!item?.entry || item.entry.id !== id) continue;
    const date = isValidIsoDate(item.date)
      ? item.date
      : typeof item.entry.createdAt === "string"
        ? item.entry.createdAt.slice(0, 10)
        : "";
    return {
      kind: "ledger_entry",
      id: item.entry.id,
      date,
      party: item.entry.party,
      amount: item.entry.amount,
      mode: item.entry.mode,
    };
  }
  const order = findOrderInSnapshot(snapshot, id);
  if (order) return entryRefFromOrder(order);
  const payment = findPaymentInSnapshot(snapshot, id);
  if (payment) return entryRefFromPayment(snapshot, payment);
  return null;
}

interface DatedEntryRef {
  ref: AssistantEntryRef;
  createdAt: string;
}

/** Collects entries, Udhari orders and Udhari payments from today + yesterday. */
function recentWindowEntryRefs(
  snapshot: AssistantStoreSnapshot,
  today: string
): DatedEntryRef[] {
  const yesterday = shiftDate(today, -1);
  const inWindow = (date: string) => date === today || date === yesterday;
  const items: DatedEntryRef[] = [];

  for (const item of recentEntriesOf(snapshot)) {
    if (!item?.entry) continue;
    const date = isValidIsoDate(item.date)
      ? item.date
      : typeof item.entry.createdAt === "string"
        ? item.entry.createdAt.slice(0, 10)
        : "";
    if (!inWindow(date)) continue;
    items.push({
      ref: {
        kind: "ledger_entry",
        id: item.entry.id,
        date,
        party: item.entry.party,
        amount: item.entry.amount,
        mode: item.entry.mode,
      },
      createdAt:
        typeof item.entry.createdAt === "string" ? item.entry.createdAt : "",
    });
  }

  for (const order of ordersOf(snapshot)) {
    if (!order || !inWindow(order.date)) continue;
    items.push({
      ref: entryRefFromOrder(order),
      createdAt: typeof order.createdAt === "string" ? order.createdAt : "",
    });
  }

  for (const payment of paymentsOf(snapshot)) {
    if (!payment || !inWindow(payment.date)) continue;
    items.push({
      ref: entryRefFromPayment(snapshot, payment),
      createdAt: typeof payment.createdAt === "string" ? payment.createdAt : "",
    });
  }

  items.sort((a, b) => {
    if (a.ref.date !== b.ref.date) return a.ref.date < b.ref.date ? 1 : -1;
    if (a.createdAt !== b.createdAt)
      return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });

  return items;
}

function findRecentEntryRefsByParty(
  snapshot: AssistantStoreSnapshot,
  recentMessages: AssistantRecentMessage[] | undefined,
  rawParty: string,
  today: string
): AssistantEntryRef[] {
  const targetKey = normalizePartyKey(rawParty);
  if (!targetKey) return [];
  const targetKeys = new Set<string>([targetKey]);
  const resolvedParty = resolveParty(rawParty, snapshot);
  if (resolvedParty) targetKeys.add(normalizePartyKey(resolvedParty));

  // 1. Conversation refs win when one of them matches this party.
  const messageRefs = findLastEntryRefs(recentMessages);
  const matchingMessageRefs = messageRefs.filter((ref) =>
    targetKeys.has(normalizePartyKey(ref.party))
  );
  if (matchingMessageRefs.length > 0) return matchingMessageRefs;

  // 2. Search today + yesterday's live ledger snapshot (most recent first).
  const windowItems = recentWindowEntryRefs(snapshot, today);

  const exact = windowItems.find((item) =>
    targetKeys.has(normalizePartyKey(item.ref.party))
  );
  if (exact) return [exact.ref];

  // 3. Case-insensitive substring fallback only when unambiguous.
  const substringMatches = windowItems.filter((item) => {
    const key = normalizePartyKey(item.ref.party);
    if (!key) return false;
    return key.includes(targetKey) || targetKey.includes(key);
  });
  if (substringMatches.length === 0) return [];
  const distinctKeys = new Set(
    substringMatches.map((item) => normalizePartyKey(item.ref.party))
  );
  if (distinctKeys.size > 1) return [];
  return [substringMatches[0].ref];
}

function productMatchesLine(
  productId: string | undefined,
  productName: string,
  target: ProductItem,
  products: ProductItem[]
): boolean {
  const resolved =
    resolveProduct(productName, products) ??
    (productId ? products.find((p) => p.id === productId) : null);
  if (resolved && resolved.id === target.id) return true;
  if (productId && productId.trim().toLowerCase() === target.id.toLowerCase()) {
    return true;
  }
  return compactText(productName) === compactText(target.name);
}

function executeUndo(
  parsed: ParsedIntent,
  refs: AssistantEntryRef[],
  ctx: EvaluateContext
): AssistantResponse {
  const ops: SyncOperation[] = [];
  for (const ref of refs) {
    const base = opBase(ctx);
    if (ref.kind === "udhari_order") {
      ops.push({ kind: "delete_udhari_order", ...base, id: ref.id });
    } else if (ref.kind === "udhari_payment") {
      ops.push({
        kind: "delete_udhari_payment",
        ...base,
        paymentId: ref.id,
        ledgerEntryIds: ref.linkedEntryId ? [ref.linkedEntryId] : [],
      });
    } else {
      ops.push({
        kind: "delete_entry",
        ...base,
        id: ref.id,
        date: ref.date,
      });
    }
  }

  const total = sumAmounts(refs.map((ref) => ref.amount));
  const lines: AssistantCardLine[] = refs.map((ref) => ({
    label: ref.party || (ref.kind === "udhari_payment" ? "Udhari payment" : "Entry"),
    detail:
      ref.kind === "udhari_order"
        ? "Udhari order"
        : ref.kind === "udhari_payment"
          ? "Udhari payment"
          : ref.mode === "upi"
            ? "UPI"
            : ref.mode === "cash"
              ? "Cash"
              : "Entry",
    amount: ref.amount,
    tone:
      ref.kind === "udhari_order" || ref.kind === "udhari_payment"
        ? "udhari"
        : "neutral",
  }));
  const earliestDate = refs.reduce((min, ref) => {
    if (isValidIsoDate(ref.date) && (!isValidIsoDate(min) || ref.date < min)) {
      return ref.date;
    }
    return min;
  }, refs[0]?.date ?? ctx.today);
  const card: AssistantCard = {
    status: "saved",
    title: "Undone",
    subtitle: `${refs.length} ${refs.length === 1 ? "entry" : "entries"} removed`,
    date: earliestDate,
    badge: "Undo",
    lines,
    totalAmount: total,
    totalTone: "neutral",
    actions: [],
  };
  return finalizeMutation({
    response: {
      status: "saved",
      reply: `Removed ${refs.length} ${refs.length === 1 ? "entry" : "entries"} (${formatINR(total)}).`,
      ops,
      card,
      entryRefs: [],
    },
    parsed,
    date: earliestDate,
    ctx,
  });
}

function patchLineField(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  refs: AssistantEntryRef[],
  field: "rate" | "quantity"
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const products = productsOf(snapshot);
  const patch = parsed.patch;
  if (!patch) return errorResponse("Patch missing.", ctx.today);
  const newValueRaw = parseAmountValue(patch.value);
  if (newValueRaw === undefined || !(newValueRaw > 0)) {
    return confirmationResponse({
      reply: field === "rate" ? "Naya rate kitna hai?" : "Nayi quantity kitni hai?",
      date: refs[0]?.date ?? ctx.today,
      title: field === "rate" ? "Rate needed" : "Quantity needed",
      pendingDraft: parsed,
    });
  }

  const patchProduct = patch.product
    ? resolveProduct(patch.product, products)
    : null;
  if (patch.product && !patchProduct) {
    return confirmationResponse({
      reply: `Product "${patch.product}" catalog mein nahi mila.`,
      date: refs[0]?.date ?? ctx.today,
      title: "Unknown product",
      pendingDraft: parsed,
    });
  }

  const ops: SyncOperation[] = [];
  const updatedRefs: AssistantEntryRef[] = [];
  const cardLines: AssistantCardLine[] = [];
  const touchedDates: string[] = [];
  let totalTone: AssistantCardTone = "neutral";
  let touchedLedgerIncome = 0;
  let touchedUdhari = 0;
  let askedWhichProduct = false;
  let skippedPayments = 0;

  for (const ref of refs) {
    const base = opBase(ctx);

    if (ref.kind === "ledger_entry") {
      const info = findEntryInSnapshot(snapshot, ref.id);
      if (!info) {
        return errorResponse(
          `Previous entry (${ref.id}) snapshot mein nahi mili — dobara try karein.`,
          ref.date,
          "Entry not available"
        );
      }
      const entry = info.entry;
      const items = entry.items ?? [];
      if (items.length === 0) continue;

      let targetIndices: number[] = [];
      if (patchProduct) {
        targetIndices = items
          .map((item, idx) =>
            productMatchesLine(
              item.productId,
              item.productName,
              patchProduct,
              products
            )
              ? idx
              : -1
          )
          .filter((idx) => idx >= 0);
        if (targetIndices.length === 0) continue;
      } else if (items.length === 1) {
        targetIndices = [0];
      } else {
        const distinct = new Set(
          items.map((item) => compactText(item.productName))
        );
        if (distinct.size === 1) {
          targetIndices = items.map((_, idx) => idx);
        } else {
          askedWhichProduct = true;
          continue;
        }
      }

      const prevItemsSum = sumSaleLineItems(items);
      const extra = roundMoney(entry.amount - prevItemsSum);
      let oldValue = 0;
      let newValue = 0;
      let touchedProductName = "";

      const updatedItems: SaleLineItem[] = items.map((item, idx) => {
        if (!targetIndices.includes(idx)) return item;
        const oldQty = item.quantity;
        const oldRate = item.unitRate;
        const nextQty =
          field === "quantity"
            ? roundQuantityForUnit(newValueRaw, item.unit)
            : oldQty;
        const nextRate = field === "rate" ? roundToPaise(newValueRaw) : oldRate;
        oldValue = field === "rate" ? oldRate : oldQty;
        newValue = field === "rate" ? nextRate : nextQty;
        touchedProductName = item.productName;
        return {
          ...item,
          quantity: nextQty > 0 ? nextQty : item.quantity,
          unitRate: nextRate,
          amount: computeLineAmountPaiseSafe(
            nextQty > 0 ? nextQty : item.quantity,
            nextRate
          ),
        };
      });

      if (!(newValue > 0)) {
        return errorResponse("Nayi value positive honi chahiye.", info.date);
      }

      const nextAmount = roundMoney(
        sumSaleLineItems(updatedItems) + Math.max(0, extra)
      );
      if (!(nextAmount > 0)) {
        return errorResponse("Updated amount zero nikla.", info.date);
      }
      const updatedEntry: LedgerEntry = {
        ...entry,
        items: updatedItems,
        amount: nextAmount,
      };
      ops.push({
        kind: "upsert_entry",
        ...base,
        date: info.date,
        entry: updatedEntry,
      });
      updatedRefs.push({
        kind: "ledger_entry",
        id: updatedEntry.id,
        date: info.date,
        party: updatedEntry.party,
        amount: nextAmount,
        mode: updatedEntry.mode,
      });
      touchedDates.push(info.date);
      touchedLedgerIncome += 1;
      cardLines.push({
        label: touchedProductName || entry.party,
        detail:
          field === "rate"
            ? `${formatINR(oldValue)} → ${formatINR(newValue)}`
            : `${oldValue} → ${newValue}`,
        amount: nextAmount,
        tone: entry.type === "income" ? "income" : "expense",
      });
      continue;
    }

    if (ref.kind === "udhari_order") {
      const order = findOrderInSnapshot(snapshot, ref.id);
      if (!order) {
        return errorResponse(
          `Udhari order (${ref.id}) snapshot mein nahi mila.`,
          ref.date,
          "Order not available"
        );
      }
      if (
        patchProduct &&
        !productMatchesLine(order.productId, order.productName, patchProduct, products)
      ) {
        continue;
      }
      const nextQty =
        field === "quantity"
          ? roundQuantityForUnit(newValueRaw, order.unit)
          : order.quantity;
      const nextRate = field === "rate" ? roundToPaise(newValueRaw) : order.unitRate;
      if (!(nextQty > 0)) {
        return errorResponse("Nayi quantity positive honi chahiye.", order.date);
      }
      const nextAmount = computeUdhariOrderAmount(
        nextQty,
        nextRate,
        order.deliveryCharge
      );
      const updatedOrder: UdhariOrder = {
        ...order,
        quantity: nextQty,
        unitRate: nextRate,
        amount: nextAmount,
      };
      ops.push({ kind: "upsert_udhari_order", ...base, order: updatedOrder });
      updatedRefs.push({
        kind: "udhari_order",
        id: updatedOrder.id,
        date: updatedOrder.date,
        party: updatedOrder.customer,
        amount: nextAmount,
      });
      touchedDates.push(updatedOrder.date);
      touchedUdhari += 1;
      const oldValue = field === "rate" ? order.unitRate : order.quantity;
      const newValue = field === "rate" ? nextRate : nextQty;
      cardLines.push({
        label: order.productName,
        detail:
          field === "rate"
            ? `${formatINR(oldValue)} → ${formatINR(newValue)}`
            : `${oldValue} → ${newValue}`,
        amount: nextAmount,
        tone: "udhari",
      });
      continue;
    }

    skippedPayments += 1;
  }

  if (askedWhichProduct) {
    return confirmationResponse({
      reply: "Iss entry mein kai products hain — kaunsa product change karna hai?",
      date: refs[0]?.date ?? ctx.today,
      title: "Which product?",
      pendingDraft: parsed,
    });
  }
  if (updatedRefs.length === 0) {
    return confirmationResponse({
      reply:
        skippedPayments > 0
          ? "Udhari payment ki rate/quantity change nahi hoti — amount badlein."
          : patchProduct
            ? `Last entry mein ${patchProduct.name} nahi mila.`
            : "Last entry mein product line nahi mili jise change karen.",
      date: refs[0]?.date ?? ctx.today,
      title: "Nothing to update",
      pendingDraft: parsed,
    });
  }

  const total = sumAmounts(updatedRefs.map((ref) => ref.amount));
  if (touchedUdhari > 0 && touchedLedgerIncome === 0) totalTone = "udhari";
  else if (touchedLedgerIncome > 0 && touchedUdhari === 0) totalTone = "income";

  const date = touchedDates[0] ?? refs[0]?.date ?? ctx.today;
  const newValue = field === "rate" ? roundToPaise(newValueRaw) : newValueRaw;
  const card: AssistantCard = {
    status: "saved",
    title: field === "rate" ? "Rate updated" : "Quantity updated",
    subtitle: `${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"} updated · ${formatINR(total)}`,
    date,
    party: updatedRefs[0]?.party,
    badge: "Updated",
    lines: cardLines,
    totalAmount: total,
    totalTone,
    actions: [{ kind: "undo", label: "Undo" }],
  };
  const reply =
    field === "rate"
      ? `Rate updated to ${formatINR(newValue)}. ${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"} updated · ${formatINR(total)}.`
      : `Quantity updated to ${newValue}. ${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"} updated · ${formatINR(total)}.`;

  return finalizeMutation({
    response: {
      status: "saved",
      reply,
      ops,
      card,
      entryRefs: updatedRefs,
    },
    parsed,
    date,
    ctx,
  });
}

function patchAmount(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  refs: AssistantEntryRef[]
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const patch = parsed.patch;
  if (!patch) return errorResponse("Patch missing.", ctx.today);
  const newAmount = parseAmountValue(patch.value);
  if (newAmount === undefined || !(newAmount > 0)) {
    return confirmationResponse({
      reply: "Naya amount kitna hai?",
      date: refs[0]?.date ?? ctx.today,
      title: "Amount needed",
      pendingDraft: parsed,
    });
  }
  const rounded = roundMoney(newAmount);
  const ops: SyncOperation[] = [];
  const updatedRefs: AssistantEntryRef[] = [];
  const cardLines: AssistantCardLine[] = [];
  const touchedDates: string[] = [];

  for (const ref of refs) {
    const base = opBase(ctx);
    if (ref.kind === "ledger_entry") {
      const info = findEntryInSnapshot(snapshot, ref.id);
      if (!info) {
        return errorResponse(
          `Previous entry (${ref.id}) snapshot mein nahi mili.`,
          ref.date,
          "Entry not available"
        );
      }
      const updated: LedgerEntry = { ...info.entry, amount: rounded };
      ops.push({ kind: "upsert_entry", ...base, date: info.date, entry: updated });
      updatedRefs.push({
        kind: "ledger_entry",
        id: updated.id,
        date: info.date,
        party: updated.party,
        amount: rounded,
        mode: updated.mode,
      });
      touchedDates.push(info.date);
      cardLines.push({
        label: updated.party,
        detail: `${formatINR(info.entry.amount)} → ${formatINR(rounded)}`,
        amount: rounded,
        tone: "neutral",
      });
    } else if (ref.kind === "udhari_order") {
      const order = findOrderInSnapshot(snapshot, ref.id);
      if (!order) {
        return errorResponse(
          `Udhari order (${ref.id}) snapshot mein nahi mila.`,
          ref.date,
          "Order not available"
        );
      }
      const updated: UdhariOrder = { ...order, amount: rounded };
      ops.push({ kind: "upsert_udhari_order", ...base, order: updated });
      updatedRefs.push({
        kind: "udhari_order",
        id: updated.id,
        date: updated.date,
        party: updated.customer,
        amount: rounded,
      });
      touchedDates.push(updated.date);
      cardLines.push({
        label: updated.productName,
        detail: `${formatINR(order.amount)} → ${formatINR(rounded)}`,
        amount: rounded,
        tone: "udhari",
      });
    } else {
      const payment = findPaymentInSnapshot(snapshot, ref.id);
      if (!payment) {
        return errorResponse(
          `Udhari payment (${ref.id}) snapshot mein nahi mili.`,
          ref.date,
          "Payment not available"
        );
      }
      const linkedEntry = findLinkedEntryForPayment(snapshot, payment, ref);
      const updatedPayment: UdhariPayment = { ...payment, amount: rounded };
      const updatedEntry: LedgerEntry = { ...linkedEntry, amount: rounded };
      ops.push({
        kind: "upsert_udhari_payment",
        ...base,
        payment: updatedPayment,
        linkedEntry: updatedEntry,
      });
      updatedRefs.push({
        kind: "udhari_payment",
        id: updatedPayment.id,
        date: updatedPayment.date,
        party: updatedPayment.customer,
        amount: rounded,
        mode: updatedPayment.mode,
        linkedEntryId: updatedEntry.id,
      });
      touchedDates.push(updatedPayment.date);
      cardLines.push({
        label: updatedPayment.customer,
        detail: `${formatINR(payment.amount)} → ${formatINR(rounded)}`,
        amount: rounded,
        tone: "udhari",
      });
    }
  }

  const total = sumAmounts(updatedRefs.map((ref) => ref.amount));
  const date = touchedDates[0] ?? refs[0]?.date ?? ctx.today;
  const card: AssistantCard = {
    status: "saved",
    title: "Amount updated",
    subtitle: `${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"} updated`,
    date,
    party: updatedRefs[0]?.party,
    badge: "Updated",
    lines: cardLines,
    totalAmount: total,
    totalTone: "neutral",
    actions: [{ kind: "undo", label: "Undo" }],
  };
  return finalizeMutation({
    response: {
      status: "saved",
      reply: `Amount updated to ${formatINR(rounded)} for ${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"}.`,
      ops,
      card,
      entryRefs: updatedRefs,
    },
    parsed,
    date,
    ctx,
  });
}

function patchBy(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  refs: AssistantEntryRef[]
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const patch = parsed.patch;
  if (!patch) return errorResponse("Patch missing.", ctx.today);
  const rawValue = typeof patch.value === "string" ? patch.value.trim() : "";
  if (!rawValue) {
    return confirmationResponse({
      reply: "Kis person ne diya/liya?",
      date: refs[0]?.date ?? ctx.today,
      title: "Person needed",
      pendingDraft: parsed,
    });
  }
  const lower = rawValue.toLowerCase();
  const isPouch =
    lower === "pouch" ||
    lower === "unassigned" ||
    lower === "none" ||
    lower === "direct" ||
    lower === "direct from pouch";
  const newHandledBy = isPouch
    ? undefined
    : resolveOperatorId(rawValue, snapshot);

  const ops: SyncOperation[] = [];
  const updatedRefs: AssistantEntryRef[] = [];
  const cardLines: AssistantCardLine[] = [];
  const touchedDates: string[] = [];

  for (const ref of refs) {
    const base = opBase(ctx);
    if (ref.kind === "ledger_entry") {
      const info = findEntryInSnapshot(snapshot, ref.id);
      if (!info) {
        return errorResponse(
          `Previous entry (${ref.id}) snapshot mein nahi mili.`,
          ref.date,
          "Entry not available"
        );
      }
      const updated: LedgerEntry = { ...info.entry };
      if (newHandledBy) {
        updated.handledBy = newHandledBy;
      } else {
        delete updated.handledBy;
        delete updated.personalUpi;
      }
      if (
        updated.personalUpi === true &&
        !(updated.type === "expense" && updated.mode === "upi" && updated.handledBy)
      ) {
        delete updated.personalUpi;
      }
      ops.push({ kind: "upsert_entry", ...base, date: info.date, entry: updated });
      updatedRefs.push({ ...ref, amount: updated.amount, mode: updated.mode });
      touchedDates.push(info.date);
      cardLines.push({
        label: updated.party,
        detail: `${profileDisplayName(info.entry.handledBy, snapshot) ?? "Pouch"} → ${profileDisplayName(newHandledBy, snapshot) ?? "Pouch"}`,
        amount: updated.amount,
        tone: "neutral",
      });
    } else if (ref.kind === "udhari_payment") {
      const payment = findPaymentInSnapshot(snapshot, ref.id);
      if (!payment) {
        return errorResponse(
          `Udhari payment (${ref.id}) snapshot mein nahi mili.`,
          ref.date,
          "Payment not available"
        );
      }
      const linkedEntry = findLinkedEntryForPayment(snapshot, payment, ref);
      const updatedLinked: LedgerEntry = { ...linkedEntry };
      if (newHandledBy) {
        updatedLinked.handledBy = newHandledBy;
      } else {
        delete updatedLinked.handledBy;
        delete updatedLinked.personalUpi;
      }
      ops.push({
        kind: "upsert_udhari_payment",
        ...base,
        payment,
        linkedEntry: updatedLinked,
      });
      updatedRefs.push({
        ...ref,
        linkedEntryId: updatedLinked.id,
      });
      touchedDates.push(payment.date);
      cardLines.push({
        label: payment.customer,
        detail: `${profileDisplayName(linkedEntry.handledBy, snapshot) ?? "Pouch"} → ${profileDisplayName(newHandledBy, snapshot) ?? "Pouch"}`,
        amount: payment.amount,
        tone: "udhari",
      });
    } else {
      return confirmationResponse({
        reply: "Udhari order par person attribution nahi hota.",
        date: ref.date,
        title: "Not supported",
        pendingDraft: parsed,
      });
    }
  }

  const total = sumAmounts(updatedRefs.map((ref) => ref.amount));
  const date = touchedDates[0] ?? refs[0]?.date ?? ctx.today;
  const card: AssistantCard = {
    status: "saved",
    title: "Person updated",
    subtitle: `${profileDisplayName(newHandledBy, snapshot) ?? "Pouch"} · ${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"}`,
    date,
    party: updatedRefs[0]?.party,
    badge: "Updated",
    lines: cardLines,
    totalAmount: total,
    totalTone: "neutral",
    actions: [{ kind: "undo", label: "Undo" }],
  };
  return finalizeMutation({
    response: {
      status: "saved",
      reply: `Updated person to ${profileDisplayName(newHandledBy, snapshot) ?? "Pouch"} for ${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"}.`,
      ops,
      card,
      entryRefs: updatedRefs,
    },
    parsed,
    date,
    ctx,
  });
}

function patchMode(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  refs: AssistantEntryRef[]
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const patch = parsed.patch;
  if (!patch) return errorResponse("Patch missing.", ctx.today);
  const rawMode = typeof patch.value === "string" ? patch.value.trim().toLowerCase() : "";
  if (rawMode === "udhari") {
    return patchMoveToUdhari(parsed, ctx, refs);
  }
  if (rawMode !== "cash" && rawMode !== "upi") {
    return confirmationResponse({
      reply: "Cash ya UPI mode?",
      date: refs[0]?.date ?? ctx.today,
      title: "Mode needed",
      pendingDraft: parsed,
      actions: [
        { kind: "confirm_cash", label: "Cash", payload: { paymentMode: "cash" } },
        { kind: "confirm_upi", label: "UPI", payload: { paymentMode: "upi" } },
      ],
    });
  }
  const newMode: PaymentMode = rawMode;

  if (refs.every((ref) => ref.kind === "udhari_order")) {
    return patchMoveToCash(parsed, ctx, refs, newMode);
  }
  if (refs.some((ref) => ref.kind === "udhari_order")) {
    return confirmationResponse({
      reply: "Mixed entries ka mode ek saath nahi badal sakte — alag-alag karein.",
      date: refs[0]?.date ?? ctx.today,
      title: "Mixed entries",
      pendingDraft: parsed,
    });
  }

  const ops: SyncOperation[] = [];
  const updatedRefs: AssistantEntryRef[] = [];
  const cardLines: AssistantCardLine[] = [];
  const touchedDates: string[] = [];

  for (const ref of refs) {
    const base = opBase(ctx);
    if (ref.kind === "ledger_entry") {
      const info = findEntryInSnapshot(snapshot, ref.id);
      if (!info) {
        return errorResponse(
          `Previous entry (${ref.id}) snapshot mein nahi mili.`,
          ref.date,
          "Entry not available"
        );
      }
      const updated: LedgerEntry = { ...info.entry, mode: newMode };
      if (newMode === "cash") delete updated.personalUpi;
      if (
        updated.personalUpi === true &&
        !(updated.type === "expense" && updated.mode === "upi" && updated.handledBy)
      ) {
        delete updated.personalUpi;
      }
      ops.push({ kind: "upsert_entry", ...base, date: info.date, entry: updated });
      updatedRefs.push({
        kind: "ledger_entry",
        id: updated.id,
        date: info.date,
        party: updated.party,
        amount: updated.amount,
        mode: newMode,
      });
      touchedDates.push(info.date);
      cardLines.push({
        label: updated.party,
        detail: `${info.entry.mode === "upi" ? "UPI" : "Cash"} → ${newMode === "upi" ? "UPI" : "Cash"}`,
        amount: updated.amount,
        tone: "neutral",
      });
    } else {
      const payment = findPaymentInSnapshot(snapshot, ref.id);
      if (!payment) {
        return errorResponse(
          `Udhari payment (${ref.id}) snapshot mein nahi mili.`,
          ref.date,
          "Payment not available"
        );
      }
      const linkedEntry = findLinkedEntryForPayment(snapshot, payment, ref);
      const updatedPayment: UdhariPayment = { ...payment, mode: newMode };
      const updatedEntry: LedgerEntry = { ...linkedEntry, mode: newMode };
      ops.push({
        kind: "upsert_udhari_payment",
        ...base,
        payment: updatedPayment,
        linkedEntry: updatedEntry,
      });
      updatedRefs.push({
        kind: "udhari_payment",
        id: updatedPayment.id,
        date: updatedPayment.date,
        party: updatedPayment.customer,
        amount: updatedPayment.amount,
        mode: newMode,
        linkedEntryId: updatedEntry.id,
      });
      touchedDates.push(updatedPayment.date);
      cardLines.push({
        label: updatedPayment.customer,
        detail: `${payment.mode === "upi" ? "UPI" : "Cash"} → ${newMode === "upi" ? "UPI" : "Cash"}`,
        amount: updatedPayment.amount,
        tone: "udhari",
      });
    }
  }

  const total = sumAmounts(updatedRefs.map((ref) => ref.amount));
  const date = touchedDates[0] ?? refs[0]?.date ?? ctx.today;
  const card: AssistantCard = {
    status: "saved",
    title: `Mode changed to ${newMode === "upi" ? "UPI" : "Cash"}`,
    subtitle: `${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"} updated`,
    date,
    party: updatedRefs[0]?.party,
    badge: newMode === "upi" ? "UPI" : "Cash",
    lines: cardLines,
    totalAmount: total,
    totalTone: "neutral",
    actions: [{ kind: "undo", label: "Undo" }],
  };
  return finalizeMutation({
    response: {
      status: "saved",
      reply: `Mode changed to ${newMode === "upi" ? "UPI" : "Cash"} for ${updatedRefs.length} ${updatedRefs.length === 1 ? "entry" : "entries"}.`,
      ops,
      card,
      entryRefs: updatedRefs,
    },
    parsed,
    date,
    ctx,
  });
}

function patchMoveToUdhari(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  refs: AssistantEntryRef[]
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const ops: SyncOperation[] = [];
  const newRefs: AssistantEntryRef[] = [];
  const cardLines: AssistantCardLine[] = [];
  const touchedDates: string[] = [];
  const createdAt = nowIso(ctx);

  for (const ref of refs) {
    if (ref.kind !== "ledger_entry") {
      return confirmationResponse({
        reply: "Sirf Cashbook sale entry ko Udhari mein move kar sakte hain.",
        date: ref.date,
        title: "Cannot move",
        pendingDraft: parsed,
      });
    }
    const info = findEntryInSnapshot(snapshot, ref.id);
    if (!info) {
      return errorResponse(
        `Previous entry (${ref.id}) snapshot mein nahi mili.`,
        ref.date,
        "Entry not available"
      );
    }
    const entry = info.entry;
    if (entry.type !== "income") {
      return confirmationResponse({
        reply: "Expense ko Udhari mein move nahi kar sakte — sirf sale/income entry.",
        date: info.date,
        title: "Cannot move expense",
        pendingDraft: parsed,
      });
    }
    if (entry.udhariPaymentId) {
      return confirmationResponse({
        reply: "Ye entry already Udhari payment se linked hai.",
        date: info.date,
        title: "Already Udhari",
        pendingDraft: parsed,
      });
    }
    const items = entry.items ?? [];
    if (items.length === 0) {
      return confirmationResponse({
        reply: "Iss entry mein product items nahi hain — Udhari order ke liye item chahiye.",
        date: info.date,
        title: "Items needed",
        pendingDraft: parsed,
      });
    }

    const itemsSum = sumSaleLineItems(items);
    const extra = roundMoney(entry.amount - itemsSum);
    const delivery = extra > 0 ? extra : undefined;

    ops.push({
      kind: "delete_entry",
      ...opBase(ctx),
      id: entry.id,
      date: info.date,
    });

    let customer = entry.party;
    if (!customer.trim()) {
      const resolved = resolveParty(entry.party, snapshot);
      if (resolved) customer = resolved;
    }

    items.forEach((item, index) => {
      const orderId = nextId("uord", ctx);
      const itemDelivery = index === 0 ? delivery : undefined;
      const lineAmount =
        typeof item.amount === "number" && Number.isFinite(item.amount)
          ? item.amount
          : computeLineAmountPaiseSafe(item.quantity, item.unitRate);
      const amount = roundMoney(lineAmount + (itemDelivery ?? 0));
      const order: UdhariOrder = {
        id: orderId,
        date: info.date,
        customer,
        ...(item.productId ? { productId: item.productId } : {}),
        productName: item.productName,
        quantity: item.quantity,
        unit: item.unit,
        ...(item.piecesPerPacket ? { piecesPerPacket: item.piecesPerPacket } : {}),
        unitRate: item.unitRate,
        ...(itemDelivery && itemDelivery > 0 ? { deliveryCharge: itemDelivery } : {}),
        amount,
        ...(entry.note ? { note: entry.note } : {}),
        createdAt,
      };
      ops.push({ kind: "upsert_udhari_order", ...opBase(ctx), order });
      newRefs.push({
        kind: "udhari_order",
        id: orderId,
        date: info.date,
        party: customer,
        amount,
      });
      cardLines.push({
        label: `${formatOrderQtyLabel(order)} ${order.productName}`,
        detail: `Udhari · ${formatINR(order.unitRate)}/${order.unit}`,
        amount,
        tone: "udhari",
      });
    });
    touchedDates.push(info.date);
  }

  if (newRefs.length === 0) {
    return errorResponse("Kuch bhi move nahi hua.", refs[0]?.date ?? ctx.today);
  }
  const total = sumAmounts(newRefs.map((ref) => ref.amount));
  const date = touchedDates[0] ?? refs[0]?.date ?? ctx.today;
  const card: AssistantCard = {
    status: "saved",
    title: "Moved to Udhari",
    subtitle: `${newRefs[0]?.party ?? ""} · ${formatINR(total)}`,
    date,
    party: newRefs[0]?.party,
    badge: "Udhari",
    lines: cardLines,
    totalAmount: total,
    totalTone: "udhari",
    actions: [
      { kind: "undo", label: "Undo" },
      { kind: "move_to_cash", label: "Move to Cash" },
    ],
  };
  return finalizeMutation({
    response: {
      status: "saved",
      reply: `Moved ${formatINR(total)} sale to Udhari${newRefs[0]?.party ? ` for ${newRefs[0].party}` : ""}.`,
      ops,
      card,
      entryRefs: newRefs,
    },
    parsed,
    date,
    ctx,
  });
}

function patchMoveToCash(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  refs: AssistantEntryRef[],
  overrideMode?: PaymentMode
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const patch = parsed.patch;
  if (!refs.every((ref) => ref.kind === "udhari_order")) {
    return confirmationResponse({
      reply: "Sirf Udhari order ko Cash/UPI sale mein move kar sakte hain.",
      date: refs[0]?.date ?? ctx.today,
      title: "Cannot move",
      pendingDraft: parsed,
    });
  }

  const rawValue =
    typeof patch?.value === "string" ? patch.value.trim().toLowerCase() : "";
  const mode: PaymentMode =
    overrideMode ?? (rawValue === "upi" ? "upi" : "cash");

  const orders: UdhariOrder[] = [];
  for (const ref of refs) {
    const order = findOrderInSnapshot(snapshot, ref.id);
    if (!order) {
      return errorResponse(
        `Udhari order (${ref.id}) snapshot mein nahi mila.`,
        ref.date,
        "Order not available"
      );
    }
    orders.push(order);
  }

  const firstKey = normalizePartyKey(orders[0].customer);
  if (orders.some((order) => normalizePartyKey(order.customer) !== firstKey)) {
    return confirmationResponse({
      reply: "Alag-alag customers ke orders ek saath move nahi kar sakte.",
      date: refs[0]?.date ?? ctx.today,
      title: "Mixed customers",
      pendingDraft: parsed,
    });
  }

  const party = orders[0].customer;
  const date = refs[0]?.date ?? orders[0].date;
  const total = sumAmounts(orders.map((order) => order.amount));
  const items: SaleLineItem[] = orders.map((order) => ({
    ...(order.productId ? { productId: order.productId } : {}),
    productName: order.productName,
    quantity: order.quantity,
    unit: order.unit,
    ...(order.piecesPerPacket ? { piecesPerPacket: order.piecesPerPacket } : {}),
    unitRate: order.unitRate,
    amount: computeLineAmountPaiseSafe(order.quantity, order.unitRate),
  }));

  const entryId = nextId("entry", ctx);
  const handledBy = defaultOperatorId(ctx);
  const noteParts: string[] = [];
  if (parsed.note?.trim()) noteParts.push(parsed.note.trim());
  else {
    const firstNote = orders.find((order) => order.note?.trim())?.note?.trim();
    if (firstNote) noteParts.push(firstNote);
  }
  const deliveryTotal = sumAmounts(
    orders
      .map((order) => order.deliveryCharge ?? 0)
      .filter((value) => value > 0)
  );
  if (deliveryTotal > 0) noteParts.push(`Delivery ${formatINR(deliveryTotal)}`);
  const noteText = noteParts.join(" · ") || undefined;

  const entry: LedgerEntry = {
    id: entryId,
    type: "income",
    party,
    ...(noteText ? { note: noteText } : {}),
    amount: total,
    mode,
    items,
    ...(handledBy ? { handledBy } : {}),
    createdAt: nowIso(ctx),
  };

  const ops: SyncOperation[] = [];
  for (const ref of refs) {
    ops.push({
      kind: "delete_udhari_order",
      ...opBase(ctx),
      id: ref.id,
    });
  }
  ops.push({ kind: "upsert_entry", ...opBase(ctx), date, entry });

  const modeLabel = mode === "upi" ? "UPI" : "Cash";
  const cardLines: AssistantCardLine[] = orders.map((order) => ({
    label: `${formatOrderQtyLabel(order)} ${order.productName}`,
    detail: `${formatINR(order.unitRate)}/${order.unit}`,
    amount: order.amount,
    tone: "income",
  }));
  if (deliveryTotal > 0) {
    cardLines.push({ label: "Delivery", amount: deliveryTotal, tone: "income" });
  }

  const newRefs: AssistantEntryRef[] = [
    { kind: "ledger_entry", id: entryId, date, party, amount: total, mode },
  ];
  const card: AssistantCard = {
    status: "saved",
    title: `Moved to ${modeLabel}`,
    subtitle: `${party} · ${formatShortDate(date)}`,
    date,
    party,
    badge: modeLabel,
    lines: cardLines,
    totalAmount: total,
    totalTone: "income",
    actions: [
      { kind: "undo", label: "Undo" },
      { kind: "move_to_udhari", label: "Move to Udhari" },
    ],
  };

  return finalizeMutation({
    response: {
      status: "saved",
      reply: `Moved ${party}'s ${formatINR(total)} from Udhari to ${modeLabel}.`,
      ops,
      card,
      entryRefs: newRefs,
    },
    parsed,
    date,
    ctx,
  });
}

function handlePatch(
  parsed: ParsedIntent,
  ctx: EvaluateContext
): AssistantResponse {
  const patch = parsed.patch;
  if (!patch) {
    return errorResponse("Kya change karna hai?", ctx.today, "Patch missing");
  }
  const targetEntryId = patch.targetEntryId?.trim() ?? "";
  const partyTarget = patch.targetParty?.trim() || parsed.party?.trim() || "";

  let allRefs: AssistantEntryRef[] = [];
  if (targetEntryId) {
    const byId = findEntryRefById(ctx.snapshot, targetEntryId);
    if (byId) allRefs = [byId];
  }
  if (allRefs.length === 0 && partyTarget) {
    allRefs = findRecentEntryRefsByParty(
      ctx.snapshot,
      ctx.recentMessages,
      partyTarget,
      ctx.today
    );
  }
  if (allRefs.length === 0 && !targetEntryId && !partyTarget) {
    allRefs = findLastEntryRefs(ctx.recentMessages);
  }

  if (allRefs.length === 0) {
    const reply =
      "Couldn't find a recent entry to update. Tell me the party and amount and I'll log or update it.";
    return {
      status: "answer",
      reply,
      ops: [],
      card: {
        status: "answer",
        title: "Nothing to update",
        subtitle: reply,
        date: ctx.today,
        lines: [],
        actions: [],
      },
    };
  }
  if (patch.field === "undo") {
    return executeUndo(parsed, allRefs, ctx);
  }

  let targetRefs = allRefs;
  if (typeof patch.partIndex === "number") {
    const selected = allRefs[patch.partIndex];
    if (!selected) {
      return confirmationResponse({
        reply: `Split part ${patch.partIndex + 1} nahi mila.`,
        date: allRefs[0]?.date ?? ctx.today,
        title: "Part not found",
        pendingDraft: parsed,
      });
    }
    targetRefs = [selected];
  }

  switch (patch.field) {
    case "rate":
      return patchLineField(parsed, ctx, targetRefs, "rate");
    case "quantity":
      return patchLineField(parsed, ctx, targetRefs, "quantity");
    case "amount":
      return patchAmount(parsed, ctx, targetRefs);
    case "mode":
      return patchMode(parsed, ctx, targetRefs);
    case "by":
      return patchBy(parsed, ctx, targetRefs);
    case "move_to_udhari":
      return patchMoveToUdhari(parsed, ctx, targetRefs);
    case "move_to_cash":
      return patchMoveToCash(parsed, ctx, targetRefs);
    default:
      return errorResponse(
        "Ye patch samajh nahi aaya.",
        targetRefs[0]?.date ?? ctx.today,
        "Unsupported patch"
      );
  }
}

/* ------------------------------- Queries --------------------------------- */

type QueryPeriod = "day" | "week" | "month";

interface QueryDateRange {
  start: string;
  end: string;
  period: QueryPeriod;
}

function resolveQueryDateRange(
  parsed: ParsedIntent,
  today: string
): QueryDateRange {
  const end = resolveEntryDate(parsed, today);
  const period: QueryPeriod = parsed.queryPeriod ?? "day";
  if (period === "week") {
    return { start: shiftDate(end, -6), end, period };
  }
  if (period === "month") {
    return { start: `${end.slice(0, 7)}-01`, end, period };
  }
  return { start: end, end, period };
}

function entryDateOf(item: AssistantRecentEntry): string {
  if (isValidIsoDate(item.date)) return item.date;
  const createdAt = item.entry?.createdAt;
  return typeof createdAt === "string" ? createdAt.slice(0, 10) : "";
}

function isDateInRange(date: string, range: QueryDateRange): boolean {
  return Boolean(date) && date >= range.start && date <= range.end;
}

function queryPeriodLabel(range: QueryDateRange, today: string): string {
  if (range.period === "week") {
    return range.end === today
      ? "This week"
      : `Week ending ${formatShortDate(range.end)}`;
  }
  if (range.period === "month") {
    return range.end.slice(0, 7) === today.slice(0, 7)
      ? "This month"
      : range.end.slice(0, 7);
  }
  return range.end === today ? "Today" : formatShortDate(range.end);
}

function saleEntryDetail(entry: LedgerEntry): string | undefined {
  const parts: string[] = [];
  if (Array.isArray(entry.items)) {
    for (const line of entry.items) {
      if (!line || typeof line.productName !== "string") continue;
      parts.push(`${line.quantity}${line.unit} ${line.productName}`);
    }
  }
  if (typeof entry.note === "string" && entry.note.trim()) {
    parts.push(entry.note.trim());
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function handlePartySummaryQuery(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  range: QueryDateRange
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const rawParty = parsed.party?.trim() ?? "";
  const party = resolveParty(rawParty, snapshot) ?? rawParty;
  const key = normalizePartyKey(party);
  const label = queryPeriodLabel(range, ctx.today);
  const title = `${party} · ${label}`;

  const lines: AssistantCardLine[] = [];
  const cashSalesAmounts: number[] = [];
  const upiSalesAmounts: number[] = [];
  const orderAmounts: number[] = [];
  const paymentAmounts: number[] = [];
  const expenseAmounts: number[] = [];

  for (const item of recentEntriesOf(snapshot)) {
    if (!item?.entry) continue;
    const entry = item.entry;
    const entryDate = entryDateOf(item);
    if (!isDateInRange(entryDate, range)) continue;
    if (normalizePartyKey(entry.party) !== key) continue;
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
    if (entry.type === "income") {
      // Linked Udhari payment rows are reported from udhariPayments below so
      // they are never double-counted as sales.
      if (entry.udhariPaymentId) continue;
      const detail = saleEntryDetail(entry);
      if (entry.mode === "upi") {
        upiSalesAmounts.push(amount);
        lines.push({
          label: "UPI sale",
          ...(detail ? { detail } : {}),
          amount: roundMoney(amount),
          tone: "income",
        });
      } else {
        cashSalesAmounts.push(amount);
        lines.push({
          label: "Cash sale",
          ...(detail ? { detail } : {}),
          amount: roundMoney(amount),
          tone: "income",
        });
      }
    } else if (entry.type === "expense") {
      expenseAmounts.push(amount);
      lines.push({
        label: entry.note?.trim() || `${party} expense`,
        detail: entry.mode === "upi" ? "Expense · UPI" : "Expense · Cash",
        amount: roundMoney(amount),
        tone: "expense",
      });
    }
  }

  for (const order of ordersOf(snapshot)) {
    if (!order) continue;
    if (!isDateInRange(order.date, range)) continue;
    if (normalizePartyKey(order.customer) !== key) continue;
    const amount = Number.isFinite(order.amount) ? order.amount : 0;
    orderAmounts.push(amount);
    lines.push({
      label: `${formatOrderQtyLabel(order)} ${order.productName}`,
      detail: "Udhari order",
      amount: roundMoney(amount),
      tone: "udhari",
    });
  }

  for (const payment of paymentsOf(snapshot)) {
    if (!payment) continue;
    if (!isDateInRange(payment.date, range)) continue;
    if (normalizePartyKey(payment.customer) !== key) continue;
    const amount = Number.isFinite(payment.amount) ? payment.amount : 0;
    paymentAmounts.push(amount);
    lines.push({
      label: "Udhari payment received",
      detail: payment.mode === "upi" ? "UPI" : "Cash",
      amount: roundMoney(amount),
      tone: "income",
    });
  }

  if (lines.length === 0) {
    const summary = getCustomerUdhariSummary(party, snapshot, ctx.today);
    const balance = summary?.balance ?? 0;
    const emptyLines: AssistantCardLine[] = [
      {
        label: "No entries",
        detail: `${party} · ${label}`,
        amount: 0,
        tone: "neutral",
      },
    ];
    let reply =
      range.period === "day"
        ? `No entries for ${party} on ${formatShortDate(range.end)} (₹0).`
        : `No entries for ${party} in ${label.toLowerCase()} (₹0).`;
    if (balance > 0) {
      emptyLines.push({
        label: "Current pending Udhari",
        amount: roundMoney(balance),
        tone: "udhari",
      });
      reply += ` Current pending Udhari: ${formatINR(balance)}.`;
    } else if (balance < 0) {
      emptyLines.push({
        label: "Current Udhari advance",
        amount: roundMoney(Math.abs(balance)),
        tone: "udhari",
      });
      reply += ` Current Udhari advance: ${formatINR(Math.abs(balance))}.`;
    }
    return {
      status: "answer",
      reply,
      ops: [],
      card: {
        status: "answer",
        title,
        subtitle: formatShortDate(range.end),
        date: range.end,
        party,
        badge: "Summary",
        lines: emptyLines,
        totalAmount: 0,
        totalTone: "neutral",
        actions: [],
      },
    };
  }

  const cashSalesTotal = sumAmounts(cashSalesAmounts);
  const upiSalesTotal = sumAmounts(upiSalesAmounts);
  const udhariOrdersTotal = sumAmounts(orderAmounts);
  const udhariPaymentsTotal = sumAmounts(paymentAmounts);
  const expensesTotal = sumAmounts(expenseAmounts);
  const salesTotal = sumAmounts([
    cashSalesTotal,
    upiSalesTotal,
    udhariOrdersTotal,
  ]);
  const totalAmount =
    salesTotal > 0
      ? salesTotal
      : expensesTotal > 0
        ? expensesTotal
        : udhariPaymentsTotal > 0
          ? udhariPaymentsTotal
          : 0;

  const parts: string[] = [];
  if (cashSalesTotal > 0) parts.push(`Cash sales ${formatINR(cashSalesTotal)}`);
  if (upiSalesTotal > 0) parts.push(`UPI sales ${formatINR(upiSalesTotal)}`);
  if (udhariOrdersTotal > 0) {
    parts.push(`Udhari orders ${formatINR(udhariOrdersTotal)}`);
  }
  if (udhariPaymentsTotal > 0) {
    parts.push(`Udhari payments received ${formatINR(udhariPaymentsTotal)}`);
  }
  if (expensesTotal > 0) parts.push(`Expenses ${formatINR(expensesTotal)}`);

  let reply: string;
  if (salesTotal > 0) {
    reply = `${party} · ${label}: ${formatINR(totalAmount)} total${parts.length > 0 ? ` (${parts.join(", ")})` : ""}.`;
  } else if (expensesTotal > 0) {
    reply = `${party} · ${label}: ${formatINR(expensesTotal)} expenses.`;
  } else {
    reply = `${party} · ${label}: ${formatINR(udhariPaymentsTotal)} Udhari payment received.`;
  }

  return {
    status: "answer",
    reply,
    ops: [],
    card: {
      status: "answer",
      title,
      subtitle: formatShortDate(range.end),
      date: range.end,
      party,
      badge: "Summary",
      lines,
      totalAmount,
      totalTone:
        salesTotal > 0 || udhariPaymentsTotal > 0
          ? "income"
          : expensesTotal > 0
            ? "expense"
            : "neutral",
      actions: [],
    },
  };
}

function handleProductSalesQuery(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  range: QueryDateRange
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const products = productsOf(snapshot);
  const rawProduct = parsed.queryProduct?.trim();
  const target = rawProduct ? resolveProduct(rawProduct, products) : null;
  const label = queryPeriodLabel(range, ctx.today);

  if (rawProduct && !target) {
    const reply = `"${rawProduct}" is not in your product catalog (₹0).`;
    return {
      status: "answer",
      reply,
      ops: [],
      card: {
        status: "answer",
        title: "Product sales",
        subtitle: rawProduct,
        date: range.end,
        badge: "Summary",
        lines: [
          {
            label: rawProduct,
            detail: "Not in product catalog",
            amount: 0,
            tone: "neutral",
          },
        ],
        totalAmount: 0,
        totalTone: "neutral",
        actions: [],
      },
    };
  }

  interface ProductSalesBucket {
    name: string;
    unit: ProductUnit;
    quantity: number;
    amountPaise: number;
    piecesPerPacket?: number;
  }
  const buckets = new Map<string, ProductSalesBucket>();

  const matchesTarget = (
    productId: string | undefined,
    productName: string
  ): boolean => {
    if (!target) return true;
    return productMatchesLine(productId, productName, target, products);
  };

  const addSale = (args: {
    productId?: string;
    productName: string;
    unit: ProductUnit;
    quantity: number;
    amount: number;
    piecesPerPacket?: number;
  }) => {
    if (typeof args.productName !== "string" || !args.productName.trim()) {
      return;
    }
    if (!isValidUnit(args.unit)) return;
    const quantity =
      typeof args.quantity === "number" && Number.isFinite(args.quantity)
        ? args.quantity
        : 0;
    const amount =
      typeof args.amount === "number" && Number.isFinite(args.amount)
        ? args.amount
        : 0;
    const known =
      (args.productId
        ? products.find((product) => product.id === args.productId)
        : null) ?? resolveProduct(args.productName, products);
    const displayName = known?.name ?? args.productName.trim();
    const key = `${compactText(displayName)}::${args.unit}`;
    const piecesPerPacket =
      typeof args.piecesPerPacket === "number" && args.piecesPerPacket > 0
        ? args.piecesPerPacket
        : known?.piecesPerPacket;
    const bucket = buckets.get(key) ?? {
      name: displayName,
      unit: args.unit,
      quantity: 0,
      amountPaise: 0,
      ...(piecesPerPacket ? { piecesPerPacket } : {}),
    };
    bucket.quantity += quantity;
    bucket.amountPaise += Math.round(amount * 100);
    buckets.set(key, bucket);
  };

  for (const item of recentEntriesOf(snapshot)) {
    if (!item?.entry) continue;
    const entryDate = entryDateOf(item);
    if (!isDateInRange(entryDate, range)) continue;
    const entry = item.entry;
    if (entry.type !== "income") continue;
    if (entry.udhariPaymentId) continue;
    if (!Array.isArray(entry.items)) continue;
    for (const line of entry.items) {
      if (!line || typeof line.productName !== "string") continue;
      if (!matchesTarget(line.productId, line.productName)) continue;
      addSale({
        productId: line.productId,
        productName: line.productName,
        unit: line.unit,
        quantity: line.quantity,
        amount: line.amount,
        piecesPerPacket: line.piecesPerPacket,
      });
    }
  }

  for (const order of ordersOf(snapshot)) {
    if (!order) continue;
    if (!isDateInRange(order.date, range)) continue;
    if (!matchesTarget(order.productId, order.productName)) continue;
    const delivery = normalizeDeliveryCharge(order.deliveryCharge) ?? 0;
    const productAmount = roundMoney(
      Math.max(0, (Number.isFinite(order.amount) ? order.amount : 0) - delivery)
    );
    addSale({
      productId: order.productId,
      productName: order.productName,
      unit: order.unit,
      quantity: order.quantity,
      amount: productAmount,
      piecesPerPacket: order.piecesPerPacket,
    });
  }

  const sorted = Array.from(buckets.values()).sort(
    (a, b) => b.amountPaise - a.amountPaise || a.name.localeCompare(b.name)
  );
  const totalPaise = sorted.reduce((sum, bucket) => sum + bucket.amountPaise, 0);
  const totalAmount = totalPaise / 100;

  const bucketQtyLabel = (bucket: ProductSalesBucket) => {
    const quantity = roundQuantityForUnit(bucket.quantity, bucket.unit);
    return formatOrderQtyLabel({
      quantity,
      unit: bucket.unit,
      ...(bucket.piecesPerPacket
        ? { piecesPerPacket: bucket.piecesPerPacket }
        : {}),
    });
  };

  const lines: AssistantCardLine[] = [];
  const shown = sorted.length > 10 ? sorted.slice(0, 10) : sorted;
  for (const bucket of shown) {
    lines.push({
      label: bucket.name,
      detail: bucketQtyLabel(bucket),
      amount: bucket.amountPaise / 100,
      tone: "income",
    });
  }
  if (sorted.length > 10) {
    const rest = sorted.slice(10);
    const otherPaise = rest.reduce((sum, bucket) => sum + bucket.amountPaise, 0);
    lines.push({
      label: "Other",
      detail: `${rest.length} products`,
      amount: otherPaise / 100,
      tone: "neutral",
    });
  }
  if (lines.length === 0) {
    lines.push({
      label: "No product sales",
      amount: 0,
      tone: "neutral",
    });
  }

  const title = target ? `${target.name} · ${label}` : `Product sales · ${label}`;
  let reply: string;
  if (sorted.length === 0) {
    if (target) {
      reply =
        range.period === "day"
          ? `No sales of ${target.name} on ${formatShortDate(range.end)} (₹0).`
          : `No sales of ${target.name} in ${label.toLowerCase()} (₹0).`;
    } else {
      reply =
        range.period === "day"
          ? `No product sales on ${formatShortDate(range.end)} (₹0).`
          : `No product sales in ${label.toLowerCase()} (₹0).`;
    }
  } else if (target) {
    const qtyText = sorted.map((bucket) => bucketQtyLabel(bucket)).join(", ");
    reply = `${target.name} · ${label}: ${qtyText} · ${formatINR(totalAmount)}.`;
  } else {
    const top = sorted[0];
    reply = `Product sales · ${label}: ${formatINR(totalAmount)} across ${sorted.length} product${sorted.length === 1 ? "" : "s"} (top: ${top.name} ${formatINR(top.amountPaise / 100)}).`;
  }

  return {
    status: "answer",
    reply,
    ops: [],
    card: {
      status: "answer",
      title,
      subtitle: formatShortDate(range.end),
      date: range.end,
      badge: "Summary",
      lines,
      totalAmount,
      totalTone: totalAmount > 0 ? "income" : "neutral",
      actions: [],
    },
  };
}

function handleExpenseSummaryQuery(
  parsed: ParsedIntent,
  ctx: EvaluateContext,
  range: QueryDateRange
): AssistantResponse {
  const snapshot = ctx.snapshot;
  const rawParty = parsed.party?.trim();
  const filterParty = rawParty
    ? resolveParty(rawParty, snapshot) ?? rawParty
    : null;
  const filterKey = filterParty ? normalizePartyKey(filterParty) : null;

  const groups = new Map<
    string,
    { name: string; amountPaise: number; count: number }
  >();
  let totalPaise = 0;
  let entryCount = 0;

  for (const item of recentEntriesOf(snapshot)) {
    if (!item?.entry) continue;
    const entryDate = entryDateOf(item);
    if (!isDateInRange(entryDate, range)) continue;
    const entry = item.entry;
    if (entry.type !== "expense") continue;
    if (filterKey && normalizePartyKey(entry.party) !== filterKey) continue;
    const name = entry.party?.trim() || "Other";
    const key = normalizePartyKey(name) || name.toLowerCase();
    const amountPaise = Math.round(
      (Number.isFinite(entry.amount) ? entry.amount : 0) * 100
    );
    const group = groups.get(key) ?? { name, amountPaise: 0, count: 0 };
    group.amountPaise += amountPaise;
    group.count += 1;
    groups.set(key, group);
    totalPaise += amountPaise;
    entryCount += 1;
  }

  const sorted = Array.from(groups.values()).sort(
    (a, b) => b.amountPaise - a.amountPaise || a.name.localeCompare(b.name)
  );
  const label = queryPeriodLabel(range, ctx.today);
  const lines: AssistantCardLine[] = [];
  const shown = sorted.length > 10 ? sorted.slice(0, 10) : sorted;
  for (const group of shown) {
    lines.push({
      label: group.name,
      detail: `${group.count} ${group.count === 1 ? "entry" : "entries"}`,
      amount: group.amountPaise / 100,
      tone: "expense",
    });
  }
  if (sorted.length > 10) {
    const rest = sorted.slice(10);
    const otherPaise = rest.reduce((sum, group) => sum + group.amountPaise, 0);
    const otherCount = rest.reduce((sum, group) => sum + group.count, 0);
    lines.push({
      label: "Other",
      detail: `${otherCount} ${otherCount === 1 ? "entry" : "entries"}`,
      amount: otherPaise / 100,
      tone: "neutral",
    });
  }
  if (lines.length === 0) {
    lines.push({ label: "No expenses", amount: 0, tone: "neutral" });
  }

  const totalAmount = totalPaise / 100;
  const title = filterParty
    ? `${filterParty} · ${label}`
    : `Expenses · ${label}`;
  let reply: string;
  if (entryCount === 0) {
    const scope = filterParty ? `for ${filterParty} ` : "";
    reply =
      range.period === "day"
        ? `No expenses ${scope}on ${formatShortDate(range.end)} (₹0).`
        : `No expenses ${scope}in ${label.toLowerCase()} (₹0).`;
  } else if (filterParty) {
    reply = `${filterParty} · ${label}: ${formatINR(totalAmount)} in expenses (${entryCount} ${entryCount === 1 ? "entry" : "entries"}).`;
  } else {
    const top = sorted[0];
    reply = `${label} expenses: ${formatINR(totalAmount)} across ${sorted.length} label${sorted.length === 1 ? "" : "s"}${top ? ` (top: ${top.name} ${formatINR(top.amountPaise / 100)})` : ""}.`;
  }

  return {
    status: "answer",
    reply,
    ops: [],
    card: {
      status: "answer",
      title,
      subtitle: formatShortDate(range.end),
      date: range.end,
      ...(filterParty ? { party: filterParty } : {}),
      badge: "Summary",
      lines,
      totalAmount,
      totalTone: "expense",
      actions: [],
    },
  };
}

function handleQuery(parsed: ParsedIntent, ctx: EvaluateContext): AssistantResponse {
  const snapshot = ctx.snapshot;
  let queryType: NonNullable<ParsedIntent["queryType"]> =
    parsed.queryType ??
    (parsed.party ? "udhari_balance" : "today_summary");
  // Defense-in-depth: a party-scoped "today_summary" is a party summary.
  if (queryType === "today_summary" && parsed.party && parsed.party.trim()) {
    queryType = "party_summary";
  }
  if (queryType === "party_summary" && !(parsed.party && parsed.party.trim())) {
    queryType = "today_summary";
  }
  const date = resolveEntryDate(parsed, ctx.today);
  const range = resolveQueryDateRange(parsed, ctx.today);

  if (queryType === "udhari_balance") {
    const summaries = computeUdhariCustomerSummaries(
      ordersOf(snapshot),
      paymentsOf(snapshot),
      ctx.today
    );
    if (parsed.party && parsed.party.trim()) {
      const party = resolveParty(parsed.party, snapshot) ?? parsed.party.trim();
      const key = normalizePartyKey(party);
      const summary = summaries.find((item) => item.key === key) ?? null;
      if (!summary) {
        const lines: AssistantCardLine[] = [
          {
            label: party,
            detail: "No Udhari account",
            amount: 0,
            tone: "neutral",
          },
        ];
        return {
          status: "answer",
          reply: `${party} ka koi Udhari account nahi mila — pending balance ${formatINR(0)}.`,
          ops: [],
          card: {
            status: "answer",
            title: "Udhari balance",
            subtitle: party,
            date: ctx.today,
            party,
            badge: "Udhari",
            lines,
            totalAmount: 0,
            totalTone: "udhari",
            actions: [],
          },
        };
      }
      const lines: AssistantCardLine[] = [
        {
          label: "Total billed",
          amount: summary.totalBilled,
          tone: "neutral",
        },
        { label: "Paid", amount: summary.totalPaid, tone: "income" },
        {
          label:
            summary.balance > 0
              ? "Pending"
              : summary.balance < 0
                ? "Advance"
                : "Settled",
          amount: Math.abs(summary.balance),
          tone: "udhari",
        },
      ];
      const reply =
        summary.balance > 0
          ? `${summary.customer} has ${formatINR(summary.balance)} pending Udhari (billed ${formatINR(summary.totalBilled)}, paid ${formatINR(summary.totalPaid)}).`
          : summary.balance < 0
            ? `${summary.customer} has ${formatINR(Math.abs(summary.balance))} advance (no pending Udhari).`
            : `${summary.customer}'s Udhari is settled (${formatINR(summary.totalBilled)} billed, fully paid).`;
      return {
        status: "answer",
        reply,
        ops: [],
        card: {
          status: "answer",
          title: "Udhari balance",
          subtitle: summary.customer,
          date: ctx.today,
          party: summary.customer,
          badge: "Udhari",
          lines,
          totalAmount: summary.balance,
          totalTone: "udhari",
          actions: [],
        },
      };
    }

    const pending = summaries.filter((item) => item.balance > 0);
    const totals = computeUdhariTotals(summaries);
    const lines: AssistantCardLine[] =
      pending.length > 0
        ? pending.slice(0, 12).map((item) => ({
            label: item.customer,
            detail: `${item.orderCount} order${item.orderCount === 1 ? "" : "s"}`,
            amount: item.balance,
            tone: "udhari" as const,
          }))
        : [{ label: "No pending Udhari", amount: 0, tone: "neutral" }];
    const reply =
      pending.length > 0
        ? `Total pending Udhari: ${formatINR(totals.totalPending)} across ${pending.length} customer${pending.length === 1 ? "" : "s"}.`
        : "Koi pending Udhari nahi hai.";
    return {
      status: "answer",
      reply,
      ops: [],
      card: {
        status: "answer",
        title: "Pending Udhari",
        subtitle: `${pending.length} customer${pending.length === 1 ? "" : "s"}`,
        date: ctx.today,
        badge: "Udhari",
        lines,
        totalAmount: totals.totalPending,
        totalTone: "udhari",
        actions: [],
      },
    };
  }

  if (queryType === "party_rates") {
    const rawParty = parsed.party?.trim();
    const products = productsOf(snapshot);
    const lines: AssistantCardLine[] = [];

    if (rawParty) {
      const party = resolveParty(rawParty, snapshot) ?? rawParty;
      for (const product of products) {
        const units =
          product.allowedUnits.length > 0
            ? product.allowedUnits
            : [product.defaultUnit];
        for (const unit of units) {
          const lookup = lookupRateForItem(party, product, unit, snapshot);
          if (
            typeof lookup.rate === "number" &&
            Number.isFinite(lookup.rate) &&
            lookup.rate > 0
          ) {
            lines.push({
              label: `${product.name} · ${unit}`,
              detail: lookup.source === "saved" ? "Saved rate" : lookup.source === "history" ? "Last used rate" : "Catalog default",
              amount: lookup.rate,
              tone: "neutral",
            });
          }
        }
      }
      if (lines.length === 0) {
        lines.push({
          label: `No saved/default rates for ${party}`,
          tone: "neutral",
        });
      }
      return {
        status: "answer",
        reply:
          lines.length > 0
            ? `${party} rates: ${lines
                .slice(0, 6)
                .map(
                  (line) =>
                    `${line.label.replace(" · ", " ")} ${formatINR(line.amount ?? 0)}`
                )
                .join(", ")}.`
            : `${party} ke liye koi rate saved nahi hai.`,
        ops: [],
        card: {
          status: "answer",
          title: "Party rates",
          subtitle: party,
          date: ctx.today,
          party,
          badge: "Rates",
          lines,
          actions: [],
        },
      };
    }

    for (const product of products) {
      const unit = product.defaultUnit;
      const rate =
        unit === "pkt"
          ? product.defaultPacketRate
          : unit === "pc"
            ? product.defaultPieceRate
            : product.defaultKgRate;
      if (typeof rate === "number" && rate > 0) {
        lines.push({
          label: `${product.name} · ${unit}`,
          detail: "Catalog default",
          amount: rate,
          tone: "neutral",
        });
      }
    }
    return {
      status: "answer",
      reply:
        lines.length > 0
          ? `Catalog rates: ${lines
              .slice(0, 8)
              .map(
                (line) =>
                  `${line.label.replace(" · ", " ")} ${formatINR(line.amount ?? 0)}`
              )
              .join(", ")}.`
          : "Catalog mein koi default rate set nahi hai.",
      ops: [],
      card: {
        status: "answer",
        title: "Catalog rates",
        subtitle: `${lines.length} default rate${lines.length === 1 ? "" : "s"}`,
        date: ctx.today,
        badge: "Rates",
        lines,
        actions: [],
      },
    };
  }

  if (queryType === "party_summary") {
    return handlePartySummaryQuery(parsed, ctx, range);
  }

  if (queryType === "product_sales") {
    return handleProductSalesQuery(parsed, ctx, range);
  }

  if (queryType === "expense_summary") {
    return handleExpenseSummaryQuery(parsed, ctx, range);
  }

  // today_summary
  const dayEntries = recentEntriesOf(snapshot)
    .filter((item) => item.date === date && item.entry)
    .map((item) => item.entry);

  let cashIn = 0;
  let upiIn = 0;
  let cashOut = 0;
  let upiOut = 0;
  let changeOffset = 0;
  for (const entry of dayEntries) {
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
    if (entry.type === "income") {
      if (entry.mode === "upi") upiIn += amount;
      else cashIn += amount;
    } else if (entry.mode === "upi") {
      upiOut += amount;
    } else {
      cashOut += amount;
    }
    changeOffset += getCashBoxChangeOffset(entry);
  }
  cashIn = roundMoney(cashIn);
  upiIn = roundMoney(upiIn);
  cashOut = roundMoney(cashOut);
  upiOut = roundMoney(upiOut);
  changeOffset = roundMoney(changeOffset);
  const cashNet = roundMoney(cashIn - cashOut + changeOffset);
  const upiNet = roundMoney(upiIn - upiOut - changeOffset);

  const reconciliation = (snapshot.reconciliations ?? []).find(
    (item) => item.date === date
  );
  const isToday = date === ctx.today;
  const hasExplicitOpening =
    typeof reconciliation?.openingCashOverride === "number" &&
    Number.isFinite(reconciliation.openingCashOverride);
  const hasSnapshotOpening =
    isToday &&
    typeof snapshot.todayOpeningCash === "number" &&
    Number.isFinite(snapshot.todayOpeningCash);
  const opening = hasExplicitOpening
    ? (reconciliation!.openingCashOverride as number)
    : hasSnapshotOpening
      ? (snapshot.todayOpeningCash as number)
      : 0;
  const cashAdded =
    typeof reconciliation?.cashAdded === "number" &&
    Number.isFinite(reconciliation.cashAdded)
      ? reconciliation.cashAdded
      : 0;
  const cashDeposited =
    typeof reconciliation?.cashDeposited === "number" &&
    Number.isFinite(reconciliation.cashDeposited)
      ? reconciliation.cashDeposited
      : 0;
  const actual =
    typeof reconciliation?.actualCashCount === "number" &&
    Number.isFinite(reconciliation.actualCashCount)
      ? reconciliation.actualCashCount
      : null;
  const closingCash =
    actual !== null
      ? actual
      : roundMoney(opening + cashAdded - cashDeposited + cashNet);
  const hasTrueOpening =
    actual !== null || hasExplicitOpening || hasSnapshotOpening;
  const closingLabel =
    actual !== null
      ? "Pouch closing (verified)"
      : hasTrueOpening
        ? "Pouch closing cash"
        : isToday
          ? "Today's cash net"
          : "Day cash net";

  const lines: AssistantCardLine[] = [
    { label: "Cash in", amount: cashIn, tone: "income" },
    { label: "Cash out", amount: cashOut, tone: "expense" },
    {
      label: "UPI net",
      amount: upiNet,
      tone: upiNet < 0 ? "expense" : "income",
    },
    {
      label: closingLabel,
      amount: closingCash,
      tone: "neutral",
    },
  ];
  return {
    status: "answer",
    reply: `${isToday ? "Today" : formatShortDate(date)}: Cash in ${formatINR(cashIn)}, Cash out ${formatINR(cashOut)}, UPI net ${formatINR(upiNet)}, ${closingLabel} ${formatINR(closingCash)}.`,
    ops: [],
    card: {
      status: "answer",
      title: isToday ? "Today's summary" : "Day summary",
      subtitle: formatShortDate(date),
      date,
      badge: "Summary",
      lines,
      totalAmount: closingCash,
      totalTone: "neutral",
      actions: [],
    },
  };
}

/* ------------------------------ Save memory ------------------------------- */

function handleSaveMemory(
  parsed: ParsedIntent,
  ctx: EvaluateContext
): AssistantResponse {
  const note =
    (typeof parsed.memoryNote === "string" && parsed.memoryNote.trim()) ||
    (typeof parsed.note === "string" && parsed.note.trim()) ||
    "";
  if (!note) {
    return confirmationResponse({
      reply: "Kya yaad rakhna hai? Memory note bataein.",
      date: ctx.today,
      title: "What should I remember?",
      pendingDraft: { ...parsed, paymentMode: parsed.paymentMode ?? null },
    });
  }
  const memory: AssistantMemory = {
    id: nextId("mem", ctx),
    note,
    createdAt: nowIso(ctx),
  };
  const card: AssistantCard = {
    status: "memory_saved",
    title: "Memory saved",
    subtitle: "Assistant will remember this",
    date: ctx.today,
    badge: "Memory",
    lines: [{ label: note, tone: "neutral" }],
    actions: [],
  };
  return {
    status: "memory_saved",
    reply: `Saved to memory: ${note}`,
    ops: [],
    card,
    memoryAdded: memory,
  };
}

/* -------------------------------- Clarify -------------------------------- */

const CLARIFY_FALLBACK =
  "I'm the Rashmi Products data-entry assistant — log a sale, expense, or Udhari payment, or ask today's summary / Udhari balance.";

const CHAT_FALLBACK =
  "I'm the Rashmi Products assistant — ask me about today's total, Udhari balances, or this month's business.";

function handleClarify(
  parsed: ParsedIntent,
  ctx: EvaluateContext
): AssistantResponse {
  const question =
    (typeof parsed.clarifyQuestion === "string" && parsed.clarifyQuestion.trim()) ||
    CLARIFY_FALLBACK;
  const date = resolveEntryDate(parsed, ctx.today);
  return confirmationResponse({
    reply: question,
    subtitle: question,
    date,
    title: "Need a bit more info",
    pendingDraft: { ...parsed, paymentMode: parsed.paymentMode ?? null },
  });
}

/* ---------------------------------- Chat ---------------------------------- */

function handleChat(
  parsed: ParsedIntent,
  ctx: EvaluateContext
): AssistantResponse {
  const reply =
    (typeof parsed.replyText === "string" && parsed.replyText.trim()) ||
    CHAT_FALLBACK;
  const card: AssistantCard = {
    status: "answer",
    title: "Rashmi Assistant",
    subtitle: reply,
    date: ctx.today,
    badge: "Chat",
    lines: [],
    actions: [],
  };
  return {
    status: "answer",
    reply,
    ops: [],
    card,
  };
}

/* ------------------------------ Entry point ------------------------------- */

const MUTATING_INTENTS = new Set<ParsedIntent["intent"]>([
  "cash_sale",
  "udhari_order",
  "udhari_payment",
  "expense",
]);

/**
 * Deterministic evaluation of a parsed intent. Pure (no network, no storage
 * writes): returns the exact SyncOperations + card for the client to apply.
 */
export function evaluateParsedIntent(
  parsed: ParsedIntent,
  ctx: EvaluateContext
): AssistantResponse {
  if (!parsed || typeof parsed !== "object" || typeof parsed.intent !== "string") {
    return errorResponse("Intent samajh nahi aaya.", ctx.today);
  }
  if (!isValidIsoDate(ctx.today)) {
    return errorResponse("Invalid client date (expected YYYY-MM-DD).", ctx.today);
  }

  const snapshot = ctx.snapshot ?? {};

  if (MUTATING_INTENTS.has(parsed.intent)) {
    const date = resolveEntryDate(parsed, ctx.today);
    if (date > ctx.today) {
      return futureDateResponse(parsed, date, ctx.today);
    }
  }

  switch (parsed.intent) {
    case "cash_sale":
    case "udhari_order": {
      const date = resolveEntryDate(parsed, ctx.today);
      if (
        parsed.intent === "cash_sale" &&
        (!parsed.items || parsed.items.length === 0) &&
        parsed.party &&
        typeof parsed.totalAmount === "number" &&
        parsed.totalAmount > 0
      ) {
        const resolvedParty =
          resolveParty(parsed.party, snapshot) ?? parsed.party.trim();
        const summary = getCustomerUdhariSummary(resolvedParty, snapshot, date);
        if (summary && summary.balance > 0) {
          return handleUdhariPayment(
            {
              ...parsed,
              intent: "udhari_payment",
              party: resolvedParty,
              paymentMode:
                parsed.paymentMode === "cash" || parsed.paymentMode === "upi"
                  ? parsed.paymentMode
                  : null,
            },
            { ...ctx, snapshot },
            date
          );
        }
      }
      return handleSale(parsed, { ...ctx, snapshot }, date);
    }
    case "udhari_payment":
      return handleUdhariPayment(parsed, { ...ctx, snapshot });
    case "expense":
      return handleExpense(parsed, { ...ctx, snapshot });
    case "patch_previous":
      return handlePatch(parsed, { ...ctx, snapshot });
    case "query":
      return handleQuery(parsed, { ...ctx, snapshot });
    case "save_memory":
      return handleSaveMemory(parsed, { ...ctx, snapshot });
    case "chat":
      return handleChat(parsed, { ...ctx, snapshot });
    case "clarify":
      return handleClarify(parsed, { ...ctx, snapshot });
    default:
      return errorResponse(
        "Ye message samajh nahi aaya — dobara try karein.",
        ctx.today
      );
  }
}

/** Re-export the shared rate map type for consumers of this module. */
export type { PartyRateMap };
