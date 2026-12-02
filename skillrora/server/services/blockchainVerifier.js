// Escrow verification / release service (ethers v6).
//
// Two modes:
//   onchain   - real verification against RPC nodes (needs ESCROW_ADDRESS, RPC_* and token addresses)
//   simulated - no blockchain calls; flow works end-to-end for demos/dev. Responses carry simulated:true
//
// Mode is chosen by ESCROW_MODE=onchain|simulated, otherwise "onchain" only when a real
// ESCROW_ADDRESS and at least one RPC URL are configured, else "simulated".

import { ethers } from 'ethers';

const rpcFor = (network) => ({
  Polygon: process.env.RPC_POLYGON_AMOY,
  Ethereum: process.env.RPC_ETHEREUM_SEPOLIA,
  Arbitrum: process.env.RPC_ARBITRUM_SEPOLIA,
}[network]);

const EXPLORERS = {
  Polygon: 'https://amoy.polygonscan.com/tx/',
  Ethereum: 'https://sepolia.etherscan.io/tx/',
  Arbitrum: 'https://sepolia.arbiscan.io/tx/',
};

const TOKEN_ENV = {
  Polygon: { USDT: 'POLYGON_USDT', USDC: 'POLYGON_USDC' },
  Ethereum: { USDT: 'ETHEREUM_USDT', USDC: 'ETHEREUM_USDC' },
  Arbitrum: { USDT: 'ARBITRUM_USDT', USDC: 'ARBITRUM_USDC' },
};

function isRealAddress(addr) {
  try {
    return !!addr && ethers.isAddress(addr) && BigInt(addr) > 1000n; // 0x000...1 is a placeholder
  } catch { return false; }
}

export function escrowMode() {
  const forced = (process.env.ESCROW_MODE || '').toLowerCase();
  if (forced === 'onchain' || forced === 'simulated') return forced;
  const hasRpc = ['RPC_POLYGON_AMOY', 'RPC_ETHEREUM_SEPOLIA', 'RPC_ARBITRUM_SEPOLIA'].some((k) => process.env[k]);
  return isRealAddress(process.env.ESCROW_ADDRESS) && hasRpc ? 'onchain' : 'simulated';
}

export function getExplorerUrl(network, txHash) {
  const envVar = process.env[`BLOCK_EXPLORER_${String(network).toUpperCase()}`];
  return `${envVar || EXPLORERS[network] || ''}${txHash}`;
}

function getProvider(network) {
  const rpc = rpcFor(network);
  if (!rpc) throw new Error(`RPC URL for network ${network} not configured`);
  return new ethers.JsonRpcProvider(rpc);
}

/** Expected on-chain amount for an order (USDT/USDC use 6 decimals, ETH 18). */
export function expectedAmountUnits(amount, currency) {
  return ethers.parseUnits(String(amount), currency === 'ETH' ? 18 : 6);
}

export function expectedTokenAddress(network, currency) {
  if (currency === 'ETH') return null;
  const envName = TOKEN_ENV[network]?.[currency];
  const addr = envName ? process.env[envName] : null;
  if (!addr) throw new Error(`Token address for ${currency} on ${network} is not configured (${envName || 'unsupported'})`);
  return addr;
}

const TRANSFER_IFACE = new ethers.Interface([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

/**
 * Verify that txHash deposited at least `amount` (smallest units) to `recipient`.
 * tokenAddress === null means native coin (ETH/MATIC...).
 */
export async function verifyEscrowTransaction({ txHash, network, tokenAddress = null, recipient, amount, minConfirmations = 3 }) {
  if (escrowMode() === 'simulated') {
    return {
      txHash, network, confirmations: 12, blockNumber: 0, from: null,
      explorerUrl: '', verifiedAt: new Date().toISOString(), simulated: true,
    };
  }
  if (!isRealAddress(recipient)) throw new Error('Escrow address not configured');
  const want = BigInt(amount);
  const provider = getProvider(network);
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt) throw new Error('Transaction receipt not found (not mined yet?)');
  if (receipt.status !== 1) throw new Error('Transaction failed on-chain');
  const confirmations = await receipt.confirmations();
  if (confirmations < minConfirmations) throw new Error(`Insufficient confirmations: ${confirmations}/${minConfirmations}`);

  let ok = false;
  if (tokenAddress) {
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== tokenAddress.toLowerCase()) continue;
      try {
        const parsed = TRANSFER_IFACE.parseLog(log);
        if (parsed?.name === 'Transfer' && parsed.args.to.toLowerCase() === recipient.toLowerCase() && parsed.args.value >= want) {
          ok = true; break;
        }
      } catch { /* not a Transfer log */ }
    }
  } else {
    const tx = await provider.getTransaction(txHash);
    ok = !!tx && tx.to?.toLowerCase() === recipient.toLowerCase() && tx.value >= want;
  }
  if (!ok) throw new Error('Expected deposit to the escrow address was not found or the amount is too low');

  return {
    txHash, network, confirmations, blockNumber: receipt.blockNumber, from: receipt.from,
    explorerUrl: getExplorerUrl(network, txHash), verifiedAt: new Date().toISOString(),
  };
}

/** Release escrowed funds for an order. */
export async function releaseEscrow({ network }) {
  if (escrowMode() === 'simulated') {
    const hash = `sim-release-${Date.now()}`;
    return { txHash: hash, blockNumber: 0, confirmations: 0, explorerUrl: '', simulated: true };
  }
  if (!isRealAddress(process.env.ESCROW_ADDRESS) || !process.env.PRIVATE_KEY) {
    throw new Error('Escrow contract not configured');
  }
  const provider = getProvider(network || 'Polygon');
  const signer = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
  const contract = new ethers.Contract(process.env.ESCROW_ADDRESS, ['function release() external'], signer);
  const tx = await contract.release();
  const receipt = await tx.wait();
  return {
    txHash: receipt.hash, blockNumber: receipt.blockNumber,
    confirmations: await receipt.confirmations(), explorerUrl: getExplorerUrl(network, receipt.hash),
  };
}
