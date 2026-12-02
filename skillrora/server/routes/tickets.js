import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

// Create a support ticket (any logged-in user)
router.post('/', (req, res) => {
  const { subject, description } = req.body || {};
  if (!subject || !description) return res.status(400).json({ error: 'subject and description required' });
  const info = db.prepare('INSERT INTO tickets (user_id, subject, description) VALUES (?,?,?)')
    .run(req.user.id, String(subject).slice(0, 200), String(description).slice(0, 5000));
  res.status(201).json({ ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get(info.lastInsertRowid) });
});

// My tickets
router.get('/', (req, res) => {
  res.json({ tickets: db.prepare('SELECT * FROM tickets WHERE user_id = ? ORDER BY id DESC').all(req.user.id) });
});

// Admin: all tickets
router.get('/all', requireRole('admin'), (_req, res) => {
  res.json({ tickets: db.prepare('SELECT t.*, u.name as user_name, u.email as user_email FROM tickets t JOIN users u ON u.id = t.user_id ORDER BY t.id DESC').all() });
});

// Admin: update status / reply
router.patch('/:id', requireRole('admin'), (req, res) => {
  const { status, admin_reply } = req.body || {};
  if (status && !['open', 'in_progress', 'resolved', 'closed'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(Number(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  db.prepare("UPDATE tickets SET status = ?, admin_reply = ?, updated_at = datetime('now') WHERE id = ?")
    .run(status || ticket.status, admin_reply ?? ticket.admin_reply ?? null, ticket.id);
  res.json({ ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticket.id) });
});

export default router;
