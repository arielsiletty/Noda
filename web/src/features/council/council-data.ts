import type { Address, Hash, Hex } from "viem";
import { getAddress, isAddress, zeroAddress } from "viem";
import {
  compareLogsNewestFirst,
  resolveScanStart,
  scanEventChunks,
  scanLogChunks,
} from "@/lib/chain/events";
import {
  councilAbi,
  getCouncilContract,
  getNodaTokenContract,
  nodaTokenAbi,
  publicClient,
} from "@/lib/contracts";

export const PROPOSAL_KINDS = [
  "OPEN_CASE",
  "CLEAR_CASE",
  "HOLD_UNWRAP",
  "RELEASE_UNWRAP",
] as const;

export type ProposalKindName = (typeof PROPOSAL_KINDS)[number];

export const PROPOSAL_KIND_INDEX: Record<ProposalKindName, number> = {
  OPEN_CASE: 0,
  CLEAR_CASE: 1,
  HOLD_UNWRAP: 2,
  RELEASE_UNWRAP: 3,
};

export const PROPOSAL_KIND_LABELS: Record<ProposalKindName, string> = {
  OPEN_CASE: "Open case",
  CLEAR_CASE: "Clear case",
  HOLD_UNWRAP: "Hold unwrap",
  RELEASE_UNWRAP: "Release unwrap",
};

export const PROPOSAL_KIND_NEEDED_VERB: Record<ProposalKindName, string> = {
  OPEN_CASE: "open",
  CLEAR_CASE: "clear",
  HOLD_UNWRAP: "hold",
  RELEASE_UNWRAP: "release",
};

export type CouncilThresholds = Record<ProposalKindName, number>;

export type CouncilOverview = {
  councilAddress: Address;
  memberCount: number;
  thresholds: CouncilThresholds;
  members: Address[];
};

export type CouncilProposal = {
  proposalId: bigint;
  kind: ProposalKindName;
  target: bigint;
  proposer: Address;
  approvals: number;
  threshold: number;
  memberCount: number;
  executed: boolean;
  cancelled: boolean;
  approvers: Address[];
};

export type CouncilCase = {
  caseId: bigint;
  originTx: bigint;
  openedAtTx: bigint;
  active: boolean;
  traced: boolean;
  cleared: boolean;
};

export type CouncilUnwrapStatus = "WINDOW_OPEN" | "UNLOCKED" | "HELD";

export const COUNCIL_UNWRAP_STATUS_LABELS: Record<CouncilUnwrapStatus, string> =
  {
    WINDOW_OPEN: "Window open",
    UNLOCKED: "Unlocked",
    HELD: "Held by council",
  };

export function deriveCouncilUnwrapStatus({
  held,
  unlockAt,
  nowSeconds,
}: {
  held: boolean;
  unlockAt: number;
  nowSeconds: number;
}): CouncilUnwrapStatus {
  if (held) return "HELD";
  return nowSeconds < unlockAt ? "WINDOW_OPEN" : "UNLOCKED";
}

export type CouncilUnwrapRequest = {
  requestId: Hex;
  target: bigint;
  receiver: Address;
  requestedAt: number;
  unlockAt: number;
  held: boolean;
  status: CouncilUnwrapStatus;
  blockNumber: bigint;
  logIndex: number;
};

export type CouncilTransfer = {
  transferId: bigint;
  from: Address;
  to: Address;
  prevOut: bigint;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
  timestamp: number;
  caseId: bigint;
};

export const COUNCIL_LOG_CHUNK_BLOCKS = 5_000n;
export const COUNCIL_LOOKBACK_BLOCKS = 10_000n;
export const MAX_COUNCIL_TRANSFERS = 50;
export const MAX_COUNCIL_UNWRAPS = 50;

export function proposalKindFromIndex(value: unknown): ProposalKindName | null {
  const index =
    typeof value === "bigint"
      ? Number(value)
      : typeof value === "number"
        ? value
        : -1;
  return PROPOSAL_KINDS[index] ?? null;
}

export function requestIdToTarget(requestId: Hex): bigint {
  return BigInt(requestId);
}

export function targetToRequestId(target: bigint): Hex {
  return `0x${target.toString(16).padStart(64, "0")}` as Hex;
}

function toAddress(value: unknown): Address | null {
  if (typeof value !== "string" || !isAddress(value, { strict: false })) {
    return null;
  }
  return getAddress(value);
}

export async function readCouncilOverview({
  councilAddress,
}: {
  councilAddress: Address;
}): Promise<CouncilOverview> {
  const council = getCouncilContract(councilAddress);
  const [
    memberCount,
    openThreshold,
    clearThreshold,
    holdThreshold,
    releaseThreshold,
    members,
  ] = await Promise.all([
    council.read.MEMBER_COUNT(),
    council.read.OPEN_THRESHOLD(),
    council.read.CLEAR_THRESHOLD(),
    council.read.HOLD_THRESHOLD(),
    council.read.RELEASE_THRESHOLD(),
    council.read.getMembers(),
  ]);

  return {
    councilAddress,
    memberCount: Number(memberCount),
    thresholds: {
      OPEN_CASE: Number(openThreshold),
      CLEAR_CASE: Number(clearThreshold),
      HOLD_UNWRAP: Number(holdThreshold),
      RELEASE_UNWRAP: Number(releaseThreshold),
    },
    members: members.map((member) => getAddress(member)),
  };
}

type ProposalSeed = {
  proposalId: bigint;
  kind: ProposalKindName;
  target: bigint;
  proposer: Address;
  approvers: Set<string>;
};

export async function readCouncilProposals({
  councilAddress,
  fromBlock,
}: {
  councilAddress: Address;
  fromBlock?: bigint | null;
}): Promise<CouncilProposal[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({
    latest,
    fromBlock,
    lookbackBlocks: COUNCIL_LOOKBACK_BLOCKS,
  });
  if (start > latest) return [];

  const seeds = new Map<string, ProposalSeed>();
  const executedIds = new Set<string>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: COUNCIL_LOG_CHUNK_BLOCKS,
    onChunk: async ({ fromBlock: chunkStart, toBlock }) => {
      const [createdLogs, approvedLogs, executedLogs] = await Promise.all([
        publicClient.getContractEvents({
          address: councilAddress,
          abi: councilAbi,
          eventName: "ProposalCreated",
          fromBlock: chunkStart,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: councilAddress,
          abi: councilAbi,
          eventName: "ProposalApproved",
          fromBlock: chunkStart,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: councilAddress,
          abi: councilAbi,
          eventName: "ProposalExecuted",
          fromBlock: chunkStart,
          toBlock,
        }),
      ]);

      for (const log of createdLogs) {
        const args = log.args as
          | {
              proposalId?: unknown;
              kind?: unknown;
              target?: unknown;
              proposer?: unknown;
            }
          | undefined;
        if (
          !args ||
          typeof args.proposalId !== "bigint" ||
          typeof args.target !== "bigint"
        ) {
          continue;
        }
        const kind = proposalKindFromIndex(args.kind);
        const proposer = toAddress(args.proposer);
        if (!kind || !proposer) continue;
        seeds.set(args.proposalId.toString(), {
          proposalId: args.proposalId,
          kind,
          target: args.target,
          proposer,
          approvers: new Set(),
        });
      }

      for (const log of approvedLogs) {
        const args = log.args as
          { proposalId?: unknown; member?: unknown } | undefined;
        if (!args || typeof args.proposalId !== "bigint") continue;
        const seed = seeds.get(args.proposalId.toString());
        const member = toAddress(args.member);
        if (!seed || !member) continue;
        seed.approvers.add(member.toLowerCase());
      }

      for (const log of executedLogs) {
        const args = log.args as { proposalId?: unknown } | undefined;
        if (!args || typeof args.proposalId !== "bigint") continue;
        executedIds.add(args.proposalId.toString());
      }
    },
  });

  const council = getCouncilContract(councilAddress);
  const memberCount = Number(await council.read.MEMBER_COUNT());
  const ids = Array.from(seeds.values()).sort((a, b) =>
    a.proposalId > b.proposalId ? -1 : a.proposalId < b.proposalId ? 1 : 0,
  );

  const results = await Promise.allSettled(
    ids.map(async (seed) => {
      const [
        kindIndex,
        target,
        approvals,
        threshold,
        executed,
        cancelled,
        approvers,
      ] = await council.read.proposalStatus([seed.proposalId]);
      const kind = proposalKindFromIndex(kindIndex);
      if (!kind) return null;
      const statusApprovers = approvers.map((member) => getAddress(member));
      const fallbackApprovers = Array.from(seed.approvers).map((member) =>
        getAddress(member),
      );
      return {
        proposalId: seed.proposalId,
        kind,
        target,
        proposer: seed.proposer,
        approvals: Number(approvals),
        threshold: Number(threshold),
        memberCount,
        executed: executed || executedIds.has(seed.proposalId.toString()),
        cancelled,
        approvers:
          statusApprovers.length > 0 ? statusApprovers : fallbackApprovers,
      } satisfies CouncilProposal;
    }),
  );

  return results
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter((proposal): proposal is CouncilProposal => proposal !== null);
}

type TransferSeed = {
  transferId: bigint;
  from: Address;
  to: Address;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
};

export async function readCouncilTransfers({
  tokenAddress,
  fromBlock,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
}): Promise<CouncilTransfer[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({
    latest,
    fromBlock,
    lookbackBlocks: COUNCIL_LOOKBACK_BLOCKS,
  });
  if (start > latest) return [];

  const seeds = new Map<string, TransferSeed>();

  const logs = await scanEventChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: COUNCIL_LOG_CHUNK_BLOCKS,
    readChunk: (range) =>
      publicClient.getContractEvents({
        address: tokenAddress,
        abi: nodaTokenAbi,
        eventName: "Logged",
        fromBlock: range.fromBlock,
        toBlock: range.toBlock,
      }),
  });

  for (const log of logs) {
    const args = log.args as
      { transferId?: unknown; from?: unknown; to?: unknown } | undefined;
    if (!args || typeof args.transferId !== "bigint" || args.transferId <= 0n) {
      continue;
    }
    const from = toAddress(args.from);
    const to = toAddress(args.to);
    if (!from || !to) continue;
    const key = args.transferId.toString();
    if (seeds.has(key)) continue;
    seeds.set(key, {
      transferId: args.transferId,
      from,
      to,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  if (seeds.size === 0) return [];

  const ordered = Array.from(seeds.values())
    .sort((a, b) => {
      if (a.blockNumber !== b.blockNumber) {
        return a.blockNumber > b.blockNumber ? -1 : 1;
      }
      if (a.logIndex !== b.logIndex) return b.logIndex - a.logIndex;
      return a.transferId > b.transferId ? -1 : 1;
    })
    .slice(0, MAX_COUNCIL_TRANSFERS);

  const token = getNodaTokenContract(tokenAddress);
  const uniqueBlocks = Array.from(
    new Set(ordered.map((seed) => seed.blockNumber.toString())),
  ).map((value) => BigInt(value));
  const [blocks, metadata] = await Promise.all([
    Promise.all(
      uniqueBlocks.map((blockNumber) => publicClient.getBlock({ blockNumber })),
    ),
    Promise.all(
      ordered.map(async (seed) => {
        const [transfer, caseId] = await Promise.all([
          token.read.getTransfer([seed.transferId]),
          token.read.caseOfOriginTx([seed.transferId]),
        ]);
        return { prevOut: transfer[2], caseId };
      }),
    ),
  ]);

  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );

  return ordered.flatMap((seed, index) => {
    const meta = metadata[index];
    const timestamp = timestampByBlock.get(seed.blockNumber.toString());
    if (!meta || timestamp === undefined) return [];
    return [
      {
        ...seed,
        prevOut: meta.prevOut,
        timestamp,
        caseId: meta.caseId,
      } satisfies CouncilTransfer,
    ];
  });
}

export async function readCouncilCaseSummary({
  tokenAddress,
  fromBlock,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
}): Promise<CouncilCase[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({
    latest,
    fromBlock,
    lookbackBlocks: COUNCIL_LOOKBACK_BLOCKS,
  });
  if (start > latest) return [];

  const originByCase = new Map<string, bigint>();
  const clearedCases = new Set<string>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: COUNCIL_LOG_CHUNK_BLOCKS,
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
        if (
          !args ||
          typeof args.caseId !== "bigint" ||
          args.caseId <= 0n ||
          typeof args.originTx !== "bigint"
        ) {
          continue;
        }
        const key = args.caseId.toString();
        if (originByCase.has(key)) continue;
        originByCase.set(key, args.originTx);
      }

      for (const log of clearedLogs) {
        const args = log.args as { caseId?: unknown } | undefined;
        if (!args || typeof args.caseId !== "bigint" || args.caseId <= 0n) {
          continue;
        }
        clearedCases.add(args.caseId.toString());
      }
    },
  });

  if (originByCase.size === 0) return [];

  const token = getNodaTokenContract(tokenAddress);
  const entries = Array.from(originByCase.entries())
    .map(([caseId, eventOriginTx]) => ({
      caseId: BigInt(caseId),
      eventOriginTx,
    }))
    .sort((a, b) => (a.caseId > b.caseId ? -1 : 1));

  const results = await Promise.allSettled(
    entries.map(async (entry) => {
      const [originTx, openedAtTx, active, traced] = await token.read.getCase([
        entry.caseId,
      ]);
      const cleared = clearedCases.has(entry.caseId.toString()) || !active;
      return {
        caseId: entry.caseId,
        originTx: originTx === 0n ? entry.eventOriginTx : originTx,
        openedAtTx,
        active: active && !cleared,
        traced,
        cleared,
      } satisfies CouncilCase;
    }),
  );

  return results
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter((councilCase): councilCase is CouncilCase => councilCase !== null);
}

export async function readCouncilCases({
  tokenAddress,
}: {
  tokenAddress: Address;
}): Promise<CouncilCase[]> {
  const token = getNodaTokenContract(tokenAddress);
  const count = await token.read.caseCount();
  if (count === 0n) return [];

  const ids = Array.from({ length: Number(count) }, (_, index) =>
    BigInt(index + 1),
  );
  const cases = await Promise.all(
    ids.map(async (caseId) => {
      const [originTx, openedAtTx, active, traced] = await token.read.getCase([
        caseId,
      ]);
      return {
        caseId,
        originTx,
        openedAtTx,
        active,
        traced,
        cleared: !active,
      };
    }),
  );

  return cases.sort((a, b) => (a.caseId > b.caseId ? -1 : 1));
}

export async function readCouncilUnwrapRequests({
  tokenAddress,
  fromBlock,
}: {
  tokenAddress: Address;
  fromBlock?: bigint | null;
}): Promise<CouncilUnwrapRequest[]> {
  const latest = await publicClient.getBlockNumber();
  const start = resolveScanStart({
    latest,
    fromBlock,
    lookbackBlocks: COUNCIL_LOOKBACK_BLOCKS,
  });
  if (start > latest) return [];

  const candidates: Array<{
    requestId: Hex;
    receiver: Address;
    blockNumber: bigint;
    logIndex: number;
  }> = [];
  const finalizedIds = new Set<string>();
  const seen = new Set<string>();

  await scanLogChunks({
    fromBlock: start,
    toBlock: latest,
    chunkBlocks: COUNCIL_LOG_CHUNK_BLOCKS,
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
        if (
          !args ||
          typeof args.unwrapRequestId !== "string" ||
          !/^0x[0-9a-fA-F]{64}$/.test(args.unwrapRequestId)
        ) {
          continue;
        }
        const receiver = toAddress(args.receiver);
        if (!receiver) continue;
        const requestId = args.unwrapRequestId as Hex;
        const key = requestId.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({
          requestId,
          receiver,
          blockNumber: log.blockNumber,
          logIndex: log.logIndex,
        });
      }

      for (const log of finalizedLogs) {
        const args = log.args as { unwrapRequestId?: unknown } | undefined;
        if (
          args &&
          typeof args.unwrapRequestId === "string" &&
          /^0x[0-9a-fA-F]{64}$/.test(args.unwrapRequestId)
        ) {
          finalizedIds.add(args.unwrapRequestId.toLowerCase());
        }
      }
    },
  });

  const pendingCandidates = candidates.filter(
    (candidate) => !finalizedIds.has(candidate.requestId.toLowerCase()),
  );
  if (pendingCandidates.length === 0) return [];

  const token = getNodaTokenContract(tokenAddress);
  const uniqueBlocks = Array.from(
    new Set([
      ...pendingCandidates.map((candidate) => candidate.blockNumber.toString()),
      latest.toString(),
    ]),
  ).map((value) => BigInt(value));
  const [unwrapDelay, blocks, states] = await Promise.all([
    token.read.unwrapDelay(),
    Promise.all(
      uniqueBlocks.map((blockNumber) => publicClient.getBlock({ blockNumber })),
    ),
    Promise.all(
      pendingCandidates.map(async (candidate) => {
        const [requester, held] = await Promise.all([
          token.read.unwrapRequester([candidate.requestId]),
          token.read.isUnwrapHeld([candidate.requestId]),
        ]);
        return { requester, held };
      }),
    ),
  ]);

  const timestampByBlock = new Map(
    blocks.map((block) => [block.number.toString(), Number(block.timestamp)]),
  );
  const latestTimestamp = timestampByBlock.get(latest.toString()) ?? 0;
  const delaySeconds = Number(unwrapDelay);

  const pending: CouncilUnwrapRequest[] = [];
  pendingCandidates.forEach((candidate, index) => {
    const state = states[index];
    if (!state || state.requester.toLowerCase() === zeroAddress.toLowerCase()) {
      return;
    }
    const requestedAt = timestampByBlock.get(candidate.blockNumber.toString());
    if (requestedAt === undefined) return;
    const unlockAt = requestedAt + delaySeconds;
    pending.push({
      ...candidate,
      target: requestIdToTarget(candidate.requestId),
      requestedAt,
      unlockAt,
      held: state.held,
      status: deriveCouncilUnwrapStatus({
        held: state.held,
        unlockAt,
        nowSeconds: latestTimestamp,
      }),
    });
  });

  return pending.sort(compareLogsNewestFirst).slice(0, MAX_COUNCIL_UNWRAPS);
}
