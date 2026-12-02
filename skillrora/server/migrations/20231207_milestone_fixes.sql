-- Migration: columns used by milestone routes
ALTER TABLE milestones ADD COLUMN escrow_verified_at TEXT;
