// Card, Apple Pay and Google Pay through Stripe Checkout (https://docs.stripe.com/payments/checkout).
// The buyer types their card on Stripe's page, never here. An order is marked paid only after Stripe itself
// confirms the full amount, checked whenever the buyer comes back or the owner opens their orders.
const db = require('./db');
const { q } = db;

const key = () => (process.env.STRIPE_SECRET_KEY || '').trim();
const enabled = () => /^(sk|rk)_(test|live)_/.test(key());
const testMode = () => /^(sk|rk)_test_/.test(key());
const MIN_CENTS = 50; // Stripe's smallest US charge
const canPay = (cents) => enabled() && cents >= MIN_CENTS;

let client; let madeWith;
function stripe() {
  if (client && madeWith === key()) return client;
  const S = require('stripe');
  const u = process.env.STRIPE_BASE_URL && new URL(process.env.STRIPE_BASE_URL); // tests only
  client = new (S.default || S)(key(), { maxNetworkRetries: 2, timeout: 15_000, ...(u && { host: u.hostname, port: u.port, protocol: 'http' }) });
  madeWith = key();
  return client;
}

// Sends the buyer to Stripe's payment page. Opening it twice gives the same page, so nobody pays twice.
async function start(o, lines, site) {
  if (o.card_session) {
    const old = await stripe().checkout.sessions.retrieve(o.card_session).catch((e) => { if (e.code === 'resource_missing') return null; throw e; });
    if (old?.status === 'open' && old.url) return old.url;
    if (old?.status === 'complete') { await record(o, old); return `${site}/order/${o.token}`; }
  }
  const item = (name, cents) => ({ quantity: 1, price_data: { currency: 'usd', unit_amount: cents, product_data: { name: name.slice(0, 200) } } });
  const back = `${site}/order/${o.token}`;
  const session = await stripe().checkout.sessions.create({
    mode: 'payment', allowed_payment_method_types: ['card'], submit_type: 'pay',
    line_items: [...lines.map((l) => item(l.title, l.price_cents)), ...(o.shipping_cents ? [item('USPS shipping', o.shipping_cents)] : [])],
    customer_email: o.email, client_reference_id: o.number, metadata: { order_id: String(o.id) },
    payment_intent_data: { description: `Order ${o.number}`, metadata: { order_id: String(o.id) } },
    success_url: `${back}?card=done`, cancel_url: back,
  }, { idempotencyKey: `order-${o.token}-after-${o.card_session || 'none'}` });
  await q('UPDATE orders SET card_session = $2 WHERE id = $1', [o.id, session.id]);
  return session.url;
}

// Marks the order paid if, and only if, Stripe says this session paid this order in full.
async function record(o, session) {
  if (session.payment_status !== 'paid') return false;
  if (session.metadata?.order_id !== String(o.id) || session.amount_total !== o.total_cents || session.currency !== 'usd') {
    console.error(`Card payment doesn't match order ${o.number}: check session ${session.id} in Stripe`);
    return false;
  }
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || '';
  return db.tx(async (t) => {
    const [now] = await t('SELECT status, card_paid FROM orders WHERE id = $1 FOR UPDATE', [o.id]);
    if (now.card_paid) return true;
    await t('UPDATE orders SET card_paid = true, card_intent = $2, card_test = $3 WHERE id = $1', [o.id, intent, !session.livemode]);
    if (['awaiting_payment', 'payment_sent'].includes(now.status)) {
      await t(`UPDATE orders SET status = 'paid', paid_at = now() WHERE id = $1`, [o.id]);
      await t(`UPDATE items SET status = 'sold' WHERE id IN (SELECT item_id FROM order_items WHERE order_id = $1)`, [o.id]);
    }
    return true;
  });
}

const waiting = (o) => o.card_session && !o.card_paid && ['awaiting_payment', 'payment_sent'].includes(o.status);

// Asks Stripe about one order. Quietly gives up if Stripe is slow: the next look tries again.
async function sync(o) {
  if (!enabled() || !waiting(o)) return false;
  try { return await record(o, await stripe().checkout.sessions.retrieve(o.card_session, {}, { timeout: 6000, maxNetworkRetries: 0 })); } catch (e) { console.error('Stripe check failed:', o.number, e.message); return false; }
}
async function syncOpen() {
  if (!enabled()) return;
  const open = await q(`SELECT * FROM orders WHERE card_session <> '' AND NOT card_paid AND status IN ('awaiting_payment','payment_sent') ORDER BY id DESC LIMIT 12`);
  await Promise.all(open.map(sync));
}

// Before the owner cancels: close the payment page so the buyer can't pay for a cancelled order.
// Returns true if they had already paid.
async function close(o) {
  if (!waiting(o)) return false;
  if (!enabled()) throw new Error('Stripe is switched off, so its payment page can\u2019t be closed.');
  let s = await stripe().checkout.sessions.retrieve(o.card_session);
  if (s.status === 'open') s = await stripe().checkout.sessions.expire(o.card_session).catch(() => stripe().checkout.sessions.retrieve(o.card_session));
  if (s.status === 'complete') return record(o, s);
  if (s.status !== 'expired') throw new Error('The payment page is still open.');
  return false;
}

const refund = (o) => stripe().refunds.create({ payment_intent: o.card_intent, reason: 'requested_by_customer' }, { idempotencyKey: `refund-${o.token}` });

module.exports = { enabled, testMode, canPay, MIN_CENTS, start, sync, syncOpen, close, refund };
