# MRI·SQL — Clinical Data Engineering

A university-style SQL course built for MRI technologists, delivered as a static site. It runs from the relational model and first `SELECT` through joins, CTEs, window functions, dimensional modelling, incremental loads and data quality — and finishes with a working **intelligence report dashboard** over a synthetic four-scanner MRI service.

Everything runs in the browser. There is no backend, no build step and no account.

## What is here

| Path | Purpose |
| --- | --- |
| `index.html` | Course home: promise, learning path, final dashboard preview |
| `syllabus.html` | Full 14-module syllabus, outcomes, assessment and study plans |
| `lesson.html` | Lesson reader: sidebar, lesson body, exercise, module quiz, progress |
| `lab.html` | SQL console: editable schema browser, execution, CSV export, database reset |
| `capstones.html` | Four capstone briefs with rubrics and starter SQL |
| `capstone-dashboard.html` | The final deliverable: eight live metrics, trends, league table, anomalies, narrative |
| `data/modules/m01.js … m14.js` | All curriculum content (57 lessons, 14 quizzes, 14 labs) |
| `data/schema.js` | MOI schema DDL, data dictionary and relationships |
| `data/dashboard-sql.js` | SQL contract behind every dashboard tile |
| `data/seed.js` | Deterministic seed generator (same data on every load) |
| `vendor/sql-wasm.js`, `vendor/sql-wasm.wasm` | SQLite compiled to WebAssembly, vendored so the site works offline |
| `scripts/` | Seed, dashboard and content validation checks (Bun) |

## The database

`MOI` (MRI Operations Intelligence) is a synthetic FY2025 extract: 3 sites, 4 scanners, 10 technologists, 14 protocols, 900 patients, ~7,500 orders, ~6,700 studies, ~28,000 series, ~6,300 reports, contrast administrations, 225 QA measurements and 30 downtime incidents.

It contains deliberate diagnostic texture: no-shows that never became studies, report turnaround breaches, repeat sequences, a low-utilisation 1.5 T backup scanner, a handful of QA failures and scanner-month occupancy outliers. That is what makes the analytics lessons and the anomaly screen meaningful.

Timestamps are naive local ISO strings (`YYYY-MM-DD HH:MM:SS`). Dialect is SQLite; the analytical SQL transfers to PostgreSQL with minor date-function changes, which the lessons call out.

## Run locally

Requires [Bun](https://bun.sh) (any recent version) for the preview server only.

```bash
bun run dev          # http://127.0.0.1:4173
bun run check        # seed determinism + every dashboard query
```

A plain static server works equally well, for example `python -m http.server 4173`. Opening `index.html` from the filesystem will not work because the browser blocks the WebAssembly fetch; use a server.

## Deploy to GitHub Pages

1. Push this repository to GitHub.
2. **Settings → Pages → Build and deployment → Deploy from a branch**.
3. Select your default branch and the `/ (root)` folder. Save.
4. The site is served at `https://<user>.github.io/<repo>/`.

No workflow or build step is needed: all paths are relative and `.nojekyll` is present so GitHub serves the `data/` and `vendor/` folders untouched. The site is entirely client-side; the 660 KB SQLite WebAssembly binary is the largest asset.

## Verification

- `bun run check` seeds the database twice and compares a signature (determinism), runs every dashboard query for the full year and two single months, and executes all 71 lesson solutions and lab starters.
- Every lesson's exercise solution and lab starter was executed against the seeded database when the module was written. That is the only way the course content stays honest.
- The dashboard was checked in a browser after a local server start; console errors and the eight tiles were inspected.

## Data and privacy

All data is synthetic. Names, MRNs, accession numbers and providers are generated. Do not paste real patient information into this site: the lab runs locally, but a public page should never hold PHI.

## Licence

Course text and code: use freely for teaching and personal study. `sql.js` is MIT licensed and vendored unmodified.
