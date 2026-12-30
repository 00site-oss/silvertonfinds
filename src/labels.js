// Real USPS labels, bought through Shippo (https://docs.goshippo.com). Buying one spends the owner's money, so:
//  - a label can only be bought at a price the owner was just shown
//  - the order is locked as "buying" before the request goes out, so a double click can't buy twice
//  - if the connection drops midway, we ask Shippo what happened instead of trying again
const db = require('./db');
const { q } = db;

const token = () => (process.env.SHIPPO_API_TOKEN || '').trim();
const enabled = () => Boolean(token());
const testMode = () => token().startsWith('shippo_test_');
const say = (message, status = 422) => Object.assign(new Error(message), { status, friendly: true });
const FROM = ['ship_name', 'ship_street', 'ship_city', 'ship_state', 'ship_zip', 'ship_phone', 'ship_email'];
const fromReady = (s) => FROM.every((k) => s[k]);

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(`${process.env.SHIPPO_BASE_URL || 'https://api.goshippo.com'}${path}`, {
      method, signal: AbortSignal.timeout(45_000),
      headers: { authorization: `ShippoToken ${token()}`, 'content-type': 'application/json', 'shippo-api-version': '2018-02-08' },
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch (e) { throw Object.assign(new Error(`Shippo did not answer: ${e.message}`), { unsure: true }); }
  const data = await res.json().catch(() => null);
  if (res.status >= 500 || (res.ok && !data)) throw Object.assign(new Error(`Shippo error ${res.status}`), { unsure: true });
  if (res.status === 401 || res.status === 403) throw say('Shippo didn’t accept the key. Check SHIPPO_API_TOKEN in Vercel, then redeploy.');
  if (res.status === 429) throw say('Shippo is busy. Wait a minute and try again.');
  if (!res.ok) throw say(`Shippo says: ${reason(data)}`);
  return data;
}
// Shippo reports problems either as messages or as { field: ["what's wrong"] }.
function reason(d) {
  const out = [];
  const walk = (v) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') (v.text ? walk(v.text) : Object.values(v).forEach(walk)); };
  walk(d?.messages?.length ? d.messages : d?.detail || d);
  return [...new Set(out)].join(' ').slice(0, 300) || 'something was wrong with this label.';
}

const get = async (orderId) => (await q(`SELECT order_id, state, quotes, rate_id, service, amount_cents, transaction_id, tracking, test, problem, pdf IS NOT NULL AS has_pdf,
  updated_at < now() - interval '2 minutes' AS stale FROM labels WHERE order_id = $1`, [orderId]))[0];

async function quote(o, s, box) {
  if (!fromReady(s)) throw say('Add your return address in Settings first.');
  const d = await call('POST', '/shipments', {
    async: false, metadata: o.number,
    address_from: { name: s.ship_name, street1: s.ship_street, city: s.ship_city, state: s.ship_state, zip: s.ship_zip, country: 'US', phone: s.ship_phone, email: s.ship_email },
    address_to: { name: o.name, street1: o.address1, street2: o.address2, city: o.city, state: o.state, zip: o.zip, country: 'US' },
    parcels: [{ length: String(box.length), width: String(box.width), height: String(box.height), distance_unit: 'in', weight: String(box.oz), mass_unit: 'oz' }],
  }).catch((e) => { throw e.friendly ? e : say('Shippo didn’t answer. Nothing was bought. Try again.'); });
  const rates = (d.rates || []).filter((r) => r.provider === 'USPS' && r.currency === 'USD' && Number(r.amount) > 0)
    .map((r) => ({ id: r.object_id, service: String(r.servicelevel?.name || 'USPS').slice(0, 80), cents: Math.round(Number(r.amount) * 100), days: Number(r.estimated_days) || null }))
    .sort((a, b) => a.cents - b.cents).slice(0, 6);
  if (!rates.length) throw say(d.messages?.length ? `USPS can’t price this box. Shippo says: ${reason(d)}` : 'USPS has no price for this box. Check the size, weight and address.');
  const saved = await q(`INSERT INTO labels (order_id, state, quotes, test) SELECT id, 'quoted', $2, $3 FROM orders WHERE id = $1 AND status = 'paid' AND delivery = 'ship'
    ON CONFLICT (order_id) DO UPDATE SET state = 'quoted', quotes = $2, test = $3, rate_id = NULL, service = '', amount_cents = NULL, transaction_id = NULL, tracking = '', pdf = NULL, problem = '', updated_at = now()
    WHERE labels.state IN ('quoted','refunded') RETURNING order_id`, [o.id, JSON.stringify({ rates, box }), testMode()]);
  if (!saved.length) throw say('This order already has a label, or isn’t ready for one. Reload the page.', 409);
}

async function fetchPdf(url) {
  try {
    if (!/^https:\/\//.test(url) && !process.env.SHIPPO_BASE_URL) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const b = Buffer.from(await res.arrayBuffer());
    return res.ok && b.length < 8e6 && b.subarray(0, 5).toString() === '%PDF-' ? b : null;
  } catch { return null; } // the label is still bought; opening it later tries again
}

// Records what Shippo says happened. Returns false while it is still working on it.
async function settle(orderId, t) {
  if (t.status === 'SUCCESS') {
    const tracking = String(t.tracking_number || '').replace(/[^\w]/g, '').slice(0, 40);
    // Save the purchase first, then the picture of it.
    await db.tx(async (run) => {
      await run(`UPDATE labels SET state = 'bought', transaction_id = $2, tracking = $3, problem = '', updated_at = now() WHERE order_id = $1`, [orderId, t.object_id, tracking]);
      await run('UPDATE orders SET tracking = $2 WHERE id = $1 AND NOT (SELECT test FROM labels WHERE order_id = $1)', [orderId, tracking]);
    });
    const pdf = await fetchPdf(t.label_url);
    if (pdf) await q('UPDATE labels SET pdf = $2 WHERE order_id = $1', [orderId, pdf]);
    return true;
  }
  if (t.status === 'ERROR') {
    await q(`UPDATE labels SET state = 'quoted', problem = $2, updated_at = now() WHERE order_id = $1 AND state = 'buying'`, [orderId, `Nothing was bought. Shippo says: ${reason(t)}`]);
    return true;
  }
  return false;
}

async function buy(orderId, rateId, s) {
  const l = await get(orderId);
  const rate = l?.quotes?.rates.find((r) => r.id === rateId);
  if (!rate) throw say('That price is out of date. Get USPS prices again.', 409);
  if (l.test !== testMode()) throw say('The Shippo key changed. Get USPS prices again.', 409);
  const locked = await q(`UPDATE labels SET state = 'buying', rate_id = $2, service = $3, amount_cents = $4, problem = '', updated_at = now()
    WHERE order_id = $1 AND state = 'quoted' AND EXISTS (SELECT 1 FROM orders WHERE id = $1 AND status = 'paid') RETURNING order_id`, [orderId, rate.id, rate.service, rate.cents]);
  if (!locked.length) throw say('This label is already being bought. Reload the page.', 409);
  try {
    await settle(orderId, await call('POST', '/transactions', { rate: rate.id, async: false, label_file_type: s.label_size === '4x6' ? 'PDF_4x6' : 'PDF', metadata: `Order ${orderId}` }));
  } catch (e) {
    if (e.friendly) { // a clear "no", so nothing was charged
      await q(`UPDATE labels SET state = 'quoted', problem = $2, updated_at = now() WHERE order_id = $1 AND state = 'buying'`, [orderId, e.message]);
    } else console.error('Label purchase unclear for order', orderId, e.message); // stays "buying" until check() finds out
  }
}

// After a dropped connection: did the label go through?
async function check(orderId) {
  const l = await get(orderId);
  if (l?.state !== 'buying') return;
  const d = await call('GET', `/transactions?rate=${encodeURIComponent(l.rate_id)}`).catch((e) => { throw e.friendly ? e : say('Shippo still isn’t answering. Try again in a minute.'); });
  const list = (d.results || []).filter((t) => (t.rate?.object_id || t.rate) === l.rate_id);
  const t = list.find((x) => x.status === 'SUCCESS') || list.find((x) => x.status === 'WAITING' || x.status === 'QUEUED') || list[0];
  if (t) { if (!await settle(orderId, t)) throw say('USPS is still making the label. Check again in a minute.'); return; }
  if (!l.stale) throw say('Nothing has shown up yet. Wait two minutes, then check again.');
  await q(`UPDATE labels SET state = 'quoted', problem = 'Shippo has no record of a label, so nothing was bought. You can try again.', updated_at = now() WHERE order_id = $1 AND state = 'buying'`, [orderId]);
}

async function pdf(orderId) {
  const [l] = await q(`SELECT pdf, transaction_id FROM labels WHERE order_id = $1 AND state = 'bought'`, [orderId]);
  if (!l) return null;
  if (l.pdf) return l.pdf;
  const t = await call('GET', `/transactions/${encodeURIComponent(l.transaction_id)}`).catch((e) => { throw e.friendly ? e : say('Shippo isn’t answering. Your label is safe. Try again in a minute.'); });
  const file = await fetchPdf(t.label_url);
  if (!file) throw say('The label is bought, but its file isn’t ready. Try again in a minute, or print it from goshippo.com.');
  await q('UPDATE labels SET pdf = $2 WHERE order_id = $1', [orderId, file]);
  return file;
}

async function refund(orderId) {
  const [l] = await q(`UPDATE labels SET state = 'refunding', updated_at = now() WHERE order_id = $1 AND (state = 'bought' OR (state = 'refunding' AND updated_at < now() - interval '2 minutes')) AND EXISTS (SELECT 1 FROM orders WHERE id = $1 AND status = 'paid') RETURNING transaction_id`, [orderId]);
  if (!l) throw say('There’s no unused label here to refund.', 409);
  try {
    const r = await call('POST', '/refunds', { transaction: l.transaction_id, async: false });
    if (r.status === 'ERROR') throw say('Shippo turned down the refund. The label may have been used already.');
    await db.tx(async (run) => {
      await run(`UPDATE labels SET state = 'refunded', pdf = NULL, updated_at = now() WHERE order_id = $1`, [orderId]);
      await run(`UPDATE orders SET tracking = '' WHERE id = $1`, [orderId]);
    });
  } catch (e) {
    await q(`UPDATE labels SET state = 'bought' WHERE order_id = $1 AND state = 'refunding'`, [orderId]);
    throw e.friendly ? e : say('Shippo didn’t answer, so we can’t tell if the refund went through. Check it on goshippo.com before you use this label.');
  }
}

module.exports = { enabled, testMode, fromReady, get, quote, buy, check, pdf, refund };
