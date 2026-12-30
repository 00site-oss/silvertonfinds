// Tagged template that escapes every value unless it is itself html`...`.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('')
  : v === null || v === undefined || v === false ? '' : esc(v);
const html = (p, ...v) => new Safe(p.reduce((a, s, i) => a + s + (i < v.length ? put(v[i]) : ''), ''));

const money = (c) => c % 100 ? `$${(c / 100).toFixed(2)}` : `$${c / 100}`;
const exact = (c) => `$${(c / 100).toFixed(2)}`;
const weight = (oz) => oz < 16 ? `${oz} oz` : `${Math.floor(oz / 16)} lb${oz % 16 ? ` ${oz % 16} oz` : ''}`;

// The price-dot system: sticker colour tells you the price band.
const DOTS = [
  { key: 'yellow', max: 100, label: '$1 or less' },
  { key: 'pink', max: 500, label: '$1 to $5' },
  { key: 'blue', max: 1000, label: '$5 to $10' },
  { key: 'orange', max: Infinity, label: 'Over $10' },
];
const dotFor = (c) => DOTS.find((d) => c <= d.max).key;
const sticker = (c, cls = '') => html`<span class="ptag dot-${dotFor(c)} ${cls}">${money(c)}</span>`;

// Small line icons for the trail signpost
const ICONS = {
  Everything: 'M3 11 12 4l9 7M6 9v11h12V9M10 20v-6h4v6',
  Order: 'M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h6',
  Cart: 'M3 5h3l2 10h10l2-7H7M9.500 19.500h.01M16.500 19.500h.01',
  Kitchen: 'M5 10h14l-1 10H6ZM8 10a4 4 0 0 1 8 0M12 6V4M19 12l3-2',
  'Home & decor': 'M8 4h8l3 8H5ZM12 12v7M8 20h8',
  Furniture: 'M7 3v18M17 3v18M7 6h10M7 10h10M7 14h10',
  'Tools & garden': 'M12 21V10M12 13C7 13 5 10 5 6c5 0 7 3 7 7ZM12 11c0-4 2-6 7-7 0 5-3 7-7 7Z',
  'Toys & games': 'M4 8h16v12H4ZM12 8v12M4 13h16M12 8C8 8 7 3 10 3s2 5 2 5 0-5 3-5 1 5-3 5',
  'Books & media': 'M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1ZM12 6v14',
  Clothing: 'M8 4 3 8l2 4 2-1v9h10v-9l2 1 2-4-5-4c-1 3-7 3-8 0Z',
  'Kids & baby': 'M8 20a2 2 0 1 0 0-.1M17 20a2 2 0 1 0 0-.1M3 5h3l2 11h10l3-9H7',
  'Sports & outdoors': 'M2 20 12 4l10 16ZM12 4v16M9 20l3-5 3 5',
  Electronics: 'M4 8h16v11H4ZM8 3l4 5 4-5M16 12h1M16 15h1M7 11h6v5H7Z',
  Collectibles: 'M12 3l2.7 5.8 6.3.8-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300l1.200-6.300L3 9.600l6.300-.8Z',
  Other: 'M4 9l8-5 8 5v8l-8 5-8-5ZM4 9l8 5 8-5M12 14v8',
};
const icon = (k) => html`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k] || ICONS.Other}"/></svg>`;

// A string of lanterns: a drooping wire with bulbs along it, repeated across the page.
const LIGHTS = (() => {
  const y = (x) => 8 + 34 * (1 - ((x % 300) / 150 - 1) ** 2);
  let wire = ''; const bulbs = [];
  for (let x = 0; x <= 2400; x += 10) wire += `${x ? 'L' : 'M'}${x} ${y(x).toFixed(1)}`;
  for (let x = 30; x < 2400; x += 60) bulbs.push(html`<g transform="translate(${x} ${y(x).toFixed(1)})"><circle cy="15" r="22" fill="url(#glow)"/><path d="M-3 0h6v7h-6Z" fill="#241509"/><circle cy="14" r="7.5" fill="#ffe08a"/><circle cy="13" r="3.5" fill="#fffbe8"/></g>`);
  return html`<svg viewBox="0 0 2400 80" width="2400" height="80"><defs><radialGradient id="glow"><stop stop-color="#ffcf5c" stop-opacity=".7"/><stop offset="1" stop-color="#ffcf5c" stop-opacity="0"/></radialGradient></defs><path d="${wire}" fill="none" stroke="#071a13" stroke-width="3"/>${bulbs}</svg>`;
})();

const CATEGORIES = ['Kitchen', 'Home & decor', 'Furniture', 'Tools & garden', 'Toys & games', 'Books & media',
  'Clothing', 'Kids & baby', 'Sports & outdoors', 'Electronics', 'Collectibles', 'Other'];
const CONDITIONS = ['Like new', 'Good', 'Fair', 'Well loved', 'For parts'];

const STATUS = {
  awaiting_payment: 'Waiting for payment', payment_sent: 'Buyer says paid', paid: 'Paid',
  shipped: 'Shipped', picked_up: 'Picked up', cancelled: 'Cancelled',
};

const LOGO_W = 144; // logo shape at 52px tall

function layout({ title, s, body, cart = 0, admin = false, scripts = [], description, home = false }) {
  return '<!doctype html>' + html`<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title ? `${title} | ${s.store_name}` : s.store_name}</title>
<meta name="description" content="${description || s.intro}">
${admin && html`<meta name="robots" content="noindex">`}
<meta name="theme-color" content="#17402f">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/rokkitt.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
${scripts.map((x) => html`<script src="${x}" defer></script>`)}</head>
<body class="${admin ? 'is-admin' : ''}"><a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="${admin ? '/admin' : '/'}">${s.store_name === 'Silverton Finds' ? html`<img src="/logo-white.svg" alt="Silverton Finds" width="${LOGO_W}" height="52">` : s.store_name}</a>
<nav aria-label="Main">${admin
    ? html`<a href="/admin">Items</a><a href="/admin/orders">Orders</a><a href="/admin/settings">Settings</a><a href="/">View shop</a>
      <form method="post" action="/admin/logout"><button class="linkish">Log out</button></form>`
    : html`<a href="/#finds">${icon('Everything')}Shop</a><a href="/find-order">${icon('Order')}My order</a><a class="ptag dot-yellow cartlink" href="/cart">${icon('Cart')}Cart <b>${cart}</b></a>`}
</nav></div></header>
<main id="main">${body}</main>
${!admin && html`<footer class="foot ${home ? 'foot-home' : ''}">${!home && html`<div class="beam"></div><div class="lights" aria-hidden="true">${LIGHTS}</div>`}
<div class="wrap foot-cols"><div>${s.store_name === 'Silverton Finds' ? html`<img src="/logo-white.svg" alt="Silverton Finds" width="${LOGO_W * 1.6}" height="83" loading="lazy">` : html`<p class="foot-name">${s.store_name}</p>`}
  <p>Secondhand finds from Silverton, Oregon. One of each, sold as described.</p></div>
<nav aria-label="Shop links"><h2>Look around</h2><a href="/#finds">Everything for sale</a><a href="/?dot=yellow#finds">Finds for $1 or less</a><a href="/cart">Your cart</a></nav>
<div><h2>Getting your finds</h2><p>Pick up free in Silverton, 97381, or have it mailed by USPS.</p></div>
<div class="foot-help"><h2>Need a hand?</h2><a href="/find-order">Find my order</a>${s.contact_email && html`<a href="mailto:${s.contact_email}">${s.contact_email}</a>`}<a href="/admin">Owner login</a></div>
<p class="foot-legal"><a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a></p></div></footer>`}</body></html>`;
}

module.exports = { html, Safe, money, exact, weight, DOTS, dotFor, sticker, icon, LIGHTS, CATEGORIES, CONDITIONS, STATUS, layout };
