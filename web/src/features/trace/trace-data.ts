import type { Address, Hash } from "viem";
import { getAddress, isAddress } from "viem";
import { resolveScanStart, scanLogChunks } from "@/lib/chain/events";
import {
  getNodaTokenContract,
  nodaTokenAbi,
  publicClient,
} from "@/lib/contracts";
import type { TraceCaseInfo, TraceCursors, TraceTransfer } from "./trace-graph";

export const TRACE_LOG_CHUNK_BLOCKS = 5_000n;
export const TRACE_LOOKBACK_BLOCKS = 10_000n;

export type TraceCase = {
  caseId: bigint;
  originTx: bigint;
  openedAtTx: bigint;
  active: boolean;
  traced: boolean;
  cleared: boolean;
};

export type TraceGraphSource = {
  caseInfo: TraceCaseInfo;
  transfers: TraceTransfer[];
  cursors: TraceCursors;
};

function toAddress(value: unknown): Address | null {
  if (typeof value !== "string" || !isAddress(value, { strict: false })) {
    return null;
  }
  return getAddress(value);
}

export async function readTraceCases({
  tokenAddress,
  fromBlock,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
}): Promise<TraceCase[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({
    latest,
    fromBlock,
    lookbackBlocks: TRACE_LOOKBACK_BLOCKS,
  });
  if (start > latest) return [];

  const caseIds = new Set<string>();
  const originByCase = new Map<string, bigint>();
  const clearedIds = new Set<string>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: TRACE_LOG_CHUNK_BLOCKS,
    onChunk: async ({ fromBlock: chunkStart, toBlock }) => {
      const [openedLogs, clearedLogs] = await Promise.all([
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "CaseOpened",
          fromBlock: chunkStart,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "CaseCleared",
          fromBlock: chunkStart,
          toBlock,
        }),
      ]);

      for (const log of openedLogs) {
        const args = log.args as
          { caseId?: unknown; originTx?: unknown } | undefined;
        if (!args || typeof args.caseId !== "bigint" || args.caseId <= 0n) {
          continue;
        }
        const key = args.caseId.toString();
        caseIds.add(key);
        if (typeof args.originTx === "bigint") {
          originByCase.set(key, args.originTx);
        }
      }

      for (const log of clearedLogs) {
        const args = log.args as { caseId?: unknown } | undefined;
        if (!args || typeof args.caseId !== "bigint" || args.caseId <= 0n) {
          continue;
        }
        const key = args.caseId.toString();
        caseIds.add(key);
        clearedIds.add(key);
      }
    },
  });

  if (caseIds.size === 0) return [];

  const token = getNodaTokenContract(tokenAddress);
  const entries = Array.from(caseIds)
    .map((caseId) => ({
      caseId: BigInt(caseId),
      eventOriginTx: originByCase.get(caseId) ?? 0n,
    }))
    .sort((left, right) =>
      left.caseId > right.caseId ? -1 : left.caseId < right.caseId ? 1 : 0,
    );

  const results = await Promise.allSettled(
    entries.map(async (entry) => {
      const [originTx, openedAtTx, active, traced] = await token.read.getCase([
        entry.caseId,
      ]);
      const resolvedOriginTx = originTx === 0n ? entry.eventOriginTx : originTx;
      if (resolvedOriginTx === 0n) return null;
      return {
        caseId: entry.caseId,
        originTx: resolvedOriginTx,
        openedAtTx,
        active,
        traced,
        cleared: clearedIds.has(entry.caseId.toString()) || !active,
      } satisfies TraceCase;
    }),
  );

  return results
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter((traceCase): traceCase is TraceCase => traceCase !== null);
}

type TransferMeta = {
  from: Address;
  to: Address;
  prevOut: bigint;
};

type LoggedSeed = {
  from: Address;
  to: Address;
  blockNumber: bigint;
  transactionHash: Hash;
};

export async function readTraceCaseGraph({
  tokenAddress,
  quarantineAddress,
  caseId,
  fromBlock,
}: {
  tokenAddress: Address;
  quarantineAddress?: Address | null;
  caseId: bigint;
  fromBlock?: bigint | null;
}): Promise<TraceGraphSource | null> {
  const token = getNodaTokenContract(tokenAddress);
  const [originTx, openedAtTx, active, traced] = await token.read.getCase([
    caseId,
  ]);
  if (originTx === 0n) return null;

  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({
    latest,
    fromBlock,
    lookbackBlocks: TRACE_LOOKBACK_BLOCKS,
  });
  const logged = new Map<string, LoggedSeed>();
  const tracedIds = new Set<bigint>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: TRACE_LOG_CHUNK_BLOCKS,
    onChunk: async ({ fromBlock: chunkStart, toBlock }) => {
      const [loggedLogs, tracedLogs] = await Promise.all([
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "Logged",
          fromBlock: chunkStart,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "Traced",
          args: { caseId },
          fromBlock: chunkStart,
          toBlock,
        }),
      ]);

      for (const log of loggedLogs) {
        const args = log.args as
          { transferId?: unknown; from?: unknown; to?: unknown } | undefined;
        if (
          !args ||
          typeof args.transferId !== "bigint" ||
          args.transferId <= 0n
        ) {
          continue;
        }
        const from = toAddress(args.from);
        const to = toAddress(args.to);
        if (!from || !to) continue;
        const key = args.transferId.toString();
        if (logged.has(key)) continue;
        logged.set(key, {
          from,
          to,
          blockNumber: log.blockNumber,
          transactionHash: log.transactionHash,
        });
      }

      for (const log of tracedLogs) {
        const args = log.args as
          { caseId?: unknown; txId?: unknown } | undefined;
        if (
          !args ||
          typeof args.caseId !== "bigint" ||
          args.caseId !== caseId ||
          typeof args.txId !== "bigint" ||
          args.txId <= 0n
        ) {
          continue;
        }
        tracedIds.add(args.txId);
      }
    },
  });

  const metaById = new Map<string, Promise<TransferMeta | null>>();

  function readTransferMeta(transferId: bigint): Promise<TransferMeta | null> {
    const key = transferId.toString();
    const existing = metaById.get(key);
    if (existing) return existing;
    const pending = token.read.getTransfer([transferId]).then((result) => {
      const [rawFrom, rawTo, prevOut] = result;
      const from = toAddress(rawFrom);
      const to = toAddress(rawTo);
      if (!from || !to) return null;
      return { from, to, prevOut };
    });
    metaById.set(key, pending);
    return pending;
  }

  const originMeta = await readTransferMeta(originTx);
  if (!originMeta) return null;

  const tracedList = Array.from(tracedIds).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const tracedMetaEntries = await Promise.all(
    tracedList.map(async (txId) => ({
      txId,
      meta: await readTransferMeta(txId),
    })),
  );

  const candidateAddresses = new Map<string, Address>();
  function addCandidateAddress(address: Address) {
    candidateAddresses.set(address.toLowerCase(), address);
  }
  addCandidateAddress(originMeta.to);
  for (const entry of tracedMetaEntries) {
    if (!entry.meta) continue;
    addCandidateAddress(entry.meta.from);
    addCandidateAddress(entry.meta.to);
  }

  const sortedCandidates = Array.from(candidateAddresses.values()).sort(
    (left, right) =>
      left.toLowerCase() < right.toLowerCase()
        ? -1
        : left.toLowerCase() > right.toLowerCase()
          ? 1
          : 0,
  );
  const cursorEntries = await Promise.all(
    sortedCandidates.map(async (address) => {
      const value = await token.read.cursor([caseId, address]);
      return [address.toLowerCase(), value] as const;
    }),
  );
  const cursors: Record<string, bigint> = {};
  for (const [address, value] of cursorEntries) {
    cursors[address] = value;
  }

  const candidateIds = new Set<bigint>([originTx, ...tracedList]);
  for (const [idKey, seed] of logged.entries()) {
    const cursorValue = cursors[seed.from.toLowerCase()];
    if (cursorValue !== undefined && cursorValue !== 0n) {
      candidateIds.add(BigInt(idKey));
    }
  }

  const candidateIdList = Array.from(candidateIds).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const resolvedMetas = await Promise.all(
    candidateIdList.map(async (transferId) => ({
      transferId,
      meta:
        transferId === originTx
          ? originMeta
          : await readTransferMeta(transferId),
    })),
  );

  const transfers: TraceTransfer[] = [];
  for (const entry of resolvedMetas) {
    if (!entry.meta) continue;
    const seed = logged.get(entry.transferId.toString());
    transfers.push({
      transferId: entry.transferId,
      from: entry.meta.from,
      to: entry.meta.to,
      prevOut: entry.meta.prevOut,
      blockNumber: seed?.blockNumber ?? null,
      transactionHash: seed?.transactionHash ?? null,
    });
  }

  return {
    caseInfo: {
      caseId,
      originTx,
      openedAtTx,
      active,
      traced,
      cleared: !active,
      tracedTxIds: tracedList,
      originRecipient: originMeta.to,
      quarantineAddress: quarantineAddress ?? null,
    },
    transfers,
    cursors,
  };
}
