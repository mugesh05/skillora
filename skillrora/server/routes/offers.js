import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

// My offers (as buyer or seller)
router.get('/', (req, res) => {
  const offers = db.prepare('SELECT * FROM offers WHERE buyer_id = ? OR seller_id = ? ORDER BY id DESC').all(req.user.id, req.user.id);
  res.json({ offers });
});

// Buyer creates a custom offer for a gig. Body: { gig_id, price, currency?, crypto_network?, message? }
router.post('/', requireRole('client'), (req, res) => {
  const { gig_id, currency = 'USDT', crypto_network = 'Polygon', message = '' } = req.body || {};
  const price = Number(req.body?.price);
  if (!gig_id || !Number.isFinite(price) || price <= 0) return res.status(400).json({ error: 'gig_id and a positive price are required' });
  const gig = db.prepare('SELECT seller_id FROM gigs WHERE id = ?').get(Number(gig_id));
  if (!gig) return res.status(404).json({ error: 'Gig not found' });
  if (gig.seller_id === req.user.id) return res.status(400).json({ error: 'You cannot make an offer on your own gig' });
  const info = db.prepare(`INSERT INTO offers (gig_id, buyer_id, seller_id, message, price, currency, crypto_network, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`).run(Number(gig_id), req.user.id, gig.seller_id, String(message).slice(0, 2000), price, currency, crypto_network);
  db.prepare(`INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, 'order', 'New custom offer', ?, '/orders')`)
    .run(gig.seller_id, `${req.user.name} sent a custom offer of ${price} ${currency}.`);
  res.status(201).json({ offer: db.prepare('SELECT * FROM offers WHERE id = ?').get(info.lastInsertRowid) });
});

// Seller accepts or declines. Body: { status: 'accepted' | 'declined' }
router.patch('/:id', requireRole('freelancer'), (req, res) => {
  const status = req.body?.status;
  if (!['accepted', 'declined'].includes(status)) return res.status(400).json({ error: "status must be 'accepted' or 'declined'" });
  const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(Number(req.params.id));
  if (!offer) return res.status(404).json({ error: 'Offer not found' });
  if (offer.seller_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  if (offer.status !== 'pending') return res.status(400).json({ error: `Offer already ${offer.status}` });
  db.prepare("UPDATE offers SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, offer.id);
  db.prepare(`INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, 'order', 'Offer ${status}', ?, '/orders')`)
    .run(offer.buyer_id, `Your custom offer was ${status}.`);
  res.json({ offer: db.prepare('SELECT * FROM offers WHERE id = ?').get(offer.id) });
});

export default router;
