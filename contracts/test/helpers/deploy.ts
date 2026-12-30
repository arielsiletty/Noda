import type { network } from "hardhat";

type NetworkConnection = Awaited<ReturnType<typeof network.create>>;
type WalletClient = Awaited<ReturnType<NetworkConnection["viem"]["getWalletClients"]>>[number];

export interface DeployOptions {
  /** Wallet client used as the deployment sender. Defaults to the first Hardhat account. */
  account?: WalletClient;
}

/**
 * Deploys the mock USDC underlying token from a known account so test addresses are deterministic.
 */
export async function deployUSDCMock(viem: NetworkConnection["viem"], options: DeployOptions = {}) {
  const config = options.account ? { client: { wallet: options.account } } : undefined;
  return viem.deployContract("USDCMock", [], config);
}

/**
 * Deploys the contracts available at this stage of the project.
 *
 * The underlying `USDCMock` is deployed first from the chosen account. Once `Council` and
 * `NodaToken` exist (Tasks 02 and 04), they will be added here in a fixed order so tests keep
 * deterministic addresses.
 */
export async function deployFoundation(
  viem: NetworkConnection["viem"],
  options: DeployOptions = {},
) {
  const usdcMock = await deployUSDCMock(viem, options);
  return { usdcMock };
}
