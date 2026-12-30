const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const db = require('./db');
const { html, money, exact, weight, DOTS, sticker, icon, LIGHTS, CATEGORIES, STATUS, layout } = require('./html');
const sign = require('./sign');
const legal = require('./legal');
const cards = require('./cards');
const r = require('./router')();
const { q } = db;

const PER_PAGE = 48;
const FIRST_PHOTO = '(SELECT p.id FROM photos p WHERE p.item_id = i.id ORDER BY p.position LIMIT 1) AS photo, (SELECT p.cutout FROM photos p WHERE p.item_id = i.id ORDER BY p.position LIMIT 1) AS cutout';
const fail = (m, status = 400) => Object.assign(new Error(m), { status });
const field = (b, k, max) => String(b[k] ?? '').trim().slice(0, max);
const cartIds = (req) => [...new Set(String(req.cookies.cart || '').split('.').filter((x) => /^\d{1,9}$/.test(x)).map(Number))].slice(0, 40);
const setCart = (req, res, ids) => ids.length
  ? res.cookie('cart', ids.join('.'), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 14 * 864e5 })
  : res.clearCookie('cart');
const page = async (req, res, opts) => {
  const s = opts.s || await db.settings();
  res.send(layout({ ...opts, s, cart: opts.cart ?? cartIds(req).length }));
};
const pic = (i, size = 'thumb') => i.photo
  ? html`<img src="/photo/${i.photo}/${size}" alt="${i.title}" class="${i.cutout ? 'cut' : ''}" loading="lazy">` : html`<span class="nophoto">No photo</span>`;

const shipText = (i, s) => { const c = i.pickup_only ? null : db.shippingFor(i.weight_oz, s); return c === null ? 'Pickup only' : `Pick up free or ship for ${money(c)}`; };
const addForm = (i, inCart) => inCart.has(i.id) ? html`<a class="btn btn-ghost" href="/cart">In your cart</a>`
  : html`<form method="post" action="/cart/add"><input type="hidden" name="id" value="${i.id}"><button class="btn btn-sun">Add to cart<span class="sr">: ${i.title}</span></button></form>`;

r.get('/photo/:id/:size', async (req, res, next) => {
  if (!/^[0-9a-f-]{36}$/.test(req.params.id)) return next();
  const col = req.params.size === 'full' ? 'full_jpg' : 'thumb_jpg';
  const [p] = await q(`SELECT ${col} AS b FROM photos WHERE id = $1`, [req.params.id]);
  if (!p) return next();
  res.set('Cache-Control', 'public, max-age=31536000, immutable').type(p.b[0] === 0x52 ? 'webp' : 'jpeg').send(p.b);
});

r.get('/', async (req, res) => {
  const s = await db.settings();
  const term = field(req.query, 'q', 80);
  const cat = CATEGORIES.includes(req.query.cat) ? req.query.cat : '';
  const dot = DOTS.findIndex((d) => d.key === req.query.dot);
  const pg = Math.min(500, Math.max(1, parseInt(req.query.page, 10) || 1));
  const where = [`i.status = 'available'`]; const args = [];
  if (term) { args.push(`%${term.replace(/[\\%_]/g, '\\$&')}%`); where.push(`(i.title ILIKE $${args.length} OR i.description ILIKE $${args.length})`); }
  if (cat) { args.push(cat); where.push(`i.category = $${args.length}`); }
  if (dot >= 0) {
    if (dot > 0) { args.push(DOTS[dot - 1].max); where.push(`i.price_cents > $${args.length}`); }
    if (DOTS[dot].max < Infinity) { args.push(DOTS[dot].max); where.push(`i.price_cents <= $${args.length}`); }
  }
  const items = await q(`SELECT i.id, i.title, i.description, i.condition, i.weight_oz, i.price_cents, i.pickup_only, ${FIRST_PHOTO} FROM items i
    WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC, i.id DESC LIMIT ${PER_PAGE + 1} OFFSET ${(pg - 1) * PER_PAGE}`, args);
  const more = items.length > PER_PAGE; items.length = Math.min(items.length, PER_PAGE);
  const filtered = term || cat || dot >= 0;
  const cats = await q(`SELECT category, count(*)::int AS n FROM items WHERE status = 'available' GROUP BY category`);
  const count = Object.fromEntries(cats.map((c) => [c.category, c.n]));
  const total = cats.reduce((a, c) => a + c.n, 0);
  const inCart = new Set(cartIds(req));
  const link = (o) => {
    const p = new URLSearchParams(Object.entries({ q: term, cat, dot: dot >= 0 ? DOTS[dot].key : '', ...o }).filter(([, v]) => v));
    return `/${p.size ? `?${p}` : ''}#finds`;
  };
  // The newest item gets the big spot when nobody is searching or filtering.
  const feature = !filtered && pg === 1 && items.length > 3 && items[0].photo ? items[0] : null;
  const shelf = feature ? items.slice(1) : items;
  await page(req, res, { s, home: true, body: html`
${!filtered && pg === 1 && html`<section class="hero"><div class="hero-in">
  <div class="hero-text"><h1>${s.headline}</h1><p>${s.intro}</p><a class="btn btn-big" href="#finds">Dig through the tables</a></div>
  ${sign(s.store_name)}
</div></section>`}
<section class="market" id="finds"><div class="lights" aria-hidden="true">${LIGHTS}</div><div class="wrap">
  <div class="market-head"><h2>${term ? `Results for “${term}”` : cat || 'On the tables now'}</h2>
    <form class="search" action="/#finds" role="search">
      <label class="sr" for="q">Search the sale</label><input id="q" name="q" type="search" value="${term}" placeholder="Search the sale">
      ${cat && html`<input type="hidden" name="cat" value="${cat}">`}<button class="btn btn-sun">Search</button></form></div>
  <div class="market-body">
  <nav class="signpost" aria-label="Categories">${total > 0 && html`<a class="board" href="${link({ cat: '' })}" ${!cat && html`aria-current="true"`}>${icon('Everything')}<span>Everything</span><b>${total}</b></a>${CATEGORIES.filter((c) => count[c]).map((c) => html`<a class="board" href="${link({ cat: c })}" ${c === cat && html`aria-current="true"`}>${icon(c)}<span>${c}</span><b>${count[c]}</b></a>`)}`}</nav>
  <div class="stalls">
  <div class="dots" role="group" aria-label="Shop by price tag">${DOTS.map((d, n) => html`<a class="ptag dot-${d.key} ${n === dot ? 'on' : ''}" href="${link({ dot: n === dot ? '' : d.key })}" ${n === dot && html`aria-current="true"`}>${d.label}</a>`)}${dot >= 0 && html`<a class="clear" href="${link({ dot: '' })}">Show all prices</a>`}</div>
  ${feature && html`<article class="feature"><a class="feature-pic" href="/item/${feature.id}">${pic(feature, 'full')}</a><div><p class="fresh">Just put out</p><h3><a href="/item/${feature.id}">${feature.title}</a></h3>
    <p>${feature.description.length > 190 ? `${feature.description.slice(0, 187).trimEnd()}…` : feature.description}</p><p class="facts">Condition: ${feature.condition.toLowerCase()}. ${shipText(feature, s)}.</p>
    <div class="buy">${sticker(feature.price_cents, 'ptag-lg')}${addForm(feature, inCart)}</div></div></article>`}
  ${shelf.length ? html`<ul class="shelves">${shelf.map((i) => html`<li><div class="stand"><a href="/item/${i.id}" tabindex="-1" aria-hidden="true">${pic(i)}</a>${sticker(i.price_cents)}</div>
    <div class="label"><h3><a href="/item/${i.id}">${i.title}</a></h3><p class="facts">Condition: ${i.condition.toLowerCase()}. ${shipText(i, s)}</p>${addForm(i, inCart)}</div></li>`)}</ul>`
    : !feature && html`<div class="empty"><p>${filtered ? 'Nothing matches that right now.' : 'The tables are being set up. Check back soon.'}</p>${filtered && html`<a class="btn btn-sun" href="/#finds">Show everything</a>`}</div>`}
  ${(pg > 1 || more) && html`<p class="pager">${pg > 1 && html`<a class="btn btn-sun" href="${link({ page: pg - 1 })}">Newer finds</a>`}${more && html`<a class="btn btn-sun" href="${link({ page: pg + 1 })}">Older finds</a>`}</p>`}
  </div></div></div></section>` });
});

r.get('/item/:id', async (req, res, next) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return next();
  const [i] = await q(`SELECT * FROM items WHERE id = $1 AND status <> 'hidden'`, [req.params.id]);
  if (!i) return next();
  const s = await db.settings();
  const photos = await q('SELECT id, cutout FROM photos WHERE item_id = $1 ORDER BY position', [i.id]);
  const ship = i.pickup_only ? null : db.shippingFor(i.weight_oz, s);
  const inCart = cartIds(req).includes(i.id);
  await page(req, res, { s, title: i.title, description: i.description.slice(0, 160), scripts: ['/shop.js'], body: html`
<div class="wrap page item"><div class="photos">
  <div class="mainpic">${photos[0] ? html`<img id="mainpic" class="${photos[0].cutout ? 'cut' : ''}" src="/photo/${photos[0].id}/full" alt="${i.title}">` : html`<span class="nophoto">No photo</span>`}${sticker(i.price_cents, 'dot-lg')}</div>
  ${photos.length > 1 && html`<div class="thumbs">${photos.map((p, n) => html`<a href="/photo/${p.id}/full" data-photo="${p.cutout ? 'cut' : ''}" aria-label="Photo ${n + 1}"><img src="/photo/${p.id}/thumb" alt=""></a>`)}</div>`}
</div><div class="about">
  <h1>${i.title}</h1><p class="desc">${i.description}</p>
  <dl><dt>Condition</dt><dd>${i.condition}</dd><dt>Category</dt><dd><a href="/?cat=${encodeURIComponent(i.category)}#finds">${i.category}</a></dd>
  <dt>Pickup</dt><dd>Free in Silverton</dd><dt>USPS shipping</dt><dd>${ship === null ? 'Not available, pickup only' : `${money(ship)}, less per item when you buy several`}</dd></dl>
  ${i.status === 'sold' ? html`<p class="note">This one sold.</p>` : i.status === 'reserved' ? html`<p class="note">Someone is buying this right now.</p>`
    : inCart ? html`<a class="btn btn-big" href="/cart">In your cart. Go to cart</a>`
    : html`<form method="post" action="/cart/add"><input type="hidden" name="id" value="${i.id}"><button class="btn btn-big">Add to cart</button></form>`}
</div></div>` });
});

r.post('/cart/add', (req, res) => {
  const id = String(req.body.id);
  if (/^\d{1,9}$/.test(id)) setCart(req, res, [...new Set([...cartIds(req), +id])]);
  res.redirect(303, '/cart');
});
r.post('/cart/remove', (req, res) => {
  setCart(req, res, cartIds(req).filter((x) => x !== +req.body.id));
  res.redirect(303, '/cart');
});

async function loadCart(req, s) {
  const ids = cartIds(req);
  const items = ids.length ? await q(`SELECT i.*, ${FIRST_PHOTO} FROM items i WHERE i.id = ANY($1) AND i.status = 'available' ORDER BY i.id`, [ids]) : [];
  return { items, gone: ids.length - items.length, ...totals(items, s) };
}
function totals(items, s) {
  const sub = items.reduce((a, i) => a + i.price_cents, 0);
  const oz = items.reduce((a, i) => a + i.weight_oz, 0);
  const pickupOnly = items.filter((i) => i.pickup_only);
  return { sub, oz, pickupOnly, ship: pickupOnly.length || !items.length ? null : db.shippingFor(oz, s) };
}

const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');

async function cartPage(req, res, error, v = {}) {
  const s = await db.settings();
  const c = await loadCart(req, s);
  if (c.gone) setCart(req, res, c.items.map((i) => i.id));
  const least = c.sub + (c.ship === null ? 0 : c.ship); // enough for a card if they ship
  const card = cards.canPay(least);
  const canPay = Boolean(s.paypal) || card;
  const delivery = c.ship === null ? 'pickup' : v.delivery || 'ship';
  const inp = (name, label, attrs = '', cls = '') => html`<label class="f ${cls}">${label}<input name="${name}" value="${v[name] || ''}" ${attrs}></label>`;
  res.status(error ? 400 : 200);
  await page(req, res, { s, title: 'Your cart', cart: c.items.length, scripts: ['/shop.js'], body: html`<div class="wrap page"><h1>Your cart</h1>
${error && html`<p class="note bad" role="alert">${error}</p>`}
${c.gone > 0 && html`<p class="note">${c.gone === 1 ? 'One item' : `${c.gone} items`} in your cart just sold, so we took ${c.gone === 1 ? 'it' : 'them'} out.</p>`}
${!c.items.length ? html`<div class="empty"><p>Your cart is empty.</p><a class="btn" href="/#finds">See what’s on the tables</a></div>` : html`
<div class="checkout"><ul class="lines">${c.items.map((i) => html`<li><a href="/item/${i.id}">${pic(i)}</a><div><a href="/item/${i.id}">${i.title}</a>${i.pickup_only && html`<span class="tag">Pickup only</span>`}
  <form method="post" action="/cart/remove"><input type="hidden" name="id" value="${i.id}"><button class="linkish">Remove</button></form></div><b>${exact(i.price_cents)}</b></li>`)}</ul>
<form class="panel" method="post" action="/checkout" data-checkout data-sub="${c.sub}" data-ship="${c.ship ?? ''}">
  <input type="hidden" name="seen" value="${c.items.map((i) => `${i.id}:${i.price_cents}`).join(',')}"><input type="hidden" name="seen_ship" value="${c.ship ?? ''}">
  <fieldset><legend>How do you want it?</legend>
    <label class="pick"><input type="radio" name="delivery" value="pickup" ${delivery === 'pickup' && html`checked`}><span>Pick up in Silverton<small>${s.pickup_info}</small></span><b>Free</b></label>
    <label class="pick ${c.ship === null ? 'off' : ''}"><input type="radio" name="delivery" value="ship" ${delivery === 'ship' && html`checked`} ${c.ship === null && html`disabled`}><span>Ship by USPS<small>${c.ship === null ? (c.pickupOnly.length ? `Not available: ${c.pickupOnly.map((i) => i.title).join(', ')} is pickup only` : 'This order is too heavy to mail') : `Everything in one box, about ${weight(c.oz)}`}</small></span>${c.ship !== null && html`<b>${exact(c.ship)}</b>`}</label></fieldset>
  <fieldset class="two"><legend>Your details</legend>
    ${inp('name', 'Full name', html`required autocomplete="name" maxlength="100"`, 'wide')}
    ${inp('email', 'Email', html`required type="email" autocomplete="email" maxlength="200"`)}
    ${inp('phone', 'Phone (optional)', html`type="tel" autocomplete="tel" maxlength="30"`)}</fieldset>
  <fieldset class="two" data-address><legend>Shipping address</legend>
    ${inp('address1', 'Street address', html`autocomplete="address-line1" maxlength="100" data-need`, 'wide')}
    ${inp('address2', 'Apt or unit (optional)', html`autocomplete="address-line2" maxlength="60"`, 'wide')}
    ${inp('city', 'City', html`autocomplete="address-level2" maxlength="60" data-need`, 'wide')}
    <label class="f">State<select name="state" autocomplete="address-level1">${STATES.map((x) => html`<option ${x === (v.state || 'OR') && html`selected`}>${x}</option>`)}</select></label>
    ${inp('zip', 'ZIP code', html`autocomplete="postal-code" inputmode="numeric" pattern="[0-9]{5}(-[0-9]{4})?" data-need`)}</fieldset>
  <label class="f">Note to the seller (optional)<textarea name="note" rows="2" maxlength="500">${v.note || ''}</textarea></label>
  <dl class="sum"><dt>Items</dt><dd>${exact(c.sub)}</dd><dt>Shipping</dt><dd data-shipping>${delivery === 'ship' ? exact(c.ship) : 'Free'}</dd><dt>Total</dt><dd data-total>${exact(c.sub + (delivery === 'ship' ? c.ship : 0))}</dd></dl>
  ${canPay ? html`<button class="btn btn-big btn-wide">${card ? 'Continue to payment' : 'Reserve and pay with PayPal'}</button><p class="fine">${card ? 'Card, Apple Pay or Google Pay' : 'We hold your items, then you pay on PayPal'}${card && s.paypal && ', or PayPal'}. By ordering, you agree to our <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>`
    : html`<p class="note">${cards.enabled() ? 'Card payments start at 50 cents. Add another item to check out.' : 'Online payment isn’t switched on yet. Please check back soon.'}</p>`}
</form></div>`}</div>` });
}
r.get('/cart', (req, res) => cartPage(req, res));

const slow = (name, limit, minutes) => rateLimit({ store: new db.HitStore(name), validate: { forwardedHeader: false }, windowMs: minutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: 'Too many tries. Wait a few minutes and try again.' });

r.post('/checkout', slow('checkout', 12, 60), async (req, res) => {
  const b = req.body;
  const v = { delivery: b.delivery === 'ship' ? 'ship' : 'pickup', name: field(b, 'name', 100), email: field(b, 'email', 200), phone: field(b, 'phone', 30),
    address1: field(b, 'address1', 100), address2: field(b, 'address2', 60), city: field(b, 'city', 60), state: field(b, 'state', 2), zip: field(b, 'zip', 10), note: field(b, 'note', 500) };
  const s = await db.settings();
  const ids = cartIds(req);
  if (!s.paypal && !cards.enabled()) return cartPage(req, res, 'Online payment isn’t switched on yet.', v);
  if (!ids.length) return cartPage(req, res);
  if (!v.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return cartPage(req, res, 'Enter your name and a valid email address.', v);
  if (v.delivery === 'ship') {
    if (!v.address1 || !v.city || !STATES.includes(v.state) || !/^\d{5}(-\d{4})?$/.test(v.zip)) return cartPage(req, res, 'Fill in the full shipping address, including a 5-digit ZIP code.', v);
  } else Object.assign(v, { address1: '', address2: '', city: '', state: '', zip: '' });

  let token;
  try {
    token = await db.tx(async (t) => {
      // Lock the rows so two people can't buy the same one-of-a-kind item.
      const items = await t(`SELECT * FROM items WHERE id = ANY($1) ORDER BY id FOR UPDATE`, [ids]);
      if (items.length !== ids.length || items.some((i) => i.status !== 'available')) throw fail('Someone just bought an item in your cart. Check what’s left and try again.');
      const { sub, oz, ship } = totals(items, s);
      if (v.delivery === 'ship' && ship === null) throw fail('This order can’t be mailed. Choose pickup instead.');
      if (b.seen !== items.map((i) => `${i.id}:${i.price_cents}`).join(',') || (v.delivery === 'ship' && String(ship) !== b.seen_ship)) throw fail('A price changed since you opened your cart. Check the new total and try again.');
      const shipping = v.delivery === 'ship' ? ship : 0;
      if (!s.paypal && !cards.canPay(sub + shipping)) throw fail('Card payments start at 50 cents. Add another item to check out.');
      const [o] = await t(`INSERT INTO orders (token, delivery, name, email, phone, address1, address2, city, state, zip, note, items_cents, shipping_cents, total_cents, weight_oz)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id, token`,
      [crypto.randomBytes(24).toString('base64url'), v.delivery, v.name, v.email, v.phone, v.address1, v.address2, v.city, v.state, v.zip, v.note, sub, shipping, sub + shipping, oz]);
      for (const i of items) await t('INSERT INTO order_items VALUES ($1,$2,$3,$4)', [o.id, i.id, i.title, i.price_cents]);
      await t(`UPDATE items SET status = 'reserved' WHERE id = ANY($1)`, [ids]);
      return o.token;
    });
  } catch (e) {
    if (e.status) return cartPage(req, res, e.message, v);
    throw e;
  }
  setCart(req, res, []);
  // Straight to the card page. PayPal is offered on the order page if they come back without paying.
  const [o] = await q('SELECT * FROM orders WHERE token = $1', [token]);
  if (cards.canPay(o.total_cents)) return toCard(req, res, o);
  res.redirect(303, `/order/${token}`);
});

const getOrder = async (req) => /^[\w-]{32}$/.test(req.params.token) ? (await q('SELECT * FROM orders WHERE token = $1', [req.params.token]))[0] : null;

const siteUrl = (req) => (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
async function toCard(req, res, o) {
  try {
    const lines = await q('SELECT title, price_cents FROM order_items WHERE order_id = $1 ORDER BY item_id', [o.id]);
    return res.redirect(303, await cards.start(o, lines, siteUrl(req)));
  } catch (e) {
    console.error('Card page failed:', o.number, e.message);
    return res.redirect(303, `/order/${o.token}?card=problem`);
  }
}
r.post('/order/:token/card', slow('card', 30, 60), async (req, res, next) => {
  const o = await getOrder(req);
  if (!o) return next();
  if (!['awaiting_payment', 'payment_sent'].includes(o.status) || o.card_paid || !cards.canPay(o.total_cents)) return res.redirect(303, `/order/${o.token}`);
  return toCard(req, res, o);
});

r.get('/order/:token', async (req, res, next) => {
  let o = await getOrder(req);
  if (!o) return next();
  if (await cards.sync(o)) o = await getOrder(req);
  const s = await db.settings();
  const lines = await q('SELECT * FROM order_items WHERE order_id = $1 ORDER BY item_id', [o.id]);
  const card = cards.canPay(o.total_cents);
  const pay = `https://www.paypal.com/paypalme/${encodeURIComponent(s.paypal)}/${(o.total_cents / 100).toFixed(2)}USD`;
  const head = { awaiting_payment: 'Your items are on hold. Pay to make them yours.', payment_sent: 'Thanks! We’re checking for your payment.',
    paid: o.delivery === 'ship' ? 'Paid. We’re packing your box.' : 'Paid. Let’s set up your pickup.', shipped: 'Your box is in the mail.', picked_up: 'All done. Enjoy your find!', cancelled: 'This order was cancelled.' }[o.status];
  res.set('Cache-Control', 'no-store');
  await page(req, res, { s, title: `Order ${o.number}`, scripts: ['/shop.js'], body: html`<div class="wrap narrow page"><p class="ordno">Order ${o.number}</p><h1>${head}</h1>
${req.query.card === 'problem' && !o.card_paid && html`<p class="note bad" role="alert">The card page didn’t open, and you haven’t been charged. Try again in a minute${s.paypal && ', or use PayPal'}.</p>`}
${req.query.card === 'done' && ['awaiting_payment', 'payment_sent'].includes(o.status) && html`<p class="note" role="status">We’re confirming your payment with the card company. <a href="/order/${o.token}?card=done">Check again</a>.</p>`}
${o.status === 'awaiting_payment' && card && html`<form method="post" action="/order/${o.token}/card"><button class="btn btn-big">Pay ${exact(o.total_cents)} by card</button></form><p class="fine">Apple Pay and Google Pay work too, on devices that have them. You pay on Stripe’s secure page.${cards.testMode() && ' Test mode: no real money moves.'}</p>`}
${o.status === 'awaiting_payment' && s.paypal && html`${card && html`<h2 class="or">Or pay with PayPal</h2>`}<ol class="steps">
  <li><b>Pay ${exact(o.total_cents)} on PayPal.</b> The amount is filled in for you. Choose “goods and services” if PayPal asks, and add <strong>${o.number}</strong> as the note.
    ${s.paypal && html`<br><a class="btn btn-big btn-pp" href="${pay}" target="_blank" rel="noopener noreferrer">Pay ${exact(o.total_cents)} with PayPal</a>`}</li>
  <li><b>Come back and tell us.</b> PayPal doesn’t notify this site, so press the button after you pay.
    <form method="post" action="/order/${o.token}/sent"><button class="btn btn-plain">I’ve paid</button></form></li></ol>`}
${o.status === 'payment_sent' && html`<p>The seller will match ${exact(o.total_cents)} to order ${o.number} by hand. This page will change to “Paid” when that’s done.</p>${s.paypal && html`<p class="fine">Haven’t paid yet? <a href="${pay}" target="_blank" rel="noopener noreferrer">Open PayPal again</a></p>`}`}
${o.status === 'paid' && o.delivery === 'pickup' && html`<p class="keep">${s.pickup_info}</p>`}
${o.status === 'shipped' && o.tracking && html`<p>USPS tracking: <a href="https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(o.tracking)}" rel="noopener noreferrer">${o.tracking}</a></p>`}
${o.status === 'cancelled' && o.card_refunded && html`<p>Your card was refunded ${exact(o.total_cents)}. Banks usually take 5 to 10 days to show it.</p>`}
${o.status === 'cancelled' && !o.card_refunded && html`<p>Already paid? ${s.contact_email ? html`Email <a href="mailto:${s.contact_email}">${s.contact_email}</a>` : 'Contact the seller through PayPal'} with order ${o.number}.</p>`}
<dl class="sum">${lines.map((l) => html`<dt>${l.title}</dt><dd>${exact(l.price_cents)}</dd>`)}<dt>${o.delivery === 'ship' ? 'USPS shipping' : 'Pickup in Silverton'}</dt><dd>${o.shipping_cents ? exact(o.shipping_cents) : 'Free'}</dd><dt>Total</dt><dd>${exact(o.total_cents)}</dd></dl>
${o.delivery === 'ship' && html`<p class="fine">Shipping to ${o.name}, ${o.address1}${o.address2 && `, ${o.address2}`}, ${o.city}, ${o.state} ${o.zip}</p>`}
<p class="fine">Save this page. You can also get back here from <a href="/find-order">My order</a> with your order number and email.</p></div>` });
});

r.post('/order/:token/sent', async (req, res, next) => {
  const o = await getOrder(req);
  if (!o) return next();
  await q(`UPDATE orders SET status = 'payment_sent' WHERE id = $1 AND status = 'awaiting_payment'`, [o.id]);
  res.redirect(303, `/order/${o.token}`);
});

for (const [path, title] of [['privacy', 'Privacy policy'], ['terms', 'Terms of service']]) {
  r.get(`/${path}`, async (req, res) => {
    const s = await db.settings();
    await page(req, res, { s, title, description: `${title} for ${s.store_name} in Silverton, Oregon.`, body: legal[path](s) });
  });
}

const findPage = (req, res, error) => page(req, res, { title: 'Find my order', body: html`<div class="wrap narrow page"><h1>Find my order</h1>
${error && html`<p class="note bad" role="alert">${error}</p>`}
<form method="post" action="/find-order" class="stack"><label class="f">Order number<input name="number" required placeholder="SIL-1001"></label><label class="f">Email<input name="email" type="email" required autocomplete="email"></label><button class="btn btn-big">Find my order</button></form></div>` });
r.get('/find-order', (req, res) => findPage(req, res));
r.post('/find-order', slow('find', 15, 15), async (req, res) => {
  const [o] = await q('SELECT token FROM orders WHERE number = $1 AND lower(email) = lower($2)', [field(req.body, 'number', 20).toUpperCase(), field(req.body, 'email', 200)]);
  if (!o) { res.status(404); return findPage(req, res, 'No order matches that number and email. Check both and try again.'); }
  res.redirect(303, `/order/${o.token}`);
});

module.exports = r;
