-- Non-destructive, idempotent accounting & audit-trail migration
-- Safe online DDL: bounded lock/statement timeouts; index built CONCURRENTLY (outside tx)
SET lock_timeout = '5s';
SET statement_timeout = '30s';

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS fiscal_receipt_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS created_by VARCHAR(100),
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(100),
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS payments_receipt_number_unique
  ON payments (receipt_number)
  WHERE receipt_number IS NOT NULL;

ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS category VARCHAR(100) NOT NULL DEFAULT 'Boshqa',
  ADD COLUMN IF NOT EXISTS payment_type VARCHAR(50) NOT NULL DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS created_by VARCHAR(100),
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(100),
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS tax_id VARCHAR(50),
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS accounting_lock_days INTEGER DEFAULT 30;

-- DOWN (manual rollback only if needed):
-- DROP INDEX CONCURRENTLY IF EXISTS payments_receipt_number_unique;
-- ALTER TABLE payments DROP COLUMN IF EXISTS fiscal_receipt_number, DROP COLUMN IF EXISTS status, DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS cancelled_at, DROP COLUMN IF EXISTS cancelled_by, DROP COLUMN IF EXISTS cancel_reason;
-- ALTER TABLE expenses DROP COLUMN IF EXISTS category, DROP COLUMN IF EXISTS payment_type, DROP COLUMN IF EXISTS status, DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS cancelled_at, DROP COLUMN IF EXISTS cancelled_by, DROP COLUMN IF EXISTS cancel_reason;
-- ALTER TABLE settings DROP COLUMN IF EXISTS tax_id, DROP COLUMN IF EXISTS address, DROP COLUMN IF EXISTS accounting_lock_days;
