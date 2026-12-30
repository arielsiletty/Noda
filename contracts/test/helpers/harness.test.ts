import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, getContractAddress } from "viem";

import { deployFoundation } from "./deploy.js";
import { decryptBool, decryptUint64, encryptUint64 } from "./encryption.js";
import { createFhevmFixture } from "./fhevmFixture.js";

describe("FHEVM test harness", () => {
  it("creates named actors and a public client on an isolated chain", async () => {
    const { viem, fhevm, wallets, publicClient } = await createFhevmFixture();

    assert.ok(viem);
    assert.ok(fhevm);
    assert.equal(await publicClient.getChainId(), 31337);
    assert.equal(wallets.councilMembers.length, 5);

    const addresses = [
      wallets.deployer,
      wallets.alice,
      wallets.bob,
      wallets.carol,
      wallets.exchange,
      ...wallets.councilMembers,
    ].map((wallet) => wallet.account.address);
    assert.equal(new Set(addresses).size, 10);
  });

  it("deploys USDCMock deterministically and round-trips encrypted values", async () => {
    const { viem, fhevm, wallets, publicClient } = await createFhevmFixture();
    const deployer = wallets.deployer;
    const alice = wallets.alice;

    const deployerNonce = await publicClient.getTransactionCount({
      address: deployer.account.address,
    });
    const expectedAddress = getContractAddress({
      from: deployer.account.address,
      nonce: BigInt(deployerNonce),
    });

    const { usdcMock } = await deployFoundation(viem, { account: deployer });
    assert.equal(getAddress(usdcMock.address), expectedAddress);
    assert.equal(await usdcMock.read.decimals(), 6);

    const harness = await viem.deployContract("EncryptionHarness", [], {
      client: { wallet: deployer },
    });

    const encrypted = await encryptUint64(fhevm, {
      value: 123_456n,
      contractAddress: harness.address,
      userAddress: alice.account.address,
    });
    await harness.write.setUint64([encrypted.externalEuint64, encrypted.inputProof], {
      account: alice.account,
    });

    const clearUint64 = await decryptUint64(fhevm, {
      euint64: await harness.read.uint64Value(),
      contractAddress: harness.address,
      userAddress: alice.account.address,
    });
    assert.equal(clearUint64, 123_456n);

    await harness.write.setFlag([true], { account: alice.account });
    const clearFlag = await decryptBool(fhevm, {
      ebool: await harness.read.flagValue(),
      contractAddress: harness.address,
      userAddress: alice.account.address,
    });
    assert.equal(clearFlag, true);
  });
});
