import type { Address } from "viem";
import { getAddress } from "viem";
import { describe, expect, it } from "vitest";
import {
  countTraceProgress,
  describeTraceEmptyState,
  findTraceCandidates,
  validateTraceTransfer,
} from "./trace-candidates";
import type { TraceCaseInfo, TraceCursors, TraceTransfer } from "./trace-graph";

const VICTIM = getAddress("0x1111111111111111111111111111111111111111");
const THIEF = getAddress("0x2222222222222222222222222222222222222222");
const INTERMEDIARY = getAddress("0x3333333333333333333333333333333333333333");
const EXCHANGE = getAddress("0x4444444444444444444444444444444444444444");
const OTHER = getAddress("0x5555555555555555555555555555555555555555");
const UNRELATED = getAddress("0x6666666666666666666666666666666666666666");
const QUARANTINE = getAddress("0x7777777777777777777777777777777777777777");
const TX_HASH = `0x${"aa".repeat(32)}` as const;

function transfer(
  transferId: bigint,
  from: Address,
  to: Address,
  prevOut = 0n,
): TraceTransfer {
  return {
    transferId,
    from,
    to,
    prevOut,
    blockNumber: 1_000n + transferId,
    transactionHash: TX_HASH,
  };
}

function caseInfo(overrides: Partial<TraceCaseInfo> = {}): TraceCaseInfo {
  return {
    caseId: 1n,
    originTx: 1n,
    openedAtTx: 10n,
    active: true,
    traced: true,
    cleared: false,
    tracedTxIds: [],
    originRecipient: THIEF,
    quarantineAddress: QUARANTINE,
    ...overrides,
  };
}

function cursors(entries: Array<[Address, bigint]>): TraceCursors {
  const result: Record<string, bigint> = {};
  for (const [address, cursor] of entries) {
    result[address.toLowerCase()] = cursor;
  }
  return result;
}

const BASE_TRANSFERS = [
  transfer(1n, VICTIM, THIEF),
  transfer(2n, THIEF, INTERMEDIARY),
  transfer(3n, INTERMEDIARY, EXCHANGE, 2n),
  transfer(4n, INTERMEDIARY, OTHER, 3n),
];

describe("validateTraceTransfer", () => {
  it("mirrors the contract validation order and statuses", () => {
    const transfer2 = BASE_TRANSFERS[1];
    expect(
      validateTraceTransfer({
        transfer: transfer2,
        caseInfo: caseInfo({ active: false }),
        cursors: {},
      }),
    ).toBe("case-inactive");
    expect(
      validateTraceTransfer({
        transfer: { ...transfer2, transferId: 0n },
        caseInfo: caseInfo(),
        cursors: {},
      }),
    ).toBe("unknown-transfer");
    expect(
      validateTraceTransfer({
        transfer: transfer2,
        caseInfo: caseInfo(),
        cursors: {},
      }),
    ).toBe("address-not-on-trace");
    expect(
      validateTraceTransfer({
        transfer: transfer2,
        caseInfo: caseInfo(),
        cursors: cursors([[THIEF, 2n]]),
      }),
    ).toBe("trace-out-of-order");
    expect(
      validateTraceTransfer({
        transfer: { ...transfer2, prevOut: 1n },
        caseInfo: caseInfo(),
        cursors: cursors([[THIEF, 0n]]),
      }),
    ).toBe("address-not-on-trace");
    expect(
      validateTraceTransfer({
        transfer: { ...transfer2, prevOut: 2n },
        caseInfo: caseInfo(),
        cursors: cursors([[THIEF, 1n]]),
      }),
    ).toBe("transfer-skipped");
    expect(
      validateTraceTransfer({
        transfer: transfer2,
        caseInfo: caseInfo({ openedAtTx: 2n }),
        cursors: cursors([[THIEF, 1n]]),
      }),
    ).toBe("transfer-after-case-open");
    expect(
      validateTraceTransfer({
        transfer: { ...transfer2, prevOut: 1n },
        caseInfo: caseInfo({ openedAtTx: 3n }),
        cursors: cursors([[THIEF, 1n]]),
      }),
    ).toBe("ok");
  });
});

describe("findTraceCandidates", () => {
  it("returns every eligible branch transfer sorted by id", () => {
    const transfers = [
      ...BASE_TRANSFERS,
      transfer(5n, THIEF, OTHER, 1n),
      transfer(6n, EXCHANGE, OTHER),
      transfer(2n, THIEF, INTERMEDIARY),
    ];
    const candidates = findTraceCandidates({
      transfers: [...transfers].reverse(),
      caseInfo: caseInfo({ openedAtTx: 6n }),
      cursors: cursors([
        [THIEF, 2n],
        [INTERMEDIARY, 2n],
        [EXCHANGE, 4n],
      ]),
    });

    expect(candidates.map((entry) => entry.transferId)).toEqual([3n, 5n]);
  });

  it("excludes post-open, skipped, out-of-order, and off-trace transfers", () => {
    const transfers = [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, INTERMEDIARY, EXCHANGE, 2n),
      transfer(4n, INTERMEDIARY, OTHER, 3n),
      transfer(5n, THIEF, OTHER, 1n),
      transfer(6n, UNRELATED, THIEF),
    ];
    const candidates = findTraceCandidates({
      transfers,
      caseInfo: caseInfo({ openedAtTx: 5n }),
      cursors: cursors([
        [THIEF, 2n],
        [INTERMEDIARY, 2n],
      ]),
    });

    expect(candidates.map((entry) => entry.transferId)).toEqual([3n]);
  });

  it("returns no candidates for an inactive case", () => {
    expect(
      findTraceCandidates({
        transfers: BASE_TRANSFERS,
        caseInfo: caseInfo({ active: false }),
        cursors: cursors([[THIEF, 1n]]),
      }),
    ).toEqual([]);
  });
});

describe("countTraceProgress", () => {
  it("counts reachable candidate transfers and traced ones", () => {
    const transfers = [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, INTERMEDIARY, EXCHANGE, 2n),
      transfer(4n, INTERMEDIARY, OTHER, 3n),
      transfer(5n, THIEF, EXCHANGE, 1n),
      transfer(6n, UNRELATED, THIEF),
      transfer(7n, THIEF, OTHER, 5n),
    ];
    const progress = countTraceProgress({
      transfers,
      caseInfo: caseInfo({
        openedAtTx: 7n,
        tracedTxIds: [2n, 3n],
      }),
      cursors: cursors([
        [THIEF, 2n],
        [INTERMEDIARY, 3n],
        [EXCHANGE, 3n],
      ]),
    });

    expect(progress).toEqual({ traced: 2, total: 4 });
  });

  it("ignores transfers logged before the wallet joined the trace", () => {
    const transfers = [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, INTERMEDIARY, EXCHANGE),
      transfer(4n, THIEF, OTHER, 1n),
    ];
    const progress = countTraceProgress({
      transfers,
      caseInfo: caseInfo({ openedAtTx: 10n }),
      cursors: cursors([
        [THIEF, 1n],
        [INTERMEDIARY, 2n],
      ]),
    });

    expect(progress).toEqual({ traced: 0, total: 2 });
  });

  it("returns zero progress for an inactive case", () => {
    expect(
      countTraceProgress({
        transfers: BASE_TRANSFERS,
        caseInfo: caseInfo({ active: false }),
        cursors: cursors([[THIEF, 1n]]),
      }),
    ).toEqual({ traced: 0, total: 0 });
  });
});

describe("describeTraceEmptyState", () => {
  it("explains an inactive case", () => {
    const state = describeTraceEmptyState({
      transfers: BASE_TRANSFERS,
      caseInfo: caseInfo({ active: false }),
      cursors: cursors([[THIEF, 1n]]),
    });
    expect(state.reason).toBe("case-inactive");
    expect(state.title).toBe("Case is not active");
    expect(state.description).toContain("Cleared cases cannot be traced");
    expect(state.actionHref).toBe("/council");
  });

  it("explains when no pre-open outgoing transfer exists", () => {
    const none = describeTraceEmptyState({
      transfers: [transfer(1n, VICTIM, THIEF)],
      caseInfo: caseInfo(),
      cursors: cursors([[THIEF, 1n]]),
    });
    expect(none.reason).toBe("no-preopen-outgoing");
    expect(none.description).toContain("No outgoing transfer");

    const postOpen = describeTraceEmptyState({
      transfers: [
        transfer(1n, VICTIM, THIEF),
        transfer(10n, THIEF, INTERMEDIARY),
      ],
      caseInfo: caseInfo({ openedAtTx: 10n }),
      cursors: cursors([[THIEF, 1n]]),
    });
    expect(postOpen.reason).toBe("no-preopen-outgoing");
    expect(postOpen.description).toContain("only sent transfers after");
  });

  it("explains when every candidate transfer has been traced", () => {
    const state = describeTraceEmptyState({
      transfers: [
        transfer(1n, VICTIM, THIEF),
        transfer(2n, THIEF, INTERMEDIARY),
        transfer(3n, INTERMEDIARY, EXCHANGE, 2n),
      ],
      caseInfo: caseInfo({
        openedAtTx: 10n,
        tracedTxIds: [2n, 3n],
      }),
      cursors: cursors([
        [THIEF, 2n],
        [INTERMEDIARY, 3n],
        [EXCHANGE, 3n],
      ]),
    });
    expect(state.reason).toBe("all-traced");
    expect(state.title).toBe("All candidate transfers traced");
    expect(state.actionHref).toBe("/wallet");
  });

  it("explains a branch exhausted by skipped or out-of-order transfers", () => {
    const state = describeTraceEmptyState({
      transfers: [
        transfer(1n, VICTIM, THIEF),
        transfer(2n, THIEF, INTERMEDIARY),
        transfer(3n, INTERMEDIARY, EXCHANGE, 0n),
        transfer(4n, INTERMEDIARY, OTHER, 3n),
      ],
      caseInfo: caseInfo({ openedAtTx: 10n, tracedTxIds: [2n, 3n] }),
      cursors: cursors([
        [THIEF, 2n],
        [INTERMEDIARY, 2n],
        [EXCHANGE, 3n],
      ]),
    });
    expect(state.reason).toBe("branch-exhausted");
    expect(state.title).toBe("No eligible branch remains");
    expect(state.description).toContain("none currently meet");
  });

  it("explains when all on-trace transfers predate their sender's cursor", () => {
    const state = describeTraceEmptyState({
      transfers: [
        transfer(1n, THIEF, INTERMEDIARY),
        transfer(2n, VICTIM, THIEF),
      ],
      caseInfo: caseInfo({ originTx: 2n, openedAtTx: 10n }),
      cursors: cursors([
        [THIEF, 2n],
        [INTERMEDIARY, 3n],
      ]),
    });
    expect(state.reason).toBe("branch-exhausted");
    expect(state.description).toContain("logged before their sender joined");
  });
});
