import type { Address, Hash, Hex, Log } from "viem";
import {
  getAddress,
  isAddress,
  parseEventLogs,
  parseUnits,
  toFunctionSelector,
  zeroAddress,
} from "viem";
import type { Config } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { BSC_TESTNET_ID, nodaTokenAbi, usdcMockAbi } from "@/lib/contracts";
import { USDC_DECIMALS } from "@/lib/format";

export const FAUCET_AMOUNT = 1_000n * 1_000_000n;

export type TransferStage = "encrypting" | "confirming" | "pending";

export type RecipientValidation = {
  address: Address | null;
  error: string | null;
};

export type TransferAmountValidation = {
  amount: bigint | null;
  error: string | null;
  balanceWarning: string | null;
};

export class WrongChainWriteError extends Error {
  constructor() {
    super(
      "Switch to BNB Smart Chain Testnet, chain 97, before sending this transaction.",
    );
    this.name = "WrongChainWriteError";
  }
}

export class TransactionRevertedError extends Error {
  constructor() {
    super("The transaction reverted on-chain. Check the amount and try again.");
    this.name = "TransactionRevertedError";
  }
}

export class TransferEncryptionError extends Error {
  constructor() {
    super("The browser could not encrypt the amount. Try again.");
    this.name = "TransferEncryptionError";
  }
}

const INVALID_RECEIVER_SELECTOR = toFunctionSelector(
  "ERC7984InvalidReceiver(address)",
).toLowerCase();

export function assertWriteChain(
  chainId: number | undefined,
): asserts chainId is typeof BSC_TESTNET_ID {
  if (chainId !== BSC_TESTNET_ID) {
    throw new WrongChainWriteError();
  }
}

async function confirmTransaction(config: Config, hash: Hash) {
  const receipt = await waitForTransactionReceipt(config, {
    hash,
    chainId: BSC_TESTNET_ID,
  });
  if (receipt.status !== "success") {
    throw new TransactionRevertedError();
  }
  return receipt;
}

export async function mintFaucetUsdc({
  config,
  chainId,
  usdcAddress,
  account,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  usdcAddress: Address;
  account: Address;
  onSubmitted?: (hash: Hash) => void;
}): Promise<Hash> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: usdcAddress,
    abi: usdcMockAbi,
    functionName: "mint",
    args: [account, FAUCET_AMOUNT],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  await confirmTransaction(config, hash);
  return hash;
}

export async function approveUsdcForWrap({
  config,
  chainId,
  usdcAddress,
  spender,
  amount,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  usdcAddress: Address;
  spender: Address;
  amount: bigint;
  onSubmitted?: (hash: Hash) => void;
}): Promise<Hash> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: usdcAddress,
    abi: usdcMockAbi,
    functionName: "approve",
    args: [spender, amount],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  await confirmTransaction(config, hash);
  return hash;
}

export async function wrapUsdc({
  config,
  chainId,
  tokenAddress,
  account,
  amount,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  account: Address;
  amount: bigint;
  onSubmitted?: (hash: Hash) => void;
}): Promise<Hash> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "wrap",
    args: [account, amount],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  await confirmTransaction(config, hash);
  return hash;
}

function parseLoggedTransferId(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): bigint | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: nodaTokenAbi,
      eventName: "Logged",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "Logged") continue;
      const transferId = (entry.args as { transferId?: unknown }).transferId;
      return typeof transferId === "bigint" ? transferId : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function sendConfidentialTransfer({
  config,
  chainId,
  tokenAddress,
  to,
  encryptedAmount,
  inputProof,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  to: Address;
  encryptedAmount: Hex;
  inputProof: Hex;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; transferId: bigint | null }> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "confidentialTransfer",
    args: [to, encryptedAmount, inputProof],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  const receipt = await confirmTransaction(config, hash);
  return { hash, transferId: parseLoggedTransferId(receipt.logs) };
}

export function validateTransferRecipient(
  input: string,
  tokenAddress: Address,
): RecipientValidation {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { address: null, error: "Enter a recipient address." };
  }
  if (!isAddress(trimmed, { strict: false })) {
    return { address: null, error: "Enter a valid wallet address." };
  }
  const address = getAddress(trimmed);
  if (address.toLowerCase() === zeroAddress) {
    return {
      address: null,
      error: "Enter a recipient address other than zero.",
    };
  }
  if (address.toLowerCase() === tokenAddress.toLowerCase()) {
    return {
      address: null,
      error: "The token contract cannot receive confidential transfers.",
    };
  }
  return { address, error: null };
}

export function validateTransferAmount(
  input: string,
  revealedBalance: bigint | null,
  decimals = USDC_DECIMALS,
): TransferAmountValidation {
  const trimmed = input.trim();
  if (trimmed === "") {
    return {
      amount: null,
      error: "Enter an amount to send.",
      balanceWarning: null,
    };
  }
  if (trimmed.startsWith("-")) {
    return {
      amount: null,
      error: "Enter an amount greater than zero.",
      balanceWarning: null,
    };
  }

  const fractional = trimmed.split(".")[1] ?? "";
  if (
    !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed) ||
    fractional.length > decimals
  ) {
    return {
      amount: null,
      error: `Enter a valid amount with up to ${decimals} decimals.`,
      balanceWarning: null,
    };
  }

  let amount: bigint;
  try {
    amount = parseUnits(trimmed, decimals);
  } catch {
    return {
      amount: null,
      error: `Enter a valid amount with up to ${decimals} decimals.`,
      balanceWarning: null,
    };
  }

  if (amount <= 0n) {
    return {
      amount: null,
      error: "Enter an amount greater than zero.",
      balanceWarning: null,
    };
  }
  if (amount > (1n << 64n) - 1n) {
    return {
      amount: null,
      error: "Enter an amount that fits the token's 64-bit range.",
      balanceWarning: null,
    };
  }

  const balanceWarning =
    revealedBalance !== null && amount > revealedBalance
      ? "This amount is more than your last revealed balance. If your balance is lower, the chain moves 0 instead of reverting. You can still send."
      : null;

  return { amount, error: null, balanceWarning };
}

export function validateWrapAmount(
  input: string,
  balance: bigint,
): { amount: bigint | null; error: string | null } {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { amount: null, error: "Enter an amount to wrap." };
  }
  if (trimmed.startsWith("-")) {
    return { amount: null, error: "Enter an amount greater than zero." };
  }

  const fractional = trimmed.split(".")[1] ?? "";
  if (
    !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed) ||
    fractional.length > USDC_DECIMALS
  ) {
    return {
      amount: null,
      error: "Enter a valid USDC amount with up to 6 decimals.",
    };
  }

  let amount: bigint;
  try {
    amount = parseUnits(trimmed, USDC_DECIMALS);
  } catch {
    return {
      amount: null,
      error: "Enter a valid USDC amount with up to 6 decimals.",
    };
  }

  if (amount <= 0n) {
    return { amount: null, error: "Enter an amount greater than zero." };
  }
  if (amount > balance) {
    return {
      amount: null,
      error: "Amount exceeds your public USDC balance.",
    };
  }
  return { amount, error: null };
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

function isInvalidReceiverError(error: unknown): boolean {
  return errorTexts(error).some(
    (text) =>
      text.includes("erc7984invalidreceiver") ||
      text.includes(INVALID_RECEIVER_SELECTOR),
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

export function describeWriteError(error: unknown): string {
  if (error instanceof WrongChainWriteError) return error.message;
  if (error instanceof TransactionRevertedError) return error.message;
  if (error instanceof TransferEncryptionError) return error.message;
  if (isInvalidReceiverError(error)) {
    return "That recipient cannot receive confidential transfers. Use a different wallet address.";
  }
  const code = errorCode(error);
  if (code === "SIGNING_REJECTED" || code === "SIGNING_FAILED") {
    return "The wallet rejected the transaction.";
  }
  if (code === "ENCRYPTION_FAILED" || code === "ENCRYPT_OFFLOAD_UNAVAILABLE") {
    return "The browser could not encrypt the amount. Try again.";
  }
  if (code === "RELAYER_REQUEST_FAILED" || code === "RPC_RATE_LIMITED") {
    return "The encryption service did not respond. Try again.";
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
    if (
      message.includes("encryption failed") ||
      message.includes("failed to encrypt")
    ) {
      return "The browser could not encrypt the amount. Try again.";
    }
    if (message.includes("revert")) {
      return "The transaction reverted on-chain. Check the amount and try again.";
    }
  }
  return "The transaction did not complete. Check your wallet and try again.";
}
