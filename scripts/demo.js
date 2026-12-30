// npm run demo        adds sample items so you can see the shop filled in
// npm run demo:clear  removes them again
require('dotenv').config({ quiet: true });
const db = require('../src/db');
const samples = require('../src/samples');
(async () => {
  await db.ready();
  if (process.argv[2] === 'clear') { await samples.clear(); console.log('Sample items removed.'); }
  else console.log(`Added ${await samples.add()} sample items. Remove them with: npm run demo:clear`);
  await db.pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
