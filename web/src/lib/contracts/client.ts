import { createPublicClient, getContract, http, type Address } from "viem";
import { bscTestnet } from "viem/chains";
import { councilAbi } from "./abis/council";
import { nodaTokenAbi } from "./abis/nodaToken";
import { usdcMockAbi } from "./abis/usdcMock";
import { requireContractAddress } from "./addresses";

export const BSC_TESTNET_ID = 97 as const;
export const BSC_TESTNET_RPC_FALLBACK = "https://bsc-testnet.bnbchain.org";

export function getBscTestnetRpcUrl(): string {
  return (
    process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL || BSC_TESTNET_RPC_FALLBACK
  );
}

export const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: http(getBscTestnetRpcUrl()),
});

export function getNodaTokenContract(
  address: Address = requireContractAddress("nodaToken"),
) {
  return getContract({
    address,
    abi: nodaTokenAbi,
    client: publicClient,
  });
}

export function getCouncilContract(
  address: Address = requireContractAddress("council"),
) {
  return getContract({
    address,
    abi: councilAbi,
    client: publicClient,
  });
}

export function getUsdcMockContract(
  address: Address = requireContractAddress("usdcMock"),
) {
  return getContract({
    address,
    abi: usdcMockAbi,
    client: publicClient,
  });
}
