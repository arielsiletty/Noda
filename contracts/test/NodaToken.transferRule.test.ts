import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash } from "viem";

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

describe("NodaToken dirty-first transfer rule", () => {
  it("reproduces the PRD example: dirty sender sends part of its balance", async () => {
    const { fhevm, viem, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice: thief, bob: intermediary, carol } = wallets;

    await usdcMock.write.mint([thief.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: thief.account });
    await token.write.wrap([thief.account.address, 1_000n], { account: thief.account });

    await usdcMock.write.mint([intermediary.account.address, 500n], {
      account: deployer.account,
    });
    await usdcMock.write.approve([token.address, 500n], { account: intermediary.account });
    await token.write.wrap([intermediary.account.address, 500n], { account: intermediary.account });

    const dirtyInput = await encryptUint64(fhevm, {
      value: 1_000n,
      contractAddress: token.address,
      userAddress: thief.account.address,
    });
    await token.write.setDirty(
      [thief.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
      { account: thief.account },
    );

    const transferInput = await encryptUint64(fhevm, {
      value: 400n,
      contractAddress: token.address,
      userAddress: thief.account.address,
    });
    const txHash = await token.write.confidentialTransfer(
      [intermediary.account.address, transferInput.externalEuint64, transferInput.inputProof],
      { account: thief.account },
    );

    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([thief.account.address]),
        contractAddress: token.address,
        userAddress: thief.account.address,
      }),
      600n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([thief.account.address])) as `0x${string}`,
      }),
      600n,
    );
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([intermediary.account.address]),
        contractAddress: token.address,
        userAddress: intermediary.account.address,
      }),
      900n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([intermediary.account.address])) as `0x${string}`,
      }),
      400n,
    );

    assert.equal(await token.read.transferCount(), 1n);
    const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([1n]);
    assert.equal(getAddress(from), getAddress(thief.account.address));
    assert.equal(getAddress(to), getAddress(intermediary.account.address));
    assert.equal(prevOut, 0n);
    assert.equal(
      await fhevm.cleartextDb.readUint64({ euint64: amountHandle as `0x${string}` }),
      400n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as `0x${string}` }),
      400n,
    );

    await viem.assertions.emitWithArgs(txHash, token, "Logged", [
      1n,
      thief.account.address,
      intermediary.account.address,
    ]);

    const leakedDirtyHandle = await token.read.dirtyHandleOf([thief.account.address]);
    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: leakedDirtyHandle as `0x${string}`,
        contractAddress: token.address,
        userAddress: thief.account.address,
      }),
    );
    assert.equal(await token.read.isDirtyAllowedFor([thief.account.address, token.address]), true);
    assert.equal(
      await token.read.isDirtyAllowedFor([thief.account.address, thief.account.address]),
      false,
    );
    assert.equal(
      await token.read.isDirtyAllowedFor([carol.account.address, carol.account.address]),
      false,
    );
  });

  const cases = [
    {
      name: "clean sender to clean recipient",
      alice: [1_000n, 0n],
      bob: [500n, 0n],
      amount: 300n,
      expectedAlice: [700n, 0n],
      expectedBob: [800n, 0n],
      expectedMoved: [300n, 0n],
    },
    {
      name: "dirty sender to clean recipient with partial dirty",
      alice: [1_000n, 400n],
      bob: [500n, 0n],
      amount: 300n,
      expectedAlice: [700n, 100n],
      expectedBob: [800n, 300n],
      expectedMoved: [300n, 300n],
    },
    {
      name: "clean sender to dirty recipient",
      alice: [1_000n, 0n],
      bob: [500n, 500n],
      amount: 300n,
      expectedAlice: [700n, 0n],
      expectedBob: [800n, 500n],
      expectedMoved: [300n, 0n],
    },
    {
      name: "dirty sender to dirty recipient with partial dirty",
      alice: [1_000n, 600n],
      bob: [500n, 200n],
      amount: 400n,
      expectedAlice: [600n, 200n],
      expectedBob: [900n, 600n],
      expectedMoved: [400n, 400n],
    },
    {
      name: "sending more than dirty moves all dirty and remainder clean",
      alice: [1_000n, 300n],
      bob: [500n, 200n],
      amount: 400n,
      expectedAlice: [600n, 0n],
      expectedBob: [900n, 500n],
      expectedMoved: [400n, 300n],
    },
    {
      name: "small taint only taints the same small amount of recipient",
      alice: [1_000n, 1n],
      bob: [500n, 0n],
      amount: 100n,
      expectedAlice: [900n, 0n],
      expectedBob: [600n, 1n],
      expectedMoved: [100n, 1n],
    },
    {
      name: "over-balance transfer moves and taints nothing",
      alice: [1_000n, 600n],
      bob: [500n, 200n],
      amount: 1_500n,
      expectedAlice: [1_000n, 600n],
      expectedBob: [500n, 200n],
      expectedMoved: [0n, 0n],
    },
    {
      name: "zero transfer leaves balances and taint unchanged",
      alice: [1_000n, 600n],
      bob: [500n, 200n],
      amount: 0n,
      expectedAlice: [1_000n, 600n],
      expectedBob: [500n, 200n],
      expectedMoved: [0n, 0n],
    },
    {
      name: "self-transfer leaves dirty unchanged",
      alice: [1_000n, 600n],
      bob: [500n, 200n],
      amount: 400n,
      expectedAlice: [1_000n, 600n],
      expectedBob: [500n, 200n],
      expectedMoved: [400n, 400n],
      selfTransfer: true,
    },
  ];

  for (const testCase of cases) {
    it(testCase.name, async () => {
      const { fhevm, viem, wallets, usdcMock, token } = await deployHarness();
      const { deployer, alice, bob } = wallets;

      for (const [wallet, [balance, dirty]] of [
        [alice, testCase.alice],
        [bob, testCase.bob],
      ] as const) {
        if (balance > 0n) {
          await usdcMock.write.mint([wallet.account.address, balance], {
            account: deployer.account,
          });
          await usdcMock.write.approve([token.address, balance], { account: wallet.account });
          await token.write.wrap([wallet.account.address, balance], { account: wallet.account });
        }
        if (dirty > 0n) {
          const dirtyInput = await encryptUint64(fhevm, {
            value: dirty,
            contractAddress: token.address,
            userAddress: wallet.account.address,
          });
          await token.write.setDirty(
            [wallet.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
            { account: wallet.account },
          );
        }
      }

      const recipient = testCase.selfTransfer ? alice.account.address : bob.account.address;
      const transferInput = await encryptUint64(fhevm, {
        value: testCase.amount,
        contractAddress: token.address,
        userAddress: alice.account.address,
      });
      const txHash = await token.write.confidentialTransfer(
        [recipient, transferInput.externalEuint64, transferInput.inputProof],
        { account: alice.account },
      );

      for (const [wallet, expected] of [
        [alice, testCase.expectedAlice],
        [bob, testCase.expectedBob],
      ] as const) {
        const balanceHandle = await token.read.confidentialBalanceOf([wallet.account.address]);
        const balance =
          balanceHandle === zeroHash
            ? 0n
            : await decryptUint64(fhevm, {
                euint64: balanceHandle,
                contractAddress: token.address,
                userAddress: wallet.account.address,
              });
        assert.equal(balance, expected[0], `${wallet.account.address} balance`);

        const dirtyHandle = await token.read.dirtyHandleOf([wallet.account.address]);
        const dirty =
          dirtyHandle === zeroHash
            ? 0n
            : await fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as `0x${string}` });
        assert.equal(dirty, expected[1], `${wallet.account.address} dirty`);
        assert.ok(dirty <= balance, "dirty must never exceed balance");
      }

      assert.equal(await token.read.transferCount(), 1n);
      const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([1n]);
      assert.equal(getAddress(from), getAddress(alice.account.address));
      assert.equal(getAddress(to), getAddress(recipient));
      assert.equal(prevOut, 0n);
      assert.equal(
        await fhevm.cleartextDb.readUint64({ euint64: amountHandle as `0x${string}` }),
        testCase.expectedMoved[0],
      );
      assert.equal(
        await fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as `0x${string}` }),
        testCase.expectedMoved[1],
      );
      await viem.assertions.emitWithArgs(txHash, token, "Logged", [
        1n,
        alice.account.address,
        recipient,
      ]);
    });
  }

  it("supports the confidentialTransfer handle overload unchanged", async () => {
    const { fhevm, publicClient, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice, bob } = wallets;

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

    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    const lastEvent = events[events.length - 1];
    assert.ok(lastEvent);
    const wrappedHandle = lastEvent.args.amount;
    assert.ok(wrappedHandle);
    assert.notEqual(wrappedHandle, zeroHash);

    await token.write.confidentialTransfer([bob.account.address, wrappedHandle], {
      account: alice.account,
    });

    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([bob.account.address]),
        contractAddress: token.address,
        userAddress: bob.account.address,
      }),
      1_000n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([bob.account.address])) as `0x${string}`,
      }),
      400n,
    );
    assert.equal(await token.read.transferCount(), 1n);
    assert.equal(await token.read.lastOut([alice.account.address]), 1n);
  });

  it("supports operator transfers through input-proof and handle overloads unchanged", async () => {
    const { fhevm, publicClient, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice, bob, carol } = wallets;

    await usdcMock.write.mint([alice.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    const dirtyInput = await encryptUint64(fhevm, {
      value: 500n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.setDirty(
      [alice.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
      { account: alice.account },
    );

    const maxUntil = 2 ** 48 - 1;
    await token.write.setOperator([bob.account.address, maxUntil], { account: alice.account });

    const proofInput = await encryptUint64(fhevm, {
      value: 300n,
      contractAddress: token.address,
      userAddress: bob.account.address,
    });
    await token.write.confidentialTransferFrom(
      [
        alice.account.address,
        carol.account.address,
        proofInput.externalEuint64,
        proofInput.inputProof,
      ],
      { account: bob.account },
    );

    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([alice.account.address]),
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      700n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([alice.account.address])) as `0x${string}`,
      }),
      200n,
    );
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([carol.account.address]),
        contractAddress: token.address,
        userAddress: carol.account.address,
      }),
      300n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([carol.account.address])) as `0x${string}`,
      }),
      300n,
    );

    // Bob wraps a separate amount to obtain a handle that Bob is allowed to use.
    await usdcMock.write.mint([bob.account.address, 200n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 200n], { account: bob.account });
    await token.write.wrap([bob.account.address, 200n], { account: bob.account });

    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    const bobWrappedEvent = [...events]
      .reverse()
      .find(
        (event) =>
          event.args.to !== undefined &&
          getAddress(event.args.to) === getAddress(bob.account.address),
      );
    assert.ok(bobWrappedEvent, "expected bob wrap event");
    const bobHandle = bobWrappedEvent.args.amount;
    assert.ok(bobHandle, "expected bob wrapped amount handle");

    await token.write.confidentialTransferFrom(
      [alice.account.address, carol.account.address, bobHandle],
      {
        account: bob.account,
      },
    );

    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([alice.account.address]),
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      500n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([alice.account.address])) as `0x${string}`,
      }),
      0n,
    );
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([carol.account.address]),
        contractAddress: token.address,
        userAddress: carol.account.address,
      }),
      500n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([carol.account.address])) as `0x${string}`,
      }),
      500n,
    );
    assert.equal(await token.read.transferCount(), 2n);
    assert.equal(await token.read.lastOut([alice.account.address]), 2n);
  });

  it("guards burn paths so only clean funds can be unwrapped and dirty is never reduced", async () => {
    const { fhevm, publicClient, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice } = wallets;

    await usdcMock.write.mint([alice.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    const dirtyInput = await encryptUint64(fhevm, {
      value: 600n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.setDirty(
      [alice.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
      { account: alice.account },
    );

    // Requesting more than the 400 clean balance burns zero.
    const tooMuchInput = await encryptUint64(fhevm, {
      value: 500n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.unwrap(
      [
        alice.account.address,
        alice.account.address,
        tooMuchInput.externalEuint64,
        tooMuchInput.inputProof,
      ],
      { account: alice.account },
    );

    let events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "UnwrapRequested",
      fromBlock: 0n,
    });
    const deniedRequestId = events[events.length - 1].args.unwrapRequestId;
    assert.ok(deniedRequestId);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: deniedRequestId }), 0n);
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([alice.account.address]),
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      1_000n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([alice.account.address])) as `0x${string}`,
      }),
      600n,
    );

    // Requesting exactly the 400 clean balance succeeds without touching dirty.
    const cleanInput = await encryptUint64(fhevm, {
      value: 400n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.unwrap(
      [
        alice.account.address,
        alice.account.address,
        cleanInput.externalEuint64,
        cleanInput.inputProof,
      ],
      { account: alice.account },
    );

    events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "UnwrapRequested",
      fromBlock: 0n,
    });
    const allowedRequestId = events[events.length - 1].args.unwrapRequestId;
    assert.ok(allowedRequestId);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: allowedRequestId }), 400n);
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([alice.account.address]),
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      600n,
    );
    assert.equal(
      await fhevm.cleartextDb.readUint64({
        euint64: (await token.read.dirtyHandleOf([alice.account.address])) as `0x${string}`,
      }),
      600n,
    );
    assert.equal(await token.read.transferCount(), 0n);
  });
});
