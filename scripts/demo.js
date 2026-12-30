// npm run demo        adds sample items so you can see the shop filled in
// npm run demo:clear  removes them again
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const db = require('../src/db');
const items = [
  ['chair', 'Ladder-back wooden chair', 'Solid wood side chair with three back slats and a woven seat. A few scuffs on the front legs. Sits steady.', 'Furniture', 'Good', 1200, 240, true],
  ['bear', 'Brown teddy bear, 14 inches', 'Fuzzy brown bear with a red bow tie. Clean, with a little fur wear on the paws.', 'Toys & games', 'Good', 200, 18, false],
  ['boots', 'Red kids rain boots, size 11', 'Shiny pull-on rubber boots with white trim, ready for puddle season. Light scratches on the toes.', 'Kids & baby', 'Good', 300, 30, false],
  ['record', 'Tabletop record player', 'Wood-look case with a black turntable, two silver knobs and a tonearm. Untested, sold as is.', 'Electronics', 'Fair', 1000, 150, false],
  ['can', 'Galvanized watering can', 'Metal watering can with a long spout. Nicely weathered, no holes that we can see.', 'Tools & garden', 'Well loved', 400, 40, false],
  ['books', 'Stack of five hardcover books', 'Five hardcovers in jewel colors, sold together. Pages are clean, and one has a ribbon marker.', 'Books & media', 'Fair', 100, 72, false],
  ['lamp', 'Amber table lamp with shade', 'Glossy amber base with a pleated cream shade, about 18 inches tall. Untested.', 'Home & decor', 'Good', 600, 80, false],
  ['kettle', 'Blue enamel kettle', 'Bright blue stovetop kettle with a black grip on a steel handle. Clean and shiny, ready for tea on a rainy day.', 'Kitchen', 'Good', 350, 44, false],
];
(async () => {
  await db.init();
  await db.q('DELETE FROM items WHERE is_demo AND id NOT IN (SELECT item_id FROM order_items)');
  await db.q(`UPDATE items SET status = 'hidden' WHERE is_demo AND status = 'available'`);
  if (process.argv[2] !== 'clear') {
    for (const [k, title, description, category, condition, cents, oz, pickup] of items) {
      const jpg = fs.readFileSync(path.join(__dirname, 'samples', `${k}.jpg`));
      const [i] = await db.q(`INSERT INTO items (title, description, category, condition, price_cents, weight_oz, pickup_only, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,true) RETURNING id`, [title, description, category, condition, cents, oz, pickup]);
      await db.q('INSERT INTO photos (item_id, full_jpg, thumb_jpg) VALUES ($1,$2,$3)', [i.id, jpg, await sharp(jpg).resize(520).jpeg().toBuffer()]);
    }
    console.log(`Added ${items.length} sample items. Remove them with: npm run demo:clear`);
  } else console.log('Sample items removed.');
  await db.pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
