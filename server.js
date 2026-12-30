require('dotenv').config({ quiet: true });
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const db = require('./src/db');
const { html, layout } = require('./src/html');

for (const k of ['DATABASE_URL', 'ADMIN_PASSWORD']) {
  if (!process.env[k]) { console.error(`Missing ${k}. Copy .env.example to .env and fill it in.`); process.exit(1); }
}
if (process.env.ADMIN_PASSWORD.length < 10) { console.error('ADMIN_PASSWORD must be at least 10 characters.'); process.exit(1); }

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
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

(async () => {
  for (let i = 1; ; i++) {
    try { await db.init(); break; } catch (e) {
      if (i === 10) { console.error('Could not reach PostgreSQL:', e.message); process.exit(1); }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const tidy = () => db.q(`DELETE FROM photos WHERE item_id IS NULL AND created_at < now() - interval '1 day'`)
    .then(() => db.q('DELETE FROM admin_sessions WHERE expires_at < now()')).catch((e) => console.error(e.message));
  tidy(); setInterval(tidy, 3600_000).unref();
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Garage sale is open at http://localhost:${port}  (owner login: /admin)`));
})();
