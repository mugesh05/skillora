import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  verifyEscrowTransaction, releaseEscrow, escrowMode, expectedAmountUnits, expectedTokenAddress,
} from '../services/blockchainVerifier.js';

const router = Router();

/** Escrow status for the app (tells the UI whether payments are real or simulated). */
router.get('/payments/escrow/config', requireAuth, (_req, res) => {
  res.json({ mode: escrowMode(), escrowAddress: escrowMode() === 'onchain' ? process.env.ESCROW_ADDRESS : null });
});

/**
 * Verify escrow deposit. Body: { orderId, txHash }
 * Network, token and amount are derived from the order - never trusted from the client.
 */
router.post('/payments/escrow/verify', requireAuth, requireRole('client'), async (req, res) => {
  const { orderId, txHash } = req.body || {};
  if (!orderId || !txHash) return res.status(400).json({ error: 'orderId and txHash are required' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.client_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  if (order.escrow_status !== 'pending_deposit') return res.status(400).json({ error: `Escrow already processed (${order.escrow_status})` });
  const dup = db.prepare("SELECT id FROM orders WHERE escrow_tx_hash = ? AND id != ?").get(String(txHash), order.id);
  if (dup) return res.status(409).json({ error: 'This transaction hash was already used for another order.' });

  try {
    const verification = await verifyEscrowTransaction({
      txHash: String(txHash),
      network: order.crypto_network,
      tokenAddress: escrowMode() === 'onchain' ? expectedTokenAddress(order.crypto_network, order.currency) : null,
      recipient: process.env.ESCROW_ADDRESS,
      amount: expectedAmountUnits(order.amount, order.currency),
    });
    const now = new Date().toISOString();
    withTransaction(() => {
      db.prepare(`UPDATE orders SET status = 'in_progress', escrow_status = 'in_escrow', escrow_tx_hash = ?, escrow_confirmations = ?, escrow_verified_at = ?, client_wallet = ? WHERE id = ?`)
        .run(verification.txHash, verification.confirmations, now, order.client_wallet || req.user.wallet_address || '', order.id);
      db.prepare(`UPDATE payments SET status = 'in_escrow', tx_hash = ?, block_number = ?, explorer_url = ?, escrow_verified_at = ? WHERE order_id = ?`)
        .run(verification.txHash, verification.blockNumber || 0, verification.explorerUrl || '', now, order.id);
    });
    return res.json({ success: true, verification, mode: escrowMode() });
  } catch (e) {
    console.error('Escrow verification error', e);
    return res.status(400).json({ error: e.message });
  }
});

/** Release escrow funds to the freelancer after buyer approval. Body: { orderId } */
router.post('/payments/release', requireAuth, requireRole('client'), async (req, res) => {
  const { orderId } = req.body || {};
  if (!orderId) return res.status(400).json({ error: 'orderId required' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.client_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  if (!['in_escrow', 'work_delivered'].includes(order.escrow_status)) {
    return res.status(400).json({ error: 'Escrow not in releasable state' });
  }
  try {
    const release = await releaseEscrow({ network: order.crypto_network });
    const now = new Date().toISOString();
    withTransaction(() => {
      db.prepare(`UPDATE orders SET status = 'completed', escrow_status = 'approved_released', escrow_verified_at = ?, release_tx_hash = ? WHERE id = ?`)
        .run(now, release.txHash, order.id);
      db.prepare(`UPDATE payments SET status = 'verified_paid', tx_hash = ?, escrow_verified_at = ? WHERE order_id = ?`)
        .run(release.txHash, now, order.id);
    });
    return res.json({ success: true, message: 'Funds released', releaseTx: release.txHash, mode: escrowMode() });
  } catch (e) {
    console.error('Release error', e);
    return res.status(400).json({ error: e.message });
  }
});

export default router;
