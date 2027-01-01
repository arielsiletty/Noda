import type { Address, Hash, Hex } from "viem";
import { getAddress, isAddress, zeroAddress } from "viem";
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
import { formatTokenAmount } from "@/lib/format";

export const EXPLORER_LOG_CHUNK_BLOCKS = 5_000n;
export const EXPLORER_LOOKBACK_BLOCKS = 10_000n;
export const MAX_EXPLORER_TRANSFERS = 100;
export const MAX_EXPLORER_CASES = 100;
export const MAX_EXPLORER_UNWRAPS = 50;
export const TRANSFERS_PAGE_SIZE = 25;
export const BSCSCAN_TESTNET_URL = "https://testnet.bscscan.com";
export const EXPLORER_HANDLE_RULE_LABEL = "Encrypted handle: value not public";
export const EXPLORER_HANDLE_EXPLANATION =
  "This is a public reference to an encrypted value. Only the account authorized by the contract can decrypt it.";
export const PUBLIC_FINALIZATION_LABEL = "Public after finalization";
export const HIDDEN_UNWRAP_AMOUNT_LABEL = "Hidden until finalized";

export const EXPLORER_TAB_IDS = [
  "transfers",
  "cases",
  "unwraps",
  "tokens",
] as const;

export type ExplorerTab = (typeof EXPLORER_TAB_IDS)[number];

export const EXPLORER_UNWRAP_STATUS_LABELS = {
  PENDING: "Pending",
  HELD: "Held by council",
  FINALIZED: "Finalized",
} as const;

export type ExplorerUnwrapStatus = keyof typeof EXPLORER_UNWRAP_STATUS_LABELS;

export type ExplorerOverview = {
  tokenAddress: Address;
  underlyingAddress: Address;
  tokenName: string;
  tokenSymbol: string;
  tokenDecimals: number;
  underlyingName: string;
  underlyingSymbol: string;
  underlyingDecimals: number;
  rate: bigint;
  transferCount: bigint;
  caseCount: bigint;
  activeCaseCount: number;
  unwrapDelay: bigint;
};

export type ExplorerTransfer = {
  transferId: bigint;
  from: Address;
  to: Address;
  prevOut: bigint;
  amountHandle: Hex;
  dirtyHandle: Hex;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
  timestamp: number;
};

export type ExplorerAppliedEvent = {
  account: Address;
  viaTx: bigint;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
};

export type ExplorerCase = {
  caseId: bigint;
  originTx: bigint;
  openedAtTx: bigint;
  active: boolean;
  traced: boolean;
  cleared: boolean;
  tracedTxIds: bigint[];
  applied: ExplorerAppliedEvent[];
};

export type ExplorerUnwrap = {
  requestId: Hex;
  receiver: Address;
  requestedAt: number | null;
  requestedBlockNumber: bigint | null;
  requestedTxHash: Hash | null;
  finalizedAt: number | null;
  finalizedBlockNumber: bigint | null;
  finalizedTxHash: Hash | null;
  finalizedAmount: bigint | null;
  held: boolean;
  status: ExplorerUnwrapStatus;
};

export type ExplorerTransferQuery = {
  transferId: bigint | null;
  transferParam: string | null;
  error: string | null;
};

export type ExplorerSearchState = {
  transferId: bigint | null;
  transferParam: string | null;
  transferError: string | null;
  tab: ExplorerTab;
};

const UINT64_MAX = (1n << 64n) - 1n;
export const TRANSFER_ID_ERROR = "Transfer id must be a positive whole number.";
export const TRANSFER_ID_RANGE_ERROR =
  "Transfer id must fit in an unsigned 64-bit integer.";
export const TRANSFER_ID_SINGLE_ERROR = "Enter a single transfer id.";

function toAddress(value: unknown): Address | null {
  if (typeof value !== "string" || !isAddress(value, { strict: false })) {
    return null;
  }
  return getAddress(value.toLowerCase());
}

function toBytes32(value: unknown): Hex | null {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    return null;
  }
  return value as Hex;
}

function toTransactionHash(value: unknown): Hash | null {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    return null;
  }
  return value as Hash;
}

export function formatCount(value: bigint): string {
  return value.toLocaleString("en-US");
}

export function formatUnwrapDelay(seconds: bigint | number): string {
  if (typeof seconds === "number") {
    if (!Number.isFinite(seconds) || seconds < 0) return "Unknown";
  }
  const total =
    typeof seconds === "bigint" ? seconds : BigInt(Math.trunc(seconds));
  if (total < 0n) return "Unknown";
  if (total === 0n) return "0 seconds";

  const units = [
    { seconds: 86_400n, one: "day", many: "days" },
    { seconds: 3_600n, one: "hour", many: "hours" },
    { seconds: 60n, one: "minute", many: "minutes" },
    { seconds: 1n, one: "second", many: "seconds" },
  ] as const;

  let remainder = total;
  const parts: string[] = [];
  for (const unit of units) {
    const amount = remainder / unit.seconds;
    if (amount === 0n) continue;
    parts.push(`${amount} ${amount === 1n ? unit.one : unit.many}`);
    remainder %= unit.seconds;
  }
  return parts.join(" ");
}

export function formatWrapRateValue({
  rate,
  tokenDecimals,
  underlyingDecimals,
}: {
  rate: bigint;
  tokenDecimals: number;
  underlyingDecimals: number;
}): string {
  if (rate <= 0n) return "Unavailable";
  if (tokenDecimals < 0 || underlyingDecimals < 0) return "Unavailable";
  const underlyingUnits = rate * 10n ** BigInt(tokenDecimals);
  return formatTokenAmount(underlyingUnits, {
    decimals: underlyingDecimals,
    maxFractionDigits: underlyingDecimals,
  });
}

export function parseTransferIdParam(
  value: string | string[] | null | undefined,
): ExplorerTransferQuery {
  if (value === null || value === undefined) {
    return { transferId: null, transferParam: null, error: null };
  }
  if (Array.isArray(value)) {
    return {
      transferId: null,
      transferParam: null,
      error: TRANSFER_ID_SINGLE_ERROR,
    };
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return { transferId: null, transferParam: null, error: null };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      transferId: null,
      transferParam: trimmed,
      error: TRANSFER_ID_ERROR,
    };
  }
  let parsed: bigint;
  try {
    parsed = BigInt(trimmed);
  } catch {
    return {
      transferId: null,
      transferParam: trimmed,
      error: TRANSFER_ID_ERROR,
    };
  }
  if (parsed <= 0n) {
    return {
      transferId: null,
      transferParam: trimmed,
      error: TRANSFER_ID_ERROR,
    };
  }
  if (parsed > UINT64_MAX) {
    return {
      transferId: null,
      transferParam: trimmed,
      error: TRANSFER_ID_RANGE_ERROR,
    };
  }
  return { transferId: parsed, transferParam: parsed.toString(), error: null };
}

export function parseExplorerTabParam(
  value: string | string[] | null | undefined,
): ExplorerTab {
  const raw = Array.isArray(value) ? value[0] : value;
  return EXPLORER_TAB_IDS.includes(raw as ExplorerTab)
    ? (raw as ExplorerTab)
    : "transfers";
}

export function parseExplorerSearchParams(
  params: Record<string, string | string[] | undefined>,
): ExplorerSearchState {
  const transfer = parseTransferIdParam(params.transfer);
  const requestedTab = parseExplorerTabParam(params.tab);
  const tab: ExplorerTab =
    transfer.transferId !== null || transfer.error !== null
      ? "transfers"
      : requestedTab;
  return {
    transferId: transfer.transferId,
    transferParam: transfer.transferParam,
    transferError: transfer.error,
    tab,
  };
}

export async function readExplorerOverview({
  tokenAddress,
}: {
  tokenAddress: Address;
}): Promise<ExplorerOverview> {
  const token = getNodaTokenContract(tokenAddress);
  const [
    tokenName,
    tokenSymbol,
    tokenDecimals,
    rate,
    underlying,
    transferCount,
    caseCount,
    unwrapDelay,
  ] = await Promise.all([
    token.read.name(),
    token.read.symbol(),
    token.read.decimals(),
    token.read.rate(),
    token.read.underlying(),
    token.read.transferCount(),
    token.read.caseCount(),
    token.read.unwrapDelay(),
  ]);

  const underlyingAddress = toAddress(underlying);
  if (!underlyingAddress || underlyingAddress === zeroAddress) {
    throw new Error(
      "The token contract returned an invalid underlying address.",
    );
  }

  const underlyingToken = getUsdcMockContract(underlyingAddress);
  const [underlyingName, underlyingSymbol, underlyingDecimals] =
    await Promise.all([
      underlyingToken.read.name(),
      underlyingToken.read.symbol(),
      underlyingToken.read.decimals(),
    ]);

  let activeCaseCount = 0;
  if (caseCount > 0n) {
    const caseIds = Array.from({ length: Number(caseCount) }, (_, index) =>
      BigInt(index + 1),
    );
    const cases = await Promise.all(
      caseIds.map((caseId) => token.read.getCase([caseId])),
    );
    activeCaseCount = cases.filter((caseState) => caseState[2]).length;
  }

  return {
    tokenAddress,
    underlyingAddress,
    tokenName,
    tokenSymbol,
    tokenDecimals: Number(tokenDecimals),
    underlyingName,
    underlyingSymbol,
    underlyingDecimals: Number(underlyingDecimals),
    rate,
    transferCount,
    caseCount,
    activeCaseCount,
    unwrapDelay,
  };
}

type TransferSeed = {
  transferId: bigint;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
};

async function readTransferSeeds({
  tokenAddress,
  fromBlock,
  lookbackBlocks,
  maxTransfers,
  transferId,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
  lookbackBlocks: bigint;
  maxTransfers: number;
  transferId?: bigint;
}): Promise<TransferSeed[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, fromBlock, lookbackBlocks });
  if (start > latest) return [];

  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: EXPLORER_LOG_CHUNK_BLOCKS,
    readChunk: (range) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "Logged",
        args: transferId === undefined ? undefined : { transferId },
        fromBlock: range.fromBlock,
        toBlock: range.toBlock,
      }),
  });

  const seeds = new Map<string, TransferSeed>();
  for (const log of logs) {
    const args = log.args as
      { transferId?: unknown; from?: unknown; to?: unknown } | undefined;
    if (!args || typeof args.transferId !== "bigint" || args.transferId <= 0n) {
      continue;
    }
    if (transferId !== undefined && args.transferId !== transferId) continue;
    const from = toAddress(args.from);
    const to = toAddress(args.to);
    const transactionHash = toTransactionHash(log.transactionHash);
    if (!from || !to || !transactionHash) continue;
    const key = args.transferId.toString();
    if (seeds.has(key)) continue;
    seeds.set(key, {
      transferId: args.transferId,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash,
    });
  }

  return Array.from(seeds.values())
    .sort((left, right) =>
      left.transferId === right.transferId
        ? compareLogsNewestFirst(left, right)
        : right.transferId > left.transferId
          ? 1
          : -1,
    )
    .slice(0, maxTransfers);
}

async function enrichTransferSeeds({
  tokenAddress,
  seeds,
}: {
  tokenAddress: Address;
  seeds: TransferSeed[];
}): Promise<ExplorerTransfer[]> {
  if (seeds.length === 0) return [];

  const token = getNodaTokenContract(tokenAddress);
  const uniqueBlocks = Array.from(
    new Set(seeds.map((seed) => seed.blockNumber.toString())),
  ).map((value) => BigInt(value));

  const [blocks, metadata] = await Promise.all([
    Promise.all(
      uniqueBlocks.map((blockNumber) => publicClient.getBlock({ blockNumber })),
    ),
    Promise.all(
      seeds.map(async (seed) => {
        const [fromRaw, toRaw, prevOut, amountRaw, dirtyRaw] =
          await token.read.getTransfer([seed.transferId]);
        const from = toAddress(fromRaw);
        const to = toAddress(toRaw);
        const amountHandle = toBytes32(amountRaw);
        const dirtyHandle = toBytes32(dirtyRaw);
        if (
          !from ||
          !to ||
          from === zeroAddress ||
          to === zeroAddress ||
          typeof prevOut !== "bigint" ||
          !amountHandle ||
          !dirtyHandle
        ) {
          return null;
        }
        return { from, to, prevOut, amountHandle, dirtyHandle };
      }),
    ),
  ]);

  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );

  return seeds.flatMap((seed, index) => {
    const meta = metadata[index];
    const timestamp = timestampByBlock.get(seed.blockNumber.toString());
    if (!meta || timestamp === undefined) return [];
    return [
      {
        transferId: seed.transferId,
        from: meta.from,
        to: meta.to,
        prevOut: meta.prevOut,
        amountHandle: meta.amountHandle,
        dirtyHandle: meta.dirtyHandle,
        blockNumber: seed.blockNumber,
        logIndex: seed.logIndex,
        transactionHash: seed.transactionHash,
        timestamp,
      } satisfies ExplorerTransfer,
    ];
  });
}

export async function readExplorerTransfers({
  tokenAddress,
  fromBlock,
  lookbackBlocks = EXPLORER_LOOKBACK_BLOCKS,
  maxTransfers = MAX_EXPLORER_TRANSFERS,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
  maxTransfers?: number;
}): Promise<ExplorerTransfer[]> {
  const seeds = await readTransferSeeds({
    tokenAddress,
    fromBlock,
    lookbackBlocks,
    maxTransfers,
  });
  return enrichTransferSeeds({ tokenAddress, seeds });
}

export async function readExplorerTransferById({
  tokenAddress,
  transferId,
  fromBlock,
  lookbackBlocks = EXPLORER_LOOKBACK_BLOCKS,
}: {
  tokenAddress: Address;
  transferId: bigint;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
}): Promise<ExplorerTransfer | null> {
  if (transferId <= 0n || transferId > UINT64_MAX) return null;
  const seeds = await readTransferSeeds({
    tokenAddress,
    fromBlock,
    lookbackBlocks,
    maxTransfers: 1,
    transferId,
  });
  if (seeds.length === 0) return null;
  const [transfer] = await enrichTransferSeeds({ tokenAddress, seeds });
  return transfer ?? null;
}

export async function readExplorerCases({
  tokenAddress,
  fromBlock,
  lookbackBlocks = EXPLORER_LOOKBACK_BLOCKS,
  maxCases = MAX_EXPLORER_CASES,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
  maxCases?: number;
}): Promise<ExplorerCase[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, fromBlock, lookbackBlocks });

  const openedOriginByCase = new Map<string, bigint>();
  const clearedIds = new Set<string>();
  const tracedByCase = new Map<string, Set<bigint>>();
  const appliedByCase = new Map<string, Map<string, ExplorerAppliedEvent>>();

  if (start <= latest) {
    await scanLogChunks({
      fromBlock: start,
      toBlock: latest,
      chunkBlocks: EXPLORER_LOG_CHUNK_BLOCKS,
      onChunk: async ({ fromBlock: chunkStart, toBlock }) => {
        const [openedLogs, clearedLogs, tracedLogs, appliedLogs] =
          await Promise.all([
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
            publicClient.getContractEvents({
              address: tokenAddress,
              abi: nodaTokenAbi,
              eventName: "Traced",
              fromBlock: chunkStart,
              toBlock,
            }),
            publicClient.getContractEvents({
              address: tokenAddress,
              abi: nodaTokenAbi,
              eventName: "Applied",
              fromBlock: chunkStart,
              toBlock,
            }),
          ]);

        for (const log of openedLogs) {
          const args = log.args as
            { caseId?: unknown; originTx?: unknown } | undefined;
          if (
            !args ||
            typeof args.caseId !== "bigint" ||
            args.caseId <= 0n ||
            typeof args.originTx !== "bigint"
          ) {
            continue;
          }
          const key = args.caseId.toString();
          if (!openedOriginByCase.has(key)) {
            openedOriginByCase.set(key, args.originTx);
          }
        }

        for (const log of clearedLogs) {
          const args = log.args as { caseId?: unknown } | undefined;
          if (!args || typeof args.caseId !== "bigint" || args.caseId <= 0n) {
            continue;
          }
          clearedIds.add(args.caseId.toString());
        }

        for (const log of tracedLogs) {
          const args = log.args as
            { caseId?: unknown; txId?: unknown } | undefined;
          if (
            !args ||
            typeof args.caseId !== "bigint" ||
            args.caseId <= 0n ||
            typeof args.txId !== "bigint" ||
            args.txId <= 0n
          ) {
            continue;
          }
          const key = args.caseId.toString();
          const ids = tracedByCase.get(key) ?? new Set<bigint>();
          ids.add(args.txId);
          tracedByCase.set(key, ids);
        }

        for (const log of appliedLogs) {
          const args = log.args as
            | { caseId?: unknown; account?: unknown; viaTx?: unknown }
            | undefined;
          if (
            !args ||
            typeof args.caseId !== "bigint" ||
            args.caseId <= 0n ||
            typeof args.viaTx !== "bigint" ||
            args.viaTx <= 0n
          ) {
            continue;
          }
          const account = toAddress(args.account);
          const transactionHash = toTransactionHash(log.transactionHash);
          if (!account || !transactionHash) continue;
          const caseKey = args.caseId.toString();
          const entries =
            appliedByCase.get(caseKey) ??
            new Map<string, ExplorerAppliedEvent>();
          const entryKey = `${account.toLowerCase()}:${args.viaTx.toString()}`;
          if (!entries.has(entryKey)) {
            entries.set(entryKey, {
              account,
              viaTx: args.viaTx,
              blockNumber: log.blockNumber,
              logIndex: log.logIndex,
              transactionHash,
            });
          }
          appliedByCase.set(caseKey, entries);
        }
      },
    });
  }

  const token = getNodaTokenContract(tokenAddress);
  const caseCount = await token.read.caseCount();
  const ids = new Set<string>();
  for (let index = 1n; index <= caseCount; index += 1n) {
    ids.add(index.toString());
  }
  for (const caseId of openedOriginByCase.keys()) ids.add(caseId);

  if (ids.size === 0) return [];

  const orderedIds = Array.from(ids)
    .map((value) => BigInt(value))
    .sort((left, right) => (left > right ? -1 : left < right ? 1 : 0))
    .slice(0, maxCases);

  const results = await Promise.allSettled(
    orderedIds.map(async (caseId) => {
      const [originTx, openedAtTx, active, traced] = await token.read.getCase([
        caseId,
      ]);
      const key = caseId.toString();
      const resolvedOriginTx =
        originTx === 0n ? (openedOriginByCase.get(key) ?? 0n) : originTx;
      if (resolvedOriginTx === 0n) return null;
      const tracedTxIds = Array.from(tracedByCase.get(key) ?? []).sort(
        (left, right) => (left < right ? -1 : left > right ? 1 : 0),
      );
      const applied = Array.from(appliedByCase.get(key)?.values() ?? []).sort(
        (left, right) => {
          if (left.blockNumber !== right.blockNumber) {
            return left.blockNumber < right.blockNumber ? -1 : 1;
          }
          return left.logIndex - right.logIndex;
        },
      );
      return {
        caseId,
        originTx: resolvedOriginTx,
        openedAtTx,
        active,
        traced: traced || tracedTxIds.length > 0,
        cleared: clearedIds.has(key) || !active,
        tracedTxIds,
        applied,
      } satisfies ExplorerCase;
    }),
  );

  return results
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter((entry): entry is ExplorerCase => entry !== null);
}

type UnwrapSeed = {
  requestId: Hex;
  receiver: Address;
  requestedBlockNumber: bigint | null;
  requestedLogIndex: number | null;
  requestedTxHash: Hash | null;
  finalizedBlockNumber: bigint | null;
  finalizedLogIndex: number | null;
  finalizedTxHash: Hash | null;
  finalizedAmount: bigint | null;
};

export async function readExplorerUnwraps({
  tokenAddress,
  fromBlock,
  lookbackBlocks = EXPLORER_LOOKBACK_BLOCKS,
  maxUnwraps = MAX_EXPLORER_UNWRAPS,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
  lookbackBlocks?: bigint;
  maxUnwraps?: number;
}): Promise<ExplorerUnwrap[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({ latest, fromBlock, lookbackBlocks });
  if (start > latest) return [];

  const records = new Map<string, UnwrapSeed>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: EXPLORER_LOG_CHUNK_BLOCKS,
    onChunk: async ({ fromBlock: chunkStart, toBlock }) => {
      const [requestedLogs, finalizedLogs] = await Promise.all([
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "UnwrapRequested",
          fromBlock: chunkStart,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: tokenAddress,
          abi: nodaTokenAbi,
          eventName: "UnwrapFinalized",
          fromBlock: chunkStart,
          toBlock,
        }),
      ]);

      for (const log of requestedLogs) {
        const args = log.args as
          { receiver?: unknown; unwrapRequestId?: unknown } | undefined;
        if (!args) continue;
        const requestId = toBytes32(args.unwrapRequestId);
        const receiver = toAddress(args.receiver);
        const transactionHash = toTransactionHash(log.transactionHash);
        if (!requestId || !receiver || !transactionHash) continue;
        const key = requestId.toLowerCase();
        const existing = records.get(key);
        if (existing) {
          if (existing.requestedBlockNumber === null) {
            existing.requestedBlockNumber = log.blockNumber;
            existing.requestedLogIndex = log.logIndex;
            existing.requestedTxHash = transactionHash;
          }
          continue;
        }
        records.set(key, {
          requestId,
          receiver,
          requestedBlockNumber: log.blockNumber,
          requestedLogIndex: log.logIndex,
          requestedTxHash: transactionHash,
          finalizedBlockNumber: null,
          finalizedLogIndex: null,
          finalizedTxHash: null,
          finalizedAmount: null,
        });
      }

      for (const log of finalizedLogs) {
        const args = log.args as
          | {
              receiver?: unknown;
              unwrapRequestId?: unknown;
              cleartextAmount?: unknown;
            }
          | undefined;
        if (!args) continue;
        const requestId = toBytes32(args.unwrapRequestId);
        const receiver = toAddress(args.receiver);
        const transactionHash = toTransactionHash(log.transactionHash);
        if (
          !requestId ||
          !receiver ||
          !transactionHash ||
          typeof args.cleartextAmount !== "bigint" ||
          args.cleartextAmount < 0n
        ) {
          continue;
        }
        const key = requestId.toLowerCase();
        const existing = records.get(key);
        if (existing) {
          if (existing.finalizedBlockNumber === null) {
            existing.finalizedBlockNumber = log.blockNumber;
            existing.finalizedLogIndex = log.logIndex;
            existing.finalizedTxHash = transactionHash;
            existing.finalizedAmount = args.cleartextAmount;
          }
          continue;
        }
        records.set(key, {
          requestId,
          receiver,
          requestedBlockNumber: null,
          requestedLogIndex: null,
          requestedTxHash: null,
          finalizedBlockNumber: log.blockNumber,
          finalizedLogIndex: log.logIndex,
          finalizedTxHash: transactionHash,
          finalizedAmount: args.cleartextAmount,
        });
      }
    },
  });

  if (records.size === 0) return [];

  const ordered = Array.from(records.values())
    .sort((left, right) => {
      const leftBlock =
        left.requestedBlockNumber ?? left.finalizedBlockNumber ?? 0n;
      const rightBlock =
        right.requestedBlockNumber ?? right.finalizedBlockNumber ?? 0n;
      if (leftBlock !== rightBlock) return leftBlock > rightBlock ? -1 : 1;
      const leftLog = left.requestedLogIndex ?? left.finalizedLogIndex ?? 0;
      const rightLog = right.requestedLogIndex ?? right.finalizedLogIndex ?? 0;
      return rightLog - leftLog;
    })
    .slice(0, maxUnwraps);

  const token = getNodaTokenContract(tokenAddress);
  const pendingRecords = ordered.filter(
    (record) => record.finalizedBlockNumber === null,
  );
  const heldByKey = new Map<string, boolean>();
  if (pendingRecords.length > 0) {
    const heldFlags = await Promise.all(
      pendingRecords.map((record) =>
        token.read.isUnwrapHeld([record.requestId]),
      ),
    );
    pendingRecords.forEach((record, index) => {
      heldByKey.set(record.requestId.toLowerCase(), Boolean(heldFlags[index]));
    });
  }

  const blockNumbers = Array.from(
    new Set(
      ordered.flatMap((record) => {
        const values: string[] = [];
        if (record.requestedBlockNumber !== null) {
          values.push(record.requestedBlockNumber.toString());
        }
        if (record.finalizedBlockNumber !== null) {
          values.push(record.finalizedBlockNumber.toString());
        }
        return values;
      }),
    ),
  ).map((value) => BigInt(value));

  const blocks = await Promise.all(
    blockNumbers.map((blockNumber) => publicClient.getBlock({ blockNumber })),
  );
  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );

  return ordered.map((record) => {
    const finalized = record.finalizedBlockNumber !== null;
    const held = !finalized && heldByKey.get(record.requestId.toLowerCase());
    const status: ExplorerUnwrapStatus = finalized
      ? "FINALIZED"
      : held
        ? "HELD"
        : "PENDING";
    const requestedAt =
      record.requestedBlockNumber !== null
        ? (timestampByBlock.get(record.requestedBlockNumber.toString()) ?? null)
        : null;
    const finalizedAt =
      record.finalizedBlockNumber !== null
        ? (timestampByBlock.get(record.finalizedBlockNumber.toString()) ?? null)
        : null;
    return {
      requestId: record.requestId,
      receiver: record.receiver,
      requestedAt,
      requestedBlockNumber: record.requestedBlockNumber,
      requestedTxHash: record.requestedTxHash,
      finalizedAt,
      finalizedBlockNumber: record.finalizedBlockNumber,
      finalizedTxHash: record.finalizedTxHash,
      finalizedAmount: record.finalizedAmount,
      held: Boolean(held),
      status,
    } satisfies ExplorerUnwrap;
  });
}
