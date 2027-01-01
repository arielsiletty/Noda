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
import { parseCleanProofEventArgs } from "@/lib/chain/clean-proof";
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

export class ReturnDirtyRevertedError extends Error {
  constructor() {
    super(
      "The Return dirty transaction reverted on-chain. Nothing was moved. Try again.",
    );
    this.name = "ReturnDirtyRevertedError";
  }
}

export class ProveCleanRevertedError extends Error {
  constructor() {
    super(
      "The Prove clean transaction reverted on-chain. Check the verifier address and try again.",
    );
    this.name = "ProveCleanRevertedError";
  }
}

export class InvalidVerifierError extends Error {
  constructor() {
    super("Enter a verifier address other than zero.");
    this.name = "InvalidVerifierError";
  }
}

export class TransferEncryptionError extends Error {
  constructor() {
    super("The browser could not encrypt the amount. Try again.");
    this.name = "TransferEncryptionError";
  }
}

export class UnwrapDecryptionError extends Error {
  constructor() {
    super("The relayer could not decrypt the unwrap amount. Try again.");
    this.name = "UnwrapDecryptionError";
  }
}

const INVALID_RECEIVER_SELECTOR = toFunctionSelector(
  "ERC7984InvalidReceiver(address)",
).toLowerCase();
const UNWRAP_HELD_SELECTOR = toFunctionSelector(
  "UnwrapHeld(bytes32)",
).toLowerCase();
const UNWRAP_NOT_YET_SELECTOR = toFunctionSelector(
  "UnwrapNotYetFinalizable(uint256)",
).toLowerCase();
const UNWRAP_NOT_FOUND_SELECTOR = toFunctionSelector(
  "UnwrapNotFound(bytes32)",
).toLowerCase();
const INVALID_UNWRAP_REQUEST_SELECTOR = toFunctionSelector(
  "InvalidUnwrapRequest(bytes32)",
).toLowerCase();
const INVALID_VERIFIER_SELECTOR =
  toFunctionSelector("InvalidVerifier()").toLowerCase();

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

export function parseUnwrapRequestedId(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): Hex | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: nodaTokenAbi,
      eventName: "UnwrapRequested",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "UnwrapRequested") continue;
      const requestId = (entry.args as { unwrapRequestId?: unknown })
        .unwrapRequestId;
      return typeof requestId === "string" &&
        /^0x[0-9a-fA-F]{64}$/.test(requestId)
        ? (requestId as Hex)
        : null;
    }
  } catch {
    return null;
  }
  return null;
}

export type DirtyReturnedEvent = {
  from: Address;
  quarantine: Address;
  transferId: bigint;
};

export function parseDirtyReturned(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): DirtyReturnedEvent | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: nodaTokenAbi,
      eventName: "DirtyReturned",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "DirtyReturned") continue;
      const args = entry.args as {
        from?: unknown;
        quarantine?: unknown;
        transferId?: unknown;
      };
      if (
        typeof args.from !== "string" ||
        typeof args.quarantine !== "string" ||
        typeof args.transferId !== "bigint" ||
        !isAddress(args.from, { strict: false }) ||
        !isAddress(args.quarantine, { strict: false })
      ) {
        continue;
      }
      return {
        from: getAddress(args.from),
        quarantine: getAddress(args.quarantine),
        transferId: args.transferId,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function returnDirty({
  config,
  chainId,
  tokenAddress,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; returned: DirtyReturnedEvent | null }> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "returnDirty",
    args: [],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  let receipt;
  try {
    receipt = await confirmTransaction(config, hash);
  } catch (error) {
    if (error instanceof TransactionRevertedError) {
      throw new ReturnDirtyRevertedError();
    }
    throw error;
  }
  return { hash, returned: parseDirtyReturned(receipt.logs) };
}

export type CleanProofEvent = {
  owner: Address;
  verifier: Address;
  clean: Hex;
};

export function parseCleanProof(
  logs:
    (Log | Parameters<typeof parseEventLogs>[0]["logs"][number])[] | undefined,
): CleanProofEvent | null {
  if (!logs || logs.length === 0) return null;
  try {
    const parsed = parseEventLogs({
      abi: nodaTokenAbi,
      eventName: "CleanProof",
      logs,
    });
    for (const entry of parsed) {
      if (entry.eventName !== "CleanProof") continue;
      const decoded = parseCleanProofEventArgs(entry.args);
      if (decoded) return decoded;
    }
  } catch {
    return null;
  }
  return null;
}

export function validateVerifierAddress(input: string): {
  address: Address | null;
  error: string | null;
} {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { address: null, error: "Enter a verifier address." };
  }
  if (!isAddress(trimmed, { strict: false })) {
    return { address: null, error: "Enter a valid wallet address." };
  }
  const address = getAddress(trimmed.toLowerCase());
  if (address.toLowerCase() === zeroAddress.toLowerCase()) {
    return {
      address: null,
      error: "Enter a verifier address other than zero.",
    };
  }
  return { address, error: null };
}

export async function proveClean({
  config,
  chainId,
  tokenAddress,
  verifier,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  verifier: Address;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; proof: CleanProofEvent | null }> {
  assertWriteChain(chainId);
  if (verifier.toLowerCase() === zeroAddress.toLowerCase()) {
    throw new InvalidVerifierError();
  }
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "proveClean",
    args: [verifier],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  let receipt;
  try {
    receipt = await confirmTransaction(config, hash);
  } catch (error) {
    if (error instanceof TransactionRevertedError) {
      throw new ProveCleanRevertedError();
    }
    throw error;
  }
  return { hash, proof: parseCleanProof(receipt.logs) };
}

export async function requestUnwrap({
  config,
  chainId,
  tokenAddress,
  account,
  encryptedAmount,
  inputProof,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  account: Address;
  encryptedAmount: Hex;
  inputProof: Hex;
  onSubmitted?: (hash: Hash) => void;
}): Promise<{ hash: Hash; requestId: Hex | null }> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "unwrap",
    args: [account, account, encryptedAmount, inputProof],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  const receipt = await confirmTransaction(config, hash);
  return { hash, requestId: parseUnwrapRequestedId(receipt.logs) };
}

export async function finalizeUnwrap({
  config,
  chainId,
  tokenAddress,
  requestId,
  clearAmount,
  decryptionProof,
  onSubmitted,
}: {
  config: Config;
  chainId: number | undefined;
  tokenAddress: Address;
  requestId: Hex;
  clearAmount: bigint;
  decryptionProof: Hex;
  onSubmitted?: (hash: Hash) => void;
}): Promise<Hash> {
  assertWriteChain(chainId);
  const hash = await writeContract(config, {
    address: tokenAddress,
    abi: nodaTokenAbi,
    functionName: "finalizeUnwrap",
    args: [requestId, clearAmount, decryptionProof],
    chainId: BSC_TESTNET_ID,
  });
  onSubmitted?.(hash);
  await confirmTransaction(config, hash);
  return hash;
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

export function validateUnwrapAmount(
  input: string,
  decimals = USDC_DECIMALS,
): { amount: bigint | null; error: string | null } {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { amount: null, error: "Enter an amount to unwrap." };
  }
  if (trimmed.startsWith("-")) {
    return { amount: null, error: "Enter an amount greater than zero." };
  }

  const fractional = trimmed.split(".")[1] ?? "";
  if (
    !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed) ||
    fractional.length > decimals
  ) {
    return {
      amount: null,
      error: `Enter a valid amount with up to ${decimals} decimals.`,
    };
  }

  let amount: bigint;
  try {
    amount = parseUnits(trimmed, decimals);
  } catch {
    return {
      amount: null,
      error: `Enter a valid amount with up to ${decimals} decimals.`,
    };
  }

  if (amount <= 0n) {
    return { amount: null, error: "Enter an amount greater than zero." };
  }
  if (amount > (1n << 64n) - 1n) {
    return {
      amount: null,
      error: "Enter an amount that fits the token's 64-bit range.",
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

function isInvalidVerifierError(error: unknown): boolean {
  return errorTexts(error).some(
    (text) =>
      text.includes("invalidverifier") ||
      text.includes(INVALID_VERIFIER_SELECTOR),
  );
}

function hasUnwrapError(error: unknown, name: string, selector: string) {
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

export function describeWriteError(
  error: unknown,
  context: "default" | "returnDirty" | "proveClean" = "default",
): string {
  if (error instanceof WrongChainWriteError) return error.message;
  if (error instanceof ReturnDirtyRevertedError) return error.message;
  if (error instanceof ProveCleanRevertedError) return error.message;
  if (error instanceof InvalidVerifierError) return error.message;
  if (error instanceof TransactionRevertedError) {
    if (context === "returnDirty") {
      return "The Return dirty transaction reverted on-chain. Nothing was moved. Try again.";
    }
    if (context === "proveClean") {
      return "The Prove clean transaction reverted on-chain. Check the verifier address and try again.";
    }
    return error.message;
  }
  if (error instanceof TransferEncryptionError) return error.message;
  if (error instanceof UnwrapDecryptionError) return error.message;
  if (isInvalidReceiverError(error)) {
    return "That recipient cannot receive confidential transfers. Use a different wallet address.";
  }
  if (isInvalidVerifierError(error)) {
    return "The contract rejected the verifier with InvalidVerifier: enter a non-zero verifier address.";
  }
  if (hasUnwrapError(error, "UnwrapHeld", UNWRAP_HELD_SELECTOR)) {
    return "The contract rejected this finalize with UnwrapHeld: the council placed this unwrap on hold. Wait for the council to release it, then try again.";
  }
  if (
    hasUnwrapError(error, "UnwrapNotYetFinalizable", UNWRAP_NOT_YET_SELECTOR)
  ) {
    return "The contract rejected this finalize with UnwrapNotYetFinalizable: the unlock time has not passed yet. Wait for the countdown, then try again.";
  }
  if (hasUnwrapError(error, "UnwrapNotFound", UNWRAP_NOT_FOUND_SELECTOR)) {
    return "The contract rejected this finalize with UnwrapNotFound: the request does not exist or was already finalized. Refresh the pending list before trying again.";
  }
  if (
    hasUnwrapError(
      error,
      "InvalidUnwrapRequest",
      INVALID_UNWRAP_REQUEST_SELECTOR,
    )
  ) {
    return "The contract rejected this finalize with InvalidUnwrapRequest: the request was not found or was already finalized. Refresh the pending list before trying again.";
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
      if (context === "returnDirty") {
        const reason = revertReason(error);
        return reason
          ? `The contract rejected Return dirty: ${reason}. Nothing was moved.`
          : "The Return dirty transaction reverted on-chain. Nothing was moved. Try again.";
      }
      if (context === "proveClean") {
        const reason = revertReason(error);
        return reason
          ? `The contract rejected Prove clean: ${reason}.`
          : "The Prove clean transaction reverted on-chain. Check the verifier address and try again.";
      }
      const reason = revertReason(error);
      return reason
        ? `The transaction reverted on-chain: ${reason}.`
        : "The transaction reverted on-chain. Check the amount and try again.";
    }
  }
  if (context === "returnDirty") {
    const reason = revertReason(error);
    if (reason) {
      return `The contract rejected Return dirty: ${reason}. Nothing was moved.`;
    }
    return "Return dirty did not complete. Check your wallet and try again.";
  }
  if (context === "proveClean") {
    const reason = revertReason(error);
    if (reason) {
      return `The contract rejected Prove clean: ${reason}.`;
    }
    return "Prove clean did not complete. Check your wallet and try again.";
  }
  return "The transaction did not complete. Check your wallet and try again.";
}
