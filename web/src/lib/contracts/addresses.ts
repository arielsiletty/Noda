import { isAddress, zeroAddress, type Address } from "viem";
import deployment from "@/config/deployments/bscTestnet.json";

export const CONTRACT_ADDRESS_KEYS = [
  "usdcMock",
  "nodaToken",
  "council",
  "quarantine",
] as const;

export type ContractAddressKey = (typeof CONTRACT_ADDRESS_KEYS)[number];

export type ContractAddresses = Record<ContractAddressKey, Address>;

export const CONTRACT_LABELS: Record<ContractAddressKey, string> = {
  usdcMock: "USDCMock",
  nodaToken: "NodaToken",
  council: "Council",
  quarantine: "Quarantine",
};

const rawDeployment = deployment as Partial<
  Record<ContractAddressKey, string>
> & {
  deploymentBlock?: unknown;
};

function toAddress(value: string | undefined): Address {
  if (typeof value === "string" && isAddress(value, { strict: false })) {
    return value as Address;
  }
  return zeroAddress;
}

function toDeploymentBlock(value: unknown): bigint | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = BigInt(value);
    return parsed > 0n ? parsed : null;
  }
  return null;
}

export const contractAddresses: ContractAddresses = {
  usdcMock: toAddress(rawDeployment.usdcMock),
  nodaToken: toAddress(rawDeployment.nodaToken),
  council: toAddress(rawDeployment.council),
  quarantine: toAddress(rawDeployment.quarantine),
};

export const deploymentStartBlock = toDeploymentBlock(
  rawDeployment.deploymentBlock,
);

export function isConfiguredAddress(
  address: string | undefined,
): address is Address {
  return (
    typeof address === "string" &&
    isAddress(address, { strict: false }) &&
    address.toLowerCase() !== zeroAddress
  );
}

export function getMissingContractKeys(
  addresses: ContractAddresses = contractAddresses,
): ContractAddressKey[] {
  return CONTRACT_ADDRESS_KEYS.filter(
    (key) => !isConfiguredAddress(addresses[key]),
  );
}

export const contractsConfigured = getMissingContractKeys().length === 0;

export class ContractsNotConfiguredError extends Error {
  readonly missing: ContractAddressKey[];

  constructor(missing: ContractAddressKey[]) {
    super(
      `Contracts not configured for chain 97: ${missing
        .map((key) => CONTRACT_LABELS[key])
        .join(", ")}.`,
    );
    this.name = "ContractsNotConfiguredError";
    this.missing = missing;
  }
}

export function requireContractAddress(key: ContractAddressKey): Address {
  const address = contractAddresses[key];
  if (!isConfiguredAddress(address)) {
    throw new ContractsNotConfiguredError([key]);
  }
  return address;
}
