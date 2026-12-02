import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import {
  verifyEscrowTransaction, releaseEscrow, escrowMode, expectedAmountUnits, expectedTokenAddress,
} from '../services/blockchainVerifier.js';

const router = express.Router();
router.use(requireAuth);

const getOrder = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
const isParty = (order, user) => order && (order.client_id === user.id || order.freelancer_id === user.id || user.role === 'admin');

// List milestones for an order (client, freelancer or admin of that order)
router.get('/order/:orderId', (req, res) => {
  const order = getOrder(req.params.orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!isParty(order, req.user)) return res.status(403).json({ error: 'Not authorized' });
  res.json({ milestones: db.prepare('SELECT * FROM milestones WHERE order_id = ? ORDER BY id').all(order.id) });
});

// Create a milestone - only the order's client or freelancer
router.post('/', (req, res) => {
  const { order_id, title, description = '' } = req.body || {};
  const amount = Number(req.body?.amount);
  if (!order_id || !title || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'order_id, title and a positive amount are required' });
  }
  const order = getOrder(order_id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!isParty(order, req.user)) return res.status(403).json({ error: 'Not authorized' });
  const info = db.prepare(`INSERT INTO milestones (order_id, title, description, amount, currency, crypto_network, status)
    VALUES (?,?,?,?,?,?,'pending')`).run(order.id, String(title).slice(0, 200), String(description).slice(0, 2000), amount, order.currency, order.crypto_network);
  res.status(201).json({ milestone: db.prepare('SELECT * FROM milestones WHERE id = ?').get(info.lastInsertRowid) });
});

// Deposit escrow for a milestone - only the client; every expected value comes from the server
router.post('/:id/deposit', async (req, res) => {
  const { txHash } = req.body || {};
  if (!txHash) return res.status(400).json({ error: 'txHash required' });
  const milestone = db.prepare('SELECT * FROM milestones WHERE id = ?').get(Number(req.params.id));
  if (!milestone) return res.status(404).json({ error: 'Milestone not found' });
  const order = getOrder(milestone.order_id);
  if (!order || order.client_id !== req.user.id) return res.status(403).json({ error: 'Only the buyer can deposit' });
  if (milestone.status !== 'pending') return res.status(400).json({ error: `Milestone is ${milestone.status}` });
  const dup = db.prepare('SELECT id FROM milestones WHERE escrow_tx_hash = ?').get(String(txHash));
  if (dup) return res.status(409).json({ error: 'This transaction hash was already used' });
  try {
    const v = await verifyEscrowTransaction({
      txHash: String(txHash),
      network: milestone.crypto_network,
      tokenAddress: escrowMode() === 'onchain' ? expectedTokenAddress(milestone.crypto_network, milestone.currency) : null,
      recipient: process.env.ESCROW_ADDRESS,
      amount: expectedAmountUnits(milestone.amount, milestone.currency),
    });
    db.prepare(`UPDATE milestones SET escrow_tx_hash = ?, escrow_confirmations = ?, status = 'deposited',
      escrow_verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(v.txHash, v.confirmations, milestone.id);
    res.json({ success: true, mode: escrowMode(), milestone: db.prepare('SELECT * FROM milestones WHERE id = ?').get(milestone.id) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

// Release milestone funds - only the client
router.post('/:id/release', async (req, res) => {
  const milestone = db.prepare('SELECT * FROM milestones WHERE id = ?').get(Number(req.params.id));
  if (!milestone) return res.status(404).json({ error: 'Milestone not found' });
  const order = getOrder(milestone.order_id);
  if (!order || order.client_id !== req.user.id) return res.status(403).json({ error: 'Only the buyer can release funds' });
  if (milestone.status !== 'deposited') return res.status(400).json({ error: 'Milestone not deposited' });
  try {
    await releaseEscrow({ network: milestone.crypto_network });
    db.prepare("UPDATE milestones SET status = 'released', updated_at = datetime('now') WHERE id = ?").run(milestone.id);
    res.json({ success: true, mode: escrowMode(), milestone: db.prepare('SELECT * FROM milestones WHERE id = ?').get(milestone.id) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
