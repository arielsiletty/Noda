import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, type Address } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

async function deployHarness() {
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

  return { ...fixture, usdcMock, token };
}

describe("NodaToken transfer log", () => {
  it("does not log mint, wrap, or burn paths", async () => {
    const { fhevm, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice } = wallets;

    await usdcMock.write.mint([alice.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);

    const unwrapInput = await encryptUint64(fhevm, {
      value: 100n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.unwrap(
      [
        alice.account.address,
        alice.account.address,
        unwrapInput.externalEuint64,
        unwrapInput.inputProof,
      ],
      { account: alice.account },
    );

    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([alice.account.address]),
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      900n,
    );
  });

  it("assigns monotonic ids, sender prevOut chains, lastOut tails, and ordered events", async () => {
    const { fhevm, publicClient, viem, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice, bob, carol } = wallets;

    for (const [wallet, amount] of [
      [alice, 1_000n],
      [bob, 500n],
      [carol, 100n],
    ] as const) {
      await usdcMock.write.mint([wallet.account.address, amount], { account: deployer.account });
      await usdcMock.write.approve([token.address, amount], { account: wallet.account });
      await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
    }

    const dirtyInput = await encryptUint64(fhevm, {
      value: 400n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.setDirty(
      [alice.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
      { account: alice.account },
    );

    type Step = {
      sender: typeof alice;
      to: Address;
      amount: bigint;
      expectedId: bigint;
      expectedPrevOut: bigint;
      expectedAmount: bigint;
      expectedDirty: bigint;
    };

    const steps: Step[] = [
      {
        sender: alice,
        to: bob.account.address,
        amount: 100n,
        expectedId: 1n,
        expectedPrevOut: 0n,
        expectedAmount: 100n,
        expectedDirty: 100n,
      },
      {
        sender: bob,
        to: carol.account.address,
        amount: 50n,
        expectedId: 2n,
        expectedPrevOut: 0n,
        expectedAmount: 50n,
        expectedDirty: 50n,
      },
      {
        sender: alice,
        to: carol.account.address,
        amount: 200n,
        expectedId: 3n,
        expectedPrevOut: 1n,
        expectedAmount: 200n,
        expectedDirty: 200n,
      },
      {
        sender: bob,
        to: alice.account.address,
        amount: 25n,
        expectedId: 4n,
        expectedPrevOut: 2n,
        expectedAmount: 25n,
        expectedDirty: 25n,
      },
      {
        sender: alice,
        to: alice.account.address,
        amount: 10n,
        expectedId: 5n,
        expectedPrevOut: 3n,
        expectedAmount: 10n,
        expectedDirty: 10n,
      },
      {
        sender: carol,
        to: bob.account.address,
        amount: 0n,
        expectedId: 6n,
        expectedPrevOut: 0n,
        expectedAmount: 0n,
        expectedDirty: 0n,
      },
      {
        sender: bob,
        to: alice.account.address,
        amount: 1_000_000n,
        expectedId: 7n,
        expectedPrevOut: 4n,
        expectedAmount: 0n,
        expectedDirty: 0n,
      },
    ];

    for (const step of steps) {
      const input = await encryptUint64(fhevm, {
        value: step.amount,
        contractAddress: token.address,
        userAddress: step.sender.account.address,
      });
      const txHash = await token.write.confidentialTransfer(
        [step.to, input.externalEuint64, input.inputProof],
        { account: step.sender.account },
      );

      await viem.assertions.emitWithArgs(txHash, token, "Logged", [
        step.expectedId,
        step.sender.account.address,
        step.to,
      ]);

      assert.equal(await token.read.transferCount(), step.expectedId);
      assert.equal(await token.read.lastOut([step.sender.account.address]), step.expectedId);

      const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([
        step.expectedId,
      ]);
      assert.equal(getAddress(from), getAddress(step.sender.account.address));
      assert.equal(getAddress(to), getAddress(step.to));
      assert.equal(prevOut, step.expectedPrevOut);
      assert.equal(
        await fhevm.cleartextDb.readUint64({ euint64: amountHandle as `0x${string}` }),
        step.expectedAmount,
      );
      assert.equal(
        await fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as `0x${string}` }),
        step.expectedDirty,
      );
    }

    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Logged",
      fromBlock: 0n,
    });
    assert.equal(events.length, steps.length);
    for (const [index, event] of events.entries()) {
      const step = steps[index];
      assert.ok(step);
      assert.equal(event.args.transferId, step.expectedId);
      assert.ok(event.args.from);
      assert.ok(event.args.to);
      assert.equal(getAddress(event.args.from), getAddress(step.sender.account.address));
      assert.equal(getAddress(event.args.to), getAddress(step.to));
    }

    // Wrap and unwrap after logged transfers must not advance ids or sender tails.
    await usdcMock.write.mint([alice.account.address, 100n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 100n], { account: alice.account });
    await token.write.wrap([alice.account.address, 100n], { account: alice.account });

    const burnInput = await encryptUint64(fhevm, {
      value: 50n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.unwrap(
      [
        alice.account.address,
        alice.account.address,
        burnInput.externalEuint64,
        burnInput.inputProof,
      ],
      { account: alice.account },
    );

    assert.equal(await token.read.transferCount(), 7n);
    assert.equal(await token.read.lastOut([alice.account.address]), 5n);
    assert.equal(await token.read.lastOut([bob.account.address]), 7n);
    assert.equal(await token.read.lastOut([carol.account.address]), 6n);
  });

  it("exposes moved amounts only to transfer parties and never exposes dirty handles", async () => {
    const { fhevm, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice, bob, carol } = wallets;

    await usdcMock.write.mint([alice.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    const dirtyInput = await encryptUint64(fhevm, {
      value: 400n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.setDirty(
      [alice.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
      { account: alice.account },
    );

    const transferInput = await encryptUint64(fhevm, {
      value: 300n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.confidentialTransfer(
      [bob.account.address, transferInput.externalEuint64, transferInput.inputProof],
      { account: alice.account },
    );

    const [, , , amountHandle, dirtyHandle] = await token.read.getTransfer([1n]);
    assert.notEqual(amountHandle, dirtyHandle);

    // ERC-7984 grants the moved amount to sender and recipient, but not to third parties.
    for (const party of [alice, bob]) {
      assert.equal(
        await decryptUint64(fhevm, {
          euint64: amountHandle as `0x${string}`,
          contractAddress: token.address,
          userAddress: party.account.address,
        }),
        300n,
      );
    }
    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: amountHandle as `0x${string}`,
        contractAddress: token.address,
        userAddress: carol.account.address,
      }),
    );

    // The test cleartext database confirms the stored taint, while every non-token actor is denied ACL.
    assert.equal(
      await fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as `0x${string}` }),
      300n,
    );
    for (const party of [alice, bob, carol, deployer]) {
      await assert.rejects(
        decryptUint64(fhevm, {
          euint64: dirtyHandle as `0x${string}`,
          contractAddress: token.address,
          userAddress: party.account.address,
        }),
        `dirty log handle must not be decryptable by ${party.account.address}`,
      );
    }
  });

  it("does not log failed transfers or advance sender cursors", async () => {
    const { fhevm, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice, bob, carol } = wallets;

    await usdcMock.write.mint([alice.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    const input = await encryptUint64(fhevm, {
      value: 100n,
      contractAddress: token.address,
      userAddress: bob.account.address,
    });

    let reverted = false;
    try {
      await token.write.confidentialTransferFrom(
        [alice.account.address, carol.account.address, input.externalEuint64, input.inputProof],
        { account: bob.account },
      );
    } catch {
      reverted = true;
    }
    assert.ok(reverted, "transferFrom without operator approval must revert");
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);
  });
});
