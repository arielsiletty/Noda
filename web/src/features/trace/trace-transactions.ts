import type { Address, Hash, Log } from "viem";
import { parseEventLogs, toFunctionSelector } from "viem";
import type { Config } from "wagmi";
import {
  simulateContract,
  waitForTransactionReceipt,
  writeContract,
} from "wagmi/actions";
import { BSC_TESTNET_ID, nodaTokenAbi } from "@/lib/contracts";

export class TraceWrongChainError extends Error {
  constructor() {
    super(
      "Switch to BNB Smart Chain Testnet, chain 97, before submitting a trace transaction.",
    );
    this.name = "TraceWrongChainError";
  }
}

export class TraceTransactionRevertedError extends Error {
  constructor() {
    super(
      "The trace transaction reverted on-chain. Refresh the candidate transfers before trying again.",
    );
    this.name = "TraceTransactionRevertedError";
  }
}

export function assertTraceWriteChain(
  chainId: number | undefined,
): asserts chainId is typeof BSC_TESTNET_ID {
  if (chainId !== BSC_TESTNET_ID) {
    throw new TraceWrongChainError();
  }
}

export type TracedEvent = {
  caseId: bigint;
  txId: bigint;
};

export function parseTracedEvent(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): TracedEvent | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: nodaTokenAbi,
      eventName: "Traced",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "Traced") continue;
      const args = entry.args as { caseId?: unknown; txId?: unknown };
      if (typeof args.caseId === "bigint" && typeof args.txId === "bigint") {
        return { caseId: args.caseId, txId: args.txId };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function traceTransfer({
  config,
  chainId,
  tokenAddress,
  caseId,
  txId,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  caseId: bigint;
  txId: bigint;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; traced: TracedEvent }> {
  assertTraceWriteChain(chainId);

  await simulateContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "trace",
    args: [caseId, txId],
    chainId: BSC_TESTNET_ID,
  });

  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "trace",
    args: [caseId, txId],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);

  const receipt = await waitForTransactionReceipt(config, {
    hash,
    chainId: BSC_TESTNET_ID,
  });
  if (receipt.status !== "success") {
    throw new TraceTransactionRevertedError();
  }
  const parsed = parseTracedEvent(receipt.logs);
  const traced =
    parsed && parsed.caseId === caseId && parsed.txId === txId
      ? parsed
      : { caseId, txId };
  return { hash, traced };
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
  CaseNotActive: toFunctionSelector("CaseNotActive(uint256)"),
  UnknownTransfer: toFunctionSelector("UnknownTransfer(uint64)"),
  AddressNotOnTrace: toFunctionSelector("AddressNotOnTrace(uint256,address)"),
  TraceOutOfOrder: toFunctionSelector("TraceOutOfOrder(uint64,uint64)"),
  TransferSkipped: toFunctionSelector("TransferSkipped(uint64,uint64)"),
  TransferAfterCaseOpen: toFunctionSelector(
    "TransferAfterCaseOpen(uint64,uint64)",
  ),
};

function hasTraceError(
  error: unknown,
  name: keyof typeof ERROR_SELECTORS,
): boolean {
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

export function describeTraceError(error: unknown): string {
  if (error instanceof TraceWrongChainError) return error.message;
  if (error instanceof TraceTransactionRevertedError) return error.message;
  if (hasTraceError(error, "CaseNotActive")) {
    return "This case is not active anymore. Refresh the case list before trying another trace.";
  }
  if (hasTraceError(error, "TransferAfterCaseOpen")) {
    return "This transfer was logged after the case opened and cannot be traced by this case. Refresh the candidate transfers.";
  }
  if (hasTraceError(error, "TransferSkipped")) {
    return "This transfer skips an earlier outgoing transfer from the same sender. Another keeper may have traced past it, or the earlier transfer must be traced first. Candidate transfers were refreshed.";
  }
  if (hasTraceError(error, "TraceOutOfOrder")) {
    return "This transfer is out of order because the sender's cursor already moved past it. Another keeper may have traced it already. Candidate transfers were refreshed.";
  }
  if (hasTraceError(error, "AddressNotOnTrace")) {
    return "The sender is no longer on this trace. Candidate transfers were refreshed.";
  }
  if (hasTraceError(error, "UnknownTransfer")) {
    return "That transfer id does not exist on-chain. Candidate transfers were refreshed.";
  }
  const code = errorCode(error);
  if (code === "SIGNING_REJECTED" || code === "SIGNING_FAILED") {
    return "The wallet rejected the trace transaction.";
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (
      message.includes("user rejected") ||
      message.includes("user denied") ||
      message.includes("rejected the request")
    ) {
      return "The wallet rejected the trace transaction.";
    }
    if (message.includes("insufficient funds")) {
      return "The wallet does not have enough testnet BNB for gas.";
    }
  }
  if (errorTexts(error).some((text) => text.includes("revert"))) {
    const reason = revertReason(error);
    return reason
      ? `The trace transaction reverted: ${reason}. Candidate transfers were refreshed.`
      : "The trace transaction reverted on-chain. Candidate transfers were refreshed before trying again.";
  }
  return "The trace transaction did not complete. Check your wallet and refresh the candidate transfers before trying again.";
}
