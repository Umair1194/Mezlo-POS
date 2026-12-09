ALTER TABLE payments ADD COLUMN split_base INTEGER;
ALTER TABLE payments ADD COLUMN split_parts INTEGER;
ALTER TABLE payments ADD COLUMN split_share INTEGER;
ALTER TABLE payments ADD COLUMN initiated_by TEXT;
