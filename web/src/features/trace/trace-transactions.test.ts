import { encodeEventTopics, toFunctionSelector, type Log } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nodaTokenAbi } from "@/lib/contracts";
import {
  assertTraceWriteChain,
  describeTraceError,
  parseTracedEvent,
  traceTransfer,
  TraceTransactionRevertedError,
  TraceWrongChainError,
} from "./trace-transactions";

const TOKEN = "0x3333333333333333333333333333333333333333" as const;
const HASH = `0x${"aa".repeat(32)}` as const;

const actions = vi.hoisted(() => ({
  simulateContract: vi.fn(),
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock("wagmi/actions", () => ({
  simulateContract: actions.simulateContract,
  writeContract: actions.writeContract,
  waitForTransactionReceipt: actions.waitForTransactionReceipt,
}));

function tracedLog(caseId = 1n, txId = 3n): Log {
  return {
    address: TOKEN,
    data: "0x",
    topics: encodeEventTopics({
      abi: nodaTokenAbi,
      eventName: "Traced",
      args: { caseId, txId },
    }),
    blockHash: HASH,
    blockNumber: 100n,
    logIndex: 0,
    transactionHash: HASH,
    transactionIndex: 0,
    removed: false,
  } as unknown as Log;
}

function customError(name: string, signature: string) {
  return {
    data: {
      errorName: name,
      data: toFunctionSelector(signature),
    },
    shortMessage: `execution reverted: ${name}`,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  actions.simulateContract.mockResolvedValue({ request: {} });
  actions.writeContract.mockResolvedValue(HASH);
  actions.waitForTransactionReceipt.mockResolvedValue({
    status: "success",
    logs: [tracedLog(1n, 3n)],
  });
});

describe("trace transaction helpers", () => {
  it("asserts chain 97 before simulating or writing", async () => {
    expect(() => assertTraceWriteChain(97)).not.toThrow();
    expect(() => assertTraceWriteChain(56)).toThrow(TraceWrongChainError);
    expect(() => assertTraceWriteChain(undefined)).toThrow(
      TraceWrongChainError,
    );

    await expect(
      traceTransfer({
        config: {} as never,
        chainId: 56,
        tokenAddress: TOKEN,
        caseId: 1n,
        txId: 3n,
      }),
    ).rejects.toBeInstanceOf(TraceWrongChainError);
    expect(actions.simulateContract).not.toHaveBeenCalled();
    expect(actions.writeContract).not.toHaveBeenCalled();
  });

  it("simulates, writes trace(caseId, txId), waits, and parses Traced", async () => {
    const onSubmitted = vi.fn();
    const result = await traceTransfer({
      config: {} as never,
      chainId: 97,
      tokenAddress: TOKEN,
      caseId: 1n,
      txId: 3n,
      onSubmitted,
    });

    const expected = {
      address: TOKEN,
      abi: nodaTokenAbi,
      functionName: "trace",
      args: [1n, 3n],
      chainId: 97,
    };
    expect(actions.simulateContract).toHaveBeenCalledWith({}, expected);
    expect(actions.writeContract).toHaveBeenCalledWith({}, expected);
    expect(actions.waitForTransactionReceipt).toHaveBeenCalledWith(
      {},
      { hash: HASH, chainId: 97 },
    );
    expect(onSubmitted).toHaveBeenCalledWith(HASH);
    expect(result).toEqual({
      hash: HASH,
      traced: { caseId: 1n, txId: 3n },
    });
  });

  it("does not write when pre-submit simulation fails", async () => {
    actions.simulateContract.mockRejectedValue(
      customError("TransferSkipped", "TransferSkipped(uint64,uint64)"),
    );

    await expect(
      traceTransfer({
        config: {} as never,
        chainId: 97,
        tokenAddress: TOKEN,
        caseId: 1n,
        txId: 3n,
      }),
    ).rejects.toMatchObject({
      data: { errorName: "TransferSkipped" },
    });
    expect(actions.writeContract).not.toHaveBeenCalled();
  });

  it("falls back to the requested ids when Traced is absent", async () => {
    actions.waitForTransactionReceipt.mockResolvedValue({
      status: "success",
      logs: [],
    });
    const result = await traceTransfer({
      config: {} as never,
      chainId: 97,
      tokenAddress: TOKEN,
      caseId: 1n,
      txId: 3n,
    });
    expect(result.traced).toEqual({ caseId: 1n, txId: 3n });
  });

  it("rejects a reverted receipt", async () => {
    actions.waitForTransactionReceipt.mockResolvedValue({
      status: "reverted",
      logs: [],
    });
    await expect(
      traceTransfer({
        config: {} as never,
        chainId: 97,
        tokenAddress: TOKEN,
        caseId: 1n,
        txId: 3n,
      }),
    ).rejects.toBeInstanceOf(TraceTransactionRevertedError);
  });

  it("parses Traced events and ignores malformed logs", () => {
    expect(parseTracedEvent([tracedLog(2n, 5n)])).toEqual({
      caseId: 2n,
      txId: 5n,
    });
    expect(parseTracedEvent([])).toBeNull();
    expect(parseTracedEvent(undefined)).toBeNull();
    expect(
      parseTracedEvent([
        {
          address: TOKEN,
          data: "0x",
          topics: [],
        } as unknown as Log,
      ]),
    ).toBeNull();
  });
});

describe("describeTraceError", () => {
  it("maps contract revert names to plain English with refresh guidance", () => {
    expect(
      describeTraceError(
        customError("CaseNotActive", "CaseNotActive(uint256)"),
      ),
    ).toContain("not active anymore");
    expect(
      describeTraceError(
        customError(
          "TransferAfterCaseOpen",
          "TransferAfterCaseOpen(uint64,uint64)",
        ),
      ),
    ).toContain("logged after the case opened");
    expect(
      describeTraceError(
        customError("TransferSkipped", "TransferSkipped(uint64,uint64)"),
      ),
    ).toContain("skips an earlier outgoing transfer");
    expect(
      describeTraceError(
        customError("TraceOutOfOrder", "TraceOutOfOrder(uint64,uint64)"),
      ),
    ).toContain("out of order");
    expect(
      describeTraceError(
        customError("TraceOutOfOrder", "TraceOutOfOrder(uint64,uint64)"),
      ),
    ).toContain("refreshed");
    expect(
      describeTraceError(
        customError("AddressNotOnTrace", "AddressNotOnTrace(uint256,address)"),
      ),
    ).toContain("no longer on this trace");
    expect(
      describeTraceError(
        customError("UnknownTransfer", "UnknownTransfer(uint64)"),
      ),
    ).toContain("does not exist on-chain");
  });

  it("matches raw error selectors even without names", () => {
    expect(
      describeTraceError({
        data: toFunctionSelector("TransferSkipped(uint64,uint64)"),
      }),
    ).toContain("skips an earlier outgoing transfer");
  });

  it("maps chain, wallet rejection, generic revert, and unknown errors", () => {
    expect(describeTraceError(new TraceWrongChainError())).toContain(
      "chain 97",
    );
    expect(describeTraceError(new TraceTransactionRevertedError())).toContain(
      "reverted on-chain",
    );
    expect(describeTraceError(new Error("User rejected the request."))).toBe(
      "The wallet rejected the trace transaction.",
    );
    expect(
      describeTraceError(new Error("execution reverted: custom reason")),
    ).toContain("custom reason");
    expect(describeTraceError(new Error("boom"))).toContain("did not complete");
  });
});
