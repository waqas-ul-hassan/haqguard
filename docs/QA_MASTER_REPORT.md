# HaqGuard (حق گارڈ) — QA Master Report & Verification Gate

**Project:** HaqGuard — Offline-first, bilingual (English + Urdu RTL) NEPRA electricity bill auditor, weather-adjusted unit-cliff shield, and citizen escalation toolkit for **SOFTCOM'27 (ACM GIKI)**  
**Regulatory Baseline:** NEPRA `S.R.O. 279(I)/2026` (effective 12 Feb 2026) & NEPRA Consumer Service Manual (CSM Nov 2025)  
**Tariff Data Source:** [`packages/core/data/nepra-sro279-2026.json`](../packages/core/data/nepra-sro279-2026.json)

---

## 1. Mandatory 5-Gate Verification Matrix (`pnpm verify:all`)

All 5 gates executed in a single uninterrupted run from repository root and exited `0`:

| Gate | Command | Result | Observed Output |
|---|---|---|---|
| **1. TypeScript Strict** | `pnpm -r exec tsc --noEmit` | **PASS (0 errors)** | Zero type errors across `@haqguard/core`, `@haqguard/web`, and `@haqguard/worker` (`@ts-ignore`: 0, `as any`: 0). |
| **2. RTL & Pure-Core Guard** | `node scripts/verify-rtl.mjs --rtl` | **PASS** | `0` physical directional classes (`ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-[0-9]`, `right-[0-9]`) in `apps/web/src`; `0` browser/Node imports in `packages/core/src`. |
| **3. Vitest Suite** | `pnpm -r test -- --run` | **PASS (116/116)** | `23` test files, `116` tests passed, `0` skipped (`@haqguard/core`: 11 files / 52 tests; `@haqguard/web`: 10 files / 51 tests; `@haqguard/worker`: 2 files / 13 tests). |
| **4. PWA Build & Manifest** | `pnpm --filter web build && node scripts/verify-rtl.mjs --pwa` | **PASS** | Vite 8.4.1 built `dist/index.html` (`1.25 kB`), `dist/assets/index-*.css` (`49.99 kB` / `10.18 kB` gzip), `dist/assets/index-*.js` (`977.03 kB` / `298.67 kB` gzip); PWA v2.0.0 `generateSW` precached `12` entries (`1010.25 KiB`); `dist/manifest.webmanifest` and `dist/sw.js` verified. |
| **5. Cloudflare Worker Dry-Run** | `pnpm --filter worker exec wrangler deploy --dry-run --outdir dist-check` | **PASS** | `wrangler 4.171.0` dry-run exited `0`; Total Upload `879.27 KiB` (`144.30 KiB` gzip); bindings `env.GEMINI_MODEL = "gemini-3.1-flash-lite"`, `env.MAX_BODY_BYTES = "350000"`. |

---

## 2. Feature Inventory

- **Deterministic NEPRA `S.R.O. 279(I)/2026` Engine (`@haqguard/core`):** Integer-paisa (`1 PKR = 100 paisa`) non-telescopic domestic (<5 kW) and Lifeline tariff math, Protected (<=200 units for 6 consecutive months) 1-previous-slab benefit, ToU (>=5 kW) flat Rs 46.85 Peak / Rs 34.53 Off-Peak + Rs 675/kW fixed charge on `max(50% load, MDI)`, and 9 CSM Nov 2025 auditors.
- **Neuro-Symbolic 6-Step Agent (`packages/core/src/agent.ts`):** Emits inspectable `TraceStep[]` (`extract_bill_byok` -> `normalize_urdu_digits` -> `verify_wall_meter` -> `check_csm_prorata` -> `verify_nepra_sro279` -> `gate_human_approval`) with `performance.now()` timings, `ruleRefs`, `AI_RAW` vs `USER_EDITED` field provenance, and live `BillComparisonDiff`.
- **Weather-Adjusted CDD Shield & Appliance Lab (`packages/core/src/cdd.ts`, `CddShieldView.tsx`):** 12 Pakistani cities with Open-Meteo `4s` fetch + 6h cache and `offline-seasonal` fallback, heatwave detection, interactive SVG 6-month protected-loss penalty chart (`Rs 23,530–25,409`), 7-appliance cut simulator + 1-Click Rescue `<= 200 kWh`, and RFC 5545 `.ics` calendar export.
- **Event Break-Even & 2nd Legal Meter ROI (`packages/core/src/firewall.ts`, `EventFirewallView.tsx`):** Evidence-gated anti-abuse lock when wall meter matches bill and `days <= 30`, 2-day backup vs 6-month cliff-loss comparator, and `CSM 2.8.2(a)` 4-point 2nd legal meter eligibility + 24-month payback timeline.
- **2026 Solar Comparator & CSM Tools (`packages/core/src/csm.ts`, `CsmToolsView.tsx`):** Side-by-side 2026 Net-Billing (`S.R.O. 251(I)/2026`) vs Legacy Net-Metering (`S.R.O. 892/2015` + `S.R.O. 547(I)/2026`) comparator, Subsidy QR Scam Verifier (`css.pitc.com.pk` allowlist), `CSM 6.8.2` installment markup auditor, `CSM 8.5.3` RCO fee tiers, `CSM 10.3.1(d)` 72h cutoff, `CSM 4.3.6` vacant shield, and `CSM 8.2.9` tenant protection.
- **Forensic Vault, Bilingual A4 Print Packet & Protocol Handoffs (`VaultAndPacketView.tsx`, `protocolLinks.ts`, `SmsHandoffModal.tsx`):** IndexedDB Dexie vault with Day-14 CCMS -> Wafaqi Mohtasib countdown, Canvas SHA-256 meter photo stamper (16-byte magic-byte validation, dark footer strip below meter), Copy 1 + Copy 2 A4 `@media print` SDO packet with FNV-1a SVG seal, 3-tier Email handoff (Gmail Web Compose, safe `mailto:`, Copy), OS-aware `sms:8118`/`sms:8119` + desktop offline ISO/IEC 18004 SVG QR modal, `1800`-char capped `wa.me`, and `10s` delayed `URL.revokeObjectURL`.
- **Inclusion, Accessibility & App Shell (`ParentModeView.tsx`, `HeroBanner.tsx`, `DevicePreviewShell.tsx`, `JudgeTourBanner.tsx`, `App.tsx`):** Simple Parent Mode (`والدین موڈ`) with 3 WCAG-AAA cards, `ur-PK`/`en-US` Web Speech + haptic/chime/toast fallback, `21:1` Sunlight High-Contrast Mode, Obsidian Indigo + Electric Cobalt + Solar Amber non-green theme, isolated `?preview=1` Device Preview Shell with live horizontal-overflow detector, 3-Step Guided Progress Rail with `document.startViewTransition?.()`, 60-Second SOFTCOM'27 Judge Tour, and 1-Tap Responsible AI & PECA/NEPRA Compliance Scorecard Drawer.

---

## 3. 10-Agent Swarm Upgrade Log

| Agent | Ownership | Key Deliverables |
|---|---|---|
| **Agent A** (`agent-a-core-i18n`) | `packages/core/src/agent.ts`, `i18n.ts` | 6-step `TraceStep` telemetry, `FieldProvenance`, `TranslationKey` compile-time EN<->UR parity. |
| **Agent B** (`agent-b-core-engines`) | `packages/core/src/cdd.ts`, `firewall.ts`, `csm.ts` | CDD `baseTempC=24` & `0.35` baseload, 7 appliances, `SECOND_METER_REGULATION`, `compareSolarRegimes`, preset arrays. |
| **Agent C** (`agent-c-worker`) | `apps/worker/wrangler.toml`, `index.ts`, `index.test.ts` | `nodejs_compat`, `350_000` byte stream cap, magic-byte sniffer, `Buffer.from`, 2-layer `X-Idempotency-Key`, `thinkingBudget: 0`, anchored `pages.dev` CORS. |
| **Agent D** (`agent-d-theme-hero`) | `apps/web/src/index.css`, `HeroBanner.tsx`, `HeroIllustration.tsx` | Non-green Obsidian Indigo / Electric Cobalt / Solar Amber palette, GPU keyframes, Urdu typography, bespoke inline SVG hero. |
| **Agent E** (`agent-e-protocol-sms`) | `apps/web/src/lib/protocolLinks.ts`, `SmsHandoffModal.tsx` | 3-tier Email, OS-aware `sms:`, zero-dep ISO/IEC 18004 SVG QR modal, `1800`-char `wa.me`, `10s` delayed blob revoke. |
| **Agent F** (`agent-f-web-libs`) | `apps/web/src/lib/{visionClient,weather,speech,photoStamper,vault}.ts` | `gemini-3.1-flash-lite` + BYOK memory-only + offline presets, 12-city weather + heatwave, speech fallback, magic-byte stamper, Day-14 vault countdown. |
| **Agent G** (`agent-g-auditor-parent`) | `BillAuditorView.tsx`, `ParentModeView.tsx` | Mode bar, BYOK drawer, provenance pills, live Diff Bar, 6-step Trace inspector, 3 giant WCAG-AAA Parent cards + `<bdi dir="ltr">`. |
| **Agent H** (`agent-h-cdd-firewall-csm`) | `CddShieldView.tsx`, `EventFirewallView.tsx`, `CsmToolsView.tsx` | 12-city CDD + interactive 6-mo SVG + 7-appliance lab, Event Firewall + 24-mo 2nd-meter SVG, Solar comparator + CSM presets. |
| **Agent I** (`agent-i-vault-preview`) | `VaultAndPacketView.tsx`, `HumanApprovalDialog.tsx`, `DevicePreviewShell.tsx` | Protocol handoffs, Live A4 Print Preview, Day-14 escalation badge, `useRef` mutex + bottom-sheet dialog, isolated preview shell + overflow detector. |
| **Agent J** (`agent-j-integrate-qa`) | `App.tsx`, `JudgeTourBanner.tsx`, `README.md`, `docs/QA_MASTER_REPORT.md` | Wired `DevicePreviewShell`, `HeroBanner`, 3-Step Guided Progress Rail, `startViewTransition`, SOFTCOM'27 badges, Compliance Scorecard Drawer, final `verify:all` gate. |

---

## 4. PECA 2016 & NEPRA Compliance Traceability

| Requirement | Implementation & Enforcement | Verification |
|---|---|---|
| **Zero-Hallucination Tariff Math** | All rates loaded from `packages/core/data/nepra-sro279-2026.json`; integer paisa arithmetic. | `packages/core/src/tariff.test.ts`, `qa-verification.test.ts` |
| **No `bill.pitc.com.pk` Scraping** | Manual entry, local demo presets, or optional user-supplied bill photo only; no PITC fetches anywhere in codebase. | `packages/core/src/agent.ts`, `apps/worker/src/index.ts` |
| **No Auto-Submitted CCMS Complaints** | Human Approval Gate (`<dialog>` `showModal()` + `inert` shell + `useRef` mutex) + user-initiated copy/email/SMS/print handoffs only. | `apps/web/src/components/HumanApprovalDialog.tsx`, `qa-dom-checks-19-24.test.tsx` |
| **No CNIC / OTP Storage** | Subsidy scam verifier explicitly flags CNIC/OTP requests as `SUSPICIOUS_SCAM`; Vault stores only meter/bill audit fields. | `packages/core/src/csm.ts`, `apps/web/src/lib/vault.ts` |
| **Zero DISCO/WAPDA/NEPRA Logos** | Bespoke geometric `HeroIllustration.tsx` & `lucide-react` icons only; explicit non-affiliation disclaimer in footer & print packet. | `apps/web/src/components/HeroIllustration.tsx`, `App.tsx` |
| **Worker Payload & Key Safety** | `Content-Length <= 350_000` + stream byte cap, JPEG/PNG/WebP magic-byte check, session-only BYOK (`clearAndWipeAll`), `GEMINI_API_KEY` as Wrangler secret only. | `apps/worker/src/index.test.ts`, `apps/web/src/lib/web-libs.test.ts` |
