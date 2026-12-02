import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Create a gig extra - only the gig's owner (or an admin)
router.post('/', requireAuth, requireRole('freelancer', 'admin'), (req, res) => {
  const { gig_id, title, description = '', currency = 'USDT', crypto_network = 'Polygon' } = req.body || {};
  const price = Number(req.body?.price);
  if (!gig_id || !title || !Number.isFinite(price) || price <= 0) {
    return res.status(400).json({ error: 'gig_id, title, and a positive price are required' });
  }
  const gig = db.prepare('SELECT seller_id FROM gigs WHERE id = ?').get(Number(gig_id));
  if (!gig) return res.status(404).json({ error: 'Gig not found' });
  if (req.user.role !== 'admin' && gig.seller_id !== req.user.id) return res.status(403).json({ error: 'Not your gig' });
  const info = db.prepare(`INSERT INTO gig_extras (gig_id, title, description, price, currency, crypto_network) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(Number(gig_id), String(title).slice(0, 200), String(description).slice(0, 2000), price, currency, crypto_network);
  res.status(201).json({ extra: db.prepare('SELECT * FROM gig_extras WHERE id = ?').get(info.lastInsertRowid) });
});

// Public: list extras for a gig
router.get('/gig/:gigId', (req, res) => {
  res.json({ extras: db.prepare('SELECT * FROM gig_extras WHERE gig_id = ?').all(Number(req.params.gigId)) });
});

export default router;
