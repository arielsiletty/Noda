import type { Address, Hash, Hex } from "viem";
import { zeroAddress } from "viem";
import { parseCleanProofEventArgs } from "@/lib/chain/clean-proof";
import {
  compareLogsNewestFirst,
  resolveScanStart,
  scanEventChunks,
  scanLogChunks,
} from "@/lib/chain/events";
import {
  getNodaTokenContract,
  getUsdcMockContract,
  nodaTokenAbi,
  publicClient,
} from "@/lib/contracts";

const INCOMING_TRANSFER_LOOKBACK_BLOCKS = 10_000n;
const INCOMING_LOG_CHUNK_BLOCKS = 5_000n;
const MAX_INCOMING_TRANSFERS = 20;
const PENDING_UNWRAP_LOOKBACK_BLOCKS = 10_000n;
const PENDING_UNWRAP_CHUNK_BLOCKS = 5_000n;
const MAX_PENDING_UNWRAPS = 20;
const CLEAN_PROOF_LOOKBACK_BLOCKS = 10_000n;
const CLEAN_PROOF_CHUNK_BLOCKS = 5_000n;
const MAX_INCOMING_PROOFS = 20;

export type IncomingTransfer = {
  transferId: bigint;
  from: Address;
  to: Address;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
};

export type PublicTaintHint = {
  transferId: bigint;
  source: "case" | "trace";
};

export type PendingUnwrap = {
  requestId: Hex;
  receiver: Address;
  requestedAt: number;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
  held: boolean;
};

export type IncomingCleanProof = {
  owner: Address;
  verifier: Address;
  clean: Hex;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
};

export type WalletOverviewData = {
  name: string;
  symbol: string;
  decimals: number;
  rate: bigint;
  unwrapDelay: bigint;
  underlyingAddress: Address;
  underlyingSymbol: string;
  usdcBalance: bigint;
  usdcAllowance: bigint;
  balanceHandle: Hex;
  totalSupplyHandle: Hex;
};

export function isUsableHandle(
  handle: string | null | undefined,
): handle is Hex {
  return (
    typeof handle === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(handle) &&
    !/^0x0+$/i.test(handle)
  );
}

export async function readWalletOverview({
  account,
  tokenAddress,
}: {
  account: Address;
  tokenAddress: Address;
}): Promise<WalletOverviewData> {
  const token = getNodaTokenContract(tokenAddress);
  const [
    name,
    symbol,
    decimals,
    rate,
    unwrapDelay,
    underlyingAddress,
    balanceHandle,
    totalSupplyHandle,
  ] = await Promise.all([
    token.read.name(),
    token.read.symbol(),
    token.read.decimals(),
    token.read.rate(),
    token.read.unwrapDelay(),
    token.read.underlying(),
    token.read.confidentialBalanceOf([account]),
    token.read.confidentialTotalSupply(),
  ]);

  const underlying = getUsdcMockContract(underlyingAddress);
  const [underlyingSymbol, usdcBalance, usdcAllowance] = await Promise.all([
    underlying.read.symbol(),
    underlying.read.balanceOf([account]),
    underlying.read.allowance([account, tokenAddress]),
  ]);

  return {
    name,
    symbol,
    decimals: Number(decimals),
    rate,
    unwrapDelay,
    underlyingAddress,
    underlyingSymbol,
    usdcBalance,
    usdcAllowance,
    balanceHandle,
    totalSupplyHandle,
  };
}

export async function readIncomingTransfers({
  account,
  tokenAddress,
  lookbackBlocks = INCOMING_TRANSFER_LOOKBACK_BLOCKS,
}: {
  account: Address;
  tokenAddress: Address;
  lookbackBlocks?: bigint;
}): Promise<IncomingTransfer[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, lookbackBlocks });
  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: INCOMING_LOG_CHUNK_BLOCKS,
    readChunk: (range) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "Logged",
        args: { to: account },
        fromBlock: range.fromBlock,
        toBlock: range.toBlock,
      }),
  });

  const transfers: IncomingTransfer[] = [];
  for (const log of logs) {
    const args = log.args as
      { transferId?: unknown; from?: unknown; to?: unknown } | undefined;
    if (
      !args ||
      typeof args.transferId !== "bigint" ||
      typeof args.from !== "string" ||
      typeof args.to !== "string"
    ) {
      continue;
    }
    transfers.push({
      transferId: args.transferId,
      from: args.from as Address,
      to: args.to as Address,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  return transfers
    .sort(compareLogsNewestFirst)
    .slice(0, MAX_INCOMING_TRANSFERS);
}

export async function readPublicTaintHint({
  account,
  tokenAddress,
  lookbackBlocks = INCOMING_TRANSFER_LOOKBACK_BLOCKS,
}: {
  account: Address;
  tokenAddress: Address;
  lookbackBlocks?: bigint;
}): Promise<PublicTaintHint | null> {
  const incoming = await readIncomingTransfers({
    account,
    tokenAddress,
    lookbackBlocks,
  });
  if (incoming.length === 0) return null;

  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, lookbackBlocks });
  const tracedIds = new Set<bigint>();
  const caseOriginIds = new Set<bigint>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: INCOMING_LOG_CHUNK_BLOCKS,
    onChunk: async ({ fromBlock, toBlock }) => {
      const [traced, cases] = await Promise.all([
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "Traced",
          fromBlock,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "CaseOpened",
          fromBlock,
          toBlock,
        }),
      ]);
      for (const log of traced) {
        const txId = (log.args as { txId?: unknown } | undefined)?.txId;
        if (typeof txId === "bigint") tracedIds.add(txId);
      }
      for (const log of cases) {
        const originTx = (log.args as { originTx?: unknown } | undefined)
          ?.originTx;
        if (typeof originTx === "bigint") caseOriginIds.add(originTx);
      }
    },
  });

  for (const transfer of incoming) {
    if (tracedIds.has(transfer.transferId)) {
      return { transferId: transfer.transferId, source: "trace" };
    }
    if (caseOriginIds.has(transfer.transferId)) {
      return { transferId: transfer.transferId, source: "case" };
    }
  }
  return null;
}

export async function readIncomingProofs({
  account,
  tokenAddress,
  lookbackBlocks = CLEAN_PROOF_LOOKBACK_BLOCKS,
}: {
  account: Address;
  tokenAddress: Address;
  lookbackBlocks?: bigint;
}): Promise<IncomingCleanProof[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, lookbackBlocks });
  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: CLEAN_PROOF_CHUNK_BLOCKS,
    readChunk: (range) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "CleanProof",
        args: { verifier: account },
        fromBlock: range.fromBlock,
        toBlock: range.toBlock,
      }),
  });

  const proofs: IncomingCleanProof[] = [];
  for (const log of logs) {
    const decoded = parseCleanProofEventArgs(log.args);
    if (!decoded || decoded.verifier.toLowerCase() !== account.toLowerCase()) {
      continue;
    }
    proofs.push({
      ...decoded,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  return proofs.sort(compareLogsNewestFirst).slice(0, MAX_INCOMING_PROOFS);
}

export async function readPendingUnwraps({
  account,
  tokenAddress,
  lookbackBlocks = PENDING_UNWRAP_LOOKBACK_BLOCKS,
}: {
  account: Address;
  tokenAddress: Address;
  lookbackBlocks?: bigint;
}): Promise<PendingUnwrap[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, lookbackBlocks });
  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: PENDING_UNWRAP_CHUNK_BLOCKS,
    readChunk: (range) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "UnwrapRequested",
        args: { receiver: account },
        fromBlock: range.fromBlock,
        toBlock: range.toBlock,
      }),
  });

  const candidates: Array<{
    requestId: Hex;
    receiver: Address;
    blockNumber: bigint;
    logIndex: number;
    transactionHash: Hash;
  }> = [];
  const seenRequestIds = new Set<string>();

  for (const log of logs) {
    const args = log.args as
      { receiver?: unknown; unwrapRequestId?: unknown } | undefined;
    if (
      !args ||
      typeof args.receiver !== "string" ||
      typeof args.unwrapRequestId !== "string" ||
      !/^0x[0-9a-fA-F]{64}$/.test(args.unwrapRequestId) ||
      args.receiver.toLowerCase() !== account.toLowerCase()
    ) {
      continue;
    }
    const requestId = args.unwrapRequestId as Hex;
    if (seenRequestIds.has(requestId.toLowerCase())) continue;
    seenRequestIds.add(requestId.toLowerCase());
    candidates.push({
      requestId,
      receiver: args.receiver as Address,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  if (candidates.length === 0) return [];

  const blockNumbers = Array.from(
    new Set(candidates.map((candidate) => candidate.blockNumber.toString())),
  ).map((value) => BigInt(value));
  const [blocks, tokenStates] = await Promise.all([
    Promise.all(
      blockNumbers.map((blockNumber) => publicClient.getBlock({ blockNumber })),
    ),
    (async () => {
      const token = getNodaTokenContract(tokenAddress);
      return Promise.all(
        candidates.map(async (candidate) => {
          const [requester, held] = await Promise.all([
            token.read.unwrapRequester([candidate.requestId]),
            token.read.isUnwrapHeld([candidate.requestId]),
          ]);
          return { requester, held };
        }),
      );
    })(),
  ]);

  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );

  const pending: PendingUnwrap[] = [];
  candidates.forEach((candidate, index) => {
    const state = tokenStates[index];
    if (!state || state.requester.toLowerCase() === zeroAddress.toLowerCase()) {
      return;
    }
    const requestedAt = timestampByBlock.get(candidate.blockNumber.toString());
    if (requestedAt === undefined) return;
    pending.push({
      ...candidate,
      requestedAt,
      held: state.held,
    });
  });

  return pending.sort(compareLogsNewestFirst).slice(0, MAX_PENDING_UNWRAPS);
}
