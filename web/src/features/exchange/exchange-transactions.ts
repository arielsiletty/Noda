import type { Address, Hash, Hex, Log } from "viem";
import { parseEventLogs, toFunctionSelector } from "viem";
import type { Config } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { BSC_TESTNET_ID, nodaTokenAbi } from "@/lib/contracts";

export class ScreeningWrongChainError extends Error {
  constructor() {
    super(
      "Switch to BNB Smart Chain Testnet, chain 97, before screening a deposit.",
    );
    this.name = "ScreeningWrongChainError";
  }
}

export class ScreeningTransactionRevertedError extends Error {
  constructor() {
    super(
      "The screening transaction reverted on-chain. Refresh the deposits and try again.",
    );
    this.name = "ScreeningTransactionRevertedError";
  }
}

export type ScreenedEvent = {
  txId: bigint;
  clean: Hex;
};

export function isScreeningHandle(handle: unknown): handle is Hex {
  return (
    typeof handle === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(handle) &&
    !/^0x0+$/i.test(handle)
  );
}

export function assertScreeningWriteChain(
  chainId: number | undefined,
): asserts chainId is typeof BSC_TESTNET_ID {
  if (chainId !== BSC_TESTNET_ID) {
    throw new ScreeningWrongChainError();
  }
}

export function parseScreenedEvent(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
  expectedTxId?: bigint,
): ScreenedEvent | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: nodaTokenAbi,
      eventName: "Screened",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "Screened") continue;
      const args = entry.args as { txId?: unknown; clean?: unknown };
      if (
        typeof args.txId !== "bigint" ||
        args.txId <= 0n ||
        !isScreeningHandle(args.clean)
      ) {
        continue;
      }
      if (expectedTxId !== undefined && args.txId !== expectedTxId) continue;
      return { txId: args.txId, clean: args.clean };
    }
  } catch {
    return null;
  }
  return null;
}

export async function screenTransfer({
  config,
  chainId,
  tokenAddress,
  txId,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  txId: bigint;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{
  hash: Hash;
  screened: ScreenedEvent | null;
  blockNumber: bigint;
}> {
  assertScreeningWriteChain(chainId);
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "screenTransfer",
    args: [txId],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  const receipt = await waitForTransactionReceipt(config, {
    hash,
    chainId: BSC_TESTNET_ID,
  });
  if (receipt.status !== "success") {
    throw new ScreeningTransactionRevertedError();
  }
  return {
    hash,
    screened: parseScreenedEvent(receipt.logs, txId),
    blockNumber: receipt.blockNumber,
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
  NotTransferRecipient: toFunctionSelector(
    "NotTransferRecipient(uint64,address)",
  ),
  UnknownTransfer: toFunctionSelector("UnknownTransfer(uint64)"),
};

function hasScreeningError(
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

export function describeScreeningError(error: unknown): string {
  if (error instanceof ScreeningWrongChainError) return error.message;
  if (error instanceof ScreeningTransactionRevertedError) return error.message;
  if (hasScreeningError(error, "NotTransferRecipient")) {
    return "Only the deposit recipient can screen this transfer. Connect the exchange wallet and try again.";
  }
  if (hasScreeningError(error, "UnknownTransfer")) {
    return "That transfer id does not exist on-chain. Refresh the deposits and try again.";
  }
  const code = errorCode(error);
  if (code === "SIGNING_REJECTED" || code === "SIGNING_FAILED") {
    return "The wallet rejected the screening transaction.";
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (
      message.includes("user rejected") ||
      message.includes("user denied") ||
      message.includes("rejected the request")
    ) {
      return "The wallet rejected the screening transaction.";
    }
    if (message.includes("insufficient funds")) {
      return "The wallet does not have enough testnet BNB for gas.";
    }
  }
  if (errorTexts(error).some((text) => text.includes("revert"))) {
    const reason = revertReason(error);
    return reason
      ? `The screening transaction reverted: ${reason}.`
      : "The screening transaction reverted on-chain. Refresh the deposits and try again.";
  }
  return "The screening transaction did not complete. Check your wallet and try again.";
}
