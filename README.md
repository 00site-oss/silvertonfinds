# Silverton Finds

An online garage sale for Silverton, Oregon. Photos, items and orders all live in PostgreSQL.

## Try it on your computer

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it.
2. In this folder, copy `.env.example` to a new file named `.env`. Set `ADMIN_PASSWORD` (10 or more characters) and `ANTHROPIC_API_KEY`.
3. Open a terminal in this folder and run `docker compose up --build`
4. Visit http://localhost:3000. Your owner page is http://localhost:3000/admin

To see it filled with sample items: `docker compose exec shop npm run demo`. To remove them: `docker compose exec shop npm run demo:clear`.

**Without Docker:** install Node 20+ and PostgreSQL 13+, create a database, put its address in `DATABASE_URL` in `.env`, then run `npm install` and `npm start`. Tables are created on first start.

## First things to do

1. **Settings:** add your PayPal.me link, then press "Test it" to check it opens your account.
2. **Settings:** add a contact email and look over the shipping prices. They are starting guesses, not USPS rates.
3. **Add an item:** take a photo, check what the AI wrote, publish.

## Put it online

`render.yaml` sets up the shop and database on [Render](https://render.com): put this folder in a private GitHub repository, then choose New > Blueprint there. Check their current prices, and that the database plan you pick does not expire. After it is live, set `SITE_URL` to your web address. Any host that runs Node and PostgreSQL also works. Use https, and set `TRUST_PROXY=1` only if the host puts a proxy in front of the app.

Back up the database now and then: `pg_dump "$DATABASE_URL" > backup.sql`

## How an order works

1. The buyer checks out. Their items go on hold so nobody else can buy them.
2. They pay through your PayPal.me link, with the exact total filled in, and press "I've paid".
3. **You check PayPal** and press "I see the payment". PayPal.me does not tell the shop when money arrives, so this step is by hand.
4. For shipping, the order page opens USPS Click-N-Ship and gives you copy buttons for the address. Buy the label there and paste the tracking number back. The buyer sees it on their order page.
5. For an unpaid order, press "Cancel order" to put the items back on sale. Nothing is released automatically, because the shop can't tell whether someone paid.

The shop does not send emails. Check Orders, or watch for PayPal's own payment emails.

## Good to know

- Phone photos can contain your home's GPS location. The shop strips it on upload.
- Changing `ADMIN_PASSWORD` logs out every device.
- Fonts are Rokkitt and Cabin (open licence, see `public/fonts/LICENSE.txt`).
