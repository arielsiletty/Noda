import { network } from "hardhat";

type NetworkConnection = Awaited<ReturnType<typeof network.create>>;
type WalletClient = Awaited<ReturnType<NetworkConnection["viem"]["getWalletClients"]>>[number];
type PublicClient = Awaited<ReturnType<NetworkConnection["viem"]["getPublicClient"]>>;

export interface FixtureWallets {
  deployer: WalletClient;
  alice: WalletClient;
  bob: WalletClient;
  carol: WalletClient;
  councilMembers: readonly [WalletClient, WalletClient, WalletClient, WalletClient, WalletClient];
  exchange: WalletClient;
}

export interface FhevmFixture {
  viem: NetworkConnection["viem"];
  fhevm: NetworkConnection["fhevm"];
  networkHelpers: NetworkConnection["networkHelpers"];
  wallets: FixtureWallets;
  publicClient: PublicClient;
}

const REQUIRED_ACCOUNTS = 10;

/**
 * Creates a fresh Hardhat 3 network connection with the FHEVM mock stack and named test actors.
 *
 * Every call creates an isolated chain, so each test can use this fixture without shared state.
 */
export async function createFhevmFixture(): Promise<FhevmFixture> {
  const { viem, fhevm, networkHelpers } = await network.create();
  const walletClients = await viem.getWalletClients();

  if (walletClients.length < REQUIRED_ACCOUNTS) {
    throw new Error(
      `FHEVM fixture requires at least ${REQUIRED_ACCOUNTS} accounts, got ${walletClients.length}`,
    );
  }

  const [deployer, alice, bob, carol, council1, council2, council3, council4, council5, exchange] =
    walletClients;

  const wallets: FixtureWallets = {
    deployer,
    alice,
    bob,
    carol,
    councilMembers: [council1, council2, council3, council4, council5],
    exchange,
  };
  const publicClient = await viem.getPublicClient();

  // Isolated Hardhat chains start from the process initial date. On a long test run the chain clock can
  // fall behind wall-clock time, while the FHEVM mock signs decryption permits starting at wall-clock
  // time. Sync the next block to wall-clock time when needed so later decrypts do not reject permits.
  const latestBlock = await publicClient.getBlock();
  const wallClockTimestamp = BigInt(Math.floor(Date.now() / 1000));
  if (latestBlock.timestamp < wallClockTimestamp) {
    const request = publicClient.request as unknown as (args: {
      method: string;
      params?: unknown[];
    }) => Promise<unknown>;
    await request({
      method: "evm_setNextBlockTimestamp",
      params: [Number(wallClockTimestamp)],
    });
  }

  return { viem, fhevm, networkHelpers, wallets, publicClient };
}
