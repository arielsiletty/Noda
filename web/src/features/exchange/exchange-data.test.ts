import { getAddress, zeroAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLEAN_PROOF_EXPLANATION,
  CLEAN_PROOF_FRESHNESS_SECONDS,
  cleanProofFreshnessGuidance,
  EXCHANGE_DUST_EXPLANATION,
  EXCHANGE_LOG_CHUNK_BLOCKS,
  formatCleanProofAge,
  formatFreshnessWindow,
  isCleanProofStale,
  parseExchangeAddress,
  parseFreshnessWindowSeconds,
  readExchangeCleanProofs,
  readExchangeDeposits,
  readExchangeDust,
  readLatestExchangeTraceActivity,
  sameExchangeAddress,
  SCREENING_STALENESS_NOTE,
  validateExchangeAddressInput,
} from "./exchange-data";

const TOKEN = "0x3333333333333333333333333333333333333333";
const EXCHANGE = getAddress("0x4444444444444444444444444444444444444444");
const SENDER_A = getAddress("0x1111111111111111111111111111111111111111");
const SENDER_B = getAddress("0x2222222222222222222222222222222222222222");

const publicClientMock = vi.hoisted(() => ({
  getBlockNumber: vi.fn(),
  getContractEvents: vi.fn(),
  getBlock: vi.fn(),
}));

const dustMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    publicClient: publicClientMock,
    getNodaTokenContract: () => ({ read: { DUST: dustMock } }),
  };
});

function loggedEvent({
  transferId,
  from = SENDER_A,
  to = EXCHANGE,
  blockNumber,
  logIndex = 0,
  transactionHash = `0x${"aa".repeat(32)}`,
}: {
  transferId: unknown;
  from?: unknown;
  to?: unknown;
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

beforeEach(() => {
  publicClientMock.getBlockNumber.mockReset();
  publicClientMock.getContractEvents.mockReset();
  publicClientMock.getBlock.mockReset();
  dustMock.mockReset();
  publicClientMock.getBlockNumber.mockResolvedValue(12_000n);
  publicClientMock.getContractEvents.mockResolvedValue([]);
  publicClientMock.getBlock.mockImplementation(
    async ({ blockNumber }: { blockNumber: bigint }) => ({
      number: blockNumber,
      timestamp: 1_700_000_000n + blockNumber,
    }),
  );
  dustMock.mockResolvedValue(1_000_000n);
});

describe("exchange address helpers", () => {
  it("parses and validates non-zero exchange addresses", () => {
    expect(parseExchangeAddress(` ${EXCHANGE.toLowerCase()} `)).toBe(EXCHANGE);
    expect(parseExchangeAddress("")).toBeNull();
    expect(parseExchangeAddress("0x1234")).toBeNull();
    expect(parseExchangeAddress(zeroAddress)).toBeNull();
    expect(parseExchangeAddress(undefined)).toBeNull();

    expect(validateExchangeAddressInput("")).toEqual({
      address: null,
      error: "Enter an exchange deposit address.",
    });
    expect(validateExchangeAddressInput("0xnot-an-address")).toEqual({
      address: null,
      error: "Enter a valid 0x address.",
    });
    expect(validateExchangeAddressInput(zeroAddress)).toEqual({
      address: null,
      error: "The zero address cannot receive deposits.",
    });
    expect(validateExchangeAddressInput(SENDER_A.toLowerCase())).toEqual({
      address: SENDER_A,
      error: null,
    });
  });

  it("compares exchange addresses without case sensitivity", () => {
    expect(sameExchangeAddress(EXCHANGE, EXCHANGE.toLowerCase())).toBe(true);
    expect(sameExchangeAddress(EXCHANGE, SENDER_A)).toBe(false);
    expect(sameExchangeAddress(null, EXCHANGE)).toBe(false);
  });

  it("keeps the exact dust threshold, staleness, and clean proof explanations", () => {
    expect(EXCHANGE_DUST_EXPLANATION).toBe(
      "Deposits with taint at or below the dust threshold are treated as clean for exchange purposes.",
    );
    expect(SCREENING_STALENESS_NOTE).toBe(
      "Result valid at screening time. Re-screen before crediting if a case is active or new traces occurred.",
    );
    expect(CLEAN_PROOF_EXPLANATION).toBe(
      "A clean proof confirms the wallet's taint is within the dust threshold at the moment the proof was created. It does not reveal balance or dirty amount and does not prove future state.",
    );
  });

  it("describes clean proof freshness and age without enforcing it", () => {
    expect(CLEAN_PROOF_FRESHNESS_SECONDS).toBe(600);
    expect(parseFreshnessWindowSeconds(undefined)).toBe(600);
    expect(parseFreshnessWindowSeconds("")).toBe(600);
    expect(parseFreshnessWindowSeconds("  ")).toBe(600);
    expect(parseFreshnessWindowSeconds("120")).toBe(120);
    expect(parseFreshnessWindowSeconds("90")).toBe(90);
    expect(parseFreshnessWindowSeconds("0")).toBe(600);
    expect(parseFreshnessWindowSeconds("-5")).toBe(600);
    expect(parseFreshnessWindowSeconds("12.5")).toBe(600);
    expect(parseFreshnessWindowSeconds("nope")).toBe(600);
    expect(formatFreshnessWindow(600)).toBe("10 minutes");
    expect(formatFreshnessWindow(90)).toBe("90 seconds");
    expect(cleanProofFreshnessGuidance(600)).toBe(
      "Freshness is display only and not enforced on-chain. Ask the owner for a new proof if this proof is older than 10 minutes.",
    );
    expect(isCleanProofStale(1_000, 1_600)).toBe(false);
    expect(isCleanProofStale(1_000, 1_601)).toBe(true);
    expect(isCleanProofStale(1_000, 1_030, 25)).toBe(true);
    expect(formatCleanProofAge(1_000, 999)).toBe("just now");
    expect(formatCleanProofAge(1_000, 1_001)).toBe("1 second ago");
    expect(formatCleanProofAge(1_000, 1_059)).toBe("59 seconds ago");
    expect(formatCleanProofAge(1_000, 1_060)).toBe("1 minute ago");
    expect(formatCleanProofAge(1_000, 4_600)).toBe("1 hour ago");
    expect(formatCleanProofAge(1_000, 90_400)).toBe("1 day ago");
  });
});

describe("readExchangeDust", () => {
  it("reads the DUST view from the token contract", async () => {
    await expect(readExchangeDust({ tokenAddress: TOKEN })).resolves.toBe(
      1_000_000n,
    );
    expect(dustMock).toHaveBeenCalledOnce();
  });
});

describe("readExchangeDeposits", () => {
  it("scans Logged events in chunks filtered by recipient and sorts newest first", async () => {
    publicClientMock.getContractEvents
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 1n,
          from: SENDER_A,
          blockNumber: 6_000n,
          logIndex: 0,
        }),
        loggedEvent({
          transferId: 3n,
          from: SENDER_B,
          blockNumber: 7_000n,
          logIndex: 2,
        }),
      ])
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 2n,
          from: SENDER_B,
          blockNumber: 7_000n,
          logIndex: 4,
        }),
      ]);

    const deposits = await readExchangeDeposits({
      tokenAddress: TOKEN,
      exchangeAddress: EXCHANGE,
      fromBlock: 2_500n,
    });

    expect(publicClientMock.getContractEvents).toHaveBeenCalledTimes(2);
    expect(publicClientMock.getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        address: TOKEN,
        eventName: "Logged",
        args: { to: EXCHANGE },
        fromBlock: 2_500n,
        toBlock: 2_500n + EXCHANGE_LOG_CHUNK_BLOCKS - 1n,
      }),
    );
    expect(publicClientMock.getContractEvents).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        fromBlock: 2_500n + EXCHANGE_LOG_CHUNK_BLOCKS,
        toBlock: 12_000n,
      }),
    );

    expect(deposits.map((deposit) => deposit.transferId)).toEqual([2n, 3n, 1n]);
    expect(deposits[0]).toMatchObject({
      from: SENDER_B,
      to: EXCHANGE,
      blockNumber: 7_000n,
      logIndex: 4,
      timestamp: 1_700_007_000,
    });
  });

  it("uses the lookback window when no deployment block is set", async () => {
    await readExchangeDeposits({
      tokenAddress: TOKEN,
      exchangeAddress: EXCHANGE,
      fromBlock: null,
      lookbackBlocks: 1_000n,
    });

    expect(publicClientMock.getContractEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        fromBlock: 11_001n,
        toBlock: 12_000n,
      }),
    );
  });

  it("drops malformed, duplicate, zero, and non-recipient events", async () => {
    publicClientMock.getContractEvents.mockResolvedValue([
      loggedEvent({ transferId: 0n, blockNumber: 1_000n }),
      loggedEvent({ transferId: "7", blockNumber: 1_000n }),
      loggedEvent({
        transferId: 5n,
        to: SENDER_A,
        blockNumber: 1_000n,
      }),
      loggedEvent({ transferId: 6n, from: "0xbad", blockNumber: 1_000n }),
      loggedEvent({
        transferId: 9n,
        from: SENDER_A,
        blockNumber: 1_000n,
        logIndex: 1,
      }),
      loggedEvent({
        transferId: 9n,
        from: SENDER_A,
        blockNumber: 1_000n,
        logIndex: 2,
      }),
    ]);

    const deposits = await readExchangeDeposits({
      tokenAddress: TOKEN,
      exchangeAddress: EXCHANGE,
      fromBlock: 1_000n,
    });

    expect(deposits).toHaveLength(1);
    expect(deposits[0]?.transferId).toBe(9n);
    expect(deposits[0]?.logIndex).toBe(1);
  });

  it("caps results and returns early when there are no logs or the start is past latest", async () => {
    publicClientMock.getContractEvents.mockResolvedValue([
      loggedEvent({ transferId: 1n, blockNumber: 1_000n, logIndex: 0 }),
      loggedEvent({ transferId: 2n, blockNumber: 1_000n, logIndex: 1 }),
      loggedEvent({ transferId: 3n, blockNumber: 1_000n, logIndex: 2 }),
    ]);

    const capped = await readExchangeDeposits({
      tokenAddress: TOKEN,
      exchangeAddress: EXCHANGE,
      fromBlock: 1_000n,
      maxDeposits: 2,
    });
    expect(capped.map((deposit) => deposit.transferId)).toEqual([3n, 2n]);

    publicClientMock.getContractEvents.mockResolvedValue([]);
    await expect(
      readExchangeDeposits({
        tokenAddress: TOKEN,
        exchangeAddress: EXCHANGE,
        fromBlock: 1_000n,
      }),
    ).resolves.toEqual([]);

    publicClientMock.getContractEvents.mockClear();
    await expect(
      readExchangeDeposits({
        tokenAddress: TOKEN,
        exchangeAddress: EXCHANGE,
        fromBlock: 13_000n,
      }),
    ).resolves.toEqual([]);
    expect(publicClientMock.getContractEvents).not.toHaveBeenCalled();
  });
});

function cleanProofEvent({
  owner = SENDER_A,
  verifier = EXCHANGE,
  clean = `0x${"99".repeat(32)}`,
  blockNumber,
  logIndex = 0,
  transactionHash = `0x${"aa".repeat(32)}`,
}: {
  owner?: unknown;
  verifier?: unknown;
  clean?: unknown;
  blockNumber: bigint;
  logIndex?: number;
  transactionHash?: string;
}) {
  return {
    args: { owner, verifier, clean },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

describe("readExchangeCleanProofs", () => {
  it("scans CleanProof events filtered by verifier, sorts newest first, and adds timestamps", async () => {
    publicClientMock.getContractEvents
      .mockResolvedValueOnce([
        cleanProofEvent({
          blockNumber: 6_000n,
          logIndex: 0,
          transactionHash: `0x${"11".repeat(32)}`,
        }),
        cleanProofEvent({
          owner: SENDER_B,
          clean: `0x${"88".repeat(32)}`,
          blockNumber: 7_000n,
          logIndex: 2,
          transactionHash: `0x${"22".repeat(32)}`,
        }),
      ])
      .mockResolvedValueOnce([
        cleanProofEvent({
          owner: SENDER_B,
          clean: `0x${"77".repeat(32)}`,
          blockNumber: 7_000n,
          logIndex: 4,
          transactionHash: `0x${"33".repeat(32)}`,
        }),
      ]);

    const proofs = await readExchangeCleanProofs({
      tokenAddress: TOKEN,
      verifierAddress: EXCHANGE,
      fromBlock: 2_500n,
    });

    expect(publicClientMock.getContractEvents).toHaveBeenCalledTimes(2);
    expect(publicClientMock.getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        address: TOKEN,
        eventName: "CleanProof",
        args: { verifier: EXCHANGE },
        fromBlock: 2_500n,
        toBlock: 2_500n + EXCHANGE_LOG_CHUNK_BLOCKS - 1n,
      }),
    );
    expect(proofs.map((proof) => proof.logIndex)).toEqual([4, 2, 0]);
    expect(proofs[0]).toMatchObject({
      owner: SENDER_B,
      verifier: EXCHANGE,
      clean: `0x${"77".repeat(32)}`,
      blockNumber: 7_000n,
      transactionHash: `0x${"33".repeat(32)}`,
      timestamp: 1_700_007_000,
    });
  });

  it("drops malformed, zero-handle, wrong-verifier, and duplicate logs", async () => {
    publicClientMock.getContractEvents.mockResolvedValue([
      cleanProofEvent({
        clean: "0x1234",
        blockNumber: 1_000n,
      }),
      cleanProofEvent({
        clean: `0x${"00".repeat(32)}`,
        blockNumber: 1_000n,
      }),
      cleanProofEvent({
        verifier: SENDER_A,
        blockNumber: 1_000n,
      }),
      cleanProofEvent({
        owner: "0xbad",
        blockNumber: 1_000n,
      }),
      cleanProofEvent({
        blockNumber: 1_000n,
        logIndex: 1,
      }),
      cleanProofEvent({
        blockNumber: 1_000n,
        logIndex: 1,
      }),
    ]);

    const proofs = await readExchangeCleanProofs({
      tokenAddress: TOKEN,
      verifierAddress: EXCHANGE,
      fromBlock: 1_000n,
    });

    expect(proofs).toHaveLength(1);
    expect(proofs[0]?.logIndex).toBe(1);
  });

  it("caps results and returns early without block reads when empty or out of range", async () => {
    publicClientMock.getContractEvents.mockResolvedValue([
      cleanProofEvent({ blockNumber: 1_000n, logIndex: 0 }),
      cleanProofEvent({ blockNumber: 1_000n, logIndex: 1 }),
      cleanProofEvent({ blockNumber: 1_000n, logIndex: 2 }),
    ]);

    const capped = await readExchangeCleanProofs({
      tokenAddress: TOKEN,
      verifierAddress: EXCHANGE,
      fromBlock: 1_000n,
      maxProofs: 2,
    });
    expect(capped.map((proof) => proof.logIndex)).toEqual([2, 1]);

    publicClientMock.getBlock.mockClear();
    publicClientMock.getContractEvents.mockResolvedValue([]);
    await expect(
      readExchangeCleanProofs({
        tokenAddress: TOKEN,
        verifierAddress: EXCHANGE,
        fromBlock: 1_000n,
      }),
    ).resolves.toEqual([]);
    expect(publicClientMock.getBlock).not.toHaveBeenCalled();

    publicClientMock.getContractEvents.mockClear();
    await expect(
      readExchangeCleanProofs({
        tokenAddress: TOKEN,
        verifierAddress: EXCHANGE,
        fromBlock: 13_000n,
      }),
    ).resolves.toEqual([]);
    expect(publicClientMock.getContractEvents).not.toHaveBeenCalled();
  });
});

describe("readLatestExchangeTraceActivity", () => {
  it("returns the newest trace or case-open event for the transfer", async () => {
    publicClientMock.getContractEvents
      .mockResolvedValueOnce([{ blockNumber: 3_000n, logIndex: 1 }])
      .mockResolvedValueOnce([{ blockNumber: 3_000n, logIndex: 0 }]);

    const activity = await readLatestExchangeTraceActivity({
      tokenAddress: TOKEN,
      transferId: 12n,
      fromBlock: 1_000n,
    });

    expect(publicClientMock.getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        address: TOKEN,
        eventName: "Traced",
        args: { txId: 12n },
        fromBlock: 1_000n,
      }),
    );
    expect(publicClientMock.getContractEvents).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventName: "CaseOpened",
        args: { originTx: 12n },
      }),
    );
    expect(activity).toEqual({
      kind: "traced",
      blockNumber: 3_000n,
      logIndex: 1,
      timestamp: 1_700_003_000,
    });
  });

  it("returns null without reading blocks when there is no related activity", async () => {
    await expect(
      readLatestExchangeTraceActivity({
        tokenAddress: TOKEN,
        transferId: 12n,
        fromBlock: 1_000n,
      }),
    ).resolves.toBeNull();
    expect(publicClientMock.getBlock).not.toHaveBeenCalled();

    publicClientMock.getContractEvents.mockClear();
    await expect(
      readLatestExchangeTraceActivity({
        tokenAddress: TOKEN,
        transferId: 12n,
        fromBlock: 13_000n,
      }),
    ).resolves.toBeNull();
    expect(publicClientMock.getContractEvents).not.toHaveBeenCalled();
  });
});
