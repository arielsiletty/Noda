import type { Address, Hash } from "viem";
import { parseUnits } from "viem";
import type { Config } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { BSC_TESTNET_ID, nodaTokenAbi, usdcMockAbi } from "@/lib/contracts";
import { USDC_DECIMALS } from "@/lib/format";

export const FAUCET_AMOUNT = 1_000n * 1_000_000n;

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

export function describeWriteError(error: unknown): string {
  if (error instanceof WrongChainWriteError) return error.message;
  if (error instanceof TransactionRevertedError) return error.message;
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
    if (message.includes("revert")) {
      return "The transaction reverted on-chain. Check the amount and try again.";
    }
  }
  return "The transaction did not complete. Check your wallet and try again.";
}
