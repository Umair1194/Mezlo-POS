ALTER TABLE fulfillment ADD COLUMN source TEXT NOT NULL DEFAULT 'direct';
ALTER TABLE fulfillment ADD COLUMN external_ref TEXT;
CREATE UNIQUE INDEX one_marketplace_reference ON fulfillment(branch_id,source,external_ref) WHERE external_ref IS NOT NULL;
ALTER TABLE order_lines ADD COLUMN recipe_snapshot TEXT;
