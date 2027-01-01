import { getAddress, isAddress, type Address, type Hex } from "viem";

export type CleanProofEventArgs = {
  owner: Address;
  verifier: Address;
  clean: Hex;
};

export function isUsableCleanProofHandle(value: unknown): value is Hex {
  return (
    typeof value === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(value) &&
    !/^0x0+$/i.test(value)
  );
}

export function parseCleanProofEventArgs(
  args: unknown,
): CleanProofEventArgs | null {
  if (!args || typeof args !== "object") return null;
  const record = args as {
    owner?: unknown;
    verifier?: unknown;
    clean?: unknown;
  };
  if (
    typeof record.owner !== "string" ||
    typeof record.verifier !== "string" ||
    !isAddress(record.owner, { strict: false }) ||
    !isAddress(record.verifier, { strict: false }) ||
    !isUsableCleanProofHandle(record.clean)
  ) {
    return null;
  }
  return {
    owner: getAddress(record.owner.toLowerCase()),
    verifier: getAddress(record.verifier.toLowerCase()),
    clean: record.clean,
  };
}

export function decodeEncryptedBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") {
    if (value === 0n) return false;
    if (value === 1n) return true;
    return null;
  }
  if (typeof value === "number") {
    if (value === 0) return false;
    if (value === 1) return true;
    return null;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return null;
}
