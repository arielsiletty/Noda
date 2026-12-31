import type { Address, Hash, Hex } from "viem";
import {
  getNodaTokenContract,
  getUsdcMockContract,
  nodaTokenAbi,
  publicClient,
} from "@/lib/contracts";

const INCOMING_TRANSFER_LOOKBACK_BLOCKS = 10_000n;
const INCOMING_LOG_CHUNK_BLOCKS = 5_000n;
const MAX_INCOMING_TRANSFERS = 20;

export type IncomingTransfer = {
  transferId: bigint;
  from: Address;
  to: Address;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hash;
};

export type WalletOverviewData = {
  name: string;
  symbol: string;
  decimals: number;
  rate: bigint;
  underlyingAddress: Address;
  underlyingSymbol: string;
  usdcBalance: bigint;
  usdcAllowance: bigint;
  balanceHandle: Hex;
  totalSupplyHandle: Hex;
};

export function isUsableHandle(
  handle: string | null | undefined,
): handle is Hex {
  return (
    typeof handle === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(handle) &&
    !/^0x0+$/i.test(handle)
  );
}

export async function readWalletOverview({
  account,
  tokenAddress,
}: {
  account: Address;
  tokenAddress: Address;
}): Promise<WalletOverviewData> {
  const token = getNodaTokenContract(tokenAddress);
  const [
    name,
    symbol,
    decimals,
    rate,
    underlyingAddress,
    balanceHandle,
    totalSupplyHandle,
  ] = await Promise.all([
    token.read.name(),
    token.read.symbol(),
    token.read.decimals(),
    token.read.rate(),
    token.read.underlying(),
    token.read.confidentialBalanceOf([account]),
    token.read.confidentialTotalSupply(),
  ]);

  const underlying = getUsdcMockContract(underlyingAddress);
  const [underlyingSymbol, usdcBalance, usdcAllowance] = await Promise.all([
    underlying.read.symbol(),
    underlying.read.balanceOf([account]),
    underlying.read.allowance([account, tokenAddress]),
  ]);

  return {
    name,
    symbol,
    decimals: Number(decimals),
    rate,
    underlyingAddress,
    underlyingSymbol,
    usdcBalance,
    usdcAllowance,
    balanceHandle,
    totalSupplyHandle,
  };
}

export async function readIncomingTransfers({
  account,
  tokenAddress,
  lookbackBlocks = INCOMING_TRANSFER_LOOKBACK_BLOCKS,
}: {
  account: Address;
  tokenAddress: Address;
  lookbackBlocks?: bigint;
}): Promise<IncomingTransfer[]> {
  const latest = await publicClient.getBlockNumber();
  const start = latest > lookbackBlocks ? latest - lookbackBlocks + 1n : 0n;
  const logs = [];

  for (
    let cursor = start;
    cursor <= latest;
    cursor += INCOMING_LOG_CHUNK_BLOCKS
  ) {
    const chunkEnd = cursor + INCOMING_LOG_CHUNK_BLOCKS - 1n;
    const toBlock = chunkEnd > latest ? latest : chunkEnd;
    const chunk = await publicClient.getContractEvents({
      address: tokenAddress,
      abi: nodaTokenAbi,
      eventName: "Logged",
      args: { to: account },
      fromBlock: cursor,
      toBlock,
    });
    logs.push(...chunk);
    if (toBlock >= latest) break;
  }

  const transfers: IncomingTransfer[] = [];
  for (const log of logs) {
    const args = log.args as
      { transferId?: unknown; from?: unknown; to?: unknown } | undefined;
    if (
      !args ||
      typeof args.transferId !== "bigint" ||
      typeof args.from !== "string" ||
      typeof args.to !== "string"
    ) {
      continue;
    }
    transfers.push({
      transferId: args.transferId,
      from: args.from as Address,
      to: args.to as Address,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      transactionHash: log.transactionHash,
    });
  }

  return transfers
    .sort((a, b) => {
      if (a.blockNumber === b.blockNumber) return b.logIndex - a.logIndex;
      return a.blockNumber > b.blockNumber ? -1 : 1;
    })
    .slice(0, MAX_INCOMING_TRANSFERS);
}
