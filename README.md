# BTC Smart Money Machine Paid Version v5

This package uses the final customer landing page and the final BTC scanner build, wrapped with paid-product access control.

## What is included

- `index.html` — public landing page
- `trial.html` — £1 7 Day Trial checkout page
- `login.html` — customer login / account creation page
- `partners.html` — public Partner Access page with Login and Request Access, plus private partner dashboard after login
- `scanner.html` — protected BTC scanner page with Logout button
- `app.js` / `styles.css` — customer scanner dashboard
- `netlify/functions/start-preview.js` — one-preview gate
- `netlify/functions/scanner-data.js` — protected scanner data proxy
- `netlify/functions/create-checkout-session.js` — Stripe checkout
- `netlify/functions/stripe-webhook.js` — Stripe subscription status updates, customer access creation, and referral tracking
- `netlify/functions/scan-btc-smart-money.js` — scheduled BTC scanner
- `netlify/functions/admin-login.js` — small admin password access for Michael/Simon
- `netlify/functions/partner-register.js` — creates partner profiles
- `netlify/functions/partner-dashboard.js` — shows customer referral link, partner recruitment link, direct customers, sub-partner customers, 30%/25%/5% commissions and recurring balances
- `supabase/paid_schema.sql` — one SQL file to create all required tables

## Flow

Landing page → email-gated 90-second preview → locked scanner → £1 7 Day Trial → Stripe → login → protected scanner → £49/month subscription access.

Partners button → public Partner Access page → Login or Request Access. Referral/commission details appear only inside the private partner dashboard after login.

Small bottom-right Admin button → password prompt only → full scanner access for Michael/Simon without Stripe.

## Supabase setup

1. Open the new paid Supabase project.
2. Go to SQL Editor.
3. Run `supabase/paid_schema.sql`.
4. Go to Authentication settings.
5. For testing, email confirmation works but Supabase default email limits can be hit quickly. For launch, configure proper SMTP in Supabase Auth or use an approved confirmation flow so customer/partner signups are not blocked by rate limits.

## Stripe setup

Create two prices in Stripe:

1. One-time price: `£1` — name it `BTC Smart Money Machine 7 Day Trial Fee`.
2. Recurring price: `£49/month` — name it `BTC Smart Money Machine Monthly`.

You will use the two Stripe price IDs in Netlify:

- `STRIPE_PRICE_ID_TRIAL_FEE` = the one-time £1 price ID
- `STRIPE_PRICE_ID_MONTHLY` = the recurring £49/month price ID

Create a Stripe webhook endpoint after deploying to Netlify:

`https://YOUR-DOMAIN/.netlify/functions/stripe-webhook`

Send these events:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

Then copy the webhook signing secret into Netlify as `STRIPE_WEBHOOK_SECRET`.

## Netlify environment variables

Add these to the new paid Netlify project:

- `SITE_URL` = `https://btcsmartmoneymachine.com`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TWELVE_DATA_API_KEY`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_ID_TRIAL_FEE`
- `STRIPE_PRICE_ID_MONTHLY`
- `ADMIN_ACCESS_PASSWORD` = password for the small bottom-right Admin button

Optional:

- `ADMIN_SESSION_HOURS` = how long Admin access lasts, default `12`
- `PARTNER_AUTO_APPROVE_EMAILS` = comma-separated partner emails to auto-approve, useful for Simon
- `BTC_SYMBOL` = `BTC/USD`
- `BTC_ETH_CONFLUENCE_SYMBOL` = `ETH/USD`
- `BTC_CLOSED_CANDLE_MODE` = `true`

Do not expose the service role key publicly. It only belongs in Netlify environment variables.

## Important protection note

The scanner no longer reads Supabase directly from the browser. It now requests data through a Netlify function that checks either:

- a valid 90-second preview token, or
- a logged-in Supabase user whose Stripe subscription is active/trialing, or
- a valid Admin token created from `ADMIN_ACCESS_PASSWORD`.

That is what stops people repeatedly opening the public scanner page for free.


## v5 fixes added after testing

This build includes the fixes from the live test session:

- Scanner page now has a small `Logout` button for authorised users only. It clears customer/admin/preview sessions and returns to the homepage.
- Customer access check is more robust when matching subscription emails.
- Stripe webhook defensively creates/updates `btc_paid_subscriptions` as soon as checkout completes, including referral checkouts, so a trialing customer gets scanner access immediately.
- Simon/partner referral tracking still works, but trialing customers now show commission as projected instead of payable.
- Public partner invite wording now says `Private invitation detected` instead of showing the raw invitation/referral code.
- Launch note added for Supabase SMTP/email rate limits.

## Quick test order

1. Deploy the ZIP to the new Netlify project.
2. Add Supabase variables.
3. Run the Supabase SQL.
4. Add Twelve Data key.
5. Trigger the scheduled function or wait one minute.
6. Open `/health` via `/.netlify/functions/health` to check env variables.
7. Test `View Live Scanner` from the landing page.
8. Add Stripe variables.
9. Test checkout in Stripe test mode first.
10. Add webhook.
11. Only then connect the live domain.


## Admin access

The landing page has a very small `Admin` button in the bottom-right corner. It only shows:

- Admin
- Password
- Continue

The password is checked by the Netlify function `admin-login.js` against this environment variable:

- `ADMIN_ACCESS_PASSWORD`

The password is not stored in the HTML. Change `ADMIN_ACCESS_PASSWORD` in Netlify whenever needed, then redeploy.


## Partner override system

The partner system is deliberately capped at one recruited-partner level so it stays as a clean affiliate/referral programme, not a pyramid-style chain.

Approved partners have one of these roles:

- `lead` — can refer customers, can recruit sales partners, earns 30% direct and 5% override on their recruited sales partners' customers.
- `sales_partner` — can refer customers only, earns 25% direct, cannot recruit partners, and has no override chain.
- `partner` — normal approved partner/default legacy role. It can refer customers, but cannot recruit partners unless manually changed to `lead`.

Commission rules:

- Simon / lead partner direct customer referral = 30% recurring.
- Recruited sales partner customer referral = 25% recurring to the selling sales partner.
- Lead partner override = 5% recurring to the lead partner who recruited that sales partner.
- Total commission stays capped at 30%.
- There is no third tier in this build.
- No partner is paid for recruiting another partner; commission is only linked to real customer subscriptions.

Example:

- Simon sends a customer directly: Simon earns 30%.
- Simon recruits Test Tyrone as a sales partner. Test Tyrone sends a customer: Test Tyrone earns 25%, Simon earns 5%.
- Test Tyrone does not get a partner recruitment link and cannot create another commission layer.

## Partner system

The `Partners` button opens `partners.html`.

It gives two options:

1. Login — existing partner dashboard.
2. New Partner Enquiry — creates a pending partner account for review.

Lead partner dashboard shows:

- customer referral link
- partner recruitment link
- direct active customers
- sub-partner active customers
- direct recurring balance
- 5% override recurring balance
- total recurring balance
- direct commission rate
- recruited partner list

Sales partner dashboard shows only:

- customer referral link
- direct active customers
- direct recurring balance
- total recurring balance
- direct commission rate
- direct customer referral list

Customer referral links use this format:

`https://YOUR-SITE/?ref=simon`

Lead partner recruitment links use this format:

`https://YOUR-SITE/partners.html?partner=simon`

The referral code is saved through checkout metadata and then Stripe webhooks attach the subscription to the partner.

Simon approval options:

Option A — set `PARTNER_AUTO_APPROVE_EMAILS` in Netlify before Simon creates the account.

Example:

`PARTNER_AUTO_APPROVE_EMAILS = simon@example.com`

Option B — after Simon creates his partner account, approve him in Supabase SQL:

```sql
update btc_paid_partners
set status = 'approved', referral_code = 'simon', commission_rate = 0.30, parent_partner_id = null, partner_role = 'lead', updated_at = now()
where email = 'SIMON_EMAIL_HERE';
```

To approve a partner recruited by Simon as a 25% sales partner:

```sql
update btc_paid_partners child
set status = 'approved', commission_rate = 0.25, partner_role = 'sales_partner', parent_partner_id = parent.id, updated_at = now()
from btc_paid_partners parent
where lower(trim(child.email)) = lower('SALES_PARTNER_EMAIL_HERE')
  and parent.referral_code = 'simon-848u';
```

Commission is calculated on active £49/month subscribers only. Trialing customers are tracked separately and shown as projected.


## V6 Partner Dashboard Reporting Fix

- Partner dashboard now derives effective referral status from btc_paid_subscriptions as the source of truth.
- Successful referral trial customers that have scanner access now show as trialing on partner dashboard even if the referral row was left incomplete by Stripe event ordering.
- Trial signup count now includes referral customers with active/trialing subscription access.
- Trial commissions remain projected only; payable balances still count active £49/month subscriptions only.
- Webhook now avoids downgrading successful checkout referrals to incomplete and forces completed referral checkouts to trialing for dashboard reporting.


## v7 logout polish
- Logout now redirects to the main homepage instead of the customer login page.
- Logout button is hidden whenever the scanner is locked or access is not active.


## V8 direct checkout status sync fix

V8 fixes the normal checkout race where Stripe showed a successful £1 trial / active free-trial subscription but Supabase could remain on `incomplete`. The webhook now avoids downgrading a completed trial row back to `incomplete`, and customer login can self-heal a stale row by checking the live Stripe subscription status and updating Supabase to `trialing`/`active`.

Retest target:
- `mick25621@gmail.com` should log in and open the scanner if Stripe still shows the free-trial subscription.
- A brand-new normal checkout customer should create a `trialing` row, not `incomplete`.


## v9 Lead/Sales Partner Role Fix

- Lead partners can recruit sales partners. Sales partners cannot recruit further partners.
- Sales partners now hide partner recruitment link, sub-partner stats, override balance, override table, and recruited partner list.
- Partner registration now only accepts recruitment codes from approved lead partners.
- A partner created through a valid lead partner invitation is saved as `sales_partner`, linked via `parent_partner_id`, and given a 25% commission rate.
- Lead partner override remains 5% and the structure stops after one recruited-partner level.
