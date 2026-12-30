const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const { rateLimit } = require('express-rate-limit');
const db = require('./db');
const ai = require('./ai');
const samples = require('./samples');
const labels = require('./labels');
const cards = require('./cards');
const { html, exact, weight, sticker, CATEGORIES, CONDITIONS, STATUS, layout } = require('./html');
const r = require('./router')();
const { q } = db;

const fail = (m, status = 400) => Object.assign(new Error(m), { status });
const field = (b, k, max) => String(b[k] ?? '').trim().slice(0, max);
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest();
const page = async (req, res, o) => res.set('Cache-Control', 'no-store').send(layout({ admin: true, ...o, s: o.s || await db.settings() }));
const COOKIE = 'owner';
const cookieOpts = (req) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/admin' });

// ---------- login ----------
const loginPage = (req, res, error) => page(req, res, { title: 'Owner login', admin: false, body: html`<div class="wrap narrow page"><h1>Owner login</h1>
${error && html`<p class="note bad" role="alert">${error}</p>`}<form method="post" action="/admin/login" class="stack"><label class="f">Password<input type="password" name="password" required autocomplete="current-password" autofocus></label><button class="btn btn-big">Log in</button></form></div>` });
r.get('/login', (req, res) => loginPage(req, res));
r.post('/login', rateLimit({ store: new db.HitStore('login'), windowMs: 15 * 60_000, limit: 8, validate: { forwardedHeader: false }, skipSuccessfulRequests: true, legacyHeaders: false, message: 'Too many tries. Wait 15 minutes and try again.' }), async (req, res) => {
  if (!crypto.timingSafeEqual(sha(req.body.password), sha(process.env.ADMIN_PASSWORD))) { res.status(401); return loginPage(req, res, 'That password isn’t right.'); }
  const token = crypto.randomBytes(32).toString('base64url');
  await q(`INSERT INTO admin_sessions VALUES ($1, now() + interval '30 days')`, [sha(token + process.env.ADMIN_PASSWORD).toString('hex')]);
  res.cookie(COOKIE, token, { ...cookieOpts(req), maxAge: 30 * 864e5 });
  res.redirect(303, '/admin');
});
// Changing ADMIN_PASSWORD logs every device out, because the password is part of the hash.
const sessionHash = (req) => sha((req.cookies[COOKIE] || '') + process.env.ADMIN_PASSWORD).toString('hex');
r.use(async (req, res, next) => {
  try {
    const ok = req.cookies[COOKIE] && (await q('SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND expires_at > now()', [sessionHash(req)])).length;
    if (ok) return next();
    if (req.path.startsWith('/api')) return res.status(401).json({ error: 'You were logged out. Reload the page and log in.' });
    res.redirect(303, '/admin/login');
  } catch (e) { next(e); }
});
r.post('/logout', async (req, res) => {
  await q('DELETE FROM admin_sessions WHERE token_hash = $1', [sessionHash(req)]);
  res.clearCookie(COOKIE, cookieOpts(req)).redirect(303, '/admin/login');
});

// ---------- items ----------
r.get('/', async (req, res) => {
  await db.tidy();
  await cards.syncOpen();
  const s = await db.settings();
  const tabs = { available: 'For sale', reserved: 'On hold', sold: 'Sold', hidden: 'Hidden' };
  const tab = tabs[req.query.show] ? req.query.show : 'available';
  const counts = Object.fromEntries((await q('SELECT status, count(*)::int AS n FROM items GROUP BY status')).map((x) => [x.status, x.n]));
  const items = await q(`SELECT i.*, (SELECT id FROM photos p WHERE p.item_id = i.id ORDER BY position LIMIT 1) AS photo FROM items i WHERE status = $1 ORDER BY created_at DESC, id DESC LIMIT 300`, [tab]);
  const [{ demo }] = await q('SELECT count(*)::int AS demo FROM items WHERE is_demo AND status <> \'hidden\'');
  const [todo] = await q(`SELECT count(*) FILTER (WHERE status = 'payment_sent')::int AS check, count(*) FILTER (WHERE status = 'paid')::int AS send FROM orders`);
  await page(req, res, { s, title: 'Items', body: html`<div class="wrap page">
${!s.paypal && !cards.enabled() && html`<p class="note bad">Buyers can’t pay yet. Add a STRIPE_SECRET_KEY for cards (the README shows how), or <a href="/admin/settings">your PayPal.me name in Settings</a>.</p>`}
${cards.testMode() && html`<p class="note bad">Card payments are in test mode. Orders paid by test card are not real money. Don’t ship them.</p>`}
${!s.contact_email && html`<p class="note">Shoppers have no way to email you. <a href="/admin/settings">Add a contact email in Settings</a>. Your privacy policy points people to it.</p>`}
${(todo.check > 0 || todo.send > 0) && html`<p class="note"><a href="/admin/orders">${[todo.check && `${todo.check} payment${todo.check > 1 ? 's' : ''} to check`, todo.send && `${todo.send} order${todo.send > 1 ? 's' : ''} to hand over or mail`].filter(Boolean).join(' and ')}</a></p>`}
<div class="headrow"><h1>Items</h1><a class="btn btn-big" href="/admin/new">Add an item</a></div>
<nav class="cats" aria-label="Item status">${Object.entries(tabs).map(([k, v]) => html`<a href="/admin?show=${k}" ${k === tab && html`aria-current="true"`}>${v} ${counts[k] || 0}</a>`)}</nav>
${items.length ? html`<ul class="lines">${items.map((i) => html`<li>${i.photo ? html`<img class="cut" src="/photo/${i.photo}/thumb" alt="" loading="lazy">` : html`<span class="nophoto"></span>`}<div><a href="/admin/items/${i.id}">${i.title}</a>${i.is_demo && html`<span class="tag">Sample</span>`}<small>${i.category}, ${weight(i.weight_oz)}${i.pickup_only ? ', pickup only' : ''}</small></div>${sticker(i.price_cents)}</li>`)}</ul>`
    : html`<div class="empty"><p>${tab === 'available' ? 'Nothing for sale yet. Take a photo of your first item.' : 'Nothing here.'}</p></div>`}
<form method="post" action="/admin/samples" class="samples">${demo ? html`<input type="hidden" name="clear" value="1"><button class="linkish">Remove the ${demo} sample items</button>` : html`<button class="linkish">Add 8 sample items to see how the shop looks full</button>`}</form></div>` });
});

r.post('/samples', async (req, res) => { await (req.body.clear ? samples.clear() : samples.add()); res.redirect(303, '/admin'); });

const itemForm = async (req, res, i, error) => {
  const s = await db.settings();
  const photoIds = i.photo_ids || [];
  const cuts = photoIds.length ? (await q('SELECT id FROM photos WHERE cutout AND id = ANY($1::uuid[])', [photoIds])).map((p) => p.id) : [];
  const opts = (list, v) => list.map((c) => html`<option ${c === v && html`selected`}>${c}</option>`);
  const locked = i.status === 'reserved' || i.status === 'sold';
  if (error) res.status(400);
  await page(req, res, { s, title: i.id ? 'Edit item' : 'Add an item', scripts: ['/admin.js'], body: html`<div class="wrap page"><h1>${i.id ? 'Edit item' : 'Add an item'}</h1>
${error && html`<p class="note bad" role="alert">${error}</p>`}
${locked && html`<p class="note">This item is ${i.status === 'sold' ? 'sold' : 'on hold for a buyer'}. Changes here won’t alter that order.</p>`}
<form method="post" action="/admin/items${i.id ? `/${i.id}` : ''}" class="editor" data-editor>
<div class="snap"><input type="hidden" name="photos" value="${photoIds.join(',')}"><div class="shots" data-shots data-cuts="${cuts.join(',')}"></div>
  <label class="btn btn-big btn-wide camera"><input type="file" accept="image/jpeg,image/png,image/webp" multiple data-camera><span>Take or choose photos</span></label>
  <p class="fine">Up to 6. The first photo is the one shoppers see. Backgrounds are removed for you.</p>
  <label class="f">Tell the AI anything it can’t see (optional)<input data-hint maxlength="300" placeholder="Works great, missing one knob"></label>
  <button type="button" class="btn btn-wide" data-describe ${!ai.enabled() && html`disabled`}>Fill it out from the photo</button>
  ${!ai.enabled() && html`<p class="fine">AI writing is off. Add a free GEMINI_API_KEY to turn it on (the README shows how). You can still type the details.</p>`}
  <p class="aimsg" role="status" data-status></p></div>
<div class="fields">
  <label class="f">Title<input name="title" required maxlength="120" value="${i.title || ''}"></label>
  <label class="f">Description<textarea name="description" rows="5" maxlength="3000">${i.description || ''}</textarea></label>
  <div class="two"><label class="f">Price in dollars<input name="price" required inputmode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value="${i.price ?? (i.price_cents ? (i.price_cents / 100).toFixed(2) : '')}"><small data-range></small></label>
  <label class="f">Packed weight in ounces<input name="weight_oz" required inputmode="numeric" pattern="[0-9]+" value="${i.weight_oz || 16}"><small data-pounds>16 oz is 1 lb</small></label>
  <label class="f">Category<select name="category">${opts(CATEGORIES, i.category || 'Other')}</select></label>
  <label class="f">Condition<select name="condition">${opts(CONDITIONS, i.condition || 'Good')}</select></label></div>
  <label class="check"><input type="checkbox" name="pickup_only" ${i.pickup_only && html`checked`}> Pickup only, don’t offer shipping</label>
  ${!locked && html`<label class="check"><input type="checkbox" name="hidden" ${i.status === 'hidden' && html`checked`}> Keep hidden from shoppers for now</label>`}
  <button class="btn btn-big">${i.id ? 'Save changes' : 'Put it on the table'}</button></div></form>
${i.id && !locked && html`<form method="post" action="/admin/items/${i.id}/delete" data-confirm="Delete this item and its photos? This can’t be undone."><button class="linkish danger">Delete this item</button></form>`}</div>` });
};
r.get('/new', (req, res) => itemForm(req, res, {}));
r.get('/items/:id(\\d{1,9})', async (req, res, next) => {
  const [i] = await q('SELECT * FROM items WHERE id = $1', [req.params.id]);
  if (!i) return next();
  i.photo_ids = (await q('SELECT id FROM photos WHERE item_id = $1 ORDER BY position', [i.id])).map((p) => p.id);
  return itemForm(req, res, i);
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
async function save(req, res, id) {
  const b = req.body;
  const i = { id, title: field(b, 'title', 120), description: field(b, 'description', 3000), category: CATEGORIES.includes(b.category) ? b.category : 'Other',
    condition: CONDITIONS.includes(b.condition) ? b.condition : 'Good', price: field(b, 'price', 12), weight_oz: parseInt(b.weight_oz, 10), pickup_only: b.pickup_only === 'on',
    status: b.hidden === 'on' ? 'hidden' : 'available', photo_ids: String(b.photos || '').split(',').filter((x) => UUID.test(x)).slice(0, 6) };
  const cents = /^\d{1,5}(\.\d{1,2})?$/.test(i.price) ? Math.round(+i.price * 100) : 0;
  if (!i.title) return itemForm(req, res, i, 'Add a title.');
  if (!cents) return itemForm(req, res, i, 'Enter a price like 3 or 2.50.');
  if (!(i.weight_oz > 0 && i.weight_oz < 100000)) return itemForm(req, res, { ...i, weight_oz: 16 }, 'Enter the packed weight in ounces.');
  await db.tx(async (t) => {
    const vals = [i.title, i.description, i.category, i.condition, cents, i.weight_oz, i.pickup_only, i.status];
    if (id) {
      // A held or sold item keeps its status whatever the form says.
      const done = await t(`UPDATE items SET title=$1, description=$2, category=$3, condition=$4, price_cents=$5, weight_oz=$6, pickup_only=$7,
        status = CASE WHEN status IN ('reserved','sold') THEN status ELSE $8 END WHERE id=$9 RETURNING id`, [...vals, id]);
      if (!done.length) throw fail('That item no longer exists.', 404);
    } else [{ id: i.id }] = await t(`INSERT INTO items (title, description, category, condition, price_cents, weight_oz, pickup_only, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, vals);
    await t('DELETE FROM photos WHERE item_id = $1 AND NOT (id = ANY($2::uuid[]))', [i.id, i.photo_ids]);
    for (const [n, p] of i.photo_ids.entries()) await t('UPDATE photos SET item_id = $1, position = $2 WHERE id = $3 AND (item_id IS NULL OR item_id = $1)', [i.id, n, p]);
  });
  res.redirect(303, i.status === 'hidden' ? '/admin?show=hidden' : '/admin');
}
r.post('/items', (req, res) => save(req, res, null));
r.post('/items/:id(\\d{1,9})', (req, res) => save(req, res, +req.params.id));
r.post('/items/:id(\\d{1,9})/delete', async (req, res) => {
  const [used] = await q('SELECT 1 FROM order_items WHERE item_id = $1 LIMIT 1', [req.params.id]);
  if (used) await q(`UPDATE items SET status = 'hidden' WHERE id = $1 AND status = 'available'`, [req.params.id]); // kept for order history
  else await q(`DELETE FROM items WHERE id = $1 AND status IN ('available','hidden')`, [req.params.id]);
  res.redirect(303, '/admin');
});

// ---------- photos and AI ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
r.post('/api/photos', upload.single('photo'), async (req, res) => {
  if (!req.file) throw fail('Choose a photo first.');
  const cutout = req.body.cutout === '1';
  let full; let thumb;
  try {
    // Re-encoding also strips the GPS location phones hide inside photos.
    const base = sharp(req.file.buffer, { limitInputPixels: 80e6 }).rotate();
    if (cutout) {
      // Trim the empty space so the item stands on the shelf, and keep the background transparent.
      const none = { r: 0, g: 0, b: 0, alpha: 0 };
      full = await sharp(await base.ensureAlpha().trim({ background: none, threshold: 12 }).png().toBuffer()).resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
      thumb = await sharp(full).resize(520, 520, { fit: 'contain', position: 'bottom', background: none }).webp({ quality: 82 }).toBuffer();
    } else {
      full = await base.clone().flatten({ background: '#fff' }).resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
      thumb = await base.clone().flatten({ background: '#fff' }).resize(520, 520, { fit: 'cover' }).jpeg({ quality: 76 }).toBuffer();
    }
  } catch { throw fail('That photo couldn’t be read. Use a JPG or PNG.'); }
  const [p] = await q('INSERT INTO photos (full_jpg, thumb_jpg, cutout) VALUES ($1, $2, $3) RETURNING id', [full, thumb, cutout]);
  res.json({ id: p.id, cutout });
});
r.post('/api/describe', rateLimit({ store: new db.HitStore('ai'), windowMs: 3600_000, limit: 200, validate: { forwardedHeader: false }, legacyHeaders: false, message: { error: 'That’s a lot of photos. Wait a bit and try again.' } }), async (req, res) => {
  if (!ai.enabled()) throw fail('AI writing is off. Add a free GEMINI_API_KEY to turn it on.');
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).filter((x) => UUID.test(x)).slice(0, 4);
  const rows = await q('SELECT full_jpg FROM photos WHERE id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], id)', [ids]);
  if (!rows.length) throw fail('Add a photo first.');
  try { res.json(await ai.describe(await Promise.all(rows.map((x) => sharp(x.full_jpg).flatten({ background: '#fff' }).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer())), field(req.body, 'hint', 300))); } catch (e) {
    console.error('AI error:', e.message);
    const own = process.env.GEMINI_API_KEY ? 'Wait a minute and try again, or type the details yourself.' : 'For your own free allowance, add a GEMINI_API_KEY (the README shows how). Until then, try again later or type the details yourself.';
    throw fail(e.status === 429 ? `The free AI is full right now. Your photo is fine. ${own}` : e.status === 401 ? 'The AI key isn’t valid. Check it in Vercel, then redeploy.' : e.status === 402 ? 'The AI account is out of credit.'
      : `The AI didn’t answer. Your photo is fine. ${own}`, 422);
  }
});

// ---------- orders ----------
r.get('/orders', async (req, res) => {
  await cards.syncOpen();
  const all = req.query.show === 'done';
  const rows = await q(`SELECT o.*, (SELECT string_agg(title, ', ' ORDER BY item_id) FROM order_items WHERE order_id = o.id) AS what FROM orders o
    WHERE status ${all ? '' : 'NOT'} IN ('shipped','picked_up','cancelled')
    ORDER BY ${all ? 'id DESC' : `array_position(ARRAY['payment_sent','paid','awaiting_payment'], status), id`} LIMIT 300`);
  await page(req, res, { title: 'Orders', body: html`<div class="wrap page"><h1>Orders</h1>
<nav class="cats" aria-label="Order status"><a href="/admin/orders" ${!all && html`aria-current="true"`}>To do</a><a href="/admin/orders?show=done" ${all && html`aria-current="true"`}>Finished</a></nav>
${rows.length ? html`<ul class="orders">${rows.map((o) => html`<li><a href="/admin/orders/${o.id}"><span><b>${o.number}</b> ${o.name}<small>${o.what}</small></span><span class="st st-${o.status}">${STATUS[o.status]}</span><span>${o.delivery === 'ship' ? 'Ship' : 'Pickup'}</span><b>${exact(o.total_cents)}</b></a></li>`)}</ul>` : html`<div class="empty"><p>${all ? 'No finished orders yet.' : 'No open orders.'}</p></div>`}</div>` });
});

// The USPS label box on a paid order. byHand is the Click-N-Ship way, kept as a backup.
function labelPanel(o, s, l, problem, byHand) {
  const post = (action, label, cls, confirm) => html`<form method="post" action="/admin/orders/${o.id}/label/${action}" ${confirm && html`data-confirm="${confirm}"`} data-once><button class="${cls}">${label}</button></form>`;
  const wrap = (title, body, tail = true) => html`<section class="panel noprint" id="label"><h2>${title}</h2>
    ${labels.testMode() && html`<p class="note">Test mode. Labels are free but USPS won’t accept them.</p>`}${(problem || l?.problem) && html`<p class="note bad" role="alert">${problem || l.problem}</p>`}${body}
    ${tail && html`<details><summary>Make the label by hand on USPS.com instead</summary>${byHand}</details>`}</section>`;
  if (!labels.enabled()) return html`<section class="panel noprint"><h2>Make the USPS label</h2><p class="fine">To buy and print labels right here, add a SHIPPO_API_TOKEN (the README shows how).</p>${byHand}</section>`;
  if (l?.state === 'bought') {
    const diff = o.shipping_cents - l.amount_cents;
    return wrap('Your USPS label is ready', html`<p>${l.service}, ${exact(l.amount_cents)}. The buyer paid ${exact(o.shipping_cents)} for shipping${diff < 0 ? `, so this one cost you ${exact(-diff)} extra` : ''}. ${l.tracking && html`Tracking number <b>${l.tracking}</b>.`}</p>
      <div class="acts"><a class="btn btn-big" href="/admin/orders/${o.id}/label.pdf" target="_blank">Print the label</a>
      <form method="post" action="/admin/orders/${o.id}/shipped" data-once><input type="hidden" name="tracking" value="${l.test ? '' : l.tracking}"><button class="btn btn-plain">Mark as shipped</button></form>
      ${post('refund', 'Refund this label', 'linkish danger', 'Refund this label? Only do this if you have not used it. You can’t mail anything with it afterward.')}</div>
      <p class="fine">Mark it as shipped once USPS has the box. Then the buyer sees the tracking number.</p>`, false);
  }
  if (l?.state === 'buying' || l?.state === 'refunding') return wrap(l.state === 'buying' ? 'Is this label bought?' : 'Refund in progress', html`<p>${l.state === 'buying' ? `The connection dropped while buying ${l.service} for ${exact(l.amount_cents)}. Ask Shippo whether it went through before doing anything else.` : 'Reload this page in a minute.'}</p>${l.state === 'buying' && post('check', 'Check with Shippo', 'btn')}${l.state === 'refunding' && l.stale && post('refund', 'Try the refund again', 'btn')}`, false);
  const box = l?.quotes?.box || { oz: o.weight_oz, length: 10, width: 8, height: 4 };
  const num = (n, label, v) => html`<label class="f">${label}<input name="${n}" value="${v}" required inputmode="decimal" pattern="[0-9]+([.][0-9]+)?"></label>`;
  return wrap('Buy the USPS label', html`${!labels.fromReady(s) ? html`<p>First, <a href="/admin/settings#label-address">add your return address in Settings</a>. USPS needs it for every label.</p>` : html`
    ${l?.state === 'refunded' && html`<p class="note">The last label was sent back for a refund. It shows up as credit in Shippo.</p>`}
    <p>Pack the box, then weigh and measure it. If the numbers are too low, USPS charges you the difference.</p>
    <form method="post" action="/admin/orders/${o.id}/label/quote" class="box" data-once>${num('pounds', 'Pounds', Math.floor(box.oz / 16))}${num('ounces', 'Ounces', Math.round(box.oz % 16 * 10) / 10)}${num('length', 'Length (in)', box.length)}${num('width', 'Width (in)', box.width)}${num('height', 'Height (in)', box.height)}<button class="btn">${l?.state === 'quoted' ? 'Update prices' : 'Get USPS prices'}</button></form>
    ${l?.state === 'quoted' && html`<ul class="rates">${l.quotes.rates.map((r) => html`<li><span><b>${r.service}</b><small>${r.days ? `About ${r.days} day${r.days > 1 ? 's' : ''}` : ''}</small></span>
      <form method="post" action="/admin/orders/${o.id}/label/buy" data-once data-confirm="${labels.testMode() ? `Make a free test label (${r.service})?` : `Buy this ${r.service} label for ${exact(r.cents)}? Shippo will charge you.`}"><input type="hidden" name="rate" value="${r.id}"><button class="btn">Buy for ${exact(r.cents)}</button></form></li>`)}</ul><p class="fine">The buyer paid ${exact(o.shipping_cents)} for shipping.</p>`}`}`);
}

r.get('/orders/:id(\\d{1,9})', async (req, res, next) => {
  const find = async () => (await q(`SELECT *, now() - created_at > interval '24 hours' AS old FROM orders WHERE id = $1`, [req.params.id]))[0];
  let o = await find();
  if (!o) return next();
  if (await cards.sync(o)) o = await find();
  const s = await db.settings();
  const label = await labels.get(o.id);
  const lines = await q('SELECT * FROM order_items WHERE order_id = $1 ORDER BY item_id', [o.id]);
  const act = (action, label, cls = 'btn', confirm) => html`<form method="post" action="/admin/orders/${o.id}/${action}" ${confirm && html`data-confirm="${confirm}"`}><button class="${cls}">${label}</button></form>`;
  const unpaid = ['awaiting_payment', 'payment_sent'].includes(o.status);
  const address = [o.name, o.address1, o.address2, `${o.city}, ${o.state} ${o.zip}`].filter(Boolean);
  const link = `${process.env.SITE_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`}/order/${o.token}`;
  const mail = `mailto:${encodeURIComponent(o.email)}?subject=${encodeURIComponent(`${s.store_name} order ${o.number}`)}&body=${encodeURIComponent(`Hi ${o.name},\n\n\n\nYour order page: ${link}`)}`;
  await page(req, res, { s, title: `Order ${o.number}`, scripts: ['/admin.js'], body: html`<div class="wrap page order"><p class="noprint"><a href="/admin/orders">All orders</a></p>
<div class="headrow"><h1>Order ${o.number}</h1><span class="st st-${o.status}">${STATUS[o.status]}</span></div>
${o.card_paid && html`<p class="note ${o.card_test || (o.status === 'cancelled' && !o.card_refunded) ? 'bad' : ''} noprint">${o.card_test ? 'Paid with a TEST card. This is not real money, so don’t ship it.' : o.card_refunded ? 'Paid by card, then refunded.' : o.status === 'cancelled' ? 'The buyer paid by card on a cancelled order. Refund them in Stripe.' : 'Paid by card. Stripe confirmed the full amount.'}</p>`}
${unpaid && html`<section class="panel noprint"><h2>${s.paypal ? 'Check the payment' : 'Waiting for payment'}</h2>${o.card_session && html`<p>If they pay by card, this order changes to “Paid” by itself. Reload to check.</p>`}
  ${s.paypal && html`<p>Look in PayPal for <b>${exact(o.total_cents)}</b> from ${o.name}, with ${o.number} in the note. Confirm only after you see the money there. A buyer pressing “I’ve paid” is not proof.</p>
  <div class="acts"><a class="btn btn-plain" href="https://www.paypal.com/activities" target="_blank" rel="noopener noreferrer">Open PayPal activity</a>${act('paid', 'I see the payment')}</div>`}
  ${o.old && html`<p class="fine">This order is over a day old. If no money came, cancel it to put the items back on sale.</p>`}</section>`}
${o.status === 'paid' && o.delivery === 'ship' && labelPanel(o, s, label, req.query.problem, html`<ol class="steps">
  <li>Open Click-N-Ship and sign in to your free USPS.com account.<br><a class="btn btn-plain" href="https://cnsb.usps.com/" target="_blank" rel="noopener noreferrer">Open Click-N-Ship</a></li>
  <li>Copy each part of the address, and use a weight of <b>${weight(o.weight_oz)}</b> (weigh the packed box if you can). The buyer paid ${exact(o.shipping_cents)} for shipping.
    <div class="copies">${[['Name', o.name], ['Street', o.address1], ['Unit', o.address2], ['City', o.city], ['State', o.state], ['ZIP', o.zip], ['Email', o.email]].filter((x) => x[1]).map(([k, v]) => html`<button type="button" data-copy="${v}"><small>${k}</small>${v}</button>`)}<button type="button" data-copy="${address.join('\n')}"><small>Everything</small>Whole address</button></div></li>
  <li>Buy and print the label, then paste the tracking number here.
    <form method="post" action="/admin/orders/${o.id}/shipped" class="inline"><label class="f">USPS tracking number<input name="tracking" maxlength="40" autocomplete="off"></label><button class="btn">Mark as shipped</button></form></li></ol>`)}
${o.status !== 'paid' && label?.state === 'bought' && html`<p class="noprint"><a href="/admin/orders/${o.id}/label.pdf" target="_blank">Print the USPS label again</a></p>`}
${o.status === 'paid' && o.delivery === 'pickup' && html`<section class="panel noprint"><h2>Arrange pickup</h2><p>Email ${o.name} to pick a time, then mark it done when they’ve collected it.</p><div class="acts"><a class="btn btn-plain" href="${mail}">Email the buyer</a>${act('picked_up', 'Mark as picked up')}</div></section>`}
<div class="slip"><section><h2>Packing slip</h2><p class="printonly">${s.store_name}, Silverton, Oregon</p><dl class="sum">${lines.map((l) => html`<dt>${l.title}</dt><dd>${exact(l.price_cents)}</dd>`)}<dt>${o.delivery === 'ship' ? 'USPS shipping' : 'Pickup'}</dt><dd>${exact(o.shipping_cents)}</dd><dt>Total</dt><dd>${exact(o.total_cents)}</dd></dl></section>
<section><h2>Buyer</h2><p>${o.delivery === 'ship' ? (o.email ? address : ['Erased']).map((a, n) => html`${n > 0 && html`<br>`}${a}`) : o.name}</p><p class="noprint"><a href="${mail}">${o.email}</a>${o.phone && html`<br>${o.phone}`}</p>${o.note && html`<p class="note">“${o.note}”</p>`}
${o.tracking && html`<p>Tracking: <a href="https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(o.tracking)}" target="_blank" rel="noopener noreferrer">${o.tracking}</a></p>`}</section></div>
<div class="acts noprint"><button type="button" class="btn btn-plain" data-print>Print packing slip</button><a class="btn btn-plain" href="/order/${o.token}">See the buyer’s page</a>
${(unpaid || o.status === 'paid') && act('cancel', o.card_paid ? 'Cancel and refund the card' : 'Cancel order', 'linkish danger', o.card_paid ? `Cancel this order and refund ${exact(o.total_cents)} to the buyer’s card? The items go back on sale. This can’t be undone.` : o.status === 'paid' ? 'Cancel this paid order? The items go back on sale. You need to send the refund yourself in PayPal.' : 'Cancel this order and put the items back on sale? Check PayPal first.')}
${['shipped', 'picked_up', 'cancelled'].includes(o.status) && o.email && act('erase', 'Erase buyer details', 'linkish danger', 'Erase this buyer’s name, email, phone, address, note and tracking number? The items and prices stay for your records. This can’t be undone.')}</div></div>` });
});

const MOVES = { paid: ['awaiting_payment', 'payment_sent'], shipped: ['paid'], picked_up: ['paid'], cancel: ['awaiting_payment', 'payment_sent', 'paid'] };
// Cards: never cancel an order the buyer can still pay for, and send the money back first if they have paid.
async function beforeCancel(id) {
  const [o] = await q('SELECT * FROM orders WHERE id = $1', [id]);
  if (!o || !MOVES.cancel.includes(o.status)) return;
  if ((await q(`SELECT 1 FROM labels WHERE order_id = $1 AND state IN ('buying','bought','refunding')`, [id])).length) return; // refused below
  let justPaid;
  try { justPaid = await cards.close(o); } catch (e) { console.error('Could not close card page:', e.message); throw fail('Stripe didn’t confirm the payment page is closed, so nothing was cancelled. Try again in a minute.', 502); }
  if (justPaid) throw fail('The buyer just paid by card. Reload the order. You can still cancel it, which refunds them.', 409);
  if (o.card_paid && !o.card_refunded) {
    try { await cards.refund(o); } catch (e) {
      if (e.code !== 'charge_already_refunded') { console.error('Refund failed:', o.number, e.message); throw fail('Stripe didn’t make the refund, so nothing was cancelled. Try again, or refund it on stripe.com.', 502); }
    }
    await q('UPDATE orders SET card_refunded = true WHERE id = $1', [id]);
  }
}
r.post('/orders/:id(\\d{1,9})/:action(paid|shipped|picked_up|cancel)', async (req, res) => {
  const { id, action } = req.params;
  if (action === 'cancel') await beforeCancel(id);
  if (action === 'paid') { // confirmed by hand, so close the card page to stop a second payment
    const [o] = await q('SELECT * FROM orders WHERE id = $1', [id]);
    let byCard = false;
    try { byCard = o && await cards.close(o); } catch (e) { console.error('Could not close card page:', e.message); throw fail('Stripe didn’t confirm the card page is closed, so nothing changed. Try again in a minute.', 502); }
    if (byCard) throw fail('This buyer also just paid by card. Reload the order, and refund one of the two payments.', 409);
  }
  await db.tx(async (t) => {
    const [o] = await t('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id]);
    const kindOk = action === 'shipped' ? o?.delivery === 'ship' : action === 'picked_up' ? o?.delivery === 'pickup' : true;
    if (!o || !MOVES[action].includes(o.status) || !kindOk) throw fail('This order already changed. Go back and reload it.', 409);
    if (action === 'cancel' && (await t(`SELECT 1 FROM labels WHERE order_id = $1 AND state IN ('buying','bought','refunding')`, [id])).length) throw fail('This order has a USPS label. Refund the label first, then cancel.', 409);
    const theirs = '(SELECT item_id FROM order_items WHERE order_id = $1)';
    if (action === 'paid') {
      await t(`UPDATE orders SET status = 'paid', paid_at = now() WHERE id = $1`, [id]);
      await t(`UPDATE items SET status = 'sold' WHERE id IN ${theirs}`, [id]);
    } else if (action === 'cancel') {
      await t(`UPDATE orders SET status = 'cancelled', done_at = now() WHERE id = $1`, [id]);
      await t(`UPDATE items SET status = 'available' WHERE id IN ${theirs}`, [id]);
    } else await t('UPDATE orders SET status = $2, tracking = $3, done_at = now() WHERE id = $1', [id, action, field(req.body, 'tracking', 40).replace(/[^\w]/g, '')]);
  });
  res.redirect(303, `/admin/orders/${id}`);
});

// ---------- USPS labels ----------
const paidOrder = async (id) => {
  const [o] = await q(`SELECT * FROM orders WHERE id = $1 AND status = 'paid' AND delivery = 'ship'`, [id]);
  if (!o) throw fail('Confirm the payment before making a label.', 409);
  return o;
};
r.post('/orders/:id(\\d{1,9})/label/:action(quote|buy|check|refund)', async (req, res) => {
  const { id, action } = req.params; const b = req.body;
  const back = (problem) => res.redirect(303, `/admin/orders/${id}${problem ? `?problem=${encodeURIComponent(problem)}` : ''}#label`);
  if (!labels.enabled()) throw fail('Add a SHIPPO_API_TOKEN to make labels here.');
  const o = await paidOrder(id);
  const s = await db.settings();
  try {
    if (action === 'quote') {
      const n = (k) => (/^\d{1,4}(\.\d+)?$/.test(b[k]) ? Number(b[k]) : NaN);
      const box = { oz: Math.round((n('pounds') * 16 + n('ounces')) * 10) / 10, length: n('length'), width: n('width'), height: n('height') };
      if (!(box.oz > 0 && box.oz <= 1120)) return back('Enter the weight. USPS takes up to 70 pounds.');
      if (![box.length, box.width, box.height].every((x) => x > 0 && x <= 130)) return back('Enter the box size in inches.');
      await labels.quote(o, s, box);
    } else if (action === 'buy') await labels.buy(+id, String(b.rate || ''), s);
    else if (action === 'check') await labels.check(+id);
    else await labels.refund(+id);
  } catch (e) { if (e.friendly) return back(e.message); throw e; }
  back();
});
r.get('/orders/:id(\\d{1,9})/label.pdf', async (req, res, next) => {
  let file; try { file = await labels.pdf(req.params.id); } catch (e) { if (e.friendly) throw fail(e.message, 502); throw e; }
  if (!file) return next();
  res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': 'inline; filename="usps-label.pdf"' }).type('pdf').send(file);
});

// For "please delete my information" requests. Keeps what was sold and for how much.
r.post('/orders/:id(\\d{1,9})/erase', async (req, res) => {
  const done = await q(`UPDATE orders SET name = 'Erased', email = '', phone = '', address1 = '', address2 = '', city = '', state = '', zip = '', note = '', tracking = '', token = $2
    WHERE id = $1 AND status IN ('shipped','picked_up','cancelled') RETURNING id`, [req.params.id, crypto.randomBytes(24).toString('base64url')]);
  if (!done.length) throw fail('Finish or cancel this order before erasing the buyer’s details.', 409);
  await q('DELETE FROM labels WHERE order_id = $1', [req.params.id]);
  res.redirect(303, `/admin/orders/${req.params.id}`);
});

// ---------- settings ----------
const settingsPage = async (req, res, v, msg, bad) => {
  const s = await db.settings();
  const f = { ...s, ...v };
  if (bad) res.status(400);
  await page(req, res, { s, title: 'Settings', body: html`<div class="wrap narrow page"><h1>Settings</h1>${msg && html`<p class="note ${bad ? 'bad' : ''}" role="status">${msg}</p>`}
<form method="post" action="/admin/settings" class="stack">
<p class="fine">Cards: ${cards.enabled() ? (cards.testMode() ? 'Stripe is connected in test mode. No real money moves.' : 'Stripe is connected.') : 'to take cards, Apple Pay and Google Pay, add a STRIPE_SECRET_KEY (the README shows how).'}</p>
<label class="f">Your PayPal.me link${cards.enabled() && ' (optional)'}<input name="paypal" value="${f.paypal}" placeholder="paypal.me/YourName" autocapitalize="off" autocomplete="off"><small>Paste the link or just the name. ${cards.enabled() ? 'A second way to pay. You confirm these payments by hand. Leave it empty for cards only.' : 'Buyers pay here.'}</small></label>
${s.paypal && html`<p class="fine"><a href="https://www.paypal.com/paypalme/${encodeURIComponent(s.paypal)}/1USD" target="_blank" rel="noopener noreferrer">Test it: open your link asking for $1</a></p>`}
<label class="f">Shop name<input name="store_name" value="${f.store_name}" required maxlength="60"></label>
<label class="f">Headline<input name="headline" value="${f.headline}" required maxlength="90"></label>
<label class="f">Short intro<input name="intro" value="${f.intro}" maxlength="200"></label>
<label class="f">Email buyers can write to<input name="contact_email" type="email" value="${f.contact_email}" maxlength="200"><small>Shown at the bottom of every page.</small></label>
<label class="f">Pickup instructions<textarea name="pickup_info" rows="3" maxlength="500">${f.pickup_info}</textarea><small>Everyone can see this at checkout, so don’t put your home address here.</small></label>
<label class="f">Returns<textarea name="returns_info" rows="4" maxlength="800">${f.returns_info}</textarea><small>Shown in your terms of service. Only promise what you’ll do.</small></label>
<label class="f">Shipping prices<textarea name="shipping_tiers" rows="8">${f.shipping_tiers}</textarea><small>Pounds = dollars, one per line. “2 = 13” means orders up to 2 lb pay $13. Heavier than the last line is pickup only. These are starting guesses: compare them with USPS prices.</small></label>
<h2 id="label-address">USPS labels</h2>
<p class="fine">Your return address goes on labels, so buyers who get mail from you will see it. It isn’t shown on the site. A PO box works too. ${labels.enabled() ? (labels.testMode() ? 'Shippo is connected in test mode.' : 'Shippo is connected.') : 'To buy labels here, add a SHIPPO_API_TOKEN (the README shows how).'}</p>
${[['ship_name', 'Name on the label', 'name'], ['ship_street', 'Street or PO box', 'street-address'], ['ship_city', 'City', 'address-level2'], ['ship_state', 'State (two letters)', 'address-level1'], ['ship_zip', 'ZIP code', 'postal-code'], ['ship_phone', 'Phone (USPS requires it)', 'tel'], ['ship_email', 'Email (USPS requires it)', 'email']].map(([k, label, ac]) => html`<label class="f">${label}<input name="${k}" value="${f[k]}" maxlength="100" autocomplete="${ac}"></label>`)}
<label class="f">Print labels on<select name="label_size"><option value="letter" ${f.label_size !== '4x6' && html`selected`}>Regular paper</option><option value="4x6" ${f.label_size === '4x6' && html`selected`}>4 x 6 label printer</option></select></label>
<button class="btn btn-big">Save changes</button></form></div>` });
};
r.get('/settings', (req, res) => settingsPage(req, res, {}, req.query.saved && 'Changes saved.'));
r.post('/settings', async (req, res) => {
  const v = {};
  for (const [k, max] of [['store_name', 60], ['headline', 90], ['intro', 200], ['contact_email', 200], ['pickup_info', 500], ['returns_info', 800], ['shipping_tiers', 600], ['ship_name', 60], ['ship_street', 80], ['ship_city', 50], ['ship_state', 2], ['ship_zip', 10], ['ship_phone', 20], ['ship_email', 100]]) v[k] = field(req.body, k, max).replace(/\r/g, '');
  const raw = field(req.body, 'paypal', 200);
  v.paypal = raw.replace(/^(https?:\/\/)?(www\.)?(paypal\.me|paypal\.com\/paypalme)\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
  if (v.paypal && !/^[A-Za-z0-9]{1,40}$/.test(v.paypal)) return settingsPage(req, res, { ...v, paypal: raw }, 'That doesn’t look like a PayPal.me link. It should be like paypal.me/YourName.', true);
  if (!v.store_name || !v.headline) return settingsPage(req, res, v, 'Shop name and headline can’t be empty.', true);
  if (!v.returns_info) return settingsPage(req, res, v, 'Write your returns rule. If you take none, say so.', true);
  if (!db.parseTiers(v.shipping_tiers)) return settingsPage(req, res, v, 'Write each shipping line like “2 = 13”.', true);
  v.label_size = req.body.label_size === '4x6' ? '4x6' : 'letter';
  v.ship_state = v.ship_state.toUpperCase();
  if (v.ship_name || v.ship_street) { // only checked once they start filling it in
    if (!/^\d{5}(-\d{4})?$/.test(v.ship_zip) || !/^[A-Z]{2}$/.test(v.ship_state)) return settingsPage(req, res, v, 'Check the state and ZIP code in your return address.', true);
    if (v.ship_phone.replace(/\D/g, '').length < 10 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.ship_email)) return settingsPage(req, res, v, 'USPS needs a 10-digit phone number and an email with your return address.', true);
  }
  for (const [k, val] of Object.entries(v)) await q('INSERT INTO settings VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = $2', [k, val]);
  res.redirect(303, '/admin/settings?saved=1');
});

module.exports = r;
