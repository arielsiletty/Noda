import { getAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatCount,
  formatUnwrapDelay,
  formatWrapRateValue,
  parseExplorerSearchParams,
  parseExplorerTabParam,
  parseTransferIdParam,
  readExplorerCases,
  readExplorerOverview,
  readExplorerTransferById,
  readExplorerTransfers,
  readExplorerUnwraps,
  TRANSFER_ID_ERROR,
  TRANSFER_ID_RANGE_ERROR,
  TRANSFER_ID_SINGLE_ERROR,
} from "./explorer-data";

const TOKEN = getAddress("0x3333333333333333333333333333333333333333");
const UNDERLYING = getAddress("0x9999999999999999999999999999999999999999");
const ALICE = getAddress("0x1111111111111111111111111111111111111111");
const BOB = getAddress("0x2222222222222222222222222222222222222222");
const CAROL = getAddress("0x4444444444444444444444444444444444444444");
const DAVE = getAddress("0x5555555555555555555555555555555555555555");
const AMOUNT_A = `0x${"a1".repeat(32)}` as const;
const DIRTY_A = `0x${"b2".repeat(32)}` as const;
const AMOUNT_B = `0x${"c3".repeat(32)}` as const;
const DIRTY_B = `0x${"d4".repeat(32)}` as const;
const REQUEST_A = `0x${"11".repeat(32)}` as const;
const REQUEST_B = `0x${"22".repeat(32)}` as const;
const REQUEST_C = `0x${"33".repeat(32)}` as const;
const REQUEST_D = `0x${"44".repeat(32)}` as const;
const ENCRYPTED_REQUEST_A = `0x${"e1".repeat(32)}` as const;
const ENCRYPTED_REQUEST_B = `0x${"e2".repeat(32)}` as const;
const ENCRYPTED_REQUEST_C = `0x${"e3".repeat(32)}` as const;
const TX_A = `0x${"aa".repeat(32)}` as const;
const TX_B = `0x${"bb".repeat(32)}` as const;
const TX_C = `0x${"cc".repeat(32)}` as const;
const TX_D = `0x${"dd".repeat(32)}` as const;

const publicClientMock = vi.hoisted(() => ({
  getBlockNumber: vi.fn(),
  getContractEvents: vi.fn(),
  getBlock: vi.fn(),
}));

const tokenMock = vi.hoisted(() => ({
  name: vi.fn(),
  symbol: vi.fn(),
  decimals: vi.fn(),
  rate: vi.fn(),
  underlying: vi.fn(),
  transferCount: vi.fn(),
  caseCount: vi.fn(),
  unwrapDelay: vi.fn(),
  getTransfer: vi.fn(),
  getCase: vi.fn(),
  isUnwrapHeld: vi.fn(),
}));

const usdcMock = vi.hoisted(() => ({
  name: vi.fn(),
  symbol: vi.fn(),
  decimals: vi.fn(),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    publicClient: publicClientMock,
    getNodaTokenContract: () => ({ read: tokenMock }),
    getUsdcMockContract: () => ({ read: usdcMock }),
  };
});

type MockEvent = {
  args: Record<string, unknown>;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: string;
};

function mockEvents(events: Record<string, MockEvent[]>) {
  publicClientMock.getContractEvents.mockImplementation(
    async ({
      eventName,
      fromBlock,
      toBlock,
      args,
    }: {
      eventName: string;
      fromBlock: bigint;
      toBlock: bigint;
      args?: Record<string, unknown>;
    }) => {
      let list = events[eventName] ?? [];
      list = list.filter(
        (log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock,
      );
      if (args) {
        list = list.filter((log) =>
          Object.entries(args).every(([key, value]) => log.args[key] === value),
        );
      }
      return list;
    },
  );
}

function mockBlocks(timestamps: Record<string, bigint>) {
  publicClientMock.getBlock.mockImplementation(
    async ({ blockNumber }: { blockNumber: bigint }) => ({
      number: blockNumber,
      timestamp: timestamps[blockNumber.toString()] ?? 0n,
    }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  publicClientMock.getBlockNumber.mockResolvedValue(16_000n);
  publicClientMock.getContractEvents.mockResolvedValue([]);
  publicClientMock.getBlock.mockResolvedValue({
    number: 1n,
    timestamp: 0n,
  });
  tokenMock.name.mockResolvedValue("Noda USDC");
  tokenMock.symbol.mockResolvedValue("nUSDC");
  tokenMock.decimals.mockResolvedValue(6);
  tokenMock.rate.mockResolvedValue(1n);
  tokenMock.underlying.mockResolvedValue(UNDERLYING);
  tokenMock.transferCount.mockResolvedValue(0n);
  tokenMock.caseCount.mockResolvedValue(0n);
  tokenMock.unwrapDelay.mockResolvedValue(3_600n);
  usdcMock.name.mockResolvedValue("USD Coin");
  usdcMock.symbol.mockResolvedValue("USDC");
  usdcMock.decimals.mockResolvedValue(6);
});

describe("explorer query parsing and formatting", () => {
  it("parses transfer ids and tabs from query parameters", () => {
    expect(parseTransferIdParam("7")).toEqual({
      transferId: 7n,
      transferParam: "7",
      error: null,
    });
    expect(parseTransferIdParam(" 12 ")).toEqual({
      transferId: 12n,
      transferParam: "12",
      error: null,
    });
    expect(parseTransferIdParam("")).toEqual({
      transferId: null,
      transferParam: null,
      error: null,
    });
    expect(parseTransferIdParam("0")).toEqual({
      transferId: null,
      transferParam: "0",
      error: TRANSFER_ID_ERROR,
    });
    expect(parseTransferIdParam("-1").error).toBe(TRANSFER_ID_ERROR);
    expect(parseTransferIdParam("abc").error).toBe(TRANSFER_ID_ERROR);
    expect(parseTransferIdParam(["1", "2"]).error).toBe(
      TRANSFER_ID_SINGLE_ERROR,
    );
    expect(parseTransferIdParam("18446744073709551616").error).toBe(
      TRANSFER_ID_RANGE_ERROR,
    );

    expect(parseExplorerTabParam("cases")).toBe("cases");
    expect(parseExplorerTabParam("unwraps")).toBe("unwraps");
    expect(parseExplorerTabParam(["tokens"])).toBe("tokens");
    expect(parseExplorerTabParam("unknown")).toBe("transfers");
    expect(parseExplorerTabParam(undefined)).toBe("transfers");
  });

  it("forces the transfers tab when a transfer link is present", () => {
    expect(parseExplorerSearchParams({ transfer: "9", tab: "cases" })).toEqual({
      transferId: 9n,
      transferParam: "9",
      transferError: null,
      tab: "transfers",
    });
    expect(parseExplorerSearchParams({ tab: "unwraps" })).toEqual({
      transferId: null,
      transferParam: null,
      transferError: null,
      tab: "unwraps",
    });
    expect(
      parseExplorerSearchParams({ transfer: "bad", tab: "cases" }),
    ).toMatchObject({
      transferId: null,
      transferError: TRANSFER_ID_ERROR,
      tab: "transfers",
    });
  });

  it("formats counts, delays, and the wrap rate", () => {
    expect(formatCount(1_234n)).toBe("1,234");
    expect(formatUnwrapDelay(0n)).toBe("0 seconds");
    expect(formatUnwrapDelay(60n)).toBe("1 minute");
    expect(formatUnwrapDelay(3_600n)).toBe("1 hour");
    expect(formatUnwrapDelay(90_061)).toBe("1 day 1 hour 1 minute 1 second");
    expect(formatUnwrapDelay(-1n)).toBe("Unknown");
    expect(
      formatWrapRateValue({
        rate: 1n,
        tokenDecimals: 6,
        underlyingDecimals: 6,
      }),
    ).toBe("1");
    expect(
      formatWrapRateValue({
        rate: 1_000n,
        tokenDecimals: 6,
        underlyingDecimals: 6,
      }),
    ).toBe("1,000");
    expect(
      formatWrapRateValue({
        rate: 10n ** 12n,
        tokenDecimals: 6,
        underlyingDecimals: 18,
      }),
    ).toBe("1");
  });
});

describe("readExplorerOverview", () => {
  it("reads token, underlying, case, and unwrap metadata", async () => {
    tokenMock.transferCount.mockResolvedValue(7n);
    tokenMock.caseCount.mockResolvedValue(2n);
    tokenMock.unwrapDelay.mockResolvedValue(7_200n);
    tokenMock.getCase.mockImplementation(async ([caseId]: [bigint]) =>
      caseId === 1n ? [1n, 2n, true, false] : [2n, 5n, false, true],
    );

    const overview = await readExplorerOverview({ tokenAddress: TOKEN });

    expect(overview).toEqual({
      tokenAddress: TOKEN,
      underlyingAddress: UNDERLYING,
      tokenName: "Noda USDC",
      tokenSymbol: "nUSDC",
      tokenDecimals: 6,
      underlyingName: "USD Coin",
      underlyingSymbol: "USDC",
      underlyingDecimals: 6,
      rate: 1n,
      transferCount: 7n,
      caseCount: 2n,
      activeCaseCount: 1,
      unwrapDelay: 7_200n,
    });
    expect(tokenMock.getCase).toHaveBeenCalledTimes(2);
  });

  it("rejects a zero underlying address", async () => {
    tokenMock.underlying.mockResolvedValue(
      "0x0000000000000000000000000000000000000000",
    );
    await expect(readExplorerOverview({ tokenAddress: TOKEN })).rejects.toThrow(
      "invalid underlying address",
    );
    expect(usdcMock.name).not.toHaveBeenCalled();
  });
});

describe("readExplorerTransfers", () => {
  it("scans Logged chunks, dedupes, reads getTransfer metadata, and sorts newest first", async () => {
    mockEvents({
      Logged: [
        {
          args: { transferId: 1n, from: ALICE, to: BOB },
          blockNumber: 12_000n,
          logIndex: 0,
          transactionHash: TX_A,
        },
        {
          args: { transferId: 1n, from: ALICE, to: BOB },
          blockNumber: 12_000n,
          logIndex: 0,
          transactionHash: TX_A,
        },
        {
          args: { transferId: 2n, from: BOB, to: CAROL },
          blockNumber: 15_000n,
          logIndex: 3,
          transactionHash: TX_B,
        },
      ],
    });
    mockBlocks({ "12000": 1_700_000_000n, "15000": 1_700_003_600n });
    tokenMock.getTransfer.mockImplementation(async ([transferId]: [bigint]) =>
      transferId === 1n
        ? [ALICE, BOB, 0n, AMOUNT_A, DIRTY_A]
        : [BOB, CAROL, 1n, AMOUNT_B, DIRTY_B],
    );

    const transfers = await readExplorerTransfers({
      tokenAddress: TOKEN,
      fromBlock: 10_000n,
    });

    expect(publicClientMock.getContractEvents).toHaveBeenCalledTimes(2);
    expect(transfers.map((transfer) => transfer.transferId)).toEqual([2n, 1n]);
    expect(transfers[0]).toEqual({
      transferId: 2n,
      from: BOB,
      to: CAROL,
      prevOut: 1n,
      amountHandle: AMOUNT_B,
      dirtyHandle: DIRTY_B,
      blockNumber: 15_000n,
      logIndex: 3,
      transactionHash: TX_B,
      timestamp: 1_700_003_600,
    });
    expect(transfers[1]).toMatchObject({
      transferId: 1n,
      amountHandle: AMOUNT_A,
      dirtyHandle: DIRTY_A,
      timestamp: 1_700_000_000,
    });
  });

  it("uses the bounded lookback when no deployment block is set", async () => {
    mockEvents({ Logged: [] });
    await readExplorerTransfers({ tokenAddress: TOKEN, fromBlock: null });
    const calls = publicClientMock.getContractEvents.mock.calls;
    expect(calls[0]?.[0]).toMatchObject({
      fromBlock: 6_001n,
      toBlock: 11_000n,
    });
    expect(calls[1]?.[0]).toMatchObject({
      fromBlock: 11_001n,
      toBlock: 16_000n,
    });
  });

  it("reads a single transfer by id for deep links", async () => {
    mockEvents({
      Logged: [
        {
          args: { transferId: 1n, from: ALICE, to: BOB },
          blockNumber: 12_000n,
          logIndex: 0,
          transactionHash: TX_A,
        },
        {
          args: { transferId: 2n, from: BOB, to: CAROL },
          blockNumber: 15_000n,
          logIndex: 3,
          transactionHash: TX_B,
        },
      ],
    });
    mockBlocks({ "12000": 1_700_000_000n });
    tokenMock.getTransfer.mockResolvedValue([
      ALICE,
      BOB,
      0n,
      AMOUNT_A,
      DIRTY_A,
    ]);

    const transfer = await readExplorerTransferById({
      tokenAddress: TOKEN,
      transferId: 1n,
      fromBlock: 10_000n,
    });

    expect(transfer?.transferId).toBe(1n);
    expect(publicClientMock.getContractEvents.mock.calls[0]?.[0]).toMatchObject(
      {
        eventName: "Logged",
        args: { transferId: 1n },
      },
    );
  });

  it("returns null for an invalid or unlogged transfer id", async () => {
    await expect(
      readExplorerTransferById({
        tokenAddress: TOKEN,
        transferId: 0n,
        fromBlock: 10_000n,
      }),
    ).resolves.toBeNull();
    mockEvents({ Logged: [] });
    await expect(
      readExplorerTransferById({
        tokenAddress: TOKEN,
        transferId: 9n,
        fromBlock: 10_000n,
      }),
    ).resolves.toBeNull();
  });
});

describe("readExplorerCases", () => {
  it("summarizes opened, cleared, traced, and applied events per case", async () => {
    mockEvents({
      CaseOpened: [
        {
          args: { caseId: 1n, originTx: 5n },
          blockNumber: 11_000n,
          logIndex: 0,
          transactionHash: TX_A,
        },
        {
          args: { caseId: 2n, originTx: 8n },
          blockNumber: 14_000n,
          logIndex: 0,
          transactionHash: TX_B,
        },
      ],
      CaseCleared: [
        {
          args: { caseId: 1n },
          blockNumber: 13_000n,
          logIndex: 0,
          transactionHash: TX_C,
        },
      ],
      Traced: [
        {
          args: { caseId: 1n, txId: 6n },
          blockNumber: 12_500n,
          logIndex: 1,
          transactionHash: TX_B,
        },
        {
          args: { caseId: 1n, txId: 5n },
          blockNumber: 12_000n,
          logIndex: 0,
          transactionHash: TX_A,
        },
        {
          args: { caseId: 2n, txId: 8n },
          blockNumber: 15_000n,
          logIndex: 0,
          transactionHash: TX_D,
        },
      ],
      Applied: [
        {
          args: { caseId: 1n, account: ALICE, viaTx: 5n },
          blockNumber: 11_000n,
          logIndex: 1,
          transactionHash: TX_A,
        },
        {
          args: { caseId: 1n, account: ALICE, viaTx: 5n },
          blockNumber: 11_000n,
          logIndex: 2,
          transactionHash: TX_A,
        },
        {
          args: { caseId: 1n, account: BOB, viaTx: 6n },
          blockNumber: 12_500n,
          logIndex: 2,
          transactionHash: TX_B,
        },
      ],
    });
    tokenMock.caseCount.mockResolvedValue(2n);
    tokenMock.getCase.mockImplementation(async ([caseId]: [bigint]) =>
      caseId === 1n ? [5n, 8n, false, true] : [8n, 10n, true, false],
    );

    const cases = await readExplorerCases({
      tokenAddress: TOKEN,
      fromBlock: 10_000n,
    });

    expect(cases.map((entry) => entry.caseId)).toEqual([2n, 1n]);
    expect(cases[1]).toMatchObject({
      caseId: 1n,
      originTx: 5n,
      openedAtTx: 8n,
      active: false,
      cleared: true,
      traced: true,
      tracedTxIds: [5n, 6n],
    });
    expect(cases[1]?.applied).toHaveLength(2);
    expect(cases[1]?.applied[0]).toMatchObject({
      account: ALICE,
      viaTx: 5n,
      transactionHash: TX_A,
    });
    expect(cases[0]).toMatchObject({
      caseId: 2n,
      active: true,
      cleared: false,
      traced: true,
      tracedTxIds: [8n],
      applied: [],
    });
  });
});

describe("readExplorerUnwraps", () => {
  it("merges request and finalize events and exposes only finalized amounts", async () => {
    mockEvents({
      UnwrapRequested: [
        {
          args: {
            receiver: ALICE,
            unwrapRequestId: REQUEST_A,
            amount: ENCRYPTED_REQUEST_A,
          },
          blockNumber: 11_000n,
          logIndex: 0,
          transactionHash: TX_A,
        },
        {
          args: {
            receiver: BOB,
            unwrapRequestId: REQUEST_B,
            amount: ENCRYPTED_REQUEST_B,
          },
          blockNumber: 12_000n,
          logIndex: 0,
          transactionHash: TX_B,
        },
        {
          args: {
            receiver: CAROL,
            unwrapRequestId: REQUEST_C,
            amount: ENCRYPTED_REQUEST_C,
          },
          blockNumber: 13_000n,
          logIndex: 0,
          transactionHash: TX_C,
        },
      ],
      UnwrapFinalized: [
        {
          args: {
            receiver: CAROL,
            unwrapRequestId: REQUEST_C,
            encryptedAmount: ENCRYPTED_REQUEST_C,
            cleartextAmount: 2_500_000n,
          },
          blockNumber: 15_000n,
          logIndex: 0,
          transactionHash: TX_D,
        },
        {
          args: {
            receiver: DAVE,
            unwrapRequestId: REQUEST_D,
            encryptedAmount: `0x${"e4".repeat(32)}`,
            cleartextAmount: 0n,
          },
          blockNumber: 14_000n,
          logIndex: 2,
          transactionHash: TX_D,
        },
      ],
    });
    mockBlocks({
      "11000": 1_700_000_000n,
      "12000": 1_700_000_100n,
      "13000": 1_700_000_200n,
      "14000": 1_700_000_300n,
      "15000": 1_700_000_400n,
    });
    tokenMock.isUnwrapHeld.mockImplementation(
      async ([requestId]: [`0x${string}`]) => requestId === REQUEST_B,
    );

    const unwraps = await readExplorerUnwraps({
      tokenAddress: TOKEN,
      fromBlock: 10_000n,
    });

    expect(unwraps.map((entry) => entry.requestId)).toEqual([
      REQUEST_D,
      REQUEST_C,
      REQUEST_B,
      REQUEST_A,
    ]);

    const byId = new Map(
      unwraps.map((entry) => [entry.requestId.toLowerCase(), entry]),
    );
    expect(byId.get(REQUEST_A.toLowerCase())).toMatchObject({
      receiver: ALICE,
      status: "PENDING",
      held: false,
      requestedAt: 1_700_000_000,
      finalizedAt: null,
      finalizedAmount: null,
      requestedTxHash: TX_A,
    });
    expect(byId.get(REQUEST_B.toLowerCase())).toMatchObject({
      receiver: BOB,
      status: "HELD",
      held: true,
      requestedAt: 1_700_000_100,
      finalizedAmount: null,
    });
    expect(byId.get(REQUEST_C.toLowerCase())).toMatchObject({
      receiver: CAROL,
      status: "FINALIZED",
      held: false,
      requestedAt: 1_700_000_200,
      finalizedAt: 1_700_000_400,
      finalizedAmount: 2_500_000n,
      requestedTxHash: TX_C,
      finalizedTxHash: TX_D,
    });
    expect(byId.get(REQUEST_D.toLowerCase())).toMatchObject({
      receiver: DAVE,
      status: "FINALIZED",
      requestedAt: null,
      requestedTxHash: null,
      finalizedAt: 1_700_000_300,
      finalizedAmount: 0n,
    });
    expect(tokenMock.isUnwrapHeld).toHaveBeenCalledTimes(2);
    expect(tokenMock.isUnwrapHeld).toHaveBeenCalledWith([REQUEST_A]);
    expect(tokenMock.isUnwrapHeld).toHaveBeenCalledWith([REQUEST_B]);

    const serialized = unwraps
      .map((entry) =>
        Object.entries(entry)
          .map(([key, value]) => `${key}:${String(value)}`)
          .join("|"),
      )
      .join("\n");
    expect(serialized).not.toContain(ENCRYPTED_REQUEST_A);
    expect(serialized).not.toContain(ENCRYPTED_REQUEST_B);
    expect(serialized).not.toContain(ENCRYPTED_REQUEST_C);
  });
});
