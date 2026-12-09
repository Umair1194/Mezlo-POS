ALTER TABLE branches ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE branches ADD COLUMN channels TEXT NOT NULL DEFAULT '{"pickup":true,"delivery":false,"kiosk":true}';
ALTER TABLE branches ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE branches ADD COLUMN payment_methods TEXT NOT NULL DEFAULT '["cash","terminal","demo"]';
ALTER TABLE organizations ADD COLUMN plan TEXT NOT NULL DEFAULT 'pilot';
ALTER TABLE organizations ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE organizations ADD COLUMN features TEXT NOT NULL DEFAULT '["inventory","bookings","contacts","channels","reconciliation"]';
ALTER TABLE dining_tables ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE stations ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE payments ADD COLUMN tip INTEGER NOT NULL DEFAULT 0;
ALTER TABLE checks ADD COLUMN service_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE refunds ADD COLUMN tip_amount INTEGER NOT NULL DEFAULT 0;

CREATE TABLE branch_access (
  user_id TEXT NOT NULL REFERENCES users,
  branch_id TEXT NOT NULL REFERENCES branches,
  role TEXT NOT NULL CHECK(role IN ('manager','server','cashier','kitchen','owner','finance','inventory','host','dispatcher','platform')),
  PRIMARY KEY(user_id,branch_id)
);
INSERT INTO branch_access SELECT user_id,branch_id,role FROM memberships;

CREATE TABLE ingredients (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, name TEXT NOT NULL, unit TEXT NOT NULL,
  minimum INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, UNIQUE(branch_id,name)
);
CREATE TABLE suppliers (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE recipes (
  menu_id TEXT NOT NULL REFERENCES menu_items, ingredient_id TEXT NOT NULL REFERENCES ingredients,
  quantity INTEGER NOT NULL CHECK(quantity>0), PRIMARY KEY(menu_id,ingredient_id)
);
CREATE TABLE purchase_orders (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, supplier_id TEXT NOT NULL REFERENCES suppliers,
  status TEXT NOT NULL CHECK(status IN ('draft','ordered','received','cancelled')), created INTEGER NOT NULL, reference TEXT NOT NULL DEFAULT ''
);
CREATE TABLE purchase_lines (
  purchase_id TEXT NOT NULL REFERENCES purchase_orders, ingredient_id TEXT NOT NULL REFERENCES ingredients,
  quantity INTEGER NOT NULL CHECK(quantity>0), cost INTEGER NOT NULL CHECK(cost>=0), PRIMARY KEY(purchase_id,ingredient_id)
);
CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, ingredient_id TEXT NOT NULL REFERENCES ingredients,
  kind TEXT NOT NULL CHECK(kind IN ('count','purchase','waste','sale')), quantity INTEGER NOT NULL CHECK(quantity<>0),
  reason TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, reference TEXT NOT NULL, created INTEGER NOT NULL,
  UNIQUE(ingredient_id,kind,reference)
);
CREATE INDEX stock_by_ingredient ON stock_movements(ingredient_id,created);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, kind TEXT NOT NULL CHECK(kind IN ('reservation','waitlist')),
  name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', covers INTEGER NOT NULL, slot INTEGER NOT NULL, status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', table_id TEXT REFERENCES dining_tables, created INTEGER NOT NULL, check_id TEXT REFERENCES checks
);
CREATE INDEX bookings_by_branch ON bookings(branch_id,slot);
CREATE TABLE contacts (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, name TEXT NOT NULL, phone TEXT NOT NULL,
  consent INTEGER NOT NULL DEFAULT 0, consent_at INTEGER, created INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
  UNIQUE(branch_id,phone)
);
CREATE TABLE loyalty_events (
  id TEXT PRIMARY KEY, contact_id TEXT NOT NULL REFERENCES contacts, points INTEGER NOT NULL CHECK(points<>0),
  reason TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE fulfillment (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, check_id TEXT NOT NULL UNIQUE REFERENCES checks,
  grant TEXT NOT NULL UNIQUE, channel TEXT NOT NULL CHECK(channel IN ('pickup','delivery','kiosk')),
  customer TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE settlements (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, method TEXT NOT NULL,
  reference TEXT NOT NULL, expected_gross INTEGER NOT NULL, fee INTEGER NOT NULL, landed INTEGER NOT NULL,
  settled_date TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', UNIQUE(branch_id,method,reference)
);
CREATE TABLE settlement_payments (
  settlement_id TEXT NOT NULL REFERENCES settlements, payment_id TEXT NOT NULL UNIQUE REFERENCES payments,
  PRIMARY KEY(settlement_id,payment_id)
);
CREATE TABLE receipt_links (
  token TEXT PRIMARY KEY, check_id TEXT NOT NULL REFERENCES checks, created INTEGER NOT NULL, revoked INTEGER
);
CREATE TABLE fiscal_adjustments (
  id TEXT PRIMARY KEY, refund_id TEXT NOT NULL UNIQUE REFERENCES refunds, document_id TEXT NOT NULL REFERENCES fiscal_documents,
  created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'preview'
);
CREATE TABLE support_grants (
  id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches, actor TEXT NOT NULL REFERENCES users,
  reason TEXT NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER
);
