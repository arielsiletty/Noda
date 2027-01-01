import type { Address, Hash, Hex } from "viem";
import { getAddress, isAddress, zeroAddress } from "viem";
import { parseCleanProofEventArgs } from "@/lib/chain/clean-proof";
import {
  compareLogsNewestFirst,
  resolveScanStart,
  scanEventChunks,
  scanLogChunks,
} from "@/lib/chain/events";
import {
  getNodaTokenContract,
  nodaTokenAbi,
  publicClient,
} from "@/lib/contracts";

export const EXCHANGE_LOG_CHUNK_BLOCKS = 5_000n;
export const EXCHANGE_LOOKBACK_BLOCKS = 10_000n;
export const MAX_EXCHANGE_DEPOSITS = 50;
export const MAX_EXCHANGE_CLEAN_PROOFS = 20;
export const CLEAN_PROOF_FRESHNESS_SECONDS = 10 * 60;
export const EXCHANGE_DUST_EXPLANATION =
  "Deposits with taint at or below the dust threshold are treated as clean for exchange purposes.";
export const SCREENING_STALENESS_NOTE =
  "Result valid at screening time. Re-screen before crediting if a case is active or new traces occurred.";
export const CLEAN_PROOF_EXPLANATION =
  "A clean proof confirms the wallet's taint is within the dust threshold at the moment the proof was created. It does not reveal balance or dirty amount and does not prove future state.";

export type ExchangeDeposit = {
  transferId: bigint;
  from: Address;
  to: Address;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
  timestamp: number;
};

export type ExchangeAddressValidation =
  { address: Address; error: null } | { address: null; error: string };

export type ExchangeTraceActivity = {
  kind: "traced" | "case";
  blockNumber: bigint;
  logIndex: number;
  timestamp: number;
};

export type ExchangeCleanProof = {
  owner: Address;
  verifier: Address;
  clean: Hex;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
  timestamp: number;
};

export function parseFreshnessWindowSeconds(
  value: string | undefined,
  fallback = CLEAN_PROOF_FRESHNESS_SECONDS,
): number {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function formatFreshnessWindow(seconds: number): string {
  const safe = Math.max(1, Math.floor(seconds));
  if (safe % 60 === 0) {
    const minutes = safe / 60;
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  return `${safe} second${safe === 1 ? "" : "s"}`;
}

export function cleanProofFreshnessGuidance(
  freshnessSeconds = CLEAN_PROOF_FRESHNESS_SECONDS,
): string {
  return `Freshness is display only and not enforced on-chain. Ask the owner for a new proof if this proof is older than ${formatFreshnessWindow(freshnessSeconds)}.`;
}

export function isCleanProofStale(
  timestamp: number,
  nowSeconds: number,
  freshnessSeconds = CLEAN_PROOF_FRESHNESS_SECONDS,
): boolean {
  return nowSeconds - timestamp > freshnessSeconds;
}

export function formatCleanProofAge(
  timestamp: number,
  nowSeconds: number,
): string {
  const elapsed = Math.max(0, Math.floor(nowSeconds - timestamp));
  if (elapsed < 1) return "just now";
  if (elapsed < 60) {
    return `${elapsed} second${elapsed === 1 ? "" : "s"} ago`;
  }
  const minutes = Math.floor(elapsed / 60);
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function parseExchangeAddress(
  value: string | null | undefined,
): Address | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !isAddress(trimmed, { strict: false })) return null;
  if (trimmed.toLowerCase() === zeroAddress.toLowerCase()) return null;
  return getAddress(trimmed.toLowerCase());
}

export function validateExchangeAddressInput(
  input: string,
): ExchangeAddressValidation {
  const trimmed = input.trim();
  if (!trimmed) {
    return { address: null, error: "Enter an exchange deposit address." };
  }
  if (!isAddress(trimmed, { strict: false })) {
    return { address: null, error: "Enter a valid 0x address." };
  }
  if (trimmed.toLowerCase() === zeroAddress.toLowerCase()) {
    return {
      address: null,
      error: "The zero address cannot receive deposits.",
    };
  }
  return {
    address: getAddress(trimmed.toLowerCase()),
    error: null,
  };
}

export function sameExchangeAddress(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

export async function readExchangeDust({
  tokenAddress,
}: {
  tokenAddress: Address;
}): Promise<bigint> {
  const token = getNodaTokenContract(tokenAddress);
  return token.read.DUST();
}

export async function readExchangeDeposits({
  tokenAddress,
  exchangeAddress,
  fromBlock,
  lookbackBlocks = EXCHANGE_LOOKBACK_BLOCKS,
  maxDeposits = MAX_EXCHANGE_DEPOSITS,
}: {
  tokenAddress: Address;
  exchangeAddress: Address;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
  maxDeposits?: number;
}): Promise<ExchangeDeposit[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, fromBlock, lookbackBlocks });
  if (start > latest) return [];

  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: EXCHANGE_LOG_CHUNK_BLOCKS,
    readChunk: ({ fromBlock: chunkStart, toBlock }) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "Logged",
        args: { to: exchangeAddress },
        fromBlock: chunkStart,
        toBlock,
      }),
  });

  const seenIds = new Set<string>();
  const seeds: Array<Omit<ExchangeDeposit, "timestamp">> = [];

  for (const log of logs) {
    const args = log.args as
      { transferId?: unknown; from?: unknown; to?: unknown } | undefined;
    if (!args || typeof args.transferId !== "bigint" || args.transferId <= 0n) {
      continue;
    }
    const from = parseExchangeAddress(
      typeof args.from === "string" ? args.from : undefined,
    );
    const to = parseExchangeAddress(
      typeof args.to === "string" ? args.to : undefined,
    );
    if (!from || !to || !sameExchangeAddress(to, exchangeAddress)) continue;

    const key = args.transferId.toString();
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    seeds.push({
      transferId: args.transferId,
      from,
      to,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  if (seeds.length === 0) return [];

  const ordered = seeds.sort(compareLogsNewestFirst).slice(0, maxDeposits);
  const blockNumbers = Array.from(
    new Set(ordered.map((seed) => seed.blockNumber.toString())),
  ).map((value) => BigInt(value));
  const blocks = await Promise.all(
    blockNumbers.map((blockNumber) => publicClient.getBlock({ blockNumber })),
  );
  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );

  return ordered.flatMap((seed) => {
    const timestamp = timestampByBlock.get(seed.blockNumber.toString());
    if (timestamp === undefined) return [];
    return [{ ...seed, timestamp } satisfies ExchangeDeposit];
  });
}

export async function readExchangeCleanProofs({
  tokenAddress,
  verifierAddress,
  fromBlock,
  lookbackBlocks = EXCHANGE_LOOKBACK_BLOCKS,
  maxProofs = MAX_EXCHANGE_CLEAN_PROOFS,
}: {
  tokenAddress: Address;
  verifierAddress: Address;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
  maxProofs?: number;
}): Promise<ExchangeCleanProof[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, fromBlock, lookbackBlocks });
  if (start > latest) return [];

  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: EXCHANGE_LOG_CHUNK_BLOCKS,
    readChunk: ({ fromBlock: chunkStart, toBlock }) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "CleanProof",
        args: { verifier: verifierAddress },
        fromBlock: chunkStart,
        toBlock,
      }),
  });

  const seen = new Set<string>();
  const seeds: Array<Omit<ExchangeCleanProof, "timestamp">> = [];

  for (const log of logs) {
    const decoded = parseCleanProofEventArgs(log.args);
    if (
      !decoded ||
      !sameExchangeAddress(decoded.verifier, verifierAddress) ||
      typeof log.transactionHash !== "string"
    ) {
      continue;
    }
    const key = `${log.transactionHash.toLowerCase()}:${log.logIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    seeds.push({
      ...decoded,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  if (seeds.length === 0) return [];

  const ordered = seeds.sort(compareLogsNewestFirst).slice(0, maxProofs);
  const blockNumbers = Array.from(
    new Set(ordered.map((seed) => seed.blockNumber.toString())),
  ).map((value) => BigInt(value));
  const blocks = await Promise.all(
    blockNumbers.map((blockNumber) => publicClient.getBlock({ blockNumber })),
  );
  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );

  return ordered.flatMap((seed) => {
    const timestamp = timestampByBlock.get(seed.blockNumber.toString());
    if (timestamp === undefined) return [];
    return [{ ...seed, timestamp } satisfies ExchangeCleanProof];
  });
}

export async function readLatestExchangeTraceActivity({
  tokenAddress,
  transferId,
  fromBlock,
  lookbackBlocks = EXCHANGE_LOOKBACK_BLOCKS,
}: {
  tokenAddress: Address;
  transferId: bigint;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
}): Promise<ExchangeTraceActivity | null> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, fromBlock, lookbackBlocks });
  if (start > latest) return null;

  const candidates: Array<{
    kind: "traced" | "case";
    blockNumber: bigint;
    logIndex: number;
  }> = [];

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: EXCHANGE_LOG_CHUNK_BLOCKS,
    onChunk: async ({ fromBlock: chunkStart, toBlock }) => {
      const [tracedLogs, caseLogs] = await Promise.all([
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "Traced",
          args: { txId: transferId },
          fromBlock: chunkStart,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "CaseOpened",
          args: { originTx: transferId },
          fromBlock: chunkStart,
          toBlock,
        }),
      ]);

      for (const log of tracedLogs) {
        candidates.push({
          kind: "traced",
          blockNumber: log.blockNumber,
          logIndex: log.logIndex,
        });
      }
      for (const log of caseLogs) {
        candidates.push({
          kind: "case",
          blockNumber: log.blockNumber,
          logIndex: log.logIndex,
        });
      }
    },
  });

  if (candidates.length === 0) return null;
  const best = candidates.sort(compareLogsNewestFirst)[0]!;
  const block = await publicClient.getBlock({ blockNumber: best.blockNumber });
  return {
    kind: best.kind,
    blockNumber: best.blockNumber,
    logIndex: best.logIndex,
    timestamp: Number(block.timestamp),
  };
}
