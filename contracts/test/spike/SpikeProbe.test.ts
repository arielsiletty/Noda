import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createFhevmFixture } from "../helpers/fhevmFixture.js";

const WRAP_AMOUNT = 1_000_000n;
const DIRTY_SEED = 400_000n;
const TRANSFER_AMOUNT = 300_000n;

describe("SpikeProbe", () => {
  it("wraps and transfers encrypted balances", async () => {
    const { viem, fhevm, wallets } = await createFhevmFixture();
    const { deployer, alice, bob } = wallets;

    const underlying = await viem.deployContract("SpikeUnderlying");
    const probe = await viem.deployContract("SpikeProbe", [underlying.address]);
    const probeAddress = probe.address;

    assert.equal(await probe.read.decimals(), 6);
    assert.equal(await probe.read.rate(), 1n);

    await underlying.write.mint([alice.account.address, WRAP_AMOUNT], {
      account: deployer.account,
    });
    await underlying.write.approve([probeAddress, WRAP_AMOUNT], { account: alice.account });
    await probe.write.wrap([alice.account.address, WRAP_AMOUNT], { account: alice.account });

    const wrappedBalance = await fhevm.helpers.decryptUint64({
      euint64: await probe.read.confidentialBalanceOf([alice.account.address]),
      contractAddress: probeAddress,
      userAddress: alice.account.address,
    });
    assert.equal(wrappedBalance, WRAP_AMOUNT);

    const encryptedTransfer = await fhevm.helpers.encryptUint64({
      value: TRANSFER_AMOUNT,
      contractAddress: probeAddress,
      userAddress: alice.account.address,
    });
    await probe.write.confidentialTransfer(
      [bob.account.address, encryptedTransfer.externalEuint64, encryptedTransfer.inputProof],
      {
        account: alice.account,
      },
    );

    const aliceBalance = await fhevm.helpers.decryptUint64({
      euint64: await probe.read.confidentialBalanceOf([alice.account.address]),
      contractAddress: probeAddress,
      userAddress: alice.account.address,
    });
    const bobBalance = await fhevm.helpers.decryptUint64({
      euint64: await probe.read.confidentialBalanceOf([bob.account.address]),
      contractAddress: probeAddress,
      userAddress: bob.account.address,
    });

    assert.equal(aliceBalance, WRAP_AMOUNT - TRANSFER_AMOUNT);
    assert.equal(bobBalance, TRANSFER_AMOUNT);
  });

  it("moves dirty balance first and stores expected dirty cleartext", async () => {
    const { viem, fhevm, wallets } = await createFhevmFixture();
    const { deployer, alice, bob } = wallets;

    const underlying = await viem.deployContract("SpikeUnderlying");
    const probe = await viem.deployContract("SpikeProbe", [underlying.address]);
    const probeAddress = probe.address;

    await underlying.write.mint([alice.account.address, WRAP_AMOUNT], {
      account: deployer.account,
    });
    await underlying.write.approve([probeAddress, WRAP_AMOUNT], { account: alice.account });
    await probe.write.wrap([alice.account.address, WRAP_AMOUNT], { account: alice.account });

    const dirtySeed = await fhevm.helpers.encryptUint64({
      value: DIRTY_SEED,
      contractAddress: probeAddress,
      userAddress: alice.account.address,
    });
    await probe.write.seedDirty(
      [alice.account.address, dirtySeed.externalEuint64, dirtySeed.inputProof],
      {
        account: alice.account,
      },
    );

    const encryptedTransfer = await fhevm.helpers.encryptUint64({
      value: TRANSFER_AMOUNT,
      contractAddress: probeAddress,
      userAddress: alice.account.address,
    });
    const txHash = await probe.write.confidentialTransfer(
      [bob.account.address, encryptedTransfer.externalEuint64, encryptedTransfer.inputProof],
      { account: alice.account },
    );

    const aliceBalance = await fhevm.helpers.decryptUint64({
      euint64: await probe.read.confidentialBalanceOf([alice.account.address]),
      contractAddress: probeAddress,
      userAddress: alice.account.address,
    });
    const bobBalance = await fhevm.helpers.decryptUint64({
      euint64: await probe.read.confidentialBalanceOf([bob.account.address]),
      contractAddress: probeAddress,
      userAddress: bob.account.address,
    });
    const aliceDirty = await fhevm.cleartextDb.readUint64({
      euint64: await probe.read.dirtyOf([alice.account.address]),
    });
    const bobDirty = await fhevm.cleartextDb.readUint64({
      euint64: await probe.read.dirtyOf([bob.account.address]),
    });

    assert.equal(aliceBalance, WRAP_AMOUNT - TRANSFER_AMOUNT);
    assert.equal(bobBalance, TRANSFER_AMOUNT);
    assert.equal(aliceDirty, DIRTY_SEED - TRANSFER_AMOUNT);
    assert.equal(bobDirty, TRANSFER_AMOUNT);

    const hcu = await fhevm.computeTransactionHCU(txHash);
    assert.ok(hcu.globalHCU > 0, "probe transfer should report a positive HCU");
    console.log(
      `SpikeProbe transfer HCU: global=${hcu.globalHCU}, maxDepth=${hcu.maxHCUDepth}, handles=${Object.keys(hcu.HCUDepthByHandle).length}`,
    );
  });
});
