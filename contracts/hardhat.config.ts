import fhevmPlugin from "@fhevm/hardhat-plugin-v3";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  // The FHEVM plugin must be listed explicitly; importing it is not enough.
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    // FHE requires >=0.8.24 and OpenZeppelin Confidential Contracts >=0.8.27.
    version: "0.8.28",
    settings: {
      // NodaToken exceeds the 24 KiB EIP-170 limit without optimization.
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    // Local development network used by `npx hardhat node`.
    localhost: {
      type: "http",
      chainType: "l1",
      chainId: 31337,
      url: "http://127.0.0.1:8545",
    },
    // BNB Smart Chain testnet. Credentials come from the Hardhat keystore or environment.
    bscTestnet: {
      type: "http",
      chainType: "l1",
      chainId: 97,
      url: configVariable("BSC_TESTNET_RPC_URL"),
      accounts: [configVariable("BSC_TESTNET_PRIVATE_KEY")],
    },
  },
  verify: {
    etherscan: {
      apiKey: configVariable("ETHERSCAN_API_KEY"),
    },
  },
});
