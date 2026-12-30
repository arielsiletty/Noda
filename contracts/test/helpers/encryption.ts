import type { HardhatFhevmRuntimeEnvironment } from "@fhevm/hardhat-plugin-v3";

type FhevmEncryption = Pick<HardhatFhevmRuntimeEnvironment, "helpers">;

export interface EncryptedUint64Input {
  externalEuint64: `0x${string}`;
  inputProof: `0x${string}`;
}

export interface EncryptUint64Args {
  value: number | bigint;
  contractAddress: string;
  userAddress: string;
}

export interface DecryptUint64Args {
  euint64: `0x${string}`;
  contractAddress: string;
  userAddress: string;
}

export interface DecryptBoolArgs {
  ebool: `0x${string}`;
  contractAddress: string;
  userAddress: string;
}

/**
 * Encrypts a `uint64` input bound to the target contract and user.
 */
export async function encryptUint64(
  fhevm: FhevmEncryption,
  args: EncryptUint64Args,
): Promise<EncryptedUint64Input> {
  return fhevm.helpers.encryptUint64(args);
}

/**
 * User-decrypts an `euint64` handle. The contract must have granted ACL access to `userAddress`.
 */
export async function decryptUint64(
  fhevm: FhevmEncryption,
  args: DecryptUint64Args,
): Promise<bigint> {
  return fhevm.helpers.decryptUint64(args);
}

/**
 * User-decrypts an `ebool` handle. The contract must have granted ACL access to `userAddress`.
 */
export async function decryptBool(fhevm: FhevmEncryption, args: DecryptBoolArgs): Promise<boolean> {
  return fhevm.helpers.decryptBool(args);
}
