import type { Address, Hash, Log } from "viem";
import { parseEventLogs, toFunctionSelector } from "viem";
import type { Config } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { BSC_TESTNET_ID, councilAbi } from "@/lib/contracts";
import {
  PROPOSAL_KIND_INDEX,
  proposalKindFromIndex,
  type ProposalKindName,
} from "./council-data";

const UINT64_MAX = (1n << 64n) - 1n;

export class CouncilWrongChainError extends Error {
  constructor() {
    super(
      "Switch to BNB Smart Chain Testnet, chain 97, before sending this transaction.",
    );
    this.name = "CouncilWrongChainError";
  }
}

export class CouncilTransactionRevertedError extends Error {
  constructor() {
    super(
      "The council transaction reverted on-chain. Refresh the proposal list and check the target before trying again.",
    );
    this.name = "CouncilTransactionRevertedError";
  }
}

export function assertCouncilWriteChain(
  chainId: number | undefined,
): asserts chainId is typeof BSC_TESTNET_ID {
  if (chainId !== BSC_TESTNET_ID) {
    throw new CouncilWrongChainError();
  }
}

async function confirmCouncilTransaction(config: Config, hash: Hash) {
  const receipt = await waitForTransactionReceipt(config, {
    hash,
    chainId: BSC_TESTNET_ID,
  });
  if (receipt.status !== "success") {
    throw new CouncilTransactionRevertedError();
  }
  return receipt;
}

export type ProposalCreatedEvent = {
  proposalId: bigint;
  kind: ProposalKindName;
  target: bigint;
  proposer: Address;
};

export function parseCouncilProposalCreated(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): ProposalCreatedEvent | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: councilAbi,
      eventName: "ProposalCreated",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "ProposalCreated") continue;
      const args = entry.args as {
        proposalId?: unknown;
        kind?: unknown;
        target?: unknown;
        proposer?: unknown;
      };
      const kind = proposalKindFromIndex(args.kind);
      if (
        typeof args.proposalId !== "bigint" ||
        typeof args.target !== "bigint" ||
        typeof args.proposer !== "string" ||
        !kind
      ) {
        continue;
      }
      return {
        proposalId: args.proposalId,
        kind,
        target: args.target,
        proposer: args.proposer as Address,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function parseCouncilProposalExecuted(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): bigint[] {
  if (!logs || logs.length === 0) return [];
  try {
    const parsed = parseEventLogs({
      abi: councilAbi,
      eventName: "ProposalExecuted",
      logs,
    });
    const ids: bigint[] = [];
    for (const entry of parsed) {
      if (entry.eventName !== "ProposalExecuted") continue;
      const proposalId = (entry.args as { proposalId?: unknown }).proposalId;
      if (typeof proposalId === "bigint") ids.push(proposalId);
    }
    return ids;
  } catch {
    return [];
  }
}

export function validateTransferTarget(input: string): {
  target: bigint | null;
  error: string | null;
} {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { target: null, error: "Enter a transfer id." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { target: null, error: "Enter a whole-number transfer id." };
  }
  let target: bigint;
  try {
    target = BigInt(trimmed);
  } catch {
    return { target: null, error: "Enter a whole-number transfer id." };
  }
  if (target <= 0n) {
    return { target: null, error: "Enter a transfer id greater than zero." };
  }
  if (target > UINT64_MAX) {
    return {
      target: null,
      error: "Transfer id must fit in the token's 64-bit range.",
    };
  }
  return { target, error: null };
}

export function validateUnwrapTarget(requestId: string): {
  target: bigint | null;
  error: string | null;
} {
  const trimmed = requestId.trim();
  if (trimmed === "") {
    return { target: null, error: "Select a pending unwrap request." };
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
    return { target: null, error: "Select a valid unwrap request id." };
  }
  return { target: BigInt(trimmed), error: null };
}

export async function proposeCouncilAction({
  config,
  chainId,
  councilAddress,
  kind,
  target,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  councilAddress: Address;
  kind: ProposalKindName;
  target: bigint;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; proposal: ProposalCreatedEvent | null }> {
  assertCouncilWriteChain(chainId);
  const hash = await writeContract(config, {
    address: councilAddress,
    abi: councilAbi,
    functionName: "propose",
    args: [PROPOSAL_KIND_INDEX[kind], target],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  const receipt = await confirmCouncilTransaction(config, hash);
  return { hash, proposal: parseCouncilProposalCreated(receipt.logs) };
}

export async function approveCouncilProposal({
  config,
  chainId,
  councilAddress,
  proposalId,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  councilAddress: Address;
  proposalId: bigint;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; executed: boolean }> {
  assertCouncilWriteChain(chainId);
  const hash = await writeContract(config, {
    address: councilAddress,
    abi: councilAbi,
    functionName: "approve",
    args: [proposalId],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  const receipt = await confirmCouncilTransaction(config, hash);
  const executedIds = parseCouncilProposalExecuted(receipt.logs);
  return {
    hash,
    executed: executedIds.some((id) => id === proposalId),
  };
}

function errorTexts(error: unknown): string[] {
  const texts: string[] = [];
  const seen = new Set<unknown>();

  function visit(node: unknown, depth: number) {
    if (depth > 6 || node === null || node === undefined || seen.has(node)) {
      return;
    }
    if (typeof node === "string") {
      texts.push(node.toLowerCase());
      return;
    }
    if (typeof node !== "object") return;
    seen.add(node);
    const record = node as Record<string, unknown>;
    for (const key of [
      "message",
      "name",
      "code",
      "data",
      "raw",
      "selector",
      "shortMessage",
      "reason",
      "errorName",
      "signature",
      "details",
    ]) {
      const value = record[key];
      if (typeof value === "string") texts.push(value.toLowerCase());
    }
    for (const key of ["cause", "error", "info", "data", "originalError"]) {
      visit(record[key], depth + 1);
    }
  }

  visit(error, 0);
  return texts;
}

const ERROR_SELECTORS: Record<string, string> = {
  NotMember: toFunctionSelector("NotMember(address)"),
  AlreadyApproved: toFunctionSelector("AlreadyApproved(uint256,address)"),
  ProposalClosed: toFunctionSelector("ProposalClosed(uint256)"),
  CaseAlreadyOpen: toFunctionSelector("CaseAlreadyOpen(uint64)"),
  CaseAlreadyTraced: toFunctionSelector("CaseAlreadyTraced(uint256)"),
  CaseNotActive: toFunctionSelector("CaseNotActive(uint256)"),
  InvalidTarget: toFunctionSelector("InvalidTarget(uint256)"),
  ProposalNotFound: toFunctionSelector("ProposalNotFound(uint256)"),
  ThresholdNotMet: toFunctionSelector(
    "ThresholdNotMet(uint256,uint256,uint256)",
  ),
  TokenNotBound: toFunctionSelector("TokenNotBound()"),
  TokenAlreadyBound: toFunctionSelector("TokenAlreadyBound(address)"),
  UnknownTransfer: toFunctionSelector("UnknownTransfer(uint64)"),
  UnwrapNotFound: toFunctionSelector("UnwrapNotFound(bytes32)"),
  OnlyCouncil: toFunctionSelector("OnlyCouncil(address)"),
};

function hasCouncilError(error: unknown, name: keyof typeof ERROR_SELECTORS) {
  const selector = ERROR_SELECTORS[name].toLowerCase();
  return errorTexts(error).some(
    (text) => text.includes(name.toLowerCase()) || text.includes(selector),
  );
}

function errorCode(error: unknown): string | null {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
  ) {
    return (error as { code: string }).code;
  }
  return null;
}

function revertReason(error: unknown): string | null {
  const seen = new Set<unknown>();
  const texts: string[] = [];

  function visit(node: unknown, depth: number) {
    if (depth > 6 || node === null || node === undefined || seen.has(node)) {
      return;
    }
    if (typeof node === "string") {
      texts.push(node);
      return;
    }
    if (typeof node !== "object") return;
    seen.add(node);
    const record = node as Record<string, unknown>;
    for (const key of ["reason", "errorName", "shortMessage", "message"]) {
      const value = record[key];
      if (typeof value === "string") texts.push(value);
    }
    for (const key of ["cause", "error", "info", "data", "originalError"]) {
      visit(record[key], depth + 1);
    }
  }

  visit(error, 0);

  for (const text of texts) {
    const trimmed = text.trim();
    if (trimmed === "") continue;
    const patterns = [
      /execution reverted(?: with reason)?:\s*(.+)$/i,
      /reverted with reason string ['"](.+?)['"]/i,
      /reverted with custom error ['"]?([A-Za-z0-9_]+)['"]?/i,
      /reverted with panic code 0x[0-9a-f]+/i,
    ];
    for (const pattern of patterns) {
      const match = trimmed.match(pattern);
      const reason = match?.[1]?.trim();
      if (reason) return reason.slice(0, 140);
      if (pattern.test(trimmed)) {
        return "The contract rejected the call without a reason.";
      }
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed) && trimmed.length > 3) {
      const lower = trimmed.toLowerCase();
      if (
        lower !== "error" &&
        lower !== "revert" &&
        lower !== "object" &&
        lower !== "function"
      ) {
        return trimmed;
      }
    }
  }
  return null;
}

export function describeCouncilError(error: unknown): string {
  if (error instanceof CouncilWrongChainError) return error.message;
  if (error instanceof CouncilTransactionRevertedError) return error.message;
  if (hasCouncilError(error, "NotMember")) {
    return "Only council members can propose or approve.";
  }
  if (hasCouncilError(error, "AlreadyApproved")) {
    return "This council member already approved this proposal.";
  }
  if (hasCouncilError(error, "ProposalClosed")) {
    return "This proposal is already executed or closed. Refresh the proposal list.";
  }
  if (hasCouncilError(error, "CaseAlreadyOpen")) {
    return "A case is already open on this transfer. Select another transfer.";
  }
  if (hasCouncilError(error, "CaseAlreadyTraced")) {
    return "This case has started tracing and cannot be cleared.";
  }
  if (hasCouncilError(error, "CaseNotActive")) {
    return "This case is not active. Refresh the active case list.";
  }
  if (hasCouncilError(error, "InvalidTarget")) {
    return "Enter a valid transfer id that fits in 64 bits.";
  }
  if (hasCouncilError(error, "ProposalNotFound")) {
    return "Proposal not found on-chain. Refresh the proposal list.";
  }
  if (hasCouncilError(error, "ThresholdNotMet")) {
    return "This proposal does not have enough approvals to execute yet.";
  }
  if (hasCouncilError(error, "TokenNotBound")) {
    return "The council contract is not connected to the token contract yet.";
  }
  if (hasCouncilError(error, "TokenAlreadyBound")) {
    return "The council contract is already connected to a token contract.";
  }
  if (hasCouncilError(error, "UnknownTransfer")) {
    return "That transfer id does not exist on-chain. Check the transfer id.";
  }
  if (hasCouncilError(error, "UnwrapNotFound")) {
    return "That unwrap request is no longer pending. Refresh the pending list.";
  }
  if (hasCouncilError(error, "OnlyCouncil")) {
    return "Only the council contract can trigger that token action.";
  }
  const code = errorCode(error);
  if (code === "SIGNING_REJECTED" || code === "SIGNING_FAILED") {
    return "The wallet rejected the transaction.";
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (
      message.includes("user rejected") ||
      message.includes("user denied") ||
      message.includes("rejected the request")
    ) {
      return "The wallet rejected the transaction.";
    }
    if (message.includes("insufficient funds")) {
      return "The wallet does not have enough testnet BNB for gas.";
    }
  }
  if (errorTexts(error).some((text) => text.includes("revert"))) {
    const reason = revertReason(error);
    return reason
      ? `The transaction reverted on-chain: ${reason}.`
      : "The transaction reverted on-chain. Refresh the proposal list and check the target before trying again.";
  }
  return "The council transaction did not complete. Check your wallet and try again.";
}
