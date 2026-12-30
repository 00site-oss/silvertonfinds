// Tables are created on first use. Safe to run again at any time.
module.exports = `
CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS admin_sessions (token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS items (
  id serial PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Other',
  condition text NOT NULL DEFAULT 'Good',
  price_cents integer NOT NULL CHECK (price_cents > 0),
  weight_oz integer NOT NULL DEFAULT 16 CHECK (weight_oz > 0),
  pickup_only boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','reserved','sold','hidden')),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_status_idx ON items (status, created_at DESC);
CREATE TABLE IF NOT EXISTS photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id integer REFERENCES items(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  full_jpg bytea NOT NULL,
  thumb_jpg bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE photos ADD COLUMN IF NOT EXISTS cutout boolean NOT NULL DEFAULT false; -- background removed
CREATE INDEX IF NOT EXISTS photos_item_idx ON photos (item_id, position);
CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1001;
CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY,
  number text NOT NULL UNIQUE DEFAULT 'SIL-' || nextval('order_number_seq'),
  token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment','payment_sent','paid','shipped','picked_up','cancelled')),
  delivery text NOT NULL CHECK (delivery IN ('ship','pickup')),
  name text NOT NULL, email text NOT NULL, phone text NOT NULL DEFAULT '',
  address1 text NOT NULL DEFAULT '', address2 text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '', state text NOT NULL DEFAULT '', zip text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  items_cents integer NOT NULL, shipping_cents integer NOT NULL, total_cents integer NOT NULL,
  weight_oz integer NOT NULL,
  tracking text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz, done_at timestamptz
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS card_session text NOT NULL DEFAULT ''; -- Stripe payment page
ALTER TABLE orders ADD COLUMN IF NOT EXISTS card_intent text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS card_paid boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS card_refunded boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS card_test boolean NOT NULL DEFAULT false;
-- Title and price are copied here so old orders stay correct if a listing changes.
CREATE TABLE IF NOT EXISTS order_items (
  order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id integer NOT NULL REFERENCES items(id),
  title text NOT NULL, price_cents integer NOT NULL,
  PRIMARY KEY (order_id, item_id)
);
-- One USPS label per order. quotes holds the prices the owner was shown.
CREATE TABLE IF NOT EXISTS labels (
  order_id integer PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('quoted','buying','bought','refunding','refunded')),
  quotes jsonb, rate_id text, service text NOT NULL DEFAULT '', amount_cents integer,
  transaction_id text, tracking text NOT NULL DEFAULT '', test boolean NOT NULL DEFAULT false,
  pdf bytea, problem text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rate_hits (key text PRIMARY KEY, hits integer NOT NULL, reset_at timestamptz NOT NULL);
`;
