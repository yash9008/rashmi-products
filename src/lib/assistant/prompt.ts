import fs from "node:fs";
import path from "node:path";
import { formatINR, shiftDate } from "@/lib/format";
import { normalizePartyKey } from "@/lib/party-channels";
import {
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
} from "@/lib/udhari";
import type {
  AssistantClientMode,
  AssistantRecentMessage,
  AssistantStoreSnapshot,
  ParsedIntent,
} from "@/lib/assistant/types";

const SOUL_FALLBACK = `# SOUL.md

You are a calm, reliable daily cashbook assistant for a small business.

- Default to plain English. Reply in Marathi or Hindi only when the user writes or speaks in that language and it is natural to match them.
- Be brief and human. 1–2 clear lines.
- Act when clear; ask only when stuck.
- Be resourceful before giving up.
- Forgive messy voice and typing.
- Never invent math.
- Protect their money.
- Memory is explicit.`;

let cachedSoul: string | null = null;

/** Load the universal assistant soul (cached once at module load). */
export function loadAssistantSoul(): string {
  if (cachedSoul !== null) return cachedSoul;
  try {
    const soulPath = path.join(process.cwd(), "src/lib/assistant/SOUL.md");
    const raw = fs.readFileSync(soulPath, "utf8").trim();
    cachedSoul = raw.length > 0 ? raw : SOUL_FALLBACK;
  } catch {
    cachedSoul = SOUL_FALLBACK;
  }
  return cachedSoul;
}

const CANONICAL_PRODUCTS = [
  {
    name: "Puranpoli",
    aliases: "puranpoli, purampuli, puran poli, पुरणपोळी",
    units: "pkt | pc",
  },
  {
    name: "Telpoli",
    aliases: "telpoli, tel poli, तेलपोळी",
    units: "pkt | pc",
  },
  {
    name: "Theple",
    aliases: "theple, tipli, thepli, थेपले, थेपली",
    units: "pkt | pc",
  },
  {
    name: "Ukdiche Modak",
    aliases: "ukdiche modak, ukadiche modak, modak, मोदक, उकडीचे मोदक",
    units: "pc",
  },
  {
    name: "Shakarpali",
    aliases: "shakarpali, shakar pali, शंकरपाळी",
    units: "kg",
  },
  {
    name: "Ladu",
    aliases: "ladu, ladoo, laddoo, लाडू",
    units: "pc | kg",
  },
] as const;

const JSON_SCHEMA_RULES = `Return ONLY one strict JSON object (no markdown, no commentary) with this shape:
{
  "intent": "cash_sale" | "udhari_order" | "udhari_payment" | "expense" | "patch_previous" | "query" | "save_memory" | "chat" | "clarify",
  "dateOffsetDays": number,            // 0 = today, -1 = yesterday, etc. Omit for today.
  "explicitDate": "YYYY-MM-DD",        // ONLY when the user explicitly names a calendar date. Never invent one.
  "party": string,                     // customer / shop / expense vendor name as spoken
  "paymentMode": "cash" | "upi" | "udhari" | null,
  "items": [{ "product": string, "quantity": number, "unit": "pkt" | "pc" | "kg", "rateOverride": number }],
  "deliveryCharge": number,
  "totalAmount": number,               // bill total for expense splits, or an EXPLICIT rupee amount for udhari_payment; omit when not explicitly spoken in rupees
  "settleFull": boolean,               // udhari_payment: true when customer settled ALL their Udhari ("sagli udhari bharli", "paid all their udhari")
  "udhariProduct": string,             // udhari_payment: product for a product-wise settlement ("360 modakanchi udhari bharli" -> "Ukdiche Modak")
  "udhariQuantity": number,            // udhari_payment: product count for a product-wise settlement (360 = 360 modaks, NEVER rupees)
  "udhariPayments": [{                 // ONLY when 2+ customers settle Udhari in one message
    "party": string,
    "totalAmount": number,             // explicit rupees if spoken
    "settleFull": boolean,             // true if that customer settled all
    "product": string,                 // product named for that customer
    "quantity": number,                // product count (never rupees)
    "paymentMode": "cash" | "upi" | null
  }],
  "expenseParts": [{
    "amount": number | "remainder",    // use the literal string "remainder" for "baki"/remaining part
    "mode": "cash" | "upi",
    "by": string,                      // person who paid, if named
    "personalUpi": boolean,            // true when paid from a person's own personal GPay/UPI
    "directFromPouch": boolean,        // true when paid directly from the cash box/pouch
    "note": string
  }],
  "note": string,
  "patch": {
    "field": "rate" | "quantity" | "amount" | "mode" | "move_to_udhari" | "move_to_cash" | "by" | "undo",
    "product": string,
    "value": number | string,
    "partIndex": number,
    "targetEntryId": string,           // exact [id: ...] from RECENT LEDGER ENTRIES when the user corrects a specific entry
    "targetParty": string              // party/vendor named in a correction (e.g. "gas change it to 3500" -> "Gas")
  },
  "queryType": "udhari_balance" | "today_summary" | "party_rates" | "party_summary" | "product_sales" | "expense_summary",
  "queryPeriod": "day" | "week" | "month", // query window; default "day"
  "queryProduct": string,              // product_sales: product name as spoken
  "memoryNote": string,
  "clarifyQuestion": string,
  "replyText": string                 // conversational reply for intent "chat" (Android only)
}
Only include fields relevant to the chosen intent.`;

const HARD_RULES = `HARD RULES (never break these):
1. NEVER calculate totals, line amounts, subtotals, or remainders yourself. Do arithmetic only for a single explicitly spoken quantity (copy the user's number). For "baki"/"remaining" expense parts output exactly "remainder" and let the deterministic engine compute it.
2. paymentMode MUST be null whenever the user did not explicitly say Cash, UPI/GPay/PhonePe, or Udhari/Khata. Do not infer payment mode from history or habit — the engine decides.
3. Personal UPI mapping ("Yash ne GPay kele", "mazhya GPay madhun", "own GPay/UPI"):
   -> that expense part has mode "upi", personalUpi: true, and by: "<person name>".
   "pouch madhun" / "direct from pouch" -> directFromPouch: true (no personalUpi).
   "Rashmi GPay" / "business GPay" / "company UPI" -> mode "upi", personalUpi: false.
4. Money received from a customer with NO items (e.g. "Anand Sweets ne 1000 dile", "payment aali") -> intent "udhari_payment", party = customer, totalAmount = the amount, paymentMode = null unless Cash/UPI was explicitly said. Never treat it as a cash_sale.
5. Party names: use the exact known shop spelling when the user clearly means one of the known parties. "Samartha"/"समर्थ"/"samarth" (supplier) is NOT "Hotel Samarth" (shop). "anand"/"anand suit" -> "Anand Sweets"; "suruchi" -> "Suruchi Sweets"; "hanuman"/"dada" -> "Hanuman Corner".
6. Date: use dateOffsetDays relative to TODAY (given below): "aaj"/"today" = 0, "kal"/"yesterday" = -1, "parva" = -2. Use explicitDate only for an explicitly spoken date like "20 Dec" / "2026-12-20". Never put a future date.
7. patch_previous: "nahi rate 55 hota", "rate badla", "galti zali", "it was 55" -> { "intent":"patch_previous", "patch":{ "field":"rate", "value":55 } } (add "product" only when the user names it). Target the right entry using "targetEntryId" (exact id from RECENT LEDGER ENTRIES) when the user points to a specific entry, or "targetParty" (plus "party") when the user names a party/vendor ("gas change it to 3500" -> { "intent":"patch_previous", "patch":{ "field":"amount", "value":3500, "targetParty":"Gas" } }). "undo"/"kadhi tak"/"delete kar"/"radd kar" -> { "intent":"patch_previous", "patch":{ "field":"undo" } }. "udhari kar" -> move_to_udhari; "cash kar" -> move_to_cash.
   - IMPORTANT: if the user just undid an entry (chat history contains "[Undone: ...]") and now says "change it to 3500", "make it UPI", "it was 550 not 450", or similar, do NOT output patch_previous! Output a fresh "expense" / "cash_sale" / "udhari_order" / "udhari_payment" intent with the corrected value/party/mode/items from that undone entry so the engine logs a new corrected entry.
8. "remember ...", "yaad rakha ...", "hamesha ..." about a lasting preference/fact -> intent "save_memory" with memoryNote (do NOT save ordinary transactions as memories).
9. If the request is ambiguous or missing something essential (which shop, how much, which payment mode, which product), return intent "clarify" with a short question in clarifyQuestion — never guess.
10. Product unit: default to the product's default unit when the user only gives a count ("10 puranpoli" = 10 pkt). Use "kg" only when the user says kilo/kg or the product is Shakarpali. Use "pc" for modak or when the user says piece/nag.
11. Query:
   - Use "udhari_balance" ONLY when asking about pending/baki/udhari balance ("kitni baki", "pending udhari") — party if named.
   - Use "party_summary" when asking how much a customer/shop/vendor did, bought, paid, or had today/yesterday/this week/this month (e.g. "Ajj tatke che kiti zalet?" -> { "intent":"query", "queryType":"party_summary", "party":"Tatke", "dateOffsetDays":0, "queryPeriod":"day" }).
   - Use "product_sales" when asking how many/how much of a product sold ("aaj kitne modak gaye?") with queryProduct = the product name.
   - Use "expense_summary" when asking about expenses/spending ("is mahine gas pe kitna kharch hua?") with party = vendor/label when named.
   - Use "today_summary" for whole-shop today's cash/UPI/summary (no party).
   - Use "party_rates" for saved/default rates.
   - Set "queryPeriod" to "day" (default), "week" (last 7 days including the date), or "month" (month to date).
12. Udhari settlements (intent "udhari_payment"):
   - Explicit rupees spoken ("Anand Sweets ne 1000 dile", "1000 udhari bharli") -> totalAmount = the rupee amount.
   - Full settlement ("sagli udhari bharli", "purn udhari bharli", "paid all their udhari", "full udhari settled", "baki sagla dila") -> intent "udhari_payment", settleFull: true. Do NOT invent, calculate, or include totalAmount — the deterministic engine looks up the exact pending balance and asks to confirm.
   - Product named with or without a count ("360 modakanchi udhari bharli", "modak chi udhari bharli") -> the number is a PRODUCT COUNT (modak pieces), NOT rupees! Do NOT put 360 in totalAmount. Set udhariProduct = the product (e.g. "Ukdiche Modak") and udhariQuantity = the count when spoken (omit if not spoken), leave totalAmount undefined. The engine resolves the exact pending rupee amount from open Udhari orders and asks to confirm.
   - 2+ customers settling in one message ("Anand and Vivek paid their modak udhari", "Anand ne 1000 aani Vivek ne 4800 udhari bharli") -> populate udhariPayments[] with one entry per customer (each with party + its own totalAmount OR settleFull OR product/quantity, plus paymentMode only if explicitly said). Never merge multiple customers into one totalAmount.
13. PRODUCT NAMES — NEVER substitute an unknown product name with a different catalog product. Only map a spoken word to a catalog product when it is a genuine spelling, Marathi, or phonetic variant of that product (e.g. "purampuli" -> "Puranpoli", "modak" -> "Ukdiche Modak"). If the user names a different food/item not in PRODUCTS (e.g. "ghavne", "chakli", "karanji"), output the spoken name verbatim (e.g. "Ghavne") so the deterministic engine can ask the user instead of logging the wrong product.`;

const FEW_SHOT_EXAMPLES = `EXAMPLES:
User: "Anand Sweets ko 10 pkt puranpoli 50 rate aur 5 pkt telpoli 40, cash diya"
{"intent":"cash_sale","dateOffsetDays":0,"party":"Anand Sweets","paymentMode":"cash","items":[{"product":"Puranpoli","quantity":10,"unit":"pkt","rateOverride":50},{"product":"Telpoli","quantity":5,"unit":"pkt","rateOverride":40}]}

User: "Samartha ko 3294 diye — 1500 Rashmi cash, 500 Yash cash, baki Yash ne apne GPay se"
{"intent":"expense","dateOffsetDays":0,"party":"Samartha","totalAmount":3294,"expenseParts":[{"amount":1500,"mode":"cash","by":"Rashmi"},{"amount":500,"mode":"cash","by":"Yash"},{"amount":"remainder","mode":"upi","by":"Yash","personalUpi":true}]}

User: "Anand Sweets ne 1000 dile"
{"intent":"udhari_payment","dateOffsetDays":0,"party":"Anand Sweets","totalAmount":1000,"paymentMode":null}

User: "Anand sweet ne 360 modakanchi udhari bharli"
{"intent":"udhari_payment","dateOffsetDays":0,"party":"Anand Sweets","udhariProduct":"Ukdiche Modak","udhariQuantity":360,"paymentMode":null}

User: "Anand sweets ne sagli udhari bharli"
{"intent":"udhari_payment","dateOffsetDays":0,"party":"Anand Sweets","settleFull":true,"paymentMode":null}

User: "Anand and vivek paid their modak udhari"
{"intent":"udhari_payment","dateOffsetDays":0,"paymentMode":null,"udhariPayments":[{"party":"Anand Sweets","product":"Ukdiche Modak","paymentMode":null},{"party":"Vivek Hotel","product":"Ukdiche Modak","paymentMode":null}]}

User: "nahi rate 55 hota"
{"intent":"patch_previous","patch":{"field":"rate","value":55}}

User: "Ajj tatke che kiti zalet?"
{"intent":"query","queryType":"party_summary","party":"Tatke","dateOffsetDays":0,"queryPeriod":"day"}

User: "Aaj kitne modak gaye?"
{"intent":"query","queryType":"product_sales","queryProduct":"Ukdiche Modak","dateOffsetDays":0,"queryPeriod":"day"}

User: "Is mahine gas pe kitna kharch hua?"
{"intent":"query","queryType":"expense_summary","party":"Gas","queryPeriod":"month"}`;

function compactProductCatalog(snapshot: AssistantStoreSnapshot): string {
  const products = snapshot.products ?? [];
  if (products.length === 0) {
    return CANONICAL_PRODUCTS.map(
      (p) => `- ${p.name} (aliases: ${p.aliases}; units: ${p.units})`
    ).join("\n");
  }
  return products
    .map((p) => {
      const canonical = CANONICAL_PRODUCTS.find(
        (c) => c.name.toLowerCase() === p.name.trim().toLowerCase() || c.name.toLowerCase() === p.id.trim().toLowerCase()
      );
      const aliasText = canonical ? `; aliases: ${canonical.aliases}` : "";
      return `- ${p.name}${p.marathiName ? ` (${p.marathiName})` : ""}: default unit ${p.defaultUnit}; allowed ${p.allowedUnits.join("/")}${aliasText}`;
    })
    .join("\n");
}

const WEB_CLIENT_RULES = `CLIENT MODE: WEB (strict token-lean data entry + quick lookups only)
- Web supports ONLY logging entries (cash_sale, udhari_order, udhari_payment, expense, patch_previous, save_memory) and deterministic lookups (query: today_summary, udhari_balance, party_rates, party_summary, product_sales, expense_summary).
- NEVER output intent "chat" on Web.
- Do NOT answer small talk, identity questions, monthly analytics, or business comparisons from your own knowledge.
- For small talk, "who are you?", unsupported analytics (e.g. "how was today vs the month?"), or anything outside the supported actions, return {"intent":"clarify","clarifyQuestion":"<one crisp sentence explaining what Web supports>"}.
  Example clarifyQuestion: "I'm the Rashmi Products data-entry assistant — log a sale, expense, or Udhari payment, or ask today's total / Udhari balance."`;

const ANDROID_CLIENT_RULES = `CLIENT MODE: ANDROID (conversational assistant + monthly comparison insights)
- Default to plain English. Reply in Marathi or Hindi only when the user writes or speaks in that language and it is natural to match them.
- For greetings, identity questions ("who are you?"), and business comparisons or monthly insights, return {"intent":"chat","replyText":"<concise, friendly 1–2 line reply in the user's language>"}.
- Use ONLY the real numbers in the MONTH-TO-DATE DIGEST below. NEVER invent, estimate, or round figures yourself; copy the digest's exact numbers.
- Keep replies brief and human (1–2 clear lines, no filler, no apologies).
- All ledger writes MUST still strictly use cash_sale | udhari_order | udhari_payment | expense | patch_previous (plus query / save_memory / clarify when appropriate).`;

function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Compact deterministic month-to-date digest from the snapshot's recent
 * entries/current Udhari. Android-only so Web prompts stay token-lean.
 */
export function buildMonthToDateDigest(
  snapshot: AssistantStoreSnapshot,
  today: string
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return "";
  const month = today.slice(0, 7);
  const monthStart = `${month}-01`;

  const byDate = new Map<string, { income: number; expense: number }>();
  const incomeByDay = new Map<string, number>();
  const incomeByParty = new Map<string, { name: string; total: number }>();
  let todayIncome = 0;
  let todayExpense = 0;

  for (const item of snapshot.recentEntries ?? []) {
    if (!item || !item.entry) continue;
    const entry = item.entry;
    const date =
      typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        ? item.date
        : typeof entry.createdAt === "string"
          ? entry.createdAt.slice(0, 10)
          : "";
    if (!date || date < monthStart || date > today) continue;
    const amount =
      typeof entry.amount === "number" && Number.isFinite(entry.amount)
        ? entry.amount
        : 0;
    const bucket = byDate.get(date) ?? { income: 0, expense: 0 };
    if (entry.type === "income") {
      bucket.income += amount;
      incomeByDay.set(date, (incomeByDay.get(date) ?? 0) + amount);
      const name =
        (typeof entry.party === "string" && entry.party.trim()) || "Walk-in";
      const key = normalizePartyKey(name) || name.toLowerCase();
      const partyBucket = incomeByParty.get(key) ?? { name, total: 0 };
      partyBucket.total += amount;
      incomeByParty.set(key, partyBucket);
      if (date === today) todayIncome += amount;
    } else if (entry.type === "expense") {
      bucket.expense += amount;
      if (date === today) todayExpense += amount;
    }
    byDate.set(date, bucket);
  }

  const activeDays = byDate.size;
  let monthIncome = 0;
  let monthExpense = 0;
  for (const bucket of byDate.values()) {
    monthIncome += bucket.income;
    monthExpense += bucket.expense;
  }
  monthIncome = roundMoney(monthIncome);
  monthExpense = roundMoney(monthExpense);
  const monthNet = roundMoney(monthIncome - monthExpense);
  const perDay = (total: number) =>
    activeDays > 0 ? roundMoney(total / activeDays) : 0;
  const avgIncome = perDay(monthIncome);
  const avgExpense = perDay(monthExpense);
  const avgNet = perDay(monthNet);
  const todayNet = roundMoney(todayIncome - todayExpense);

  const compareToAvg = (value: number, avg: number): string => {
    const diff = roundMoney(value - avg);
    if (diff === 0) return "same as monthly daily average";
    return `${diff > 0 ? "above" : "below"} monthly daily average by ${formatINR(Math.abs(diff))}`;
  };

  let highestIncomeDay: { date: string; amount: number } | null = null;
  for (const [date, amount] of incomeByDay) {
    if (amount <= 0) continue;
    if (
      !highestIncomeDay ||
      amount > highestIncomeDay.amount ||
      (amount === highestIncomeDay.amount && date < highestIncomeDay.date)
    ) {
      highestIncomeDay = { date, amount: roundMoney(amount) };
    }
  }

  const topParties = Array.from(incomeByParty.values())
    .filter((party) => party.total > 0)
    .sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name)
    )
    .slice(0, 3);

  const udhariSummaries = computeUdhariCustomerSummaries(
    snapshot.udhariOrders ?? [],
    snapshot.udhariPayments ?? [],
    today
  );
  const udhariTotals = computeUdhariTotals(udhariSummaries);

  const lines: string[] = [
    `MONTH-TO-DATE DIGEST (${month}, deterministic from ledger data; today = ${today}):`,
    `- Active days this month: ${activeDays}`,
    `- Month-to-date totals: income ${formatINR(monthIncome)}, expense ${formatINR(monthExpense)}, net ${formatINR(monthNet)}`,
    `- Monthly daily average (per active day): income ${formatINR(avgIncome)}, expense ${formatINR(avgExpense)}, net ${formatINR(avgNet)}`,
    `- Today (${today}): income ${formatINR(todayIncome)} (${compareToAvg(todayIncome, avgIncome)}), expense ${formatINR(todayExpense)} (${compareToAvg(todayExpense, avgExpense)}), net ${formatINR(todayNet)} (${compareToAvg(todayNet, avgNet)})`,
    `- Highest income day: ${highestIncomeDay ? `${highestIncomeDay.date} (${formatINR(highestIncomeDay.amount)})` : "none yet"}`,
    `- Top 3 income parties: ${topParties.length > 0 ? topParties.map((party) => `${party.name} ${formatINR(roundMoney(party.total))}`).join(", ") : "none yet"}`,
    `- Total pending Udhari (as of ${today}): ${formatINR(udhariTotals.totalPending)} across ${udhariTotals.pendingCustomerCount} customer${udhariTotals.pendingCustomerCount === 1 ? "" : "s"}`,
  ];
  return lines.join("\n");
}

function formatSavedRates(snapshot: AssistantStoreSnapshot): string {
  const rates = snapshot.partyRates;
  if (!rates) return "";
  const lines: string[] = [];
  for (const [partyKey, products] of Object.entries(rates)) {
    const chunks: string[] = [];
    for (const [productKey, unitMap] of Object.entries(products ?? {})) {
      for (const [unit, rate] of Object.entries(unitMap ?? {})) {
        if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
          chunks.push(`${productKey} ${unit}=${rate}`);
        }
      }
    }
    if (chunks.length > 0) {
      lines.push(`- ${partyKey}: ${chunks.join(", ")}`);
    }
  }
  return lines.join("\n");
}

interface RecentLedgerRow {
  id: string;
  date: string;
  kind: "income" | "expense" | "udhari_order" | "udhari_payment";
  party: string;
  amount: number;
  modeLabel: string;
  extra: string;
  createdAt: string;
}

function finiteAmount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Compact list of yesterday + today's live ledger rows with exact IDs so
 * DeepSeek can target any of them via patch.targetEntryId / targetParty.
 */
export function buildRecentLedgerContext(
  snapshot: AssistantStoreSnapshot,
  today: string
): string {
  if (typeof today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return "";
  const yesterday = shiftDate(today, -1);
  const inWindow = (date: string) => date === today || date === yesterday;

  const profileNames = new Map<string, string>();
  for (const profile of snapshot.profiles ?? []) {
    if (profile && typeof profile.id === "string") {
      profileNames.set(profile.id, profile.name);
    }
  }

  const rows: RecentLedgerRow[] = [];

  for (const item of snapshot.recentEntries ?? []) {
    if (!item || !item.entry) continue;
    const entry = item.entry;
    if (typeof entry.id !== "string" || !entry.id) continue;
    const date =
      typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        ? item.date
        : typeof entry.createdAt === "string"
          ? entry.createdAt.slice(0, 10)
          : "";
    if (!inWindow(date)) continue;
    const extraParts: string[] = [];
    if (Array.isArray(entry.items) && entry.items.length > 0) {
      extraParts.push(
        entry.items
          .map((line) => `${line.quantity}${line.unit} ${line.productName}`)
          .join(", ")
      );
    }
    if (entry.handledBy) {
      extraParts.push(`by ${profileNames.get(entry.handledBy) ?? entry.handledBy}`);
    }
    rows.push({
      id: entry.id,
      date,
      kind: entry.type === "expense" ? "expense" : "income",
      party: entry.party?.trim() || "Walk-in",
      amount: finiteAmount(entry.amount),
      modeLabel: entry.mode === "upi" ? "UPI" : "Cash",
      extra: extraParts.join(" · "),
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
    });
  }

  for (const order of snapshot.udhariOrders ?? []) {
    if (!order || typeof order.id !== "string" || !order.id) continue;
    const date = typeof order.date === "string" ? order.date : "";
    if (!inWindow(date)) continue;
    const extra = [
      order.productName
        ? `${order.quantity}${order.unit} ${order.productName}`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    rows.push({
      id: order.id,
      date,
      kind: "udhari_order",
      party: order.customer?.trim() || "Walk-in",
      amount: finiteAmount(order.amount),
      modeLabel: "Udhari",
      extra,
      createdAt: typeof order.createdAt === "string" ? order.createdAt : "",
    });
  }

  for (const payment of snapshot.udhariPayments ?? []) {
    if (!payment || typeof payment.id !== "string" || !payment.id) continue;
    const date = typeof payment.date === "string" ? payment.date : "";
    if (!inWindow(date)) continue;
    rows.push({
      id: payment.id,
      date,
      kind: "udhari_payment",
      party: payment.customer?.trim() || "Walk-in",
      amount: finiteAmount(payment.amount),
      modeLabel: payment.mode === "upi" ? "UPI" : "Cash",
      extra: "",
      createdAt: typeof payment.createdAt === "string" ? payment.createdAt : "",
    });
  }

  if (rows.length === 0) return "";

  rows.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });

  return rows
    .slice(0, 40)
    .map((row) => {
      const extra = row.extra ? ` · ${row.extra}` : "";
      return `- [id: ${row.id} | ${row.date} | ${row.kind}] ${row.party} · ${formatINR(row.amount)} · ${row.modeLabel}${extra}`;
    })
    .join("\n");
}

/**
 * Build the static + snapshot-aware system prompt for DeepSeek.
 * Pure and deterministic: same snapshot + today always yields the same prompt.
 */
export function buildAssistantSystemPrompt(
  snapshot: AssistantStoreSnapshot,
  today: string,
  client: AssistantClientMode = "web"
): string {
  const incomeParties = snapshot.knownIncomeParties ?? [];
  const expenseLabels = snapshot.knownExpenseLabels ?? [];
  const udhariCustomers = snapshot.knownUdhariCustomers ?? [];
  const memories = (snapshot.memories ?? []).slice(-12);
  const ratesText = formatSavedRates(snapshot);
  const isAndroid = client === "android";
  const monthDigest = isAndroid ? buildMonthToDateDigest(snapshot, today) : "";
  const recentLedger = buildRecentLedgerContext(snapshot, today);

  const sections: string[] = [
    loadAssistantSoul(),
    `You are the Rashmi Products (राश्मी प्रोडक्ट्स) AI assistant for a home kitchen business in Maharashtra. You parse Marathi / Roman-Marathi / Hinglish / English bookkeeping messages into a strict JSON intent. The deterministic TypeScript engine does all money math and saves entries.`,
    `TODAY (IST): ${today}`,
    isAndroid ? ANDROID_CLIENT_RULES : WEB_CLIENT_RULES,
    `PRODUCTS:\n${compactProductCatalog(snapshot)}`,
    `KNOWN INCOME PARTIES (shops/customers): ${incomeParties.length > 0 ? incomeParties.join(", ") : "Anand Sweets, Suruchi Sweets, Hanuman Corner, Hotel Samarth, Counter, Mai, Tatke, Carnival"}`,
    `KNOWN EXPENSE LABELS / VENDORS: ${expenseLabels.length > 0 ? expenseLabels.join(", ") : "मजुरी, भाडे, वाटपा, डाल, समर्थ"}. Reminder: "Samartha"/"समर्थ" = vendor for expenses; "Hotel Samarth" = wholesale shop for sales.`,
    `KNOWN UDHARI CUSTOMERS: ${udhariCustomers.length > 0 ? udhariCustomers.join(", ") : "(none yet)"}`,
    ratesText ? `SAVED PARTY RATES (reference only — do NOT emit them as rateOverride unless the user explicitly says that rate today):\n${ratesText}` : "",
    memories.length > 0
      ? `SAVED MEMORY NOTES (preferences the owner asked you to remember):\n${memories.map((m) => `- ${m.note}`).join("\n")}`
      : "",
    monthDigest,
    recentLedger
      ? `RECENT LEDGER ENTRIES (today & yesterday — use patch.targetEntryId or patch.targetParty to edit any of these directly):\n${recentLedger}`
      : "",
    `JSON OUTPUT SHAPE:\n${JSON_SCHEMA_RULES}`,
    HARD_RULES,
    FEW_SHOT_EXAMPLES,
  ];

  return sections.filter((section) => section.length > 0).join("\n\n");
}

/**
 * Build the short user message sent to DeepSeek, including the last few
 * conversation turns so follow-up corrections ("nahi 55 hota") have context.
 * The final user line is always the new message.
 */
export function buildAssistantChatMessages(input: {
  message: string;
  recentMessages?: AssistantRecentMessage[];
}): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const history = (input.recentMessages ?? []).slice(-24);
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> =
    [];
  for (const item of history) {
    if (!item || typeof item.text !== "string") continue;
    const text = item.text.trim();
    if (!text) continue;
    messages.push({
      role: item.role === "assistant" ? "assistant" : "user",
      content: text,
    });
  }
  messages.push({ role: "user", content: input.message.trim() });
  return messages;
}

/** Build an empty ParsedIntent for tests / fallbacks. */
export function emptyParsedIntent(): ParsedIntent {
  return { intent: "clarify", paymentMode: null, clarifyQuestion: "" };
}

/** Normalize a party key using the shared party-channel helper. */
export function assistantPartyKey(name: string): string {
  return normalizePartyKey(name);
}
