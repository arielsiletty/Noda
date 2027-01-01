import {
  encodeAbiParameters,
  encodeEventTopics,
  toFunctionSelector,
  type Log,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { councilAbi } from "@/lib/contracts";
import {
  approveCouncilProposal,
  assertCouncilWriteChain,
  CouncilTransactionRevertedError,
  CouncilWrongChainError,
  describeCouncilError,
  parseCouncilProposalCreated,
  parseCouncilProposalExecuted,
  proposeCouncilAction,
  validateTransferTarget,
  validateUnwrapTarget,
} from "./council-transactions";

const COUNCIL = "0x6666666666666666666666666666666666666666" as const;
const MEMBER = "0x1111111111111111111111111111111111111111" as const;
const HASH = `0x${"aa".repeat(32)}` as const;
const REQUEST_ID = `0x${"12".repeat(32)}` as const;

const actions = vi.hoisted(() => ({
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock("wagmi/actions", () => ({
  writeContract: actions.writeContract,
  waitForTransactionReceipt: actions.waitForTransactionReceipt,
}));

function proposalCreatedLog(proposalId = 3n): Log {
  return {
    address: COUNCIL,
    data: encodeAbiParameters([{ type: "address" }], [MEMBER]),
    topics: encodeEventTopics({
      abi: councilAbi,
      eventName: "ProposalCreated",
      args: { proposalId, kind: 0, target: 12n },
    }),
    blockHash: HASH,
    blockNumber: 100n,
    logIndex: 0,
    transactionHash: HASH,
    transactionIndex: 0,
    removed: false,
  } as unknown as Log;
}

function proposalExecutedLog(proposalId = 3n): Log {
  return {
    address: COUNCIL,
    data: "0x",
    topics: encodeEventTopics({
      abi: councilAbi,
      eventName: "ProposalExecuted",
      args: { proposalId, kind: 0, target: 12n },
    }),
    blockHash: HASH,
    blockNumber: 100n,
    logIndex: 1,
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
  actions.writeContract.mockResolvedValue(HASH);
  actions.waitForTransactionReceipt.mockResolvedValue({
    status: "success",
    logs: [],
  });
});

describe("council transaction validation", () => {
  it("asserts chain 97 before writing", () => {
    expect(() => assertCouncilWriteChain(97)).not.toThrow();
    expect(() => assertCouncilWriteChain(56)).toThrow(CouncilWrongChainError);
    expect(() => assertCouncilWriteChain(undefined)).toThrow(
      CouncilWrongChainError,
    );
  });

  it("validates open case transfer ids", () => {
    expect(validateTransferTarget("")).toMatchObject({
      target: null,
      error: "Enter a transfer id.",
    });
    expect(validateTransferTarget("abc")).toMatchObject({
      target: null,
      error: "Enter a whole-number transfer id.",
    });
    expect(validateTransferTarget("0")).toMatchObject({
      target: null,
      error: "Enter a transfer id greater than zero.",
    });
    expect(validateTransferTarget("18446744073709551616")).toMatchObject({
      target: null,
      error: "Transfer id must fit in the token's 64-bit range.",
    });
    expect(validateTransferTarget(" 12 ")).toEqual({
      target: 12n,
      error: null,
    });
    expect(validateTransferTarget("18446744073709551615")).toEqual({
      target: 18446744073709551615n,
      error: null,
    });
  });

  it("validates unwrap request ids", () => {
    expect(validateUnwrapTarget("")).toMatchObject({
      target: null,
      error: "Select a pending unwrap request.",
    });
    expect(validateUnwrapTarget("0x1234")).toMatchObject({
      target: null,
      error: "Select a valid unwrap request id.",
    });
    expect(validateUnwrapTarget(REQUEST_ID)).toEqual({
      target: BigInt(REQUEST_ID),
      error: null,
    });
  });
});

describe("council receipt parsing", () => {
  it("parses ProposalCreated and ProposalExecuted logs", () => {
    expect(parseCouncilProposalCreated([proposalCreatedLog()])).toEqual({
      proposalId: 3n,
      kind: "OPEN_CASE",
      target: 12n,
      proposer: MEMBER,
    });
    expect(parseCouncilProposalExecuted([proposalExecutedLog()])).toEqual([3n]);
    expect(parseCouncilProposalCreated([])).toBeNull();
    expect(parseCouncilProposalExecuted([])).toEqual([]);
    expect(parseCouncilProposalCreated(undefined)).toBeNull();
    expect(parseCouncilProposalExecuted(undefined)).toEqual([]);
  });
});

describe("council write helpers", () => {
  it("proposes an action, waits for confirmation, and returns the new proposal id", async () => {
    actions.waitForTransactionReceipt.mockResolvedValue({
      status: "success",
      logs: [proposalCreatedLog(3n)],
    });
    const onSubmitted = vi.fn();

    const result = await proposeCouncilAction({
      config: {} as never,
      chainId: 97,
      councilAddress: COUNCIL,
      kind: "OPEN_CASE",
      target: 12n,
      onSubmitted,
    });

    expect(actions.writeContract).toHaveBeenCalledWith(
      {},
      {
        address: COUNCIL,
        abi: councilAbi,
        functionName: "propose",
        args: [0, 12n],
        chainId: 97,
      },
    );
    expect(actions.waitForTransactionReceipt).toHaveBeenCalledWith(
      {},
      { hash: HASH, chainId: 97 },
    );
    expect(onSubmitted).toHaveBeenCalledWith(HASH);
    expect(result).toEqual({
      hash: HASH,
      proposal: {
        proposalId: 3n,
        kind: "OPEN_CASE",
        target: 12n,
        proposer: MEMBER,
      },
    });
  });

  it("refuses to propose on the wrong chain", async () => {
    await expect(
      proposeCouncilAction({
        config: {} as never,
        chainId: 56,
        councilAddress: COUNCIL,
        kind: "OPEN_CASE",
        target: 12n,
      }),
    ).rejects.toBeInstanceOf(CouncilWrongChainError);
    expect(actions.writeContract).not.toHaveBeenCalled();
  });

  it("approves a proposal and reports whether it executed", async () => {
    actions.waitForTransactionReceipt.mockResolvedValue({
      status: "success",
      logs: [proposalExecutedLog(3n)],
    });

    const result = await approveCouncilProposal({
      config: {} as never,
      chainId: 97,
      councilAddress: COUNCIL,
      proposalId: 3n,
    });

    expect(actions.writeContract).toHaveBeenCalledWith(
      {},
      {
        address: COUNCIL,
        abi: councilAbi,
        functionName: "approve",
        args: [3n],
        chainId: 97,
      },
    );
    expect(result).toEqual({ hash: HASH, executed: true });
  });

  it("rejects when the receipt status is reverted", async () => {
    actions.waitForTransactionReceipt.mockResolvedValue({
      status: "reverted",
      logs: [],
    });
    await expect(
      approveCouncilProposal({
        config: {} as never,
        chainId: 97,
        councilAddress: COUNCIL,
        proposalId: 3n,
      }),
    ).rejects.toBeInstanceOf(CouncilTransactionRevertedError);
  });
});

describe("describeCouncilError", () => {
  it("maps contract errors to plain English", () => {
    expect(
      describeCouncilError(customError("NotMember", "NotMember(address)")),
    ).toBe("Only council members can propose or approve.");
    expect(
      describeCouncilError(
        customError("AlreadyApproved", "AlreadyApproved(uint256,address)"),
      ),
    ).toBe("This council member already approved this proposal.");
    expect(
      describeCouncilError(
        customError("ProposalClosed", "ProposalClosed(uint256)"),
      ),
    ).toBe(
      "This proposal is already executed or closed. Refresh the proposal list.",
    );
    expect(
      describeCouncilError(
        customError("CaseAlreadyOpen", "CaseAlreadyOpen(uint64)"),
      ),
    ).toBe("A case is already open on this transfer. Select another transfer.");
    expect(
      describeCouncilError(
        customError("CaseAlreadyTraced", "CaseAlreadyTraced(uint256)"),
      ),
    ).toBe("This case has started tracing and cannot be cleared.");
    expect(
      describeCouncilError(
        customError("CaseNotActive", "CaseNotActive(uint256)"),
      ),
    ).toBe("This case is not active. Refresh the active case list.");
  });

  it("matches raw error selectors even without names", () => {
    expect(
      describeCouncilError({
        data: toFunctionSelector("NotMember(address)"),
      }),
    ).toBe("Only council members can propose or approve.");
  });

  it("maps chain, wallet rejection, and generic revert failures", () => {
    expect(describeCouncilError(new CouncilWrongChainError())).toContain(
      "chain 97",
    );
    expect(describeCouncilError(new Error("User rejected the request."))).toBe(
      "The wallet rejected the transaction.",
    );
    expect(
      describeCouncilError(
        new Error("execution reverted: execution reverted: nope"),
      ),
    ).toContain("nope");
    expect(describeCouncilError(new Error("boom"))).toBe(
      "The council transaction did not complete. Check your wallet and try again.",
    );
  });
});
