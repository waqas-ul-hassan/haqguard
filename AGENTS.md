# HaqGuard Workspace Rules (Always On)
1. **Zero-Hallucination NEPRA Math:** Never hardcode tariff rates, fixed charges, or S.R.O. numbers inside `.ts` logic. Read all rates exclusively from `packages/core/data/nepra-sro279-2026.json` (effective 12 Feb 2026) and compute all currency in integer **paisa** (1 PKR = 100 paisa).
2. **Non-Telescopic Tariff Accuracy:** Unprotected domestic (<5 kW) and Lifeline slabs charge ALL units at the reached band's rate. ONLY Protected domestic (<=200 units for 6 consecutive months) receives 1 previous slab's benefit. ToU (>=5 kW) pays flat Rs 46.85 Peak / Rs 34.53 Off-Peak + Rs 675/kW fixed on max(50% load, MDI).
3. **Pure Core Package:** `packages/core` MUST have zero browser (`window`, `document`) or Node (`fs`, `path`) imports so both Vite PWA and Cloudflare Worker import it cleanly.
4. **Urdu RTL & BiDi Isolation:** Never use physical CSS classes (`ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-`, `right-`). Use logical properties (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`). Wrap EVERY numeric value, PKR amount, 14-digit Ref No., and S.R.O. code in `<bdi dir="ltr" class="num-ltr">`. Every numeric `<input>` MUST use `type="text" inputmode="decimal" dir="ltr"` with `toAsciiDigits()` normalization (`۰-۹`, `٠-٩`, `٫`, `٬`).
5. **PECA 2016 & NEPRA Compliance:** NEVER scrape `bill.pitc.com.pk`, NEVER auto-submit CCMS complaints, NEVER request or store CNICs or OTPs, NEVER use WAPDA/NEPRA/DISCO logos, and always display a clear non-affiliation disclaimer.
6. **Zero-AI Offline Core:** Gemini Vision (`gemini-3.1-flash-lite` or `gemini-2.5-flash-lite`) is strictly an OPTIONAL perception layer (BYOK or Worker proxy). The entire audit, CDD predictor, event firewall, and bilingual SDO/CCMS/Wafaqi Mohtasib packet MUST work 100% offline with zero AI calls.
7. **Evidence-Gated Anti-Abuse:** If `R_bill ≈ R_meter`, `D_bill <= 30`, and tariff math is valid (e.g., genuine home event spike), LOCK the complaint button and route the citizen to NEPRA CSM 6.8.2 Installments + 2nd Meter ROI instead.
8. **No Dependency Churn:** Pin exact versions (`--save-exact`). Never install a new npm package to fix a type/build error without diagnosing root cause first.
9. **Phase Gate:** Do not advance to the next phase until `pnpm verify:all` exits `0` with zero skipped tests and zero `tsc` errors.

## Monorepo Architecture & Package Boundaries

- `packages/core` (`@haqguard/core`): Pure TypeScript regulatory engine, Zod schemas, `data/nepra-sro279-2026.json`, integer-paisa calculations, CSM Nov 2025 edge-case rules, CDD weather fusion, Event Break-Even / 2nd Meter ROI, Urdu/Roman-Urdu parsers, and Vitest suite.
- `apps/web` (`@haqguard/web`): Offline-first Vite + React 19 + Tailwind CSS v4 (logical RTL properties only) + Dexie.js IndexedDB vault + `vite-plugin-pwa` + `lucide-react` + `chart.js`.
- `apps/worker` (`@haqguard/worker`): Minimal Cloudflare Worker (`wrangler.toml` with `nodejs_compat`, `Content-Length <= 350_000`, `Buffer.from(buf).toString('base64')`, `maxOutputTokens: 2048`, `thinkingBudget: 0`).

## Verification Gate (`pnpm verify:all`)

Run from repository root after every phase:
1. `pnpm -r exec tsc --noEmit`
2. `node scripts/verify-rtl.mjs --rtl` (cross-platform ban on `ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-[0-9]`, `right-[0-9]` in `apps/web/src/`)
3. `pnpm -r test -- --run`
4. `pnpm --filter web build && node scripts/verify-rtl.mjs --pwa` (verifies `apps/web/dist/manifest.webmanifest` and `apps/web/dist/sw.js`)
5. `pnpm --filter worker exec wrangler deploy --dry-run --outdir dist-check`

## Deployment Targets (Cloudflare)

- **Web PWA (Cloudflare Pages):** Build `pnpm --filter web build`, deploy directory `apps/web/dist` via `pnpm --filter web exec wrangler pages deploy dist --project-name haqguard` (or root `npx wrangler pages deploy apps/web/dist --project-name haqguard`).
- **Vision Proxy (Cloudflare Workers):** Deploy from `apps/worker` via `pnpm --filter worker exec wrangler deploy`. Store `GEMINI_API_KEY` and `TURNSTILE_SECRET` solely as Wrangler secrets (`wrangler secret put`), never in committed files.

## Monorepo Architecture & Package Boundaries

- `packages/core` (`@haqguard/core`): Pure TypeScript regulatory engine, Zod schemas, `data/nepra-sro279-2026.json`, integer-paisa calculations, CSM Nov 2025 edge-case rules, CDD weather fusion, Event Break-Even / 2nd Meter ROI, Urdu/Roman-Urdu parsers, and Vitest suite.
- `apps/web` (`@haqguard/web`): Offline-first Vite + React 19 + Tailwind CSS v4 (logical RTL properties only) + Dexie.js IndexedDB vault + `vite-plugin-pwa` + `lucide-react` + `chart.js`.
- `apps/worker` (`@haqguard/worker`): Minimal Cloudflare Worker (`wrangler.toml` with `nodejs_compat`, `Content-Length <= 350_000`, `Buffer.from(buf).toString('base64')`, `maxOutputTokens: 2048`, `thinkingBudget: 0`).

## Verification Gate (`pnpm verify:all`)

Run from repository root after every phase:
1. `pnpm -r exec tsc --noEmit`
2. `node scripts/verify-rtl.mjs --rtl` (cross-platform ban on `ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-[0-9]`, `right-[0-9]` in `apps/web/src/`)
3. `pnpm -r test -- --run`
4. `pnpm --filter web build && node scripts/verify-rtl.mjs --pwa` (verifies `apps/web/dist/manifest.webmanifest` and `apps/web/dist/sw.js`)
5. `pnpm --filter worker exec wrangler deploy --dry-run --outdir dist-check`

## Deployment Targets (Cloudflare)

- **Web PWA (Cloudflare Pages):** Build `pnpm --filter web build`, deploy directory `apps/web/dist` via `pnpm --filter web exec wrangler pages deploy dist --project-name haqguard` (or root `npx wrangler pages deploy apps/web/dist --project-name haqguard`).
- **Vision Proxy (Cloudflare Workers):** Deploy from `apps/worker` via `pnpm --filter worker exec wrangler deploy`. Store `GEMINI_API_KEY` and `TURNSTILE_SECRET` solely as Wrangler secrets (`wrangler secret put`), never in committed files.
