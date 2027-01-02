# Cross-Platform Money & Sync Parity Audit (Web TS ↔ Android Kotlin)

**Branch:** `feature/cross-platform-parity-suite`
**Audited Web engines:** `src/lib/{accounting,udhari,sync-merge,preorders,cash-profiles,prior-month-bag,party-channels,party-rates,change-given,format,storage}.ts` + `src/lib/server/sync-store.ts`
**Audited Android engines (read-only):** `rashmi-products-android/app/src/main/kotlin/com/rashmiproducts/tally/{domain/engine,domain/format,domain/model,domain/store,data/sync}/`
**Canonical golden-fixture suite:** `tests/parity/golden-fixtures.json` (**37 scenarios**, exact integer-paise assertions) executed by `src/lib/parity-fixtures.test.ts` (wired into `npm test`).

---

## Executive Summary

- **Strong baseline parity:** Core money equations (Cash Box carry-forward, Udhari hybrid 2-pass allocation, payment month attributions, month cohorts, delivery settlement / GPay change offset, 2-tier Shop/Direct rates, Pre-Order zero double-counting, and offline LWW settings sync) match 1:1 structurally across Web and Android.
- **5 Web TS bugs/edge cases fixed on this branch** — including a real cross-month MTD MoM accounting bug where a cross-month expense paid *after* the MTD comparison cutoff drove prior-month `earnedExpenses` negative.
- **6 Android-side drifts catalogued with exact `file:line` pointers** for morning patching — led by a **P1 ₹0.01 rounding drift** caused by `kotlin.math.round` (IEEE 754 banker's rounding / half-to-even) vs Web `Math.round` (half-up) in `LedgerFormat.kt`, `AccountingEngine.kt`, and `UdhariEngine.kt`, plus the matching **P1 MTD accrual exclusion bug** in `AccountingEngine.kt`.

---

## A. Verified 1:1 Invariants (Web TS ↔ Android Kotlin)

| Engine Pair | Verified Invariants | Golden Fixtures |
| --- | --- | --- |
| `accounting.ts` ↔ `AccountingEngine.kt` | Daily opening/closing carry-forward across `continuous`, `monthly-reset`, `daily-zero`, manual `openingCashOverride`, and `actualCashCount` override (`effectiveClosingCash` + `countVariance`). Cash Reconciliation Bridge identity (`opening + cashIn − cashOut + upiChangeReimbursed + cashAdded − cashDeposited + countVariance + monthReset + manualOpening === closing`). Earned income reverses *entry-walked* linked Udhari collections (`linkedUdhariCollectedThisMonth`) so orphan payments never subtract and cross-period links reverse only in the entry's period. `salesByParty` foots to `earnedIncome`; `earnedExpensesByLabel` foots to `earnedExpenses` with `"Paid in {Mon}"` / `"Paid in other months"` badges. Udhari Net Roll-Forward (`openingNet + billed − collected === closingNet`) holds across advance ↔ pending crossings. Closed-month `udhariCohortLive` freezes historical `totalOutstandingUdhari` while tracking live `clearedAfterPeriod`. | `accrual-01..05`, `cashbox-05`, `udhari-04..06` |
| `prior-month-bag.ts` ↔ `PriorMonthBag.kt` | Returns `null` in `daily-zero`, when no prior-month meaningful day exists, or when `effectiveClosingCash <= 0`. `monthly-reset` (`isSeparatePouch = true`) leaves `thisMonthPureCash = current.effectiveClosingCash`; `continuous` (`isSeparatePouch = false`) subtracts `priorBagAmount`. Leap Feb (`2024-02-29`) and non-leap Feb (`2027-02-28`) bounds match exactly. | `cashbox-01..04`, `cashbox-06` |
| `udhari.ts` ↔ `UdhariEngine.kt` | 2-pass allocation (targeted `orderId` first, overflow + untargeted + dangling `orderId` into chronological FIFO pool). Live payment month attributions (`sum(months) + advance === payment.amount` in integer paise) and Cashbook cues (`For Dec Udhari`, `For Dec & Jan Udhari`, `For Dec, Jan & Feb Udhari`, `For Oct–Jan Udhari (4 mos)`, `· ₹X advance`, `Udhari advance`, cross-year `Dec '26 & Dec '27`, boilerplate note stripping). Month cohorts (`billed − cleared === unpaid` in paise), `visiblePillMonths`, and `filterUdhariCustomersForView` cross-tab search. Yojak Bhide 3-branch parsing (`Maruti Mandir`, `Gokhale Naka`, `Congress Bhavan`), spelling variant canonicalization (`Yojak Bhidhe` → `Yojak Bhide`), `pickNextUnloggedBranch` wrap-around, Marathi WhatsApp bills (`month` with `शाखानिहाय:` branch subtotals, `since-cutoff`, `cycle`, `all`), and `udhariBillCutoffs` lifecycle (same-day timestamp split, manual date `9999-12-31T23:59:59.999Z`, auto-deactivation after zeroing). | `udhari-01..07`, `branch-01..02` |
| `cash-profiles.ts` ↔ `CashProfiles.kt` + `CashPocketEngine.kt` | `resolveChangeReimburseMode`: tagged handler defaults `"pouch"` unless `"upi"`; untagged Direct-from-Pouch (`handledBy = null`) forces `"pouch"` for cash change and `"upi"` for UPI change. `getCashBoxChangeOffset` adds UPI-reimbursed change to `cashDayNet` & `closingCash` and subtracts from `upiNet` so `cashDayNet + upiNet === dayNet`. `personalUpi` eligible strictly on UPI expenses with non-empty `handledBy`. Integer-paise `computePouchHandoff` / `computeCashPocketLines` (`net = cashIn − ownChangePouch − cashOut`; `personalUpiOut = upiReimbursedChange + personalUpiExpenses`), preserving unknown legacy profile IDs. `resolveEffectiveHandledBy` preserves explicit `null` (Pouch) even when an active profile is set. | `settlement-01..04` |
| `change-given.ts` ↔ `ChangeGiven.kt` | `computeChangeFromReceived` (half-up via `Math.round`, rejects non-finite, negative bill, `gave <= bill`). `getCustomerGaveQuickChips` exact Indian currency round-ups (₹500 multiples skip +₹100, `>= ₹1,000` adds next ₹1,000, `< 2` choices adds ₹1,000/₹2,000, max 3 sorted ascending). | `settlement-05` |
| `party-channels.ts` ↔ `PartyChannels.kt` | Exact 12 pre-seeded wholesale defaults (with `समर्थ` deliberately excluded → `direct`). Precedence: synthetic `Walk-in Cash` / `Walk-in UPI` locked `direct` → explicit `partyChannels` override → pre-seeded wholesale or Udhari customer → `direct`. `movePartyChannelOverride` lets target key win on rename conflict. | `rates-02` |
| `party-rates.ts` ↔ `PartyRates.kt` | Exact 5-level `resolvePartyProductRate` precedence: (1) saved `partyRates` → (2) `Counter` on `direct` channel with `direct*Rate` (beats stale wholesale history) → (3) latest `(date, createdAt)` history across Cashbook + Udhari → (4) `direct*Rate → default*Rate` for `direct`, `default*Rate` only for `wholesale` → (5) `none`. Paise-safe `computeLineAmount` (`Math.round((qtyMilli * ratePaise) / 1000) / 100`) matches 1:1. | `rates-01`, `rates-03` |
| `preorders.ts` ↔ `PreOrderEngine.kt` | `planPreOrderDelivery`: 100%-advance emits zero `ledgerEntry` and zero `udhariOrders` (zero double-counting); partial-advance Cash/UPI emits balance-only entry without `items` and clamps future dates to `todayISO`; zero-advance Udhari splits per-item attaching `deliveryCharge` to index `0` only; partial-advance Udhari emits a single `1 pc` balance order. `computePreOrderKpis` never counts Udhari balance as collected. `aggregateKitchenPrep` excludes cancelled/delivered and sums 3-decimal kg accurately. | `preorder-01..05` |
| `sync-merge.ts` ↔ `SyncMergeEngine.kt` | LWW conflict handling (`pendingTs > row.clientUpdatedAt` blocks stale remote delta), idempotent duplicate op replay, cross-day entry moves pruning empty source days, older-client settings omission preserving local `partyChannels` / `partyRates` / `udhariBillCutoffs` / `udhariBillingCycles` / `profiles`, explicit `{}` clears, explicit `null` clear semantics for settlement/`accrualMonth`/product rates, and `coalesceOutbox` rules (union for `partyChannels`, whole-map LWW for `partyRates` / `udhariBillCutoffs` / `udhariBillingCycles`, pre-order tombstone collapsing). | `sync-01..04` |

---

## B. Web TS Bugs Fixed on This Branch

1. **[P1 Money/P&L] Partial-month MTD MoM comparison subtracted out-of-window cross-month expenses (`src/lib/accounting.ts`)**
   - **Root cause:** When `computeMonthlyStatement` built `prevStatement` for a same-period MTD comparison (e.g., Jan 5 MTD comparing against Dec 1–5), `operatingExpenses` only summed `2026-12-01..2026-12-05`. However, `accrualExpensesExcluded` checked `paidYM === yearMonth && accrualMonth !== yearMonth` across *all* days in `store.days`. Any cross-month expense paid *after* Dec 5 (e.g., ₹30,000 Nov Rent paid on Dec 20) was subtracted from Dec 1–5's `operatingExpenses`, driving `prevStatement.earnedExpenses` negative (e.g., `₹10,000 − ₹30,000 = −₹20,000`) and creating a negative row in `earnedExpensesByLabel`.
   - **Fix:** Scoped `accrualExpensesExcluded` to `date >= normalizedStart && date <= normalizedEnd && accrualMonth !== yearMonth` (identical to `paidYM === yearMonth` for full months, exact for partial MTD windows) and removed the negative-bucket workaround in `earnedExpenseMap`.
   - **Regression fixture:** `accrual-04-mtd-mom-out-of-window-exclusion`.

2. **[P2 Sync] `upsert_product` did not strip explicit JSON `null` / negative rates sent by Android (`src/lib/sync-merge.ts`)**
   - **Root cause:** Android's `SyncWireJson.productToWireObject` sends explicit `null` for cleared rate fields (`directPacketRate: null`, etc.) so Supabase overwrites stale rates. Web's `applySyncOperationToStore` copied `{ ...op.product }` verbatim, leaving `null` properties on `ProductItem` until `normalizeStore` ran.
   - **Fix:** Added `normalizeProductForStore` in `src/lib/sync-merge.ts` (matching `normalizeProducts` and Android's `SyncMergeEngine.kt`) to strip `null`/non-finite/negative rates cleanly on both `upsert_product` and `stripProductMeta`.
   - **Regression fixture:** `sync-03-explicit-null-clear-semantics`.

3. **[P2 Sync] Piece (`"pc"`) Udhari orders retained stale `piecesPerPacket` in sync layer (`src/lib/sync-merge.ts`, `src/lib/server/sync-store.ts`)**
   - **Root cause:** `normalizeOrderForStore` (`sync-merge.ts`) and `upsert_udhari_order` (`sync-store.ts`) only stripped `piecesPerPacket` when `unit === "kg"`, whereas `storage.ts` and Android's `UdhariEngine.kt` strip it whenever `unit !== "pkt"`.
   - **Fix:** Changed both guards to `unit !== "pkt"`.
   - **Regression fixture:** `sync-03-explicit-null-clear-semantics`.

4. **[P3 Parity] `resolvePartyChannel` / `resolvePreOrderChannel` missed unnormalized `partyChannels` keys (`src/lib/party-channels.ts`, `src/lib/preorders.ts`)**
   - **Root cause:** Android normalizes `partyChannels` keys on lookup, whereas Web did direct `partyChannels?.[key]` lookup (missing if a caller passed `{ "Anand Sweets": "direct" }`).
   - **Fix:** Added O(1)-fast-path `lookupPartyChannelOverride` helper with normalized scan fallback.
   - **Regression fixtures:** `rates-02-party-channel-resolution-and-override-precedence`, `preorder-05-kitchen-prep-and-channel-kpis`.

5. **[P3 WhatsApp Bill] Whitespace-only payment note rendered `" —    "` in Marathi bill (`src/lib/udhari.ts`)**
   - **Root cause:** `buildUdhariBillEventLines` checked truthiness (`p.note ? ...`) instead of trimming like Android (`!p.note.isNullOrBlank()`).
   - **Fix:** Trimmed `p.note` before appending to the payment line.
   - **Regression fixture:** `branch-01-yojak-bhide-3-branches-and-whatsapp-bill`.

---

## C. Android-Side Drift Findings (Read-Only Audit — Patch in `rashmi-products-android`)

All file paths below are relative to `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/src/main/kotlin/com/rashmiproducts/tally/`.

### P1 — Money & Accounting Drift (Fix First)

1. **Banker's Rounding (`kotlin.math.round`) vs Half-Up (`Math.round`) causes ₹0.01 & 0.1% divergence**
   - **Locations:**
     - `domain/format/LedgerFormat.kt:15` — `roundMoney`: `kotlin.math.round(value * 100.0) / 100.0`
     - `domain/engine/AccountingEngine.kt:40` (`toPaise`), `:147` (`upiChangeReimbursedPaise`), `:238` (`computePercentDelta`), `:299` (`sharePercent`), `:620` (`profitMarginPercent`), `:862` (`earnedProfitMarginPercent`)
     - `domain/engine/UdhariEngine.kt:882` (`toPaise`), `:1022` (`clearedPercent`), `:1960`, `:1970`, `:2020` (`round(...)`)
   - **Concrete failure:** On JVM, `kotlin.math.round(Double)` delegates to `Math.rint` (IEEE 754 round-half-to-even), whereas Web JS `Math.round` (and Android's own `PartyRates.kt:30`, `ChangeGiven.kt:23`, `CashPocketEngine.kt:67`) uses round-half-toward-+∞ (`java.lang.Math.round` / `roundToLong`).
     - `computeUdhariOrderAmount(0.25, 100.10)` = `25.025` → **Web `₹25.03`**, **Android `₹25.02`** (₹0.01 drift — tested in fixture `udhari-07-paise-rounding-and-fractional-kg-delivery`!).
     - `roundMoney(0.005)` → **Web `₹0.01`**, **Android `₹0.00`**.
     - `clearedPercent` for `1 / 200` (`0.5%`) → **Web `1%`**, **Android `0%`**.
   - **Patch:** Replace `kotlin.math.round(x)` with `Math.round(x)` (or `x.roundToLong()`) across all listed sites so `roundMoney` and `toPaise` match Web `Math.round` identically.

2. **Partial-month MTD MoM `accrualExpensesExcluded` bug (same as Web Bug #1)**
   - **Locations:** `domain/engine/AccountingEngine.kt:794` and `:818-855`
   - **Concrete failure:** Same as Web Bug #1 above — when `computeMonthlyStatement` builds `prevStatement` for a partial MTD window (`2026-12-01..2026-12-05`), a cross-month expense paid on `2026-12-20` with `accrualMonth = "2026-11"` is subtracted from `prevStatement.operatingExpenses`, driving `prevStatement.earnedExpenses` negative (fixture `accrual-04-mtd-mom-out-of-window-exclusion`).
   - **Patch:** Change line 794 from `if (paidYM == yearMonth && accrualMonth != yearMonth)` to `if (date >= normalizedStart && date <= normalizedEnd && accrualMonth != yearMonth)` and remove the `handledExcludedIds` negative-bucket loop at lines 818–855.

### P2 — Allocation, Bill & Range Parity Drift

3. **Missing `.trim()` on `payment.orderId` in Pass 1 of `computeUdhariCustomerSummaries`**
   - **Location:** `domain/engine/UdhariEngine.kt:439`
   - **Concrete failure:** Uses `val targetId = payment.orderId?.takeIf { it.isNotBlank() }` without `.trim()`, while `computeUdhariPaymentMonthAttributions` (`UdhariEngine.kt:629`) and Web `udhari.ts:744` both `.trim()`. A whitespace-padded `orderId` (e.g. `"  ord-2  "`) misses the target order in Android's customer timeline allocation (falling back to FIFO) while matching it in month attribution (fixture `udhari-02-dangling-and-whitespace-orderid`).
   - **Patch:** Change line 439 to `val targetId = payment.orderId?.trim()?.takeIf { it.isNotEmpty() }`.

4. **Fractional `kg` quantities truncated to 2 decimals in Marathi WhatsApp bills and `formatOrderQtyLabel`**
   - **Locations:** `domain/format/LedgerFormat.kt:215-223` (`formatQuantityNumber`), called by `domain/engine/UdhariEngine.kt:317,322,1716,1720`
   - **Concrete failure:** `formatQuantityNumber` calls `roundMoney(qty)` (2 decimal places + banker's rounding). A `0.125 kg` (`125g`) Shakarpali order prints `"0.125 किलो"` / `"0.125 kg"` on Web, but `"0.12 किलो"` / `"0.12 kg"` on Android (`0.375 kg` → `"0.38 किलो"`).
   - **Patch:** Round to 3 decimal places using `Math.round(qty * 1000.0) / 1000.0` (matching `PartyRates.kt:541` `formatSaleQuantity`).

5. **`getDateRange` capped at 366 days instead of 3,660 days**
   - **Location:** `domain/format/LedgerFormat.kt:144`
   - **Concrete failure:** `while (!cursor.isAfter(end) && guard < 366)` silently truncates custom period statements spanning >1 year, whereas Web `format.ts:138` supports up to `3660` days (~10 years).
   - **Patch:** Increase guard to `3660`.

### P3 — Edge-Case & Sync Hardening

6. **Minor string/sync alignment items**
   - `domain/engine/AccountingEngine.kt:568,749`: Checks `entry.udhariPaymentId == null` instead of `entry.udhariPaymentId.isNullOrBlank()` (Web treats `""` as unlinked).
   - `data/sync/SyncMergeEngine.kt:156-169`: `ReplaceStore` preserves `preOrders` and `udhariBillingCycles` when omitted by older backups, but does not preserve `profiles` when omitted (Web `sync-merge.ts:648` preserves `profiles` as well).
   - `domain/engine/AccountingEngine.kt:318` / `domain/engine/UdhariEngine.kt:510,1112,2252`: Tie-break sorting on identical totals/dates uses UTF-16 code-point `compareTo` (`"B"` < `"a"`) vs Web `localeCompare` (`"a"` < `"B"`). Purely cosmetic tie-break order; no monetary impact.
   - *(Note on Web `sync-store.ts:163`)*: `mapSettingsRow` omits `partyChannels` when empty (`{}`), whereas `partyRates`, `udhariBillCutoffs`, and `udhariBillingCycles` emit `{}` when explicitly cleared. Because UI flips `"wholesale" <-> "direct"` rather than deleting keys, this doesn't trigger in normal use, but is noted for future cleanup.

---

## D. Next Step for Android Morning Sync

Copy `tests/parity/golden-fixtures.json` into Android `app/src/test/resources/parity/golden-fixtures.json` (or read it from a shared path), add a JUnit runner mirroring `src/lib/parity-fixtures.test.ts`, and apply the 2 P1 + 3 P2 Android patches above so both platforms lock onto the exact same 37 canonical integer-paise fixtures.
