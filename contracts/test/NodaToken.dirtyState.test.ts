import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { zeroHash } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

async function deployDirtyHarness() {
  const fixture = await createFhevmFixture();
  const { viem, wallets } = fixture;
  const usdcMock = await deployUSDCMock(viem, { account: wallets.deployer });
  const token = await viem.deployContract(
    "NodaTokenDirtyHarness",
    [
      usdcMock.address,
      wallets.councilMembers[0].account.address,
      wallets.carol.account.address,
      UNWRAP_DELAY,
    ],
    { client: { wallet: wallets.deployer } },
  );

  return { ...fixture, token };
}

describe("NodaToken encrypted dirty state", () => {
  it("lazily initializes fresh wallets to encrypted zero without replacing existing handles", async () => {
    const { fhevm, wallets, token } = await deployDirtyHarness();
    const { alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;

    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    assert.equal(await token.read.readDirty([aliceAddress]), zeroHash);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, aliceAddress]), false);

    await token.write.dirtyOf([aliceAddress], { account: alice.account });

    const aliceHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(aliceHandle, zeroHash);
    assert.equal(await token.read.readDirty([aliceAddress]), aliceHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: aliceHandle }), 0n);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, token.address]), true);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, aliceAddress]), false);

    await token.write.dirtyOf([aliceAddress], { account: bob.account });

    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), aliceHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: aliceHandle }), 0n);

    assert.equal(await token.read.dirtyHandleOf([bobAddress]), zeroHash);
    await token.write.dirtyOf([bobAddress], { account: bob.account });

    const bobHandle = await token.read.dirtyHandleOf([bobAddress]);
    assert.notEqual(bobHandle, zeroHash);
    assert.notEqual(bobHandle, aliceHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: bobHandle }), 0n);
    assert.equal(await token.read.isDirtyAllowedFor([bobAddress, token.address]), true);
    assert.equal(await token.read.isDirtyAllowedFor([bobAddress, bobAddress]), false);
  });

  it("stores values via _setDirty, grants only allowThis, and updates on a second write", async () => {
    const { fhevm, wallets, token } = await deployDirtyHarness();
    const { deployer, alice, bob, carol, exchange, councilMembers } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;

    const firstInput = await encryptUint64(fhevm, {
      value: 123_456n,
      contractAddress: token.address,
      userAddress: aliceAddress,
    });
    await token.write.setDirty([aliceAddress, firstInput.externalEuint64, firstInput.inputProof], {
      account: alice.account,
    });

    const firstHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(firstHandle, zeroHash);
    assert.equal(await token.read.readDirty([aliceAddress]), firstHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: firstHandle }), 123_456n);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, token.address]), true);

    for (const wallet of [alice, bob, deployer, carol, exchange, ...councilMembers]) {
      assert.equal(
        await token.read.isDirtyAllowedFor([aliceAddress, wallet.account.address]),
        false,
      );
    }

    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: firstHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
    );

    assert.equal(await token.read.dirtyHandleOf([bobAddress]), zeroHash);

    const secondInput = await encryptUint64(fhevm, {
      value: 654_321n,
      contractAddress: token.address,
      userAddress: aliceAddress,
    });
    await token.write.setDirty(
      [aliceAddress, secondInput.externalEuint64, secondInput.inputProof],
      { account: alice.account },
    );

    const secondHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(secondHandle, zeroHash);
    assert.equal(await token.read.readDirty([aliceAddress]), secondHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: secondHandle }), 654_321n);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, token.address]), true);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, aliceAddress]), false);

    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: secondHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
    );

    await token.write.dirtyOf([bobAddress], { account: bob.account });
    const bobHandle = await token.read.dirtyHandleOf([bobAddress]);
    assert.notEqual(bobHandle, zeroHash);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: bobHandle }), 0n);

    const bobInput = await encryptUint64(fhevm, {
      value: 42n,
      contractAddress: token.address,
      userAddress: bobAddress,
    });
    await token.write.setDirty([bobAddress, bobInput.externalEuint64, bobInput.inputProof], {
      account: bob.account,
    });
    const bobUpdatedHandle = await token.read.dirtyHandleOf([bobAddress]);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: bobUpdatedHandle }), 42n);

    await token.write.dirtyOf([bobAddress], { account: bob.account });
    assert.equal(await token.read.dirtyHandleOf([bobAddress]), bobUpdatedHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: bobUpdatedHandle }), 42n);
  });
});
