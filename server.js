require('dotenv').config({ quiet: true });
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const db = require('./src/db');
const { html, layout } = require('./src/html');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1' || process.env.VERCEL) app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://checkout.stripe.com",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  });
  // Block form posts coming from other websites.
  if (req.method === 'POST') {
    const site = req.get('sec-fetch-site'); const origin = req.get('origin');
    let ok = !site || site === 'same-origin' || site === 'none';
    if (origin) { try { ok = ok && new URL(origin).host === req.get('host'); } catch { ok = false; } }
    if (!ok) return res.status(403).send('This form was sent from another site. Go back to the shop and try again.');
  }
  next();
});
app.get('/healthz', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use(cookieParser(), express.urlencoded({ extended: false, limit: '100kb' }), express.json({ limit: '20kb' }));

// Missing settings show a page that says what to do, instead of crashing.
const plain = (title, body) => '<!doctype html>' + html`<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/style.css"></head><body><main class="wrap narrow page"><h1>${title}</h1>${body}</main></body></html>`;
const missing = () => [
  !db.url && ['DATABASE_URL', 'the address of your PostgreSQL database. On Vercel, add Neon from the Storage tab and it is filled in for you.'],
  !process.env.ADMIN_PASSWORD ? ['ADMIN_PASSWORD', 'the password for your owner page, 10 characters or more.']
    : process.env.ADMIN_PASSWORD.length < 10 && ['ADMIN_PASSWORD', 'this is set but too short. Use 10 characters or more.'],
].filter(Boolean);
app.use(async (req, res, next) => {
  const need = missing();
  if (need.length) {
    console.error('Missing settings:', need.map((n) => n[0]).join(', '));
    return res.status(503).send(plain('Almost ready to open', html`<p>The shop is installed. It needs ${need.length === 1 ? 'one more setting' : 'these settings'}:</p><ul class="steps">${need.map(([k, v]) => html`<li><b>${k}</b>: ${v}</li>`)}</ul><p>On Vercel, open your project, then Settings, then Environment Variables. After saving, redeploy. On your own computer, put them in the .env file and restart.</p>`));
  }
  try { await db.ready(); next(); } catch (e) {
    console.error('Database error:', e.message);
    res.status(503).send(plain('The shop can’t reach its database', html`<p>Check that DATABASE_URL is right and the database is running, then reload. The exact error is in the server logs.</p>`));
  }
});
app.use('/admin', require('./src/admin'));
app.use('/', require('./src/shop'));

const problem = async (res, code, title, text) => {
  let s; try { s = await db.settings(); } catch { s = { store_name: 'Garage sale', intro: '' }; }
  res.status(code).send(layout({ title, s, body: html`<div class="wrap narrow page"><h1>${title}</h1><p>${text}</p><p><a class="btn" href="/">Back to the sale</a></p></div>` }));
};
app.use((req, res) => problem(res, 404, 'Nothing on this table', 'That page or item isn’t here. It may have sold.'));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const code = err.status || (err.code?.startsWith?.('LIMIT_') ? 400 : 500);
  if (code >= 500) console.error(err);
  if (req.path.startsWith('/admin/api')) return res.status(code).json({ error: code < 500 ? err.message : 'Something went wrong on the server. Try again.' });
  problem(res, code, 'That didn’t go through', code < 500 ? err.message : 'Something went wrong on our side. Go back and try again.');
});

// Vercel imports the app and handles the port itself. Everywhere else, listen here.
module.exports = app;
if (require.main === module && !process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Garage sale is open at http://localhost:${port}  (owner login: /admin)`));
}
