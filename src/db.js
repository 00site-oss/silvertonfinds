const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', (e) => console.error('Database connection error:', e.message));
const q = async (sql, params) => (await pool.query(sql, params)).rows;

async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(async (sql, params) => (await c.query(sql, params)).rows);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}

const init = () => pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

const DEFAULTS = {
  store_name: 'Silverton Finds',
  headline: 'The Silverton garage sale that never packs up',
  intro: 'Good stuff, tiny prices, one of each. Pick it up in town or we’ll mail it.',
  paypal: '',
  contact_email: '',
  pickup_info: 'We’ll email you to arrange a pickup time in Silverton.',
  // Shipping charged to the buyer: max pounds = dollars, one per line.
  shipping_tiers: '0.5 = 7\n1 = 10\n2 = 13\n3 = 15\n5 = 19\n10 = 28\n20 = 48',
};
async function settings() {
  const s = { ...DEFAULTS };
  for (const r of await q('SELECT key, value FROM settings')) s[r.key] = r.value;
  return s;
}

function parseTiers(text) {
  const tiers = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^(\d+(?:\.\d+)?)\s*(?:lb)?\s*=\s*\$?(\d+(?:\.\d{1,2})?)$/);
    if (!m || +m[1] <= 0) return null;
    tiers.push({ oz: +m[1] * 16, cents: Math.round(+m[2] * 100) });
  }
  return tiers.length ? tiers.sort((a, b) => a.oz - b.oz) : null;
}
// null means too heavy to mail
function shippingFor(oz, s) {
  const t = (parseTiers(s.shipping_tiers) || parseTiers(DEFAULTS.shipping_tiers)).find((x) => oz <= x.oz);
  return t ? t.cents : null;
}

module.exports = { pool, q, tx, init, settings, parseTiers, shippingFor };
