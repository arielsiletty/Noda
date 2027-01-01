import { describe, expect, it, vi } from "vitest";
import { zeroAddress } from "viem";
import { nodaTokenAbi, publicClient } from "@/lib/contracts";
import {
  readIncomingProofs,
  readIncomingTransfers,
  readPendingUnwraps,
  readPublicTaintHint,
} from "./wallet-data";

const TOKEN = "0x3333333333333333333333333333333333333333";
const USER = "0x1111111111111111111111111111111111111111";
const SENDER_A = "0x2222222222222222222222222222222222222222";
const SENDER_B = "0x4444444444444444444444444444444444444444";
const HASH_A =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HASH_B =
  "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const HASH_C =
  "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const REQUEST_A = `0x${"11".repeat(32)}`;
const REQUEST_B = `0x${"22".repeat(32)}`;
const REQUEST_C = `0x${"33".repeat(32)}`;
const REQUEST_D = `0x${"44".repeat(32)}`;
const CLEAN_A = `0x${"aa".repeat(32)}`;
const CLEAN_B = `0x${"bb".repeat(32)}`;

const tokenMock = vi.hoisted(() => ({
  unwrapRequester: vi.fn(),
  isUnwrapHeld: vi.fn(),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    getNodaTokenContract: () => ({
      read: {
        unwrapRequester: (...args: unknown[]) =>
          tokenMock.unwrapRequester(...args),
        isUnwrapHeld: (...args: unknown[]) => tokenMock.isUnwrapHeld(...args),
      },
    }),
  };
});

function loggedEvent({
  transferId,
  from,
  blockNumber,
  logIndex,
  transactionHash,
}: {
  transferId: unknown;
  from: string;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: string;
}) {
  return {
    args: { transferId, from, to: USER },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

function unwrapEvent({
  requestId,
  receiver = USER,
  blockNumber,
  logIndex,
  transactionHash,
}: {
  requestId: unknown;
  receiver?: string;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: string;
}) {
  return {
    args: { receiver, unwrapRequestId: requestId },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

function cleanProofEvent({
  owner,
  verifier = USER,
  clean,
  blockNumber,
  logIndex,
  transactionHash,
}: {
  owner: string;
  verifier?: string;
  clean: unknown;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: string;
}) {
  return {
    args: { owner, verifier, clean },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

describe("readIncomingTransfers", () => {
  it("scans Logged events in chunks filtered by recipient and sorts newest first", async () => {
    const getBlockNumber = vi
      .spyOn(publicClient, "getBlockNumber")
      .mockResolvedValue(12_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 10n,
          from: SENDER_A,
          blockNumber: 2_500n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
        loggedEvent({
          transferId: 11n,
          from: SENDER_B,
          blockNumber: 6_000n,
          logIndex: 2,
          transactionHash: HASH_B,
        }),
      ] as never)
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 12n,
          from: SENDER_A,
          blockNumber: 9_000n,
          logIndex: 1,
          transactionHash: HASH_C,
        }),
        loggedEvent({
          transferId: "malformed",
          from: SENDER_B,
          blockNumber: 9_100n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ] as never);

    const result = await readIncomingTransfers({
      account: USER,
      tokenAddress: TOKEN,
    });

    expect(getBlockNumber).toHaveBeenCalledTimes(1);
    expect(getContractEvents).toHaveBeenCalledTimes(2);
    expect(getContractEvents).toHaveBeenNthCalledWith(1, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "Logged",
      args: { to: USER },
      fromBlock: 2_001n,
      toBlock: 7_000n,
    });
    expect(getContractEvents).toHaveBeenNthCalledWith(2, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "Logged",
      args: { to: USER },
      fromBlock: 7_001n,
      toBlock: 12_000n,
    });
    expect(result.map((transfer) => transfer.transferId)).toEqual([
      12n,
      11n,
      10n,
    ]);
    expect(result[0]).toEqual({
      transferId: 12n,
      from: SENDER_A,
      to: USER,
      blockNumber: 9_000n,
      logIndex: 1,
      transactionHash: HASH_C,
    });
  });

  it("orders same-block logs by log index and caps the list at 20", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    const events = Array.from({ length: 25 }, (_, index) =>
      loggedEvent({
        transferId: BigInt(index + 1),
        from: SENDER_A,
        blockNumber: 50n,
        logIndex: index,
        transactionHash: HASH_A,
      }),
    );
    vi.spyOn(publicClient, "getContractEvents").mockResolvedValueOnce(
      events as never,
    );

    const result = await readIncomingTransfers({
      account: USER,
      tokenAddress: TOKEN,
      lookbackBlocks: 100n,
    });

    expect(result).toHaveLength(20);
    expect(result[0].transferId).toBe(25n);
    expect(result[1].transferId).toBe(24n);
    expect(result[2].transferId).toBe(23n);
  });
});

describe("readPublicTaintHint", () => {
  it("returns a trace hint when a public Traced event matches a recent incoming transfer", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 12n,
          from: SENDER_A,
          blockNumber: 50n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ] as never)
      .mockResolvedValueOnce([
        { args: { txId: 12n } },
        { args: { txId: 99n } },
        { args: { txId: "malformed" } },
      ] as never)
      .mockResolvedValueOnce([] as never);

    const hint = await readPublicTaintHint({
      account: USER,
      tokenAddress: TOKEN,
      lookbackBlocks: 100n,
    });

    expect(hint).toEqual({ transferId: 12n, source: "trace" });
    expect(getContractEvents).toHaveBeenCalledTimes(3);
    expect(
      getContractEvents.mock.calls.map((call) => call[0].eventName),
    ).toEqual(["Logged", "Traced", "CaseOpened"]);
  });

  it("returns a case hint when a public CaseOpened origin matches an incoming transfer", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    vi.spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 11n,
          from: SENDER_A,
          blockNumber: 50n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ] as never)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([{ args: { originTx: 11n } }] as never);

    await expect(
      readPublicTaintHint({
        account: USER,
        tokenAddress: TOKEN,
        lookbackBlocks: 100n,
      }),
    ).resolves.toEqual({ transferId: 11n, source: "case" });
  });

  it("returns null without extra event reads when there are no incoming transfers", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([] as never);

    await expect(
      readPublicTaintHint({
        account: USER,
        tokenAddress: TOKEN,
        lookbackBlocks: 100n,
      }),
    ).resolves.toBeNull();
    expect(getContractEvents).toHaveBeenCalledTimes(1);
  });
});

describe("readPendingUnwraps", () => {
  it("reads UnwrapRequested events for the account, filters finalized requests, and reads timestamps and holds", async () => {
    tokenMock.unwrapRequester.mockReset();
    tokenMock.isUnwrapHeld.mockReset();
    tokenMock.unwrapRequester.mockImplementation(async (args: unknown) => {
      const [requestId] = args as [string];
      return requestId === REQUEST_A ? zeroAddress : USER;
    });
    tokenMock.isUnwrapHeld.mockImplementation(async (args: unknown) => {
      const [requestId] = args as [string];
      return requestId === REQUEST_C;
    });

    const getBlockNumber = vi
      .spyOn(publicClient, "getBlockNumber")
      .mockResolvedValue(12_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([
        unwrapEvent({
          requestId: REQUEST_A,
          blockNumber: 2_500n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
        unwrapEvent({
          requestId: REQUEST_B,
          blockNumber: 6_000n,
          logIndex: 0,
          transactionHash: HASH_B,
        }),
      ] as never)
      .mockResolvedValueOnce([
        unwrapEvent({
          requestId: REQUEST_C,
          blockNumber: 9_000n,
          logIndex: 1,
          transactionHash: HASH_C,
        }),
        unwrapEvent({
          requestId: "malformed",
          blockNumber: 9_100n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ] as never);
    const getBlock = vi
      .spyOn(publicClient, "getBlock")
      .mockImplementation(async (args: unknown) => {
        const { blockNumber } = args as { blockNumber: bigint };
        const timestamps: Record<string, bigint> = {
          "2500": 1_000n,
          "6000": 2_000n,
          "9000": 3_000n,
        };
        return {
          number: blockNumber,
          timestamp: timestamps[blockNumber.toString()] ?? 0n,
        } as never;
      });

    const result = await readPendingUnwraps({
      account: USER,
      tokenAddress: TOKEN,
    });

    expect(getBlockNumber).toHaveBeenCalledTimes(1);
    expect(getContractEvents).toHaveBeenCalledTimes(2);
    expect(getContractEvents).toHaveBeenNthCalledWith(1, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "UnwrapRequested",
      args: { receiver: USER },
      fromBlock: 2_001n,
      toBlock: 7_000n,
    });
    expect(getContractEvents).toHaveBeenNthCalledWith(2, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "UnwrapRequested",
      args: { receiver: USER },
      fromBlock: 7_001n,
      toBlock: 12_000n,
    });
    expect(getBlock).toHaveBeenCalledTimes(3);
    expect(tokenMock.unwrapRequester).toHaveBeenCalledWith([REQUEST_A]);
    expect(tokenMock.unwrapRequester).toHaveBeenCalledWith([REQUEST_B]);
    expect(tokenMock.unwrapRequester).toHaveBeenCalledWith([REQUEST_C]);
    expect(tokenMock.unwrapRequester).not.toHaveBeenCalledWith([REQUEST_D]);
    expect(result).toEqual([
      {
        requestId: REQUEST_C,
        receiver: USER,
        requestedAt: 3_000,
        blockNumber: 9_000n,
        logIndex: 1,
        transactionHash: HASH_C,
        held: true,
      },
      {
        requestId: REQUEST_B,
        receiver: USER,
        requestedAt: 2_000,
        blockNumber: 6_000n,
        logIndex: 0,
        transactionHash: HASH_B,
        held: false,
      },
    ]);
  });

  it("returns an empty list without extra reads when no events match", async () => {
    tokenMock.unwrapRequester.mockReset();
    tokenMock.isUnwrapHeld.mockReset();
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([] as never);
    const getBlock = vi.spyOn(publicClient, "getBlock");

    const result = await readPendingUnwraps({
      account: USER,
      tokenAddress: TOKEN,
      lookbackBlocks: 100n,
    });

    expect(result).toEqual([]);
    expect(getContractEvents).toHaveBeenCalledTimes(1);
    expect(getBlock).not.toHaveBeenCalled();
    expect(tokenMock.unwrapRequester).not.toHaveBeenCalled();
    expect(tokenMock.isUnwrapHeld).not.toHaveBeenCalled();
  });
});

describe("readIncomingProofs", () => {
  it("scans CleanProof events filtered by verifier in chunks and sorts newest first", async () => {
    const getBlockNumber = vi
      .spyOn(publicClient, "getBlockNumber")
      .mockResolvedValue(12_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([
        cleanProofEvent({
          owner: SENDER_A,
          clean: CLEAN_A,
          blockNumber: 2_500n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
        cleanProofEvent({
          owner: SENDER_B,
          clean: "0x1234",
          blockNumber: 2_600n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
        cleanProofEvent({
          owner: SENDER_B,
          verifier: SENDER_B,
          clean: CLEAN_A,
          blockNumber: 2_700n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ] as never)
      .mockResolvedValueOnce([
        cleanProofEvent({
          owner: SENDER_B,
          clean: CLEAN_B,
          blockNumber: 9_000n,
          logIndex: 1,
          transactionHash: HASH_B,
        }),
        cleanProofEvent({
          owner: SENDER_A,
          clean: CLEAN_A,
          blockNumber: 9_000n,
          logIndex: 2,
          transactionHash: HASH_C,
        }),
      ] as never);

    const result = await readIncomingProofs({
      account: USER,
      tokenAddress: TOKEN,
    });

    expect(getBlockNumber).toHaveBeenCalledTimes(1);
    expect(getContractEvents).toHaveBeenCalledTimes(2);
    expect(getContractEvents).toHaveBeenNthCalledWith(1, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "CleanProof",
      args: { verifier: USER },
      fromBlock: 2_001n,
      toBlock: 7_000n,
    });
    expect(getContractEvents).toHaveBeenNthCalledWith(2, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "CleanProof",
      args: { verifier: USER },
      fromBlock: 7_001n,
      toBlock: 12_000n,
    });
    expect(result).toEqual([
      {
        owner: SENDER_A,
        verifier: USER,
        clean: CLEAN_A,
        blockNumber: 9_000n,
        logIndex: 2,
        transactionHash: HASH_C,
      },
      {
        owner: SENDER_B,
        verifier: USER,
        clean: CLEAN_B,
        blockNumber: 9_000n,
        logIndex: 1,
        transactionHash: HASH_B,
      },
      {
        owner: SENDER_A,
        verifier: USER,
        clean: CLEAN_A,
        blockNumber: 2_500n,
        logIndex: 0,
        transactionHash: HASH_A,
      },
    ]);
  });

  it("returns an empty list for a single short lookback chunk with no proofs", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([] as never);

    await expect(
      readIncomingProofs({
        account: USER,
        tokenAddress: TOKEN,
        lookbackBlocks: 100n,
      }),
    ).resolves.toEqual([]);
    expect(getContractEvents).toHaveBeenCalledTimes(1);
    expect(getContractEvents).toHaveBeenCalledWith({
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "CleanProof",
      args: { verifier: USER },
      fromBlock: 0n,
      toBlock: 100n,
    });
  });

  it("caps the incoming proof list at 20 entries", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    vi.spyOn(publicClient, "getContractEvents").mockResolvedValueOnce(
      Array.from({ length: 25 }, (_, index) =>
        cleanProofEvent({
          owner: SENDER_A,
          clean: CLEAN_A,
          blockNumber: BigInt(index + 1),
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ) as never,
    );

    const result = await readIncomingProofs({
      account: USER,
      tokenAddress: TOKEN,
      lookbackBlocks: 100n,
    });

    expect(result).toHaveLength(20);
    expect(result[0]?.blockNumber).toBe(25n);
    expect(result[19]?.blockNumber).toBe(6n);
  });
});
