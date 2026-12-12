# Sign-in and Pro plan: setup

The code is on the `paywall` branch. Nothing changes on gst.boltyards.com until that branch is merged into `main`. Do the steps below, test on the Vercel preview of the branch, then merge.

## What is free and what is Pro

| Free (no sign-in) | Pro (14-day free trial, then paid) |
|---|---|
| Upload GSTR-1, 2B, 3B; full-year reconciliation; Excel download | 2B vs Books with Tally (incl. sending missing bills to Tally), GSTR-1 vs sales books, ITC 3B vs 2B vs books, GST ledgers, File 3B |

The Pro scripts sit in `api/_premium/` and are handed out by `/api/premium` only to a signed-in user on a trial or a paid plan.

## 1. Supabase (accounts)

1. ~~Create a project~~ Done: "GST Chrome Extension" (Mumbai).
2. ~~Run `supabase/schema.sql`~~ Done 3 Dec 2026 (table, read rule and sign-up trigger checked).
   - **Dec 2026 addition, run once:** `alter table public.profiles add column if not exists cancel_requested_at timestamptz;` (Manage plan remembers a cancel at the end of the period; Razorpay keeps such a plan "active" until then.)
   - **Dec 2026, browser limit, run once:** the `public.devices` table at the end of `supabase/schema.sql`. Monthly and trial: 1 browser at a time; Yearly: 3 (override with env `DEVICES_MONTHLY` / `DEVICES_YEARLY`). A new sign-in over the limit signs out the browser used least recently. Without the table nothing is enforced (and nobody is locked out).
   - Custom-plan enquiries from the upgrade box go to boltyardsindia@gmail.com through FormSubmit (as on boltyards.com). FormSubmit may ask that inbox to confirm the first enquiry from gst.boltyards.com / the preview.
3. Authentication → Providers:
   - **Email**: on (default). With Supabase's built-in sender the email holds a sign-in **link** (templates can't be edited until you add your own SMTP), and only a few emails an hour can be sent. Before launch, add an SMTP service (Authentication → Emails → SMTP Settings, e.g. Resend or Zoho Mail); you can then add `{{ .Token }}` to the "Magic link or OTP" template if you also want a 6-digit code. The site handles both.
   - **Google**: on. Create an OAuth client in Google Cloud Console (type Web), add the redirect URL Supabase shows, paste the client id and secret into Supabase.
4. ~~URL Configuration~~ Site URL `https://gst.boltyards.com` and redirect `https://gst.boltyards.com/**` set 3 Dec 2026. Still to add: the Vercel preview URL of the `paywall` branch, while testing.
5. Project Settings → API Keys: copy the **Project URL**, the **publishable** key (or legacy **anon**) and the **secret** key (or legacy **service_role**; keep it secret). Both key styles work.

## 2. Razorpay (payments)

1. Dashboard → Subscriptions → Plans: create two plans, **Monthly ₹824.82** (period monthly, interval 1) and **Yearly ₹8,248.20** (period yearly, interval 1), in INR: ₹699 and ₹6,990 plus 18% GST. Copy both plan ids (`plan_…`).
2. Settings → API Keys: generate keys. Use **Test mode** keys first.
3. Webhook (**optional**): the site checks Razorpay itself whenever a plan may have changed (period ended, payment in progress, or not checked for a day), so renewals and cancellations are picked up on the customer's next visit without it. A webhook only makes that instant. If you add one, do it for the live site only (`https://gst.boltyards.com/api/razorpay-webhook`, all `subscription.*` events, a secret in `RAZORPAY_WEBHOOK_SECRET`); Vercel's preview protection blocks it on preview addresses.

## 3. Vercel (environment variables)

Project → Settings → Environment Variables (Preview first, Production when going live):

| Name | Value |
|---|---|
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_ANON_KEY` | anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (secret) |
| `RAZORPAY_KEY_ID` | `rzp_test_…` (then `rzp_live_…`) |
| `RAZORPAY_KEY_SECRET` | key secret (secret) |
| `RAZORPAY_WEBHOOK_SECRET` | the webhook secret you set (secret) |
| `RAZORPAY_PLAN_MONTHLY` | monthly plan id |
| `RAZORPAY_PLAN_YEARLY` | yearly plan id |
| `PRICE_MONTHLY` | price before GST, `699` |
| `PRICE_YEARLY` | `6990` |
| `GST_ON_TOP` | `yes` (plans charge price + 18%: ₹824.82 / ₹8,248.20) |
| `TRIAL_DAYS` | `14` |

Never put any of these in the repository.

## 4. Test on the preview deployment

1. Open the branch's preview URL. You should see **Sign in** in the header and the Pro cards locked.
2. Open `<preview URL>/api/_premium/books-ui.js`: it **must not** show the code (404). If it does, stop and tell the developer.
3. Sign in with Google and with an email code. The badge should say "Trial · 14 days left" and the Pro cards should open.
4. In Supabase → Table Editor → profiles, set your `trial_ends_at` to yesterday and reload: the Pro cards lock and say the trial ended.
5. Upgrade with a Razorpay test card. Pro should open straight away, and the profile should show `plan_status = active` and a `current_period_end`.
6. Cancel the subscription in Razorpay: after the webhook, `plan_status` becomes `cancelled`; access stays until `current_period_end`.

## 5. Go live

Switch the Vercel Production variables to live Razorpay keys and plan ids, point the webhook at the production URL, then merge `paywall` into `main`.

## Not covered yet

- The extension does not check the plan itself; Pro is enforced on the website (the Tally and 3B screens live there).
- GST invoices for subscriptions come from Razorpay's own settings (enable invoices in the dashboard).
- No team or seats: one plan per sign-in.
