import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getAddress, isAddress, maxUint256 } from "viem";

const DEPLOYMENT_FILE = fileURLToPath(
  new URL("../ignition/deployments/chain-31337/deployed_addresses.json", import.meta.url),
);

type DeploymentAddresses = Record<string, string>;

async function loadDeploymentAddresses(): Promise<DeploymentAddresses> {
  let raw: string;
  try {
    raw = await readFile(DEPLOYMENT_FILE, "utf8");
  } catch (error) {
    throw new Error(
      `Cannot read ${DEPLOYMENT_FILE}. Start the local node and run "npm run deploy:local" first.`,
      { cause: error },
    );
  }
  return JSON.parse(raw) as DeploymentAddresses;
}

function requireAddress(addresses: DeploymentAddresses, key: string): `0x${string}` {
  const value = addresses[key];
  if (value === undefined || !isAddress(value)) {
    throw new Error(`Deployment output is missing a valid address for ${key}.`);
  }
  return getAddress(value);
}

const addresses = await loadDeploymentAddresses();
const usdcMockAddress = requireAddress(addresses, "FoundationModule#USDCMock");
const spikeProbeAddress = requireAddress(addresses, "FoundationModule#SpikeProbe");

const { viem, fhevm } = await network.create("localhost");
const publicClient = await viem.getPublicClient();

const chainId = await publicClient.getChainId();
assert.equal(chainId, 31337, "localhost node must use chain ID 31337");
assert.equal(fhevm.isDevelopment, true, "FHEVM plugin must detect a development network");
assert.equal(fhevm.isCleartext, true, "FHEVM plugin must expose the cleartext mock stack");
assert.equal(fhevm.network.chainId, 31337);

const usdcMock = await viem.getContractAt("USDCMock", usdcMockAddress);
const spikeProbe = await viem.getContractAt("SpikeProbe", spikeProbeAddress);

const [name, symbol, decimals] = await Promise.all([
  usdcMock.read.name(),
  usdcMock.read.symbol(),
  usdcMock.read.decimals(),
]);
assert.equal(name, "USD Coin (Mock)");
assert.equal(symbol, "USDC");
assert.equal(decimals, 6);

assert.equal(await spikeProbe.read.rate(), 1n);
assert.equal(await spikeProbe.read.confidentialProtocolId(), maxUint256);
await fhevm.assertCoprocessorInitialized(spikeProbeAddress, "SpikeProbe");

console.log(`chainId: ${chainId}`);
console.log(`USDCMock: ${usdcMockAddress} -> name=${name}, symbol=${symbol}, decimals=${decimals}`);
console.log(`SpikeProbe: ${spikeProbeAddress} -> rate=1, confidentialProtocolId=${maxUint256}`);
console.log("Local node deploy smoke test passed.");
