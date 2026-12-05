# HaqGuard (حق گارڈ)

**Offline-first, bilingual (English + Urdu RTL) NEPRA electricity bill auditor, weather-adjusted unit-cliff shield, and citizen escalation toolkit built for SOFTCOM'27 (ACM GIKI).**

**Live PWA:** [https://haqguard.pages.dev](https://haqguard.pages.dev) • **Technical Architecture:** [docs/TECHNICAL_ARCHITECTURE.md](docs/TECHNICAL_ARCHITECTURE.md) • **QA Master Report:** [docs/QA_MASTER_REPORT.md](docs/QA_MASTER_REPORT.md)

> **Non-Affiliation & PECA 2016 Disclaimer:** HaqGuard is an independent citizen utility-literacy and billing-verification tool. It is **not** affiliated with, endorsed by, or connected to WAPDA, NEPRA, PITC, or any Pakistani DISCO (`IESCO`, `LESCO`, `PESCO`, `HAZECO`, `GEPCO`, `FESCO`, `MEPCO`, `HESCO`, `SEPCO`, `QESCO`, `TESCO`, `KE`, `AJKED`, or `WPD_GB`). HaqGuard never scrapes `bill.pitc.com.pk`, never auto-submits complaints, never collects or stores CNICs or OTPs, and never displays utility logos.

---

## Track Alignment (SOFTCOM'27)

- **Theme 01 — Jugaad 2.0:** Runs 100% offline on low-end Android phones using pure TypeScript deterministic regulatory rules (`@haqguard/core`), zero-hardware Weather-Adjusted Cooling Degree Days (`CDD`) forecasting from a single mid-month wall-meter reading, and `@media print` A4 bilingual SDO packets.
- **Theme 02 — Agentic AI for Humanity (Primary Track):** Neuro-symbolic browser agent with an inspectable 6-step **Tool-Use Trace** (`extract_bill_byok` -> `normalize_urdu_digits` -> `verify_wall_meter` -> `check_csm_prorata` -> `verify_nepra_sro279` -> `gate_human_approval`), optional BYOK/Cloudflare Worker Gemini Vision perception (`gemini-3.1-flash-lite` with instant Zero-AI manual fallback), Evidence-Gated Anti-Abuse complaint locking, and a mandatory native `<dialog>` **Human Approval Gate** (`inert` background + idempotent Dexie.js persistence).
- **Theme 03 — Inclusion & Accessibility:** 1-tap **Simple Parent Mode (`والدین موڈ`)** with 3 giant WCAG-AAA cards, Web Speech API (`ur-PK` / `en-US`) Roman-Urdu & Urdu number parsing (`"do sau aath"` -> `208`) + 1-tap voice verdict read-aloud, Urdu RTL logical CSS (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`), `<bdi dir="ltr" class="num-ltr">` BiDi isolation, and 21:1 **Sunlight High-Contrast Mode**.

---

## Monorepo Architecture

```mermaid
flowchart LR
  WEB["apps/web (@haqguard/web)<br/>Vite + React 19 + Tailwind v4 RTL + Dexie + PWA"] --> CORE["packages/core (@haqguard/core)<br/>Pure TS + nepra-sro279-2026.json + Zod"]
  WEB -- "Optional <=350KB Image Scan" --> WORKER["apps/worker (@haqguard/worker)<br/>CF Worker + nodejs_compat"]
  WORKER --> CORE
  WORKER -- "x-goog-api-key (thinkingBudget: 0)" --> GEMINI["Gemini API (gemini-3.1-flash-lite)"]
  WEB -. "Optional 16d Forecast (Offline Fallback)" .-> METEO["Open-Meteo API"]
```

| Package | Purpose | Key Files |
|---|---|---|
| `packages/core` | Pure TypeScript engine (zero `window`, `document`, `fs`, `path`), integer-paisa NEPRA math, 9 CSM Nov 2025 auditors, CDD predictor, Event/2nd-Meter ROI, Urdu parser, FNV-1a seal, EN/UR i18n | [nepra-sro279-2026.json](packages/core/data/nepra-sro279-2026.json), [tariff.ts](packages/core/src/tariff.ts), [csm.ts](packages/core/src/csm.ts), [cdd.ts](packages/core/src/cdd.ts), [firewall.ts](packages/core/src/firewall.ts), [agent.ts](packages/core/src/agent.ts) |
| `apps/web` | Offline-first PWA UI, Hero & 3-Step Guided Rail, Device Preview Shell (`?preview=1`), Canvas SHA-256 meter stamper, native `<dialog>` approval gate, Dexie.js vault, bilingual A4 print packet, Regulatory Tools, 60s Judge Tour & PECA/NEPRA Scorecard | [App.tsx](apps/web/src/App.tsx), [BillAuditorView.tsx](apps/web/src/components/BillAuditorView.tsx), [CddShieldView.tsx](apps/web/src/components/CddShieldView.tsx), [VaultAndPacketView.tsx](apps/web/src/components/VaultAndPacketView.tsx), [JudgeTourBanner.tsx](apps/web/src/components/JudgeTourBanner.tsx) |
| `apps/worker` | Optional Gemini Vision proxy (`Content-Length <= 350_000`, JPEG/PNG/WebP magic-byte check, `Buffer.from`, rate limit, Turnstile, `X-Idempotency-Key` dedupe, anchored CORS) | [index.ts](apps/worker/src/index.ts), [wrangler.toml](apps/worker/wrangler.toml) |
| `scripts` | Cross-platform RTL physical-class ban, pure-core boundary check, and PWA build artifact verification | [verify-rtl.mjs](scripts/verify-rtl.mjs) |

See [docs/TECHNICAL_ARCHITECTURE.md](docs/TECHNICAL_ARCHITECTURE.md) for full regulatory schedules, CDD/Break-Even mathematical derivations, and security architecture.

---

## Local Development & Verification Gate

Prerequisites: Node.js `>=22` and `pnpm@12.21.0`.

```bash
# Install exact pinned dependencies
pnpm install

# Run the PWA dev server (http://localhost:5173)
pnpm dev

# Run the optional Vision Worker locally
pnpm dev:worker

# Run the full mandatory verification gate (must exit 0)
pnpm verify:all
```

`pnpm verify:all` executes all 5 checks in sequence:
1. `pnpm -r exec tsc --noEmit`
2. `node scripts/verify-rtl.mjs --rtl` (bans physical directional CSS in `apps/web/src` and verifies pure-core isolation in `packages/core/src`)
3. `pnpm -r test -- --run` (passes 116 tests across 23 files in `core`, `web`, and `worker` with 0 skipped)
4. `pnpm --filter web build && node scripts/verify-rtl.mjs --pwa` (verifies `apps/web/dist/manifest.webmanifest` and `apps/web/dist/sw.js`)
5. `pnpm --filter worker exec wrangler deploy --dry-run --outdir dist-check`

---

## Production Deployment (Cloudflare Pages & Workers)

Run from the repository root (after `./apps/worker/node_modules/.bin/wrangler login`):

### 1. Deploy Vision Proxy (`apps/worker`)
```bash
# Optional: store secrets in Cloudflare Workers (never commit keys to files)
pnpm --filter worker exec wrangler secret put GEMINI_API_KEY
# Optional Turnstile bot protection:
pnpm --filter worker exec wrangler secret put TURNSTILE_SECRET

# Deploy the Worker
pnpm --filter worker exec wrangler deploy
```

### 2. Deploy Offline PWA (`apps/web/dist` -> Cloudflare Pages)
```bash
pnpm --filter web build
./apps/worker/node_modules/.bin/wrangler pages deploy apps/web/dist --project-name haqguard --branch main
```

### 3. Post-Deploy Smoke Checks
```bash
# Worker health check (replace <worker-subdomain> with your deployed workers.dev URL)
curl -fsSL https://haqguard-vision-worker.<worker-subdomain>.workers.dev/api/health

# Pages PWA manifest & service worker check
curl -fsSL https://haqguard.pages.dev/manifest.webmanifest
curl -fsSI https://haqguard.pages.dev/sw.js
```

### 4. Airplane Mode Offline PWA Checklist
1. Open `https://haqguard.pages.dev` in Chrome/Android while online and wait 3 seconds for `sw.js` to finish precaching.
2. Enable **Airplane Mode** (or Chrome DevTools `Application -> Service Workers -> Offline`) and hard-reload the page.
3. Confirm the app boots cleanly, run the **60s Judge Tour**, switch between **English** (`dir="ltr"`) and **اردو** (`dir="rtl"`), test **Sunlight 21:1** and **Parent Mode (`والدین موڈ`)**, and confirm `Bill Auditor`, `CDD Predictor`, `Event & 2nd Meter`, `CSM Tools`, and `Case Vault` operate with zero network requests.
