# Service Operations Morning Brief

A Next.js + TypeScript operational triage dashboard built for an operations lead checking 30 days of telemetry across 8 production services in 10 minutes each morning.

## Run with One Command

```bash
npm install && npm run dev
```

If dependencies are already installed:

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

Other useful commands:

- **Production build & start:** `npm run build && npm run start`
- **Run tests:** `npm test`
- **Typecheck + tests:** `npm run check`

---

## What It Shows & How It Supports Decisions

1. **Automated Morning Triage (`AlertsBanner`)** — Automatically scans the active window and highlights:
   - **Critical degradation:** `search` (`ap-southeast-1`) surging from `0.69%` baseline error rate to `2.70%` over the last 7 days (peaking at `3.59%` on `2026-10-30`), alongside p95 latency climbing from `271 ms` to `1,059 ms` (peak `1,389 ms`).
   - **Chronic outliers:** `reports` (`eu-west-1`) averaging `934 ms` p95 latency and `$4.55 / 1k requests` unit cost (~12x fleet average), and `media-resize` (`us-east-1`) at `428 ms` p95 / `0.83%` error rate.
   - **Telemetry gaps:** `web-gateway` missing `2026-10-19` telemetry (`29/30` days reported).
2. **Three Decision KPIs (`KpiCards`)** — Reliability (`0.38%` error rate across `167,518` errors / `44.23M` requests & recent delta), Latency Health (`151 ms` request-weighted fleet p95 + slowest average + peak spike), and Total Spend & Unit Efficiency (`$16,713.25` valid spend + `$0.38 / 1k req` + highest unit-cost service).
3. **Interactive Filtering & Visual Exploration** — Filter by service pill/dropdown, date presets (`Full 30d`, `Last 14d`, `Last 7d`, `Oct 21–30 Spike`) or custom date range, and instant search (`service`, `region`, `date`, `critical`, `watch`, `flagged`). Backed by `GET /api/usage`.
4. **Daily Trend Chart & Service Decision Matrix** — Switch chart metrics (`Error Rate %`, `p95 Latency`, `Requests`, `Spend $`) with weekend shading and explicit missing-data markers, or click any service row in the matrix to isolate it.

---

## Rough Edges Found in `data/service-usage.json` & How They Were Handled

The cleaning pipeline (`src/lib/usage-pipeline.ts`) inspects all `241` raw rows dynamically (no hardcoded dates or service IDs) and produces `239` clean records plus a full **Data Quality Audit** tab in the UI:

| Rough Edge Found | Where | Resolution |
| --- | --- | --- |
| **Exact duplicate row** | `2026-10-12` · `payments-api` (appears twice identically) | Deduplicated by `(date, service)` when all metrics match so requests, errors, and spend are not double-counted. |
| **Casing/key collision + missing day** | `2026-10-19` · `"Payments-API"` (`588,035` req, `46 ms` p95, `$147.03`) alongside real `payments-api` (`95,398` req), while `web-gateway` is missing on `2026-10-19` | Normalized casing (`trim().toLowerCase()`), detected the non-identical key collision on `(2026-10-19, payments-api)`, and **quarantined** `"Payments-API"` instead of overwriting `payments-api`, double-counting it, or silently reassigning ownership. Flagged `web-gateway` as missing `2026-10-19` with a diagnostic note pointing to the quarantined row's matching profile. |
| **Negative cost** | `2026-10-09` · `search` (`cost_usd: -130.28`) | Excluded negative cost from spend totals (`$3,314.21` over `29/30` valid billed days) and unit-cost denominators (`$/1k req`) while preserving valid request, error, and latency counts. |
| **Null latency (`p95_ms: null`)** | `2026-10-05` · `media-resize`, `2026-10-15` · `auth-api` | Preserved as `null` instead of coercing to `0 ms`, excluded from average/peak p95 math, and rendered as chart gaps with hollow amber markers. |
| **Out-of-order chronological row** | `2026-10-25` · `ledger` (placed inside `2026-10-26` rows) | Deterministically sorted records by `(date, service)` before splitting baseline vs. recent trend windows. |

---

## Project Structure

- `data/service-usage.json` — Raw 30-day service telemetry dataset (`241` records).
- `src/lib/types.ts` — Shared TypeScript domain & API response types.
- `src/lib/dates.ts` — Pure ISO date enumeration utilities safe for both server and client bundles.
- `src/lib/usage-pipeline.ts` — Data cleaning, deduplication, quarantine, trend-window scoring, automated alerting, and filtering.
- `src/app/api/usage/route.ts` — `GET /api/usage` route supporting `service`, `startDate`, `endDate`, and `q` query params.
- `src/lib/__tests__/usage-pipeline.test.ts` — Vitest unit tests covering rough edges, production dataset invariants, and API filtering.
- `src/components/*` — Modular dashboard UI (`DashboardClient`, `AlertsBanner`, `KpiCards`, `TrendChart`, `ServiceMatrix`, `TelemetryAndAudit`).

---

## One Thing I'd Change / Do Differently Next

1. **True latency aggregation & persistent SLO rules:** Fleet-wide latency currently uses a request-weighted mean of per-service `p95_ms` as a summary indicator, because percentiles cannot be mathematically combined into a true global p95 without underlying latency histograms (`t-digest` or Prometheus `_bucket` counts). In a follow-up, I would ingest histogram buckets (or store daily telemetry in SQLite/Postgres with configurable per-service SLO thresholds) and add a user-confirmed quarantine workflow so mislabeled rows like `2026-10-19` `"Payments-API"` can be attributed after verification rather than remaining permanently excluded.
