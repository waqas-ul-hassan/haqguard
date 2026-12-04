# HaqGuard (حق گارڈ) — Technical Architecture & Regulatory Specification

## 1. Problem Statement & SOFTCOM'27 Track Alignment

Between 2025 and 2026, millions of Pakistani residential electricity consumers faced steep tariff cliff shocks, `>30`-day meter-reading cycle distortion, abolished PTV fee overcharges, vacant-home average/detection billing, installment markup miscalculations, and subsidy phishing links. HaqGuard solves these failures client-side in a lightweight offline Progressive Web App across all three SOFTCOM'27 tracks:

1. **Theme 01 — Jugaad 2.0 (Zero-Hardware & Offline Resilience):**
   - Pure TypeScript deterministic regulatory engine (`@haqguard/core`) executing in integer **paisa** (`1 PKR = 100 paisa`) without server or AI dependency.
   - Weather-Adjusted Cooling Degree Days (`CDD`) forecasting requiring zero smart plugs or IoT sensors — only 12-month historical units and a single mid-month wall-meter reading.
   - Offline `@media print` A4 bilingual SDO counter packets and `.ics` Day-30 calendar reminders.
2. **Theme 02 — Agentic AI for Humanity (Primary Track):**
   - Neuro-symbolic browser workflow (`runHaqGuardAudit`) exposing a transparent 6-step **Tool-Use Trace**:
     `extract_bill_byok` -> `normalize_urdu_digits` -> `verify_wall_meter` -> `check_csm_prorata` -> `verify_nepra_sro279` -> `gate_human_approval`.
   - Optional perception layer (`gemini-3.1-flash-lite` via BYOK or Cloudflare Worker proxy with `thinkingConfig: { thinkingBudget: 0 }` and `maxOutputTokens: 2048`), paired with instant Zero-AI fallback.
   - Evidence-Gated Anti-Abuse complaint lock + mandatory native `<dialog>` Human Approval Gate (`inert` background + idempotent Dexie persistence).
3. **Theme 03 — Inclusion & Accessibility:**
   - **Simple Parent Mode (`والدین موڈ`)** presenting 3 giant WCAG-AAA cards.
   - Web Speech API (`ur-PK` / `en-US`) supporting spoken Roman Urdu (`"do sau aath"` -> `208`) and Urdu script (`"دو سو آٹھ"` -> `208`) via `parseSpokenUrduNumber()`, plus 1-tap voice read-aloud.
   - Strict RTL logical CSS (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`), `<bdi dir="ltr" class="num-ltr">` BiDi isolation for all numeric strings/references, and 21:1 Sunlight High-Contrast Mode.

---

## 2. Monorepo Architecture & Package Boundaries

```mermaid
flowchart TB
  subgraph Client["apps/web (@haqguard/web)"]
    UI["React 19 + Tailwind v4 Logical RTL UI"]
    STAMP["Canvas SHA-256 Photo Stamper"]
    GATE["Native <dialog> Human Approval Gate (inert)"]
    VAULT["Dexie.js IndexedDB Offline Vault"]
    PWA["vite-plugin-pwa (manifest.webmanifest + sw.js)"]
  end

  subgraph Core["packages/core (@haqguard/core — Pure ES2022)"]
    JSON["data/nepra-sro279-2026.json"]
    TARIFF["tariff.ts (Integer-Paisa Engine)"]
    CSM["csm.ts (9 CSM Nov 2025 Auditors)"]
    CDD["cdd.ts (CDD Fusion + 6m Cliff + Appliances)"]
    FW["firewall.ts (Anti-Abuse + 2nd Meter ROI)"]
    AGENT["agent.ts + seal.ts (Trace + FNV-1a Seal)"]
    PARSER["parser.ts + i18n.ts (Urdu/Roman-Urdu + EN/UR)"]
  end

  subgraph Edge["apps/worker (@haqguard/worker — CF Worker)"]
    PROXY["POST /api/extract & GET /api/health"]
    GUARDS["<=350KB Guard + Magic Bytes + Buffer.from + Rate Limit + Dedupe + CORS"]
  end

  UI --> AGENT
  UI --> CDD
  UI --> FW
  UI --> CSM
  GATE --> VAULT
  UI -- "Optional compressed <=340KB JPEG/PNG/WebP" --> PROXY
  PROXY --> GUARDS
  GUARDS --> CORE
```

### Strict Package Invariants
- **`packages/core`**: Audited by `scripts/verify-rtl.mjs` to ensure **zero** browser (`window`, `document`) or Node (`fs`, `path`) imports. All rates, surcharges, fee tiers, allowlisted domains, appliance wattages, and city baselines are read from `packages/core/data/nepra-sro279-2026.json` via Zod (`NepraRegulatoryDataSchema`).
- **`apps/web`**: Audited by `scripts/verify-rtl.mjs` to enforce **zero** physical directional Tailwind classes (`ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-[0-9]`, `right-[0-9]`). Workbox configures `navigateFallbackDenylist: [/^\/api\//]` so API requests are never hijacked by SPA offline fallback.
- **`apps/worker`**: Configured with `compatibility_flags = ["nodejs_compat"]`, `GEMINI_MODEL = "gemini-3.1-flash-lite"`, and `MAX_BODY_BYTES = "350000"`.

---

## 3. Official Regulatory Grounding & Compliance

### A. NEPRA S.R.O. 279(I)/2026 (Effective 12 February 2026)
All calculations execute in integer paisa inside `packages/core/src/tariff.ts`:

| Category | Eligibility | Energy Rate Structure | Fixed & FC Surcharge |
|---|---|---|---|
| **Lifeline** | `<=1 kW` 1-phase, 12-month max `<=100u` | Non-telescopic (`1-50u`: Rs `3.95/u`; `51-100u`: Rs `7.74/u`) | Fixed `Rs 0` (min `Rs 75` 1-ph); FC `Rs 0/u` |
| **Protected** | `<5 kW`, `<=200u` for 6 consecutive months | **Telescopic (1 previous slab benefit)**: `1-100u` @ Rs `10.54/u`; `101-200u` = first 100 @ Rs `10.54/u` + remainder @ Rs `13.01/u` | Fixed `Rs 200/kW` (`1-100u`), `Rs 300/kW` (`101-200u`); FC `Rs 0.43/u` |
| **Unprotected** | `<5 kW` all other domestic | **Non-telescopic (all units at reached band)**: `22.44`, `28.91`, `33.10`, `36.46`, `38.95`, `40.22`, `41.85`, `47.20` PKR/u | Fixed `275`, `300`, `350`, `400`, `500`, `675/kW`; FC `Rs 3.23/u` |
| **Time-of-Use (ToU)** | `>=5 kW` / 3-Phase | Peak `Rs 46.85/u`, Off-Peak `Rs 34.53/u` | Fixed `Rs 675/kW` on `max(50% load, MDI)`; FC `Rs 3.23/u` |

**Surcharges & Taxes:**
- Electricity Duty (`1.5%`), GST (`18%`), Sec 235 Income Tax (`7.5%` for Non-Filers when pre-tax subtotal `>= Rs 25,000`, `0%` for Filers), signed FPA & QTA (supporting negative credits such as `-1.9857 PKR/u`), PTV Fee (`Rs 0` since `2025-07-01`), and K-Electric MUCT (`<=100u`: `Rs 0`, `101-200u`: `Rs 20`, `201-300u`: `Rs 40`, `301-400u`: `Rs 100`, `Rs 0` in Cantonments).
- Supports all **14 utilities**: `IESCO`, `LESCO`, `PESCO`, `HAZECO` (`bill.pitc.com.pk/hazecobill` post-1 July 2025 Hazara split), `GEPCO`, `FESCO`, `MEPCO`, `HESCO`, `SEPCO`, `QESCO`, `TESCO`, `KE` (SMS `8119`, WhatsApp `923480000118`), `AJKED` (14–18 digit ref, non-PITC), and `WPD_GB` (non-PITC).

### B. 9 NEPRA Consumer Service Manual (Revised Nov 2025) Rule Auditors (`packages/core/src/csm.ts`)
1. **CSM 6.1.1.1 Pro-Rata `>30`-Day Trap:** Normalizes `units_30d = units * 30 / billingDays` (e.g., `218u / 35d = 186.9u` Protected) and scales slab thresholds proportionally to quantify unlawful slab-jump overcharges.
2. **Wall-Meter Inflation & 3-Way Rollover/MCO/Typo Disambiguator:** Flags `R_bill > R_meter + 2` kWh; when `curr < prev`, disambiguates 5/6-digit dial rollover (`10^d - prev + curr`), Mid-Month MCO 4-reading sums (`(oldFinal - oldPrev) + (newCurr - newInit)`), or clerk keystroke typo.
3. **CSM 4.3.6 Vacant / "SS" 0-Unit Detection Shield:** Audits unoccupied/SS detection arrears against statutory minimum charges (`Rs 75` 1-ph / `Rs 150` 3-ph) with a zero-gas/water + dated photo proof checklist.
4. **CSM 8.2.9 Tenant Disconnection Protection:** Documents the bar on disconnection while a written billing complaint is pending and enables filing without landlord CNIC.
5. **CSM 10.3.1(d) Bank Scroll / NayaPay / JazzCash PKT Cutoff:** Evaluates timestamps in `UTC+5` (PKT) against bank (`16:00 PKT`) and wallet (`22:00 PKT`) clearing windows, raising a blocking `"DO NOT DOUBLE-PAY"` alert and 72-hour SLA LPS waiver draft.
6. **CSM 6.8.2 & 6.8.4 Installment Markup Auditor:** Enforces `0%` markup on the 1st on-time installment, `14% p.a.` pro-rata (`principal * 0.14 * days / 365`) on remaining installments, flags flat-14% clerk overcharges, and checks for a computerized revised bill.
7. **CSM 8.5.3 Statutory RCO Fee Check:** Verifies statutory reconnection fee brackets (`<=5k: Rs 500`, `<=20k: Rs 800`, `<=100k: Rs 2,000`, `<=1M: Rs 4,000`, `>1M: Rs 10,000`) and enforces `Rs 0` when the meter was not removed under an ERO.
8. **2026 Subsidy QR / SMS Scam Verifier:** Strict URL host parsing allowlisting only `https://css.pitc.com.pk` and `https://ccms.pitc.com.pk`, rejecting userinfo `@` spoofing, URL shorteners, CNIC/OTP harvesting, and personal wallet demands.
9. **Solar Net-Billing (`S.R.O. 251(I)/2026` & `S.R.O. 547(I)/2026`) & 3-Phase ToU Guide:** Computes `max(50% load, MDI) * Rs 675/kW`, peak import vs off-peak export structure, and legacy grandfathering status when capacity is unmodified.

### C. PECA 2016 & Citizen Privacy Policy
- **Zero Scraping:** Never fetches or scrapes `bill.pitc.com.pk` or utility portals.
- **Zero Auto-Submission:** Escalation requires explicit citizen confirmation in `<dialog>` (`HumanApprovalDialog`), producing manual `sms:`, `mailto:`, `wa.me`, and A4 printable applications.
- **Zero PII Collection:** Never requests, parses, or stores CNIC numbers or OTPs; includes 1-tap `"Clear & Exit"` wipe clearing IndexedDB (`Dexie`) and Web Storage.

---

## 4. Mathematical Models (`cdd.ts` & `firewall.ts`)

### Weather-Adjusted CDD Manual-Meter Predictor
1. **Thermal Calibration (`calibrateHouseholdThermalModel`):**
   - `U_base = min(monthlyUnits_12)` (non-cooling floor).
   - `CDD_m = max(0, T_avg_m - 26) * 30` using city seasonal profile (`NEPRA_DATA.cddDefaults.cityClimateProfiles`) or live 16-day Open-Meteo temperatures.
   - `k_heat = sum(max(0, units_m - U_base)) / sum(CDD_m)`.
2. **Weather-Weighted Mid-Month Fusion (`predictMonthUnitsWithCdd`):**
   - Daily demand weight: `w_i = (U_base / N) + k_heat * max(0, T_avg_i - 26)`.
   - Given elapsed reading `elapsedUnits = R1 - R0` on day `dElapsed`:
     - `alpha = clamp(elapsedUnits / sum_{1..dElapsed}(w_i), 0.35, 2.5)`
     - `projectedTotalUnits = elapsedUnits + alpha * sum_{dElapsed+1..N}(w_i)`.
   - Unlike naive linear extrapolation `(elapsedUnits / dElapsed) * N`, late-month heatwaves accurately raise remaining projected units.
3. **6-Month Protected-Loss Penalty & Appliance Cut Simulator:**
   - Computes exact 6-month cumulative bill difference (`computeSixMonthProtectedCliff`) when crossing `200 -> 201u` strips Protected status for 6 consecutive months (`Rs 23,530+` over typical baselines).
   - Evaluates 6 Pakistani household appliances (`1.5T Inverter AC 1000W`, `Electric Iron 1000W`, `1 HP Water Motor 750W`, `Air Cooler 150W`, `Ceiling Fan 80W`, `LED Bulb 12W`) to determine if daily hour reductions restore `<=200u`.

### Evidence-Gated Anti-Abuse & Event 200-Unit Break-Even Firewall
- **Rule 7 Gate (`evaluateComplaintGate`):** If wall meter matches billed reading (`|R_bill - R_meter| <= 2`), `billingDays <= 30`, tariff math matches (`<= Rs 5` rounding), and no CSM/PTV/SS violations exist (or `isGenuineHomeEventSpike === true`), complaint generation is **locked** (`complaintLocked = true`).
- **Event Break-Even (`evaluateEventBreakEvenAndSecondMeterRoi`):** Compares 2-day event backup/load-shift cost (default `Rs 4,000`) against the 6-month Protected-loss penalty (`sixMonthCliffPenaltyPaisa - backupEventCostPaisa`).
- **2nd Legal Meter ROI (`Power Division Clarification June 2025 & CSM 2.8.2`):** Splits `combinedMonthlyUnits` across two legal meters (`floor(U/2)` and `ceil(U/2)`); when `ceil(U/2) <= 200`, both qualify for Protected rates, yielding monthly/annual savings and `paybackMonths = ceil(connectionCostPaisa / monthlySavingsPaisa)`.

---

## 5. Worker Edge Security & Verification

`apps/worker/src/index.ts` enforces:
- Anchored regex CORS allowlist (`http://localhost:*`, `http://127.0.0.1:*`, `https://*.pages.dev`) wrapped in top-level `try/catch` with `Vary: Origin`.
- Bounded payload read enforcing `Content-Length <= 350_000` (HTTP `413` on both header and streamed bytes).
- Strict binary magic-byte inspection (`JPEG`, `PNG`, `WebP` only -> HTTP `415` otherwise).
- `node:buffer` `Buffer.from(bytes).toString('base64')` conversion.
- Per-IP sliding-window rate limiter (`429`), optional Cloudflare Turnstile verification (`403`), and concurrent `X-Idempotency-Key` request deduplication.
- Gemini `gemini-3.1-flash-lite` REST call with `x-goog-api-key`, `maxOutputTokens: 2048`, `thinkingConfig: { thinkingBudget: 0 }`, strict `responseSchema`, 1-shot compact fallback on `finishReason === 'MAX_TOKENS'`, and Zod validation via `VisionExtractedBillSchema`.

---

## 6. Setup, Verification & Disclaimer

- Verify everything locally: `pnpm install && pnpm verify:all`.
- HaqGuard is provided strictly for citizen utility literacy and self-audit empowerment; verify official tariff filings directly with NEPRA (`nepra.org.pk`) before legal submissions.
