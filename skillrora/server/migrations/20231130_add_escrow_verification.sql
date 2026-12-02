-- Migration: escrow verification columns + replay protection
ALTER TABLE orders ADD COLUMN escrow_confirmations INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN escrow_verified_at TEXT;
ALTER TABLE payments ADD COLUMN escrow_verified_at TEXT;
-- Unique only for real hashes (empty default must not collide)
DROP INDEX IF EXISTS idx_orders_escrow_tx_hash;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_escrow_tx_hash ON orders (escrow_tx_hash) WHERE escrow_tx_hash IS NOT NULL AND escrow_tx_hash != '';
