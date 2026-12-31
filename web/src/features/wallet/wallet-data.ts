import type { Address, Hex } from "viem";
import { getNodaTokenContract, getUsdcMockContract } from "@/lib/contracts";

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
