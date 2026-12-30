# Silverton Finds

An online garage sale for Silverton, Oregon. Photos, items and orders all live in PostgreSQL.

## Try it on your computer

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it.
2. In this folder, copy `.env.example` to a new file named `.env`. Set `ADMIN_PASSWORD` (10 or more characters) and `GEMINI_API_KEY` (free, see below).
3. Open a terminal in this folder and run `docker compose up --build`
4. Visit http://localhost:3000. Your owner page is http://localhost:3000/admin

To see it filled with sample items, log in as the owner and press "Add 8 sample items" under the item list. The same spot removes them.

**Without Docker:** install Node 20+ and PostgreSQL 13+, create a database, put its address in `DATABASE_URL` in `.env`, then run `npm install` and `npm start`. Tables are created on first start.

## First things to do

1. **Settings:** add your PayPal.me link, then press "Test it" to check it opens your account.
2. **Settings:** add a contact email and look over the shipping prices. They are starting guesses, not USPS rates.
3. **Add an item:** take a photo, check what the AI wrote, publish.

## Put it online with Vercel

1. In Vercel, open the project, go to **Storage**, and add **Neon** (PostgreSQL). Connect it to this project. That fills in `DATABASE_URL`.
2. Go to **Settings > Environment Variables** and add:
   - `ADMIN_PASSWORD`: your owner password, 10 or more characters
   - `GEMINI_API_KEY`: your free AI key
   - `SITE_URL`: your web address, such as `https://silvertonfinds.vercel.app`
3. Go to **Deployments** and redeploy. New settings only apply to new deployments.

If a setting is missing, the site shows a page that names it.

`render.yaml` and `Dockerfile` are there if you ever want a different host.

## The free AI

Listings are written by **Gemma 4**, an open model, on Google AI Studio's free plan.

1. Sign in at https://aistudio.google.com/apikey with a Google account and make a key. No card is needed.
2. Add it as `GEMINI_API_KEY` and redeploy.

If Gemma is overloaded, the shop uses Google's Gemini Flash-Lite with the same key. It is free too, but not an open model. To use open models only, set `GEMINI_MODELS` to `gemma-4-31b-it,gemma-4-26b-a4b-it`.

`OPENROUTER_API_KEY` is an optional backup. Its free models share one pool with everyone, so they are often full.

Google may use photos sent on the free plan to improve its products, and people may review them. Keep people, mail and documents out of the picture. To keep everything on your own computer, run Ollama and set `AI_BASE_URL` (see `.env.example`).

The AI suggests; you decide. Check every title, description and price before publishing.

## Transparent backgrounds

When you add a photo, the background is removed on your own phone or computer by an open-source model in `public/cutout`. It needs no key. The first use downloads about 60 MB, so do it on Wi-Fi. If a cutout looks wrong, press "Bring the background back". On an older item, press "Remove the background" and save.

Back up the database now and then: `pg_dump "$DATABASE_URL" > backup.sql`

## How an order works

1. The buyer checks out. Their items go on hold so nobody else can buy them.
2. They pay through your PayPal.me link, with the exact total filled in, and press "I've paid".
3. **For PayPal orders, you check PayPal** and press "I see the payment". PayPal.me does not tell the shop when money arrives, so this step is by hand.
4. For shipping, the order page opens USPS Click-N-Ship and gives you copy buttons for the address. Buy the label there and paste the tracking number back. The buyer sees it on their order page.
5. For an unpaid order, press "Cancel order" to put the items back on sale. Nothing is released automatically, because the shop can't tell whether someone paid.

The shop does not send emails. Check Orders, or watch for PayPal's own payment emails.

## Cards, Apple Pay and Google Pay

Card payments run on [Stripe](https://stripe.com). Buyers pay on Stripe's page, and the order changes to "Paid" by itself.

1. Make a Stripe account. Choose "Individual / sole proprietor" if you have no company.
2. Copy the **test** secret key (`sk_test_`) from https://dashboard.stripe.com/test/apikeys, add it in Vercel as `STRIPE_SECRET_KEY`, and redeploy.
3. Buy something with the test card 4242 4242 4242 4242, any future date and any CVC. The order should show "Paid with a TEST card".
4. Finish Stripe's setup (bank account and ID), swap in the **live** key (`sk_live_`), and redeploy.

Never put a secret key in the code or share it. "Cancel and refund the card" on an order sends the full amount back. For partial refunds or returns after shipping, use the Stripe dashboard. Stripe's smallest charge is 50 cents. A PayPal.me link still works as a second choice; those payments are confirmed by hand.

## USPS labels

Labels are bought through [Shippo](https://goshippo.com), which sells real USPS postage. USPS's own label service needs a business enrollment and a USPS payment account, so Shippo is the simpler way for a small seller.

1. Make a free Shippo account. In its API settings, copy the **test** token (it starts with `shippo_test_`).
2. Add it in Vercel as `SHIPPO_API_TOKEN` and redeploy.
3. In the shop, open Settings and fill in "USPS labels" (your return address).
4. Open a paid order, press "Get USPS prices", then "Buy". Test labels are free, and USPS won't accept them.
5. When you're happy, add a payment method in Shippo, swap in the **live** token (`shippo_live_`) and redeploy. From then on, each label is charged to you by Shippo.

A label can only be made after you confirm the payment. If you don't use one, press "Refund this label" within 90 days, and use USPS labels within 30 days of buying them. Without a token, orders show the Click-N-Ship steps instead.

## Privacy policy and terms

They are at `/privacy` and `/terms`, linked from the footer and the checkout. The words are in `src/legal.js`, and your returns rule is in Settings. They describe what this store does today, so update them if you add tracking, a mailing list or another payment service. They are a plain-language starting point, not legal advice.

If a buyer asks you to delete their information, open their finished order and press "Erase buyer details".

## Good to know

- Phone photos can contain your home's GPS location. The shop strips it on upload.
- Changing `ADMIN_PASSWORD` logs out every device.
- Fonts are Rokkitt and Cabin (open licence, see `public/fonts/LICENSE.txt`).
