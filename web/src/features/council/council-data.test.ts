import { getAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicClient } from "@/lib/contracts";
import {
  PROPOSAL_KIND_INDEX,
  proposalKindFromIndex,
  readCouncilCases,
  readCouncilCaseSummary,
  readCouncilOverview,
  readCouncilProposals,
  readCouncilTransfers,
  readCouncilUnwrapRequests,
  requestIdToTarget,
  targetToRequestId,
} from "./council-data";

const COUNCIL = "0x6666666666666666666666666666666666666666";
const TOKEN = "0x3333333333333333333333333333333333333333";
const MEMBER_A = "0x1111111111111111111111111111111111111111";
const MEMBER_B = "0x2222222222222222222222222222222222222222";
const MEMBER_C = "0x4444444444444444444444444444444444444444";
const REQUEST_A = `0x${"11".repeat(32)}`;
const REQUEST_B = `0x${"22".repeat(32)}`;

const councilMock = vi.hoisted(() => ({
  MEMBER_COUNT: vi.fn(),
  OPEN_THRESHOLD: vi.fn(),
  CLEAR_THRESHOLD: vi.fn(),
  HOLD_THRESHOLD: vi.fn(),
  RELEASE_THRESHOLD: vi.fn(),
  getMembers: vi.fn(),
  proposalStatus: vi.fn(),
}));

const tokenMock = vi.hoisted(() => ({
  caseCount: vi.fn(),
  getCase: vi.fn(),
  getTransfer: vi.fn(),
  caseOfOriginTx: vi.fn(),
  unwrapRequester: vi.fn(),
  isUnwrapHeld: vi.fn(),
  unwrapDelay: vi.fn(),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    getCouncilContract: () => ({ read: councilMock }),
    getNodaTokenContract: () => ({ read: tokenMock }),
  };
});

function createdEvent({
  proposalId,
  kind,
  target,
  proposer,
  blockNumber = 1_500n,
  logIndex = 0,
}: {
  proposalId: unknown;
  kind: unknown;
  target: unknown;
  proposer: unknown;
  blockNumber?: bigint;
  logIndex?: number;
}) {
  return {
    args: { proposalId, kind, target, proposer },
    blockNumber,
    logIndex,
    transactionHash: `0x${"aa".repeat(32)}`,
  };
}

function approvedEvent({
  proposalId,
  member,
  approvals,
  blockNumber = 1_500n,
  logIndex = 1,
}: {
  proposalId: unknown;
  member: unknown;
  approvals: unknown;
  blockNumber?: bigint;
  logIndex?: number;
}) {
  return {
    args: { proposalId, member, approvals },
    blockNumber,
    logIndex,
    transactionHash: `0x${"bb".repeat(32)}`,
  };
}

function executedEvent({
  proposalId,
  kind = 1,
  target = 3n,
  blockNumber = 6_500n,
}: {
  proposalId: unknown;
  kind?: unknown;
  target?: unknown;
  blockNumber?: bigint;
}) {
  return {
    args: { proposalId, kind, target },
    blockNumber,
    logIndex: 2,
    transactionHash: `0x${"dd".repeat(32)}`,
  };
}

function unwrapEvent({
  requestId,
  receiver,
  blockNumber,
  logIndex,
}: {
  requestId: unknown;
  receiver: unknown;
  blockNumber: bigint;
  logIndex: number;
}) {
  return {
    args: { receiver, unwrapRequestId: requestId },
    blockNumber,
    logIndex,
    transactionHash: `0x${"cc".repeat(32)}`,
  };
}

function transferEvent({
  transferId,
  from,
  to,
  blockNumber,
  logIndex,
  transactionHash = `0x${"cc".repeat(32)}`,
}: {
  transferId: unknown;
  from: unknown;
  to: unknown;
  blockNumber: bigint;
  logIndex: number;
  transactionHash?: string;
}) {
  return {
    args: { transferId, from, to },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

function caseOpenedEvent({
  caseId,
  originTx,
  blockNumber,
  logIndex,
}: {
  caseId: unknown;
  originTx: unknown;
  blockNumber: bigint;
  logIndex: number;
}) {
  return {
    args: { caseId, originTx },
    blockNumber,
    logIndex,
    transactionHash: `0x${"ee".repeat(32)}`,
  };
}

function caseClearedEvent({
  caseId,
  blockNumber,
  logIndex,
}: {
  caseId: unknown;
  blockNumber: bigint;
  logIndex: number;
}) {
  return {
    args: { caseId },
    blockNumber,
    logIndex,
    transactionHash: `0x${"ef".repeat(32)}`,
  };
}

function unwrapFinalizedEvent({
  requestId,
  blockNumber,
  logIndex,
}: {
  requestId: unknown;
  blockNumber: bigint;
  logIndex: number;
}) {
  return {
    args: {
      unwrapRequestId: requestId,
      receiver: MEMBER_A,
      encryptedAmount: `0x${"33".repeat(32)}`,
      cleartextAmount: 100n,
    },
    blockNumber,
    logIndex,
    transactionHash: `0x${"cd".repeat(32)}`,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("council-data helpers", () => {
  it("maps proposal kind indexes and round-trips unwrap targets", () => {
    expect(proposalKindFromIndex(0)).toBe("OPEN_CASE");
    expect(proposalKindFromIndex(3n)).toBe("RELEASE_UNWRAP");
    expect(proposalKindFromIndex(9)).toBeNull();
    expect(PROPOSAL_KIND_INDEX.CLEAR_CASE).toBe(1);
    expect(
      targetToRequestId(requestIdToTarget(REQUEST_A as `0x${string}`)),
    ).toBe(REQUEST_A);
  });
});

describe("readCouncilOverview", () => {
  it("reads thresholds and members from the council contract", async () => {
    councilMock.MEMBER_COUNT.mockResolvedValue(5n);
    councilMock.OPEN_THRESHOLD.mockResolvedValue(2n);
    councilMock.CLEAR_THRESHOLD.mockResolvedValue(3n);
    councilMock.HOLD_THRESHOLD.mockResolvedValue(2n);
    councilMock.RELEASE_THRESHOLD.mockResolvedValue(2n);
    councilMock.getMembers.mockResolvedValue([MEMBER_A, MEMBER_B, MEMBER_C]);

    const overview = await readCouncilOverview({
      councilAddress: COUNCIL,
    });

    expect(overview).toEqual({
      councilAddress: COUNCIL,
      memberCount: 5,
      thresholds: {
        OPEN_CASE: 2,
        CLEAR_CASE: 3,
        HOLD_UNWRAP: 2,
        RELEASE_UNWRAP: 2,
      },
      members: [MEMBER_A, MEMBER_B, MEMBER_C].map((address) =>
        getAddress(address),
      ),
    });
  });
});

describe("readCouncilProposals", () => {
  it("scans events in chunks from the deployment block and merges proposalStatus", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(9_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockImplementation(({ eventName, fromBlock }) => {
        if (eventName === "ProposalCreated") {
          if (fromBlock === 1_000n) {
            return Promise.resolve([
              createdEvent({
                proposalId: 1n,
                kind: 0,
                target: 5n,
                proposer: MEMBER_A,
                blockNumber: 1_500n,
              }),
              createdEvent({
                proposalId: "bad",
                kind: 0,
                target: 5n,
                proposer: MEMBER_A,
                blockNumber: 1_600n,
              }),
            ] as never);
          }
          return Promise.resolve([
            createdEvent({
              proposalId: 2n,
              kind: 1,
              target: 3n,
              proposer: MEMBER_B,
              blockNumber: 6_500n,
            }),
          ] as never);
        }
        if (eventName === "ProposalApproved") {
          if (fromBlock === 1_000n) {
            return Promise.resolve([
              approvedEvent({
                proposalId: 1n,
                member: MEMBER_A,
                approvals: 1n,
                logIndex: 1,
              }),
              approvedEvent({
                proposalId: 1n,
                member: MEMBER_B,
                approvals: 2n,
                logIndex: 2,
              }),
            ] as never);
          }
          return Promise.resolve([
            approvedEvent({
              proposalId: 2n,
              member: MEMBER_B,
              approvals: 1n,
              blockNumber: 6_500n,
              logIndex: 1,
            }),
          ] as never);
        }
        if (eventName === "ProposalExecuted") {
          if (fromBlock === 6_000n) {
            return Promise.resolve([
              executedEvent({
                proposalId: 2n,
                kind: 1,
                target: 3n,
                blockNumber: 6_500n,
              }),
              executedEvent({ proposalId: "bad", blockNumber: 6_500n }),
            ] as never);
          }
          return Promise.resolve([] as never);
        }
        return Promise.resolve([] as never);
      });

    councilMock.MEMBER_COUNT.mockResolvedValue(5n);
    councilMock.proposalStatus.mockImplementation(([proposalId]) => {
      if (proposalId === 2n) {
        return Promise.resolve([
          1,
          3n,
          3n,
          3n,
          false,
          false,
          [MEMBER_A, MEMBER_B, MEMBER_C],
        ]);
      }
      return Promise.resolve([0, 5n, 1n, 2n, false, false, []]);
    });

    const proposals = await readCouncilProposals({
      councilAddress: COUNCIL,
      fromBlock: 1_000n,
    });

    expect(getContractEvents).toHaveBeenCalledTimes(6);
    expect(getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        eventName: "ProposalCreated",
        fromBlock: 1_000n,
        toBlock: 5_999n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        eventName: "ProposalExecuted",
        fromBlock: 1_000n,
        toBlock: 5_999n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        eventName: "ProposalCreated",
        fromBlock: 6_000n,
        toBlock: 9_000n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      6,
      expect.objectContaining({
        eventName: "ProposalExecuted",
        fromBlock: 6_000n,
        toBlock: 9_000n,
      }),
    );
    expect(councilMock.proposalStatus).toHaveBeenCalledWith([2n]);
    expect(councilMock.proposalStatus).toHaveBeenCalledWith([1n]);
    expect(proposals).toHaveLength(2);
    expect(proposals[0]).toMatchObject({
      proposalId: 2n,
      kind: "CLEAR_CASE",
      target: 3n,
      proposer: MEMBER_B,
      approvals: 3,
      threshold: 3,
      memberCount: 5,
      executed: true,
      cancelled: false,
      approvers: [MEMBER_A, MEMBER_B, MEMBER_C].map((a) => getAddress(a)),
    });
    expect(proposals[1]).toMatchObject({
      proposalId: 1n,
      kind: "OPEN_CASE",
      target: 5n,
      proposer: MEMBER_A,
      approvals: 1,
      threshold: 2,
      memberCount: 5,
      executed: false,
      approvers: [getAddress(MEMBER_A), getAddress(MEMBER_B)],
    });
  });

  it("uses a bounded lookback when no deployment block is set and skips out of range scans", async () => {
    const getBlockNumber = vi
      .spyOn(publicClient, "getBlockNumber")
      .mockResolvedValue(25_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValue([] as never);
    councilMock.MEMBER_COUNT.mockResolvedValue(5n);

    const empty = await readCouncilProposals({ councilAddress: COUNCIL });
    expect(empty).toEqual([]);
    expect(getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ fromBlock: 15_001n }),
    );

    getContractEvents.mockClear();
    const future = await readCouncilProposals({
      councilAddress: COUNCIL,
      fromBlock: 30_000n,
    });
    expect(future).toEqual([]);
    expect(getContractEvents).not.toHaveBeenCalled();
    expect(getBlockNumber).toHaveBeenCalled();
  });
});

describe("readCouncilCases", () => {
  it("reads every case and sorts newest first", async () => {
    tokenMock.caseCount.mockResolvedValue(2n);
    tokenMock.getCase.mockImplementation(([caseId]) => {
      if (caseId === 1n) return Promise.resolve([12n, 40n, true, false]);
      return Promise.resolve([9n, 35n, false, true]);
    });

    const cases = await readCouncilCases({ tokenAddress: TOKEN });

    expect(tokenMock.getCase).toHaveBeenCalledWith([1n]);
    expect(tokenMock.getCase).toHaveBeenCalledWith([2n]);
    expect(cases).toEqual([
      {
        caseId: 2n,
        originTx: 9n,
        openedAtTx: 35n,
        active: false,
        traced: true,
        cleared: true,
      },
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: true,
        traced: false,
        cleared: false,
      },
    ]);
  });
});

describe("readCouncilTransfers", () => {
  it("scans Logged events in chunks, enriches public metadata, and sorts newest first", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(9_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockImplementation(({ eventName, fromBlock }) => {
        if (eventName !== "Logged") return Promise.resolve([] as never);
        if (fromBlock === 1_000n) {
          return Promise.resolve([
            transferEvent({
              transferId: 1n,
              from: MEMBER_A,
              to: MEMBER_B,
              blockNumber: 1_500n,
              logIndex: 0,
            }),
            transferEvent({
              transferId: "bad",
              from: MEMBER_A,
              to: MEMBER_B,
              blockNumber: 1_600n,
              logIndex: 1,
            }),
            transferEvent({
              transferId: 2n,
              from: MEMBER_B,
              to: MEMBER_C,
              blockNumber: 2_000n,
              logIndex: 0,
            }),
          ] as never);
        }
        return Promise.resolve([
          transferEvent({
            transferId: 3n,
            from: MEMBER_A,
            to: MEMBER_C,
            blockNumber: 6_500n,
            logIndex: 1,
          }),
        ] as never);
      });
    vi.spyOn(publicClient, "getBlock").mockImplementation((args) => {
      if (args?.blockNumber === 1_500n) {
        return Promise.resolve({
          number: 1_500n,
          timestamp: 1_700_000_000n,
        } as never);
      }
      if (args?.blockNumber === 2_000n) {
        return Promise.resolve({
          number: 2_000n,
          timestamp: 1_700_000_100n,
        } as never);
      }
      return Promise.resolve({
        number: 6_500n,
        timestamp: 1_700_000_200n,
      } as never);
    });
    tokenMock.getTransfer.mockImplementation(([transferId]) =>
      Promise.resolve([
        MEMBER_A,
        MEMBER_B,
        transferId === 1n ? 0n : 1n,
        `0x${"11".repeat(32)}`,
        `0x${"22".repeat(32)}`,
      ]),
    );
    tokenMock.caseOfOriginTx.mockImplementation(([transferId]) =>
      Promise.resolve(transferId === 2n ? 1n : 0n),
    );

    const transfers = await readCouncilTransfers({
      tokenAddress: TOKEN,
      fromBlock: 1_000n,
    });

    expect(getContractEvents).toHaveBeenCalledTimes(2);
    expect(getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        eventName: "Logged",
        fromBlock: 1_000n,
        toBlock: 5_999n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventName: "Logged",
        fromBlock: 6_000n,
        toBlock: 9_000n,
      }),
    );
    expect(tokenMock.getTransfer).toHaveBeenCalledWith([3n]);
    expect(tokenMock.caseOfOriginTx).toHaveBeenCalledWith([2n]);
    expect(transfers.map((transfer) => transfer.transferId)).toEqual([
      3n,
      2n,
      1n,
    ]);
    expect(transfers[0]).toMatchObject({
      transferId: 3n,
      from: getAddress(MEMBER_A),
      to: getAddress(MEMBER_C),
      prevOut: 1n,
      caseId: 0n,
      blockNumber: 6_500n,
      logIndex: 1,
      timestamp: 1_700_000_200,
    });
    expect(transfers[1]).toMatchObject({
      transferId: 2n,
      from: getAddress(MEMBER_B),
      to: getAddress(MEMBER_C),
      prevOut: 1n,
      caseId: 1n,
      timestamp: 1_700_000_100,
    });
    expect(transfers[2]).toMatchObject({
      transferId: 1n,
      prevOut: 0n,
      caseId: 0n,
    });
  });

  it("caps the feed at the latest 50 transfers", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(1_000n);
    const events = Array.from({ length: 55 }, (_, index) =>
      transferEvent({
        transferId: BigInt(index + 1),
        from: MEMBER_A,
        to: MEMBER_B,
        blockNumber: BigInt(100 + index),
        logIndex: 0,
      }),
    );
    vi.spyOn(publicClient, "getContractEvents").mockResolvedValueOnce(
      events as never,
    );
    vi.spyOn(publicClient, "getBlock").mockImplementation((args) =>
      Promise.resolve({
        number: args?.blockNumber ?? 0n,
        timestamp: 1_700_000_000n,
      } as never),
    );
    tokenMock.getTransfer.mockResolvedValue([
      MEMBER_A,
      MEMBER_B,
      0n,
      `0x${"11".repeat(32)}`,
      `0x${"22".repeat(32)}`,
    ]);
    tokenMock.caseOfOriginTx.mockResolvedValue(0n);

    const transfers = await readCouncilTransfers({
      tokenAddress: TOKEN,
      fromBlock: 1n,
    });

    expect(transfers).toHaveLength(50);
    expect(transfers[0].transferId).toBe(55n);
    expect(transfers[49].transferId).toBe(6n);
    expect(tokenMock.getTransfer).toHaveBeenCalledTimes(50);
  });
});

describe("readCouncilCaseSummary", () => {
  it("scans CaseOpened and CaseCleared events in chunks and merges case state", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(9_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockImplementation(({ eventName, fromBlock }) => {
        if (eventName === "CaseOpened") {
          if (fromBlock === 1_000n) {
            return Promise.resolve([
              caseOpenedEvent({
                caseId: 2n,
                originTx: 9n,
                blockNumber: 1_500n,
                logIndex: 0,
              }),
              caseOpenedEvent({
                caseId: "bad",
                originTx: 9n,
                blockNumber: 1_600n,
                logIndex: 1,
              }),
            ] as never);
          }
          return Promise.resolve([
            caseOpenedEvent({
              caseId: 1n,
              originTx: 12n,
              blockNumber: 6_500n,
              logIndex: 0,
            }),
          ] as never);
        }
        if (eventName === "CaseCleared" && fromBlock === 6_000n) {
          return Promise.resolve([
            caseClearedEvent({
              caseId: 2n,
              blockNumber: 6_700n,
              logIndex: 0,
            }),
            caseClearedEvent({
              caseId: "bad",
              blockNumber: 6_800n,
              logIndex: 1,
            }),
          ] as never);
        }
        return Promise.resolve([] as never);
      });
    tokenMock.getCase.mockImplementation(([caseId]) => {
      if (caseId === 1n) return Promise.resolve([12n, 40n, true, false]);
      return Promise.resolve([9n, 35n, true, false]);
    });

    const cases = await readCouncilCaseSummary({
      tokenAddress: TOKEN,
      fromBlock: 1_000n,
    });

    expect(getContractEvents).toHaveBeenCalledTimes(4);
    expect(getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        eventName: "CaseOpened",
        fromBlock: 1_000n,
        toBlock: 5_999n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventName: "CaseCleared",
        fromBlock: 1_000n,
        toBlock: 5_999n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        eventName: "CaseOpened",
        fromBlock: 6_000n,
        toBlock: 9_000n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        eventName: "CaseCleared",
        fromBlock: 6_000n,
        toBlock: 9_000n,
      }),
    );
    expect(tokenMock.getCase).toHaveBeenCalledWith([2n]);
    expect(tokenMock.getCase).toHaveBeenCalledWith([1n]);
    expect(cases).toEqual([
      {
        caseId: 2n,
        originTx: 9n,
        openedAtTx: 35n,
        active: false,
        traced: false,
        cleared: true,
      },
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: true,
        traced: false,
        cleared: false,
      },
    ]);
  });
});

describe("readCouncilUnwrapRequests", () => {
  it("scans requests and finalized events in chunks, reads held state and delay, and drops finalized ids", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(8_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockImplementation(({ eventName, fromBlock }) => {
        if (eventName === "UnwrapRequested") {
          if (fromBlock === 500n) {
            return Promise.resolve([
              unwrapEvent({
                requestId: REQUEST_A,
                receiver: MEMBER_A,
                blockNumber: 1_100n,
                logIndex: 0,
              }),
              unwrapEvent({
                requestId: REQUEST_B,
                receiver: MEMBER_B,
                blockNumber: 1_200n,
                logIndex: 0,
              }),
              unwrapEvent({
                requestId: "not-a-request",
                receiver: MEMBER_B,
                blockNumber: 1_300n,
                logIndex: 0,
              }),
            ] as never);
          }
          return Promise.resolve([
            unwrapEvent({
              requestId: REQUEST_A,
              receiver: MEMBER_A,
              blockNumber: 1_100n,
              logIndex: 0,
            }),
          ] as never);
        }
        if (eventName === "UnwrapFinalized" && fromBlock === 5_500n) {
          return Promise.resolve([
            unwrapFinalizedEvent({
              requestId: REQUEST_B,
              blockNumber: 5_600n,
              logIndex: 0,
            }),
            unwrapFinalizedEvent({
              requestId: "not-a-request",
              blockNumber: 5_700n,
              logIndex: 1,
            }),
          ] as never);
        }
        return Promise.resolve([] as never);
      });
    vi.spyOn(publicClient, "getBlock").mockImplementation((args) => {
      const blockNumber = args?.blockNumber;
      if (blockNumber === 1_100n) {
        return Promise.resolve({
          number: 1_100n,
          timestamp: 1_700_000_000n,
        } as never);
      }
      if (blockNumber === 1_200n) {
        return Promise.resolve({
          number: 1_200n,
          timestamp: 1_700_000_100n,
        } as never);
      }
      return Promise.resolve({
        number: 8_000n,
        timestamp: 1_700_000_700n,
      } as never);
    });
    tokenMock.unwrapDelay.mockResolvedValue(600n);
    tokenMock.unwrapRequester.mockImplementation(([requestId]) =>
      requestId === REQUEST_A
        ? Promise.resolve(MEMBER_A)
        : Promise.resolve(MEMBER_B),
    );
    tokenMock.isUnwrapHeld.mockImplementation(([requestId]) =>
      Promise.resolve(requestId === REQUEST_A),
    );

    const unwraps = await readCouncilUnwrapRequests({
      tokenAddress: TOKEN,
      fromBlock: 500n,
    });

    expect(getContractEvents).toHaveBeenCalledTimes(4);
    expect(getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        eventName: "UnwrapRequested",
        fromBlock: 500n,
        toBlock: 5_499n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventName: "UnwrapFinalized",
        fromBlock: 500n,
        toBlock: 5_499n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        eventName: "UnwrapRequested",
        fromBlock: 5_500n,
        toBlock: 8_000n,
      }),
    );
    expect(getContractEvents).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        eventName: "UnwrapFinalized",
        fromBlock: 5_500n,
        toBlock: 8_000n,
      }),
    );
    expect(tokenMock.unwrapDelay).toHaveBeenCalledTimes(1);
    expect(unwraps).toEqual([
      {
        requestId: REQUEST_A,
        target: BigInt(REQUEST_A),
        receiver: getAddress(MEMBER_A),
        requestedAt: 1_700_000_000,
        unlockAt: 1_700_000_600,
        held: true,
        status: "HELD",
        blockNumber: 1_100n,
        logIndex: 0,
      },
    ]);
  });

  it("derives window open and unlocked statuses from the latest block time", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(1_000n);
    vi.spyOn(publicClient, "getContractEvents").mockImplementation(
      ({ eventName }) => {
        if (eventName === "UnwrapRequested") {
          return Promise.resolve([
            unwrapEvent({
              requestId: REQUEST_A,
              receiver: MEMBER_A,
              blockNumber: 900n,
              logIndex: 0,
            }),
            unwrapEvent({
              requestId: REQUEST_B,
              receiver: MEMBER_B,
              blockNumber: 800n,
              logIndex: 0,
            }),
          ] as never);
        }
        return Promise.resolve([] as never);
      },
    );
    vi.spyOn(publicClient, "getBlock").mockImplementation((args) => {
      const blockNumber = args?.blockNumber;
      if (blockNumber === 900n) {
        return Promise.resolve({
          number: 900n,
          timestamp: 1_700_000_000n,
        } as never);
      }
      if (blockNumber === 800n) {
        return Promise.resolve({
          number: 800n,
          timestamp: 1_699_999_000n,
        } as never);
      }
      return Promise.resolve({
        number: 1_000n,
        timestamp: 1_700_000_300n,
      } as never);
    });
    tokenMock.unwrapDelay.mockResolvedValue(600n);
    tokenMock.unwrapRequester.mockResolvedValue(MEMBER_A);
    tokenMock.isUnwrapHeld.mockResolvedValue(false);

    const unwraps = await readCouncilUnwrapRequests({
      tokenAddress: TOKEN,
      fromBlock: 500n,
    });

    expect(unwraps.map((unwrap) => unwrap.status)).toEqual([
      "WINDOW_OPEN",
      "UNLOCKED",
    ]);
    expect(unwraps[0]).toMatchObject({
      requestId: REQUEST_A,
      unlockAt: 1_700_000_600,
      status: "WINDOW_OPEN",
    });
    expect(unwraps[1]).toMatchObject({
      requestId: REQUEST_B,
      unlockAt: 1_699_999_600,
      status: "UNLOCKED",
    });
  });

  it("drops requests that were finalized in the same block range", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(1_000n);
    vi.spyOn(publicClient, "getContractEvents").mockImplementation(
      ({ eventName }) => {
        if (eventName === "UnwrapRequested") {
          return Promise.resolve([
            unwrapEvent({
              requestId: REQUEST_A,
              receiver: MEMBER_A,
              blockNumber: 900n,
              logIndex: 0,
            }),
          ] as never);
        }
        if (eventName === "UnwrapFinalized") {
          return Promise.resolve([
            unwrapFinalizedEvent({
              requestId: REQUEST_A,
              blockNumber: 950n,
              logIndex: 0,
            }),
          ] as never);
        }
        return Promise.resolve([] as never);
      },
    );

    const unwraps = await readCouncilUnwrapRequests({
      tokenAddress: TOKEN,
      fromBlock: 500n,
    });

    expect(unwraps).toEqual([]);
    expect(tokenMock.unwrapRequester).not.toHaveBeenCalled();
  });
});
