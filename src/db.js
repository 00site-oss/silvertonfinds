const { Pool } = require('pg');
const SCHEMA = require('./schema');

// "require" already means full checking in this driver; saying so plainly keeps its warning out of the logs.
const url = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').replace(/([?&]sslmode=)(require|prefer|verify-ca)\b/, '$1verify-full');
const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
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

// Creates the tables the first time anything needs them. If the database is unreachable, the next visit tries again.
// The lock stops two copies of the server creating tables at the same moment.
let started;
const ready = () => (started ||= pool.query(`SELECT pg_advisory_xact_lock(97381);\n${SCHEMA}`).catch((e) => { started = null; throw e; }));

// Counts tries in the database, so limits hold even when a host runs several copies of the server.
class HitStore {
  constructor(name) { this.prefix = name; }
  init(o) { this.ms = o.windowMs; }
  async increment(key) {
    await q('DELETE FROM rate_hits WHERE reset_at < now()'); // don't keep visitors' addresses longer than needed
    const [r] = await q(`INSERT INTO rate_hits VALUES ($1, 1, now() + $2 * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET hits = CASE WHEN rate_hits.reset_at < now() THEN 1 ELSE rate_hits.hits + 1 END,
      reset_at = CASE WHEN rate_hits.reset_at < now() THEN excluded.reset_at ELSE rate_hits.reset_at END RETURNING hits, reset_at`, [`${this.prefix}:${key}`, this.ms]);
    return { totalHits: r.hits, resetTime: r.reset_at };
  }
  async decrement(key) { await q('UPDATE rate_hits SET hits = greatest(hits - 1, 0) WHERE key = $1', [`${this.prefix}:${key}`]); }
  async resetKey(key) { await q('DELETE FROM rate_hits WHERE key = $1', [`${this.prefix}:${key}`]); }
}
const tidy = () => q(`DELETE FROM photos WHERE item_id IS NULL AND created_at < now() - interval '1 day'`)
  .then(() => q('DELETE FROM admin_sessions WHERE expires_at < now()')).then(() => q('DELETE FROM rate_hits WHERE reset_at < now()'));

const DEFAULTS = {
  store_name: 'Silverton Finds',
  headline: 'The Silverton garage sale that never packs up',
  intro: 'Good stuff, tiny prices, one of each. Pick it up in town or we’ll mail it.',
  paypal: '',
  contact_email: '',
  pickup_info: 'We’ll email you to arrange a pickup time in Silverton.',
  returns_info: 'If an item arrives very different from its description, tell us within 7 days of getting it. We’ll refund the item and the shipping you paid once we have it back. Otherwise, garage sale rules: all sales are final.',
  // Return address for USPS labels. Private: only used on labels.
  ship_name: '', ship_street: '', ship_city: 'Silverton', ship_state: 'OR', ship_zip: '97381', ship_phone: '', ship_email: '', label_size: 'letter',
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

module.exports = { url, pool, q, tx, ready, HitStore, tidy, settings, parseTiers, shippingFor };
