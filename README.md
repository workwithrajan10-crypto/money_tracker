# Money Tracking — Rajarajan

Personal money tracking dashboard: Earned / Spent / Balance, categories,
add Money In & Spending with date, graphs, Expected Money (purple) with
client + expected date, JSON export/import, and Excel download.

## Deploy on Vercel

### Option A — Vercel website (easiest)

1. Upload ALL files in this zip to the GitHub repo root (flat — no folders). `App.jsx`, `main.jsx` and `styles.css` must sit beside `index.html` and `package.json`.
2. Go to https://vercel.com → **Add New… → Project**.
3. Import the repo. Framework preset: **Vite** (auto-detected).
   - Build command: `npm run build`
   - Output directory: `dist`
   - Root directory: leave as `./` (repo root).
4. Click **Deploy**. No environment variables needed.

### Option B — Vercel CLI

```bash
npm install
npm run build   # check it builds locally
npx vercel      # first deploy (follow the prompts)
npx vercel --prod
```

### Run locally

```bash
npm install
npm run dev     # http://localhost:5173
```

## How data is stored (important)

This is a static app — there is **no backend database**. Your entries are
stored as **JSON in the browser's localStorage** on the device you use.

That means:

- Data stays on that one browser/device. Opening the site on your phone
  and laptop shows **separate** data.
- Clearing browser data / site data deletes the entries.
- Use **Download JSON** regularly as your backup. **Import JSON** on
  another device merges the backup in (duplicates are skipped).
- **Download Excel** gives a `.xlsx` with Transactions, Monthly Summary,
  Category Summary and Expected Money sheets.

Why not a server JSON file on Vercel? Vercel serverless functions have an
ephemeral, read-only filesystem — a JSON file written there disappears on
the next deploy/restart, so it cannot safely hold your money data. If you
later want the same data on every device, add a hosted database
(e.g. Supabase / Neon Postgres) and an API layer; the JSON export format
here (`transactions`, `categories`, `expected`) maps directly to tables.

## Features

- Overview: Earned / Spent / Balance (₹) for Last 30 days / This month /
  Year 2027 / All time, with this-period vs previous-period earned graph.
- Add Money In / Add Spending: amount, category, date (defaults to
  today, changeable), payment method, note. Edit and delete entries.
- Custom categories for Money In and Money Out (add / rename / delete).
- Spending-by-category breakdown and Monthly 2027 Money In vs Out graph.
- Activity list with Money In / Money Out tabs and search.
- **Expected Money** (purple): add amount + client + expected date,
  Pending / This month / Overdue totals, purple by-month bars and
  by-date running-total graph, Mark received (adds to Money In once,
  with undo).
- Download Excel (.xlsx) and JSON backup; import JSON to restore/merge.
- Mobile-friendly layout with comfortable padding.

## Project structure

```
index.html          page shell
vercel.json         Vercel build + SPA rewrite config
main.jsx            entry point (repo root)
App.jsx             whole app (UI + logic, repo root)
styles.css          styles (repo root)
```
