# Money Tracking — Rajarajan (Supabase sync)

Personal money tracking dashboard: Earned / Spent / Balance, categories,
add Money In & Spending with date, Monthly Savings, Spending graph,
Expected Money (purple), JSON export/import, and Excel download.

With Supabase configured, sign in with the same email/password on laptop
and mobile and both devices use the same data. Without Supabase env vars,
the app still works local-only in that browser and shows a setup warning.

## 1. Create the Supabase project

1. Go to https://supabase.com and sign in.
2. Click **New project**.
3. Project name: `money-tracking` (any name is fine).
4. Set a strong database password and save it in your password manager.
   You do not put this password in Vercel or in this code.
5. Choose a region close to India if available, then **Create new project**.
6. Wait until the project finishes setting up.

## 2. Create the table + security rules

1. In Supabase, open **SQL Editor**.
2. Click **New query**.
3. Open `supabase.sql` from this zip, copy the whole file, paste it into
   the SQL Editor.
4. Click **Run**.
5. It should finish without errors. This creates:
   - table `public.money_data` (`id text`, `data jsonb`, `updated_at`)
   - Row Level Security (RLS) so a signed-in user can only read/write
     the row where `id = auth.uid()::text`
   - Realtime publication entry for live cross-device updates, if available

## 3. Turn on email login

1. In Supabase, open **Authentication → Providers → Email**.
2. Make sure **Email** provider is enabled.
3. Optional for personal use: turn **Confirm email** off if you do not want
   an email-confirmation step before first sign-in. If you leave it on,
   create the account in the app, confirm from your inbox, then sign in.
4. Do not create public sign-up for other people unless you want them to
   have their own separate money data. Your data is protected by RLS.

## 4. Copy the two public API values

1. In Supabase, open **Project Settings → API**.
2. Copy **Project URL**.
3. Copy the **anon / public** key.
4. Never copy the `service_role` key into Vercel frontend variables or
   into GitHub. The anon key is the correct browser key because RLS is on.

## 5. Upload this source to GitHub

1. Unzip `money-tracking-supabase-31dec.zip`.
2. Upload **all files flat to the GitHub repo root** — no folder, no `src/`
   folder. These files must sit beside each other:
   `index.html`, `main.jsx`, `App.jsx`, `styles.css`, `supabaseClient.js`,
   `package.json`, `package-lock.json`, `vite.config.js`, `vercel.json`,
   `supabase.sql`, `.env.example`, `README.md`, `.gitignore`.
3. Commit the upload. If old files exist in the repo, overwrite them.

## 6. Add Vercel environment variables

1. Open your project in https://vercel.com.
2. Go to **Settings → Environment Variables**.
3. Add these two variables for **Production** (and Preview/Development too
   if you use them):

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | your Supabase Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your Supabase anon/public key |

4. Save both variables.

## 7. Redeploy on Vercel

1. In Vercel, open **Deployments**.
2. Open the latest deployment menu (`...`) and click **Redeploy**.
   Environment variables are read at build time, so redeploy is required
   after adding/changing them.
3. Build settings should be:
   - Framework preset: **Vite**
   - Root directory: `./`
   - Build command: `npm run build`
   - Output directory: `dist`
4. Open the production URL after deployment finishes.

## 8. First sign-in and moving existing laptop data

Important: sign in first on the device/browser that already has your
existing local entries (your laptop).

1. Open the Vercel site on the laptop.
2. Click **First time? Create account**.
3. Create your account with your email + a strong password.
4. If email confirmation is on, confirm the email, then sign in.
5. On first sign-in, if Supabase has no row for your account yet, the app
   uploads this browser's existing local JSON data to Supabase.
6. Check the banner says **Synced with Supabase**.
7. Open the same Vercel site on mobile and sign in with the same
   email/password. Mobile should load the same data.
8. Add a test entry on mobile, wait for **Synced with Supabase**, then
   check laptop. Realtime should update it; refreshing also loads latest.

If you already created the Supabase row from an empty device, use
**Import JSON** on the device with the backup/old data to merge entries in,
then wait for sync. Download a JSON backup before importing.

## How sync works

- One row per signed-in user in `money_data`.
- The whole dashboard JSON is stored in `data jsonb`:
  `transactions`, `categories`, `expected`, `savings`.
- Changes save automatically after a short delay.
- A local browser copy is kept as a backup/cache.
- If laptop and mobile edit at the exact same time, the last completed
  save wins. For personal use this is normally fine; avoid editing the
  same entry on both devices simultaneously.
- Still download **JSON** backup regularly and **Excel** when needed.

## Features

- Overview: Earned / Spent / Balance (₹) for Last 30 days / This month /
  Year 2027 / All time, with this-period vs previous-period earned graph.
- Add Money In / Add Spending: amount, category, date (defaults to
  today, changeable), payment method, note. Edit and delete entries.
- Custom categories for Money In and Money Out (add / rename / delete).
- Spending-by-category breakdown and Monthly 2027 Money In vs Out graph.
- **Monthly Savings** (teal): tap **Update Saving** each month, pick the
  month, enter how much you saved and an optional note. Updating the same
  month replaces that month's amount. Shows Total saved, This month,
  Average/month, saved-per-month graph by year, and an editable list.
- **Spending** graph (red): This month / Last month / Daily average,
  with **By month** (last 12 months) and **By day** (this month) views.
- **Expected Money** (purple): add amount + client + expected date,
  Pending / This month / Overdue totals, purple by-month bars and
  by-date running-total graph, Mark received (adds to Money In once,
  with undo).
- Activity list with Money In / Money Out tabs and search.
- Download Excel (`.xlsx`) with Transactions, Monthly Summary (including
  Saved), Category Summary, Expected Money and Monthly Savings sheets.
- Download/import JSON backup (includes savings).
- Supabase email/password login + per-user RLS sync across devices.
- Mobile-friendly layout with comfortable padding.

## Run locally

Create `.env.local` beside `package.json` (do not commit it):

```bash
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_PUBLIC_KEY
```

Then:

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # production build check
```

## Troubleshooting

- **Login screen not showing / local-only warning:** Vercel env vars are
  missing or the deployment was not redeployed after adding them.
- **`relation "public.money_data" does not exist`:** run `supabase.sql`
  again in Supabase SQL Editor.
- **RLS / permission error:** make sure you ran the full `supabase.sql`,
  are signed in, and used the anon key — not service_role.
- **Mobile data different from laptop:** sign in with the same email on
  both, check the sync banner, refresh, and confirm both use the same
  Vercel production URL.
- **Forgot password:** use Supabase Authentication user management or add
  a password-reset flow later; keep the password in a password manager.

## Project structure

```text
index.html          page shell
main.jsx            entry point (repo root)
App.jsx             whole app UI + logic (repo root)
styles.css          styles (repo root)
supabaseClient.js   Supabase browser client from VITE_ env vars
supabase.sql        table + RLS policies to run in Supabase
.env.example        env var names (no real keys)
vercel.json         Vercel build + SPA rewrite config
vite.config.js      Vite config
```
