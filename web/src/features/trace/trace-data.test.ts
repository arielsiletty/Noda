import { getAddress, zeroAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicClient } from "@/lib/contracts";
import { readTraceCaseGraph, readTraceCases } from "./trace-data";

const TOKEN = "0x3333333333333333333333333333333333333333";
const QUARANTINE = "0x7777777777777777777777777777777777777777";
const VICTIM = getAddress("0x1111111111111111111111111111111111111111");
const THIEF = getAddress("0x2222222222222222222222222222222222222222");
const INTERMEDIARY = getAddress("0x3333333333333333333333333333333333333333");
const EXCHANGE = getAddress("0x4444444444444444444444444444444444444444");
const OTHER = getAddress("0x5555555555555555555555555555555555555555");
const UNRELATED = getAddress("0x6666666666666666666666666666666666666666");
const AMOUNT_HANDLE = `0x${"a1".repeat(32)}`;
const DIRTY_HANDLE = `0x${"b2".repeat(32)}`;

const tokenMock = vi.hoisted(() => ({
  getCase: vi.fn(),
  getTransfer: vi.fn(),
  cursor: vi.fn(),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    getNodaTokenContract: () => ({ read: tokenMock }),
  };
});

function openedEvent(caseId: unknown, originTx: unknown, blockNumber = 1_200n) {
  return {
    args: { caseId, originTx },
    blockNumber,
    logIndex: 0,
    transactionHash: `0x${"11".repeat(32)}`,
  };
}

function clearedEvent(caseId: unknown, blockNumber = 6_200n) {
  return {
    args: { caseId },
    blockNumber,
    logIndex: 1,
    transactionHash: `0x${"22".repeat(32)}`,
  };
}

function transferredEvent({
  transferId,
  from,
  to,
  blockNumber,
  logIndex = 0,
  transactionHash = `0x${"33".repeat(32)}`,
}: {
  transferId: unknown;
  from: unknown;
  to: unknown;
  blockNumber: bigint;
  logIndex?: number;
  transactionHash?: string;
}) {
  return {
    args: { transferId, from, to },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

function tracedEvent(caseId: unknown, txId: unknown, blockNumber = 1_600n) {
  return {
    args: { caseId, txId },
    blockNumber,
    logIndex: 1,
    transactionHash: `0x${"44".repeat(32)}`,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("readTraceCases", () => {
  it("scans CaseOpened and CaseCleared in chunks and reads current case state", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(7_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockImplementation(({ eventName, fromBlock }) => {
        if (eventName === "CaseOpened") {
          if (fromBlock === 1_000n) {
            return Promise.resolve([
              openedEvent(1n, 4n),
              openedEvent("bad", 5n),
            ] as never);
          }
          return Promise.resolve([openedEvent(2n, 8n, 6_200n)] as never);
        }
        if (eventName === "CaseCleared") {
          if (fromBlock === 1_000n) return Promise.resolve([] as never);
          return Promise.resolve([
            clearedEvent(1n),
            clearedEvent("bad"),
          ] as never);
        }
        return Promise.resolve([] as never);
      });

    tokenMock.getCase.mockImplementation(([caseId]) => {
      if (caseId === 1n) {
        return Promise.resolve([4n, 12n, false, false]);
      }
      if (caseId === 2n) {
        return Promise.resolve([8n, 20n, true, true]);
      }
      return Promise.resolve([0n, 0n, false, false]);
    });

    const cases = await readTraceCases({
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
        toBlock: 7_000n,
      }),
    );
    expect(cases).toEqual([
      {
        caseId: 2n,
        originTx: 8n,
        openedAtTx: 20n,
        active: true,
        traced: true,
        cleared: false,
      },
      {
        caseId: 1n,
        originTx: 4n,
        openedAtTx: 12n,
        active: false,
        traced: false,
        cleared: true,
      },
    ]);
  });
});

describe("readTraceCaseGraph", () => {
  it("reads public transfer links, traced ids, and cursors without handles", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(7_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockImplementation(({ eventName, fromBlock }) => {
        if (eventName === "Logged") {
          if (fromBlock === 1_000n) {
            return Promise.resolve([
              transferredEvent({
                transferId: 1n,
                from: VICTIM,
                to: THIEF,
                blockNumber: 1_200n,
                transactionHash: `0x${"aa".repeat(32)}`,
              }),
              transferredEvent({
                transferId: 2n,
                from: THIEF,
                to: INTERMEDIARY,
                blockNumber: 1_300n,
              }),
              transferredEvent({
                transferId: 3n,
                from: INTERMEDIARY,
                to: EXCHANGE,
                blockNumber: 1_400n,
              }),
              transferredEvent({
                transferId: 4n,
                from: INTERMEDIARY,
                to: OTHER,
                blockNumber: 1_500n,
                transactionHash: `0x${"dd".repeat(32)}`,
              }),
              transferredEvent({
                transferId: 5n,
                from: UNRELATED,
                to: VICTIM,
                blockNumber: 1_550n,
              }),
            ] as never);
          }
          return Promise.resolve([] as never);
        }
        if (eventName === "Traced") {
          if (fromBlock === 1_000n) {
            return Promise.resolve([
              tracedEvent(1n, 2n),
              tracedEvent(1n, 3n),
              tracedEvent(2n, 5n),
              tracedEvent("bad", 2n),
            ] as never);
          }
          return Promise.resolve([] as never);
        }
        return Promise.resolve([] as never);
      });

    tokenMock.getCase.mockResolvedValue([1n, 30n, true, true]);
    tokenMock.getTransfer.mockImplementation(([transferId]) => {
      if (transferId === 1n) {
        return Promise.resolve([
          VICTIM,
          THIEF,
          0n,
          AMOUNT_HANDLE,
          DIRTY_HANDLE,
        ]);
      }
      if (transferId === 2n) {
        return Promise.resolve([
          THIEF,
          INTERMEDIARY,
          0n,
          AMOUNT_HANDLE,
          DIRTY_HANDLE,
        ]);
      }
      if (transferId === 3n) {
        return Promise.resolve([
          INTERMEDIARY,
          EXCHANGE,
          0n,
          AMOUNT_HANDLE,
          DIRTY_HANDLE,
        ]);
      }
      if (transferId === 4n) {
        return Promise.resolve([
          INTERMEDIARY,
          OTHER,
          3n,
          AMOUNT_HANDLE,
          DIRTY_HANDLE,
        ]);
      }
      return Promise.resolve([
        zeroAddress,
        zeroAddress,
        0n,
        zeroAddress,
        zeroAddress,
      ]);
    });
    tokenMock.cursor.mockImplementation(([, address]) => {
      if (address === THIEF) return Promise.resolve(1n);
      if (address === INTERMEDIARY) return Promise.resolve(2n);
      if (address === EXCHANGE) return Promise.resolve(3n);
      return Promise.resolve(0n);
    });

    const source = await readTraceCaseGraph({
      tokenAddress: TOKEN,
      quarantineAddress: QUARANTINE,
      caseId: 1n,
      fromBlock: 1_000n,
    });

    expect(source).not.toBeNull();
    expect(getContractEvents).toHaveBeenCalledTimes(4);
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
        eventName: "Traced",
        args: { caseId: 1n },
        fromBlock: 1_000n,
        toBlock: 5_999n,
      }),
    );

    expect(source?.caseInfo).toMatchObject({
      caseId: 1n,
      originTx: 1n,
      openedAtTx: 30n,
      active: true,
      traced: true,
      cleared: false,
      tracedTxIds: [2n, 3n],
      originRecipient: THIEF,
      quarantineAddress: QUARANTINE,
    });
    expect(source?.transfers.map((entry) => entry.transferId)).toEqual([
      1n,
      2n,
      3n,
      4n,
    ]);
    expect(source?.transfers[3]).toMatchObject({
      transferId: 4n,
      from: INTERMEDIARY,
      to: OTHER,
      prevOut: 3n,
      blockNumber: 1_500n,
      transactionHash: `0x${"dd".repeat(32)}`,
    });
    expect(source?.cursors).toEqual({
      [THIEF.toLowerCase()]: 1n,
      [INTERMEDIARY.toLowerCase()]: 2n,
      [EXCHANGE.toLowerCase()]: 3n,
    });
    expect(tokenMock.getTransfer).not.toHaveBeenCalledWith([5n]);
    expect(tokenMock.cursor).not.toHaveBeenCalledWith([1n, UNRELATED]);
    for (const transfer of source?.transfers ?? []) {
      expect(Object.keys(transfer)).not.toContain("amountHandle");
      expect(Object.keys(transfer)).not.toContain("dirtyHandle");
      expect(Object.values(transfer)).not.toContain(AMOUNT_HANDLE);
      expect(Object.values(transfer)).not.toContain(DIRTY_HANDLE);
    }
  });

  it("returns null for a case with no origin transfer", async () => {
    tokenMock.getCase.mockResolvedValue([0n, 0n, false, false]);

    const source = await readTraceCaseGraph({
      tokenAddress: TOKEN,
      caseId: 99n,
      fromBlock: 1_000n,
    });

    expect(source).toBeNull();
  });
});
