import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

// Toggle favorite. Body: { target_type: 'gig' | 'freelancer', target_id }
router.post('/', (req, res) => {
  const { target_type } = req.body || {};
  const target_id = Number(req.body?.target_id);
  if (!['gig', 'freelancer'].includes(target_type) || !Number.isInteger(target_id)) {
    return res.status(400).json({ error: "target_type ('gig' | 'freelancer') and numeric target_id required" });
  }
  const exists = db.prepare('SELECT id FROM favorite_items WHERE user_id = ? AND target_type = ? AND target_id = ?').get(req.user.id, target_type, target_id);
  if (exists) {
    db.prepare('DELETE FROM favorite_items WHERE id = ?').run(exists.id);
    return res.json({ favorited: false });
  }
  const info = db.prepare('INSERT INTO favorite_items (user_id, target_type, target_id) VALUES (?,?,?)').run(req.user.id, target_type, target_id);
  res.json({ favorited: true, id: info.lastInsertRowid });
});

router.get('/items', (req, res) => {
  res.json({ favorites: db.prepare('SELECT * FROM favorite_items WHERE user_id = ?').all(req.user.id) });
});

export default router;
