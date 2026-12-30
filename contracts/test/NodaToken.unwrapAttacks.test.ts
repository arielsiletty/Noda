import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Address, type Hex } from "viem";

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

type Harness = Awaited<ReturnType<typeof deployHarness>>;
type Wallet = Harness["wallets"]["alice"];

async function wrapFor(harness: Harness, wallet: Wallet, amount: bigint) {
  const { usdcMock, token, wallets } = harness;
  await usdcMock.write.mint([wallet.account.address, amount], {
    account: wallets.deployer.account,
  });
  await usdcMock.write.approve([token.address, amount], { account: wallet.account });
  await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
}

async function setDirty(harness: Harness, wallet: Wallet, amount: bigint) {
  const { fhevm, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: wallet.account.address,
  });
  await token.write.setDirty([wallet.account.address, input.externalEuint64, input.inputProof], {
    account: wallet.account,
  });
}

async function readCleartext(harness: Harness, handle: Hex) {
  assert.notEqual(handle, zeroHash, "expected an initialized ciphertext handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

async function readBalance(harness: Harness, address: Address) {
  const handle = await harness.token.read.confidentialBalanceOf([address]);
  if (handle === zeroHash) {
    return 0n;
  }
  return decryptUint64(harness.fhevm, {
    euint64: handle,
    contractAddress: harness.token.address,
    userAddress: address,
  });
}

async function readDirty(harness: Harness, address: Address) {
  const handle = await harness.token.read.dirtyHandleOf([address]);
  if (handle === zeroHash) {
    return 0n;
  }
  return readCleartext(harness, handle as Hex);
}

async function readTotalSupply(harness: Harness) {
  const handle = await harness.token.read.confidentialTotalSupply();
  if (handle === zeroHash) {
    return 0n;
  }
  return readCleartext(harness, handle);
}

async function totalDirty(harness: Harness, addresses: readonly Address[]) {
  let total = 0n;
  for (const address of new Set(addresses)) {
    total += await readDirty(harness, address);
  }
  return total;
}

async function assertWalletState(
  harness: Harness,
  address: Address,
  expectedBalance: bigint,
  expectedDirty: bigint,
  context: string,
) {
  const balance = await readBalance(harness, address);
  const dirty = await readDirty(harness, address);
  assert.equal(balance, expectedBalance, `${context}: balance`);
  assert.equal(dirty, expectedDirty, `${context}: dirty`);
  assert.ok(dirty <= balance, `${context}: dirty ${dirty} must be <= balance ${balance}`);
}

async function requestUnwrap(
  harness: Harness,
  wallet: Wallet,
  amount: bigint,
  recipient: Address = wallet.account.address,
) {
  const { fhevm, publicClient, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: wallet.account.address,
  });
  const txHash = await token.write.unwrap(
    [wallet.account.address, recipient, input.externalEuint64, input.inputProof],
    { account: wallet.account },
  );

  const events = await publicClient.getContractEvents({
    address: token.address,
    abi: token.abi,
    eventName: "UnwrapRequested",
    fromBlock: 0n,
  });
  const event = events[events.length - 1];
  assert.ok(event, "expected UnwrapRequested event");
  assert.equal(getAddress(event.args.receiver ?? zeroAddress), getAddress(recipient));
  const unwrapRequestId = event.args.unwrapRequestId;
  assert.ok(unwrapRequestId);
  assert.notEqual(unwrapRequestId, zeroHash, "unwrap request id must never be zero");
  const block = await publicClient.getBlock({ blockNumber: event.blockNumber });

  return { txHash, unwrapRequestId, recipient, requestedAt: block.timestamp };
}

async function getFinalizeArgs(harness: Harness, unwrapRequestId: Hex) {
  const { clearValue, checkSignaturesArgs } =
    await harness.fhevm.helpers.decryptPublicUint64WithSignatures({
      euint64: unwrapRequestId,
    });
  return { clearValue, decryptionProof: checkSignaturesArgs.decryptionProof };
}

async function finalizeRequest(harness: Harness, unwrapRequestId: Hex) {
  const { token, wallets, networkHelpers } = harness;
  await networkHelpers.time.increase(Number(UNWRAP_DELAY));
  const { clearValue, decryptionProof } = await getFinalizeArgs(harness, unwrapRequestId);
  const txHash = await token.write.finalizeUnwrap([unwrapRequestId, clearValue, decryptionProof], {
    account: wallets.deployer.account,
  });

  return { txHash, clearValue };
}

describe("NodaToken unwrap invariants and attacks", () => {
  it("rejects a fully tainted unwrap attempt with zero burn and zero payout (attack 1)", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    await setDirty(harness, alice, 1_000n);
    const dirtyHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(dirtyHandle, zeroHash);
    await assertWalletState(harness, aliceAddress, 1_000n, 1_000n, "attack 1 initial");
    assert.equal(await readTotalSupply(harness), 1_000n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);
    assert.equal(await token.read.transferCount(), 0n);

    const request = await requestUnwrap(harness, alice, 1_000n, bobAddress);
    assert.equal(await readCleartext(harness, request.unwrapRequestId), 0n);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    await assertWalletState(harness, aliceAddress, 1_000n, 1_000n, "attack 1 after request");
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);
    assert.equal(await readTotalSupply(harness), 1_000n);

    const { clearValue } = await finalizeRequest(harness, request.unwrapRequestId);
    assert.equal(clearValue, 0n);
    assert.equal(clearValue * rate, 0n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);
    await assertWalletState(harness, aliceAddress, 1_000n, 1_000n, "attack 1 after finalize");
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);
    assert.equal(await readTotalSupply(harness), 1_000n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    assert.equal(
      getAddress(await token.read.unwrapRequester([request.unwrapRequestId])),
      zeroAddress,
    );
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([aliceAddress]), 0n);
  });

  it("requires council to hold a pre-report unwrap and blocks finalization while held (attack 2)", async () => {
    const harness = await deployHarness();
    const { viem, wallets, usdcMock, token, networkHelpers } = harness;
    const { deployer, alice, councilMembers } = wallets;
    const thiefAddress = alice.account.address;
    const councilAddress = councilMembers[0].account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    const request = await requestUnwrap(harness, alice, 400n, thiefAddress);
    assert.equal(await readCleartext(harness, request.unwrapRequestId), 400n);
    await assertWalletState(harness, thiefAddress, 600n, 0n, "attack 2 after request");

    // Task 04 will open the case and mark the stolen balance dirty; until then the test-only harness
    // applies that taint while the pre-report unwrap request is still inside the delay window.
    await setDirty(harness, alice, 600n);
    await assertWalletState(harness, thiefAddress, 600n, 600n, "attack 2 after simulated report");

    // The council is a stub address until Task 04 wires real governance; only that address may hold.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.holdUnwrap([request.unwrapRequestId], { account: alice.account }),
      token,
      "OnlyCouncil",
      [thiefAddress],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.releaseUnwrap([request.unwrapRequestId], { account: alice.account }),
      token,
      "OnlyCouncil",
      [thiefAddress],
    );

    const holdTx = token.write.holdUnwrap([request.unwrapRequestId], { account: councilAddress });
    await viem.assertions.emitWithArgs(holdTx, token, "UnwrapHeldByCouncil", [
      request.unwrapRequestId,
    ]);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);

    const { clearValue, decryptionProof } = await getFinalizeArgs(harness, request.unwrapRequestId);
    assert.equal(clearValue, 400n);

    // The delay matures, but the held request still reverts and no underlying leaves the wrapper.
    await networkHelpers.time.increaseTo(Number(request.requestedAt + UNWRAP_DELAY));
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.finalizeUnwrap([request.unwrapRequestId, clearValue, decryptionProof], {
        account: deployer.account,
      }),
      token,
      "UnwrapHeld",
      [request.unwrapRequestId],
    );
    assert.equal(await usdcMock.read.balanceOf([thiefAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);
    assert.equal(await readTotalSupply(harness), 600n);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    assert.equal(
      getAddress(await token.read.unwrapRequester([request.unwrapRequestId])),
      getAddress(thiefAddress),
    );
    await assertWalletState(harness, thiefAddress, 600n, 600n, "attack 2 while held");

    // Non-council cannot release; council release lets the matured request pay the burned clean amount.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.releaseUnwrap([request.unwrapRequestId], { account: alice.account }),
      token,
      "OnlyCouncil",
      [thiefAddress],
    );
    const releaseTx = token.write.releaseUnwrap([request.unwrapRequestId], {
      account: councilAddress,
    });
    await viem.assertions.emitWithArgs(releaseTx, token, "UnwrapReleasedByCouncil", [
      request.unwrapRequestId,
    ]);
    await token.write.finalizeUnwrap([request.unwrapRequestId, clearValue, decryptionProof], {
      account: deployer.account,
    });
    assert.equal(await usdcMock.read.balanceOf([thiefAddress]), 400n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 600n);
    assert.equal(await readTotalSupply(harness), 600n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    await assertWalletState(harness, thiefAddress, 600n, 600n, "attack 2 after release finalize");
  });

  it("rejects over-clean partial-taint unwrap and burns only the exact clean amount (attack 3)", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 800n);
    await setDirty(harness, alice, 300n);
    const dirtyHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(dirtyHandle, zeroHash);
    await assertWalletState(harness, aliceAddress, 800n, 300n, "attack 3 initial");

    // Under the PRD U5 / T3.1 all-or-nothing clamp, requesting 800 exceeds the 500-unit clean part
    // and burns 0 (the task sketch's partial 500 burn is superseded; see the T3.5 result note).
    const overClean = await requestUnwrap(harness, alice, 800n, bobAddress);
    assert.equal(await readCleartext(harness, overClean.unwrapRequestId), 0n);
    const overCleanFinalized = await finalizeRequest(harness, overClean.unwrapRequestId);
    assert.equal(overCleanFinalized.clearValue, 0n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 800n);
    await assertWalletState(harness, aliceAddress, 800n, 300n, "attack 3 after over-clean attempt");
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);

    // Requesting exactly the clean part burns 500, leaving the 300 taint locked in a 300 balance.
    const exactClean = await requestUnwrap(harness, alice, 500n, bobAddress);
    assert.equal(await readCleartext(harness, exactClean.unwrapRequestId), 500n);
    const exactFinalized = await finalizeRequest(harness, exactClean.unwrapRequestId);
    assert.equal(exactFinalized.clearValue, 500n);
    assert.equal(exactFinalized.clearValue * rate, 500n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 500n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 300n);
    assert.equal(await readTotalSupply(harness), 300n);
    await assertWalletState(harness, aliceAddress, 300n, 300n, "attack 3 after clean unwrap");
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);

    // The remaining 300 is entirely tainted: any further request burns zero.
    const remaining = await requestUnwrap(harness, alice, 300n, bobAddress);
    assert.equal(await readCleartext(harness, remaining.unwrapRequestId), 0n);
    const remainingFinalized = await finalizeRequest(harness, remaining.unwrapRequestId);
    assert.equal(remainingFinalized.clearValue, 0n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 500n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 300n);
    assert.equal(await readTotalSupply(harness), 300n);
    await assertWalletState(harness, aliceAddress, 300n, 300n, "attack 3 final");
  });

  it("keeps repeated zero-burn unwraps collision-free and allows later clean unwraps after returnDirty (attack 4)", async () => {
    const harness = await deployHarness();
    const { viem, wallets, usdcMock, token, networkHelpers } = harness;
    const { alice, carol } = wallets;
    const aliceAddress = alice.account.address;
    const quarantine = getAddress(await token.read.quarantine());
    assert.equal(quarantine, getAddress(carol.account.address));
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 800n);
    await setDirty(harness, alice, 800n);
    const dirtyHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(dirtyHandle, zeroHash);
    await assertWalletState(harness, aliceAddress, 800n, 800n, "attack 4 initial");

    const first = await requestUnwrap(harness, alice, 400n);
    const second = await requestUnwrap(harness, alice, 800n);
    assert.notEqual(
      first.unwrapRequestId,
      second.unwrapRequestId,
      "consecutive zero-burn requests must not collide",
    );
    assert.equal(await token.read.pendingUnwrapCount(), 2n);
    assert.equal(await readCleartext(harness, first.unwrapRequestId), 0n);
    assert.equal(await readCleartext(harness, second.unwrapRequestId), 0n);
    await assertWalletState(harness, aliceAddress, 800n, 800n, "attack 4 after two zero requests");
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);
    assert.equal(await readTotalSupply(harness), 800n);

    const firstArgs = await getFinalizeArgs(harness, first.unwrapRequestId);
    const secondArgs = await getFinalizeArgs(harness, second.unwrapRequestId);
    assert.equal(firstArgs.clearValue, 0n);
    assert.equal(secondArgs.clearValue, 0n);
    await networkHelpers.time.increase(Number(UNWRAP_DELAY));
    await token.write.finalizeUnwrap(
      [first.unwrapRequestId, firstArgs.clearValue, firstArgs.decryptionProof],
      { account: wallets.deployer.account },
    );
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    await token.write.finalizeUnwrap(
      [second.unwrapRequestId, secondArgs.clearValue, secondArgs.decryptionProof],
      { account: wallets.deployer.account },
    );
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 800n);
    await assertWalletState(harness, aliceAddress, 800n, 800n, "attack 4 after zero finalizes");
    assert.equal(await token.read.transferCount(), 0n);

    // returnDirty moves all 800 taint to quarantine, freeing the wallet to hold clean funds again.
    const returnTx = await token.write.returnDirty({ account: alice.account });
    await viem.assertions.emitWithArgs(returnTx, token, "DirtyReturned", [
      aliceAddress,
      quarantine,
      1n,
    ]);
    await assertWalletState(harness, aliceAddress, 0n, 0n, "attack 4 after returnDirty");
    await assertWalletState(harness, quarantine, 800n, 800n, "quarantine after returnDirty");
    assert.equal(await token.read.transferCount(), 1n);

    // The wrapper still works: wrap fresh clean funds and unwrap them in a new request.
    await wrapFor(harness, alice, 100n);
    await assertWalletState(harness, aliceAddress, 100n, 0n, "attack 4 after fresh wrap");
    const third = await requestUnwrap(harness, alice, 100n);
    assert.notEqual(third.unwrapRequestId, first.unwrapRequestId);
    assert.notEqual(third.unwrapRequestId, second.unwrapRequestId);
    assert.equal(await readCleartext(harness, third.unwrapRequestId), 100n);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    const finalized = await finalizeRequest(harness, third.unwrapRequestId);
    assert.equal(finalized.clearValue, 100n);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 100n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 800n);
    assert.equal(await readTotalSupply(harness), 800n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    await assertWalletState(harness, aliceAddress, 0n, 0n, "attack 4 final wallet");
    await assertWalletState(harness, quarantine, 800n, 800n, "attack 4 final quarantine");
  });

  it("returns dirty taint to quarantine and then unwraps the remaining clean balance", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { alice, carol } = wallets;
    const aliceAddress = alice.account.address;
    const quarantine = getAddress(await token.read.quarantine());
    assert.equal(quarantine, getAddress(carol.account.address));
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    await setDirty(harness, alice, 400n);
    await assertWalletState(harness, aliceAddress, 1_000n, 400n, "before returnDirty");

    await token.write.returnDirty({ account: alice.account });
    await assertWalletState(harness, aliceAddress, 600n, 0n, "after returnDirty");
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine after returnDirty");

    const request = await requestUnwrap(harness, alice, 600n);
    assert.equal(await readCleartext(harness, request.unwrapRequestId), 600n);
    await assertWalletState(harness, aliceAddress, 0n, 0n, "after unwrap request");
    const { clearValue } = await finalizeRequest(harness, request.unwrapRequestId);
    assert.equal(clearValue, 600n);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 600n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 400n);
    assert.equal(await readTotalSupply(harness), 400n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    await assertWalletState(harness, aliceAddress, 0n, 0n, "after finalize");
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine remains tainted");
  });

  it("conserves total dirty across wallets and quarantine through unwrap and finalize", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { deployer, alice, bob, carol, exchange, councilMembers } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const quarantine = getAddress(await token.read.quarantine());
    assert.equal(quarantine, getAddress(carol.account.address));
    const rate = await token.read.rate();
    const trackedAddresses = Array.from(
      new Set([
        deployer.account.address,
        aliceAddress,
        bobAddress,
        carol.account.address,
        ...councilMembers.map((member) => member.account.address),
        exchange.account.address,
      ]),
    );

    await wrapFor(harness, alice, 900n);
    await setDirty(harness, alice, 400n);
    await wrapFor(harness, bob, 500n);
    await setDirty(harness, bob, 200n);
    await token.write.returnDirty({ account: bob.account });

    await assertWalletState(harness, aliceAddress, 900n, 400n, "conservation alice initial");
    await assertWalletState(harness, bobAddress, 300n, 0n, "conservation bob initial");
    await assertWalletState(harness, quarantine, 200n, 200n, "conservation quarantine initial");
    assert.equal(await totalDirty(harness, trackedAddresses), 600n);
    assert.equal(await readTotalSupply(harness), 1_400n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_400n);

    // Task 03 has no case-debt ledger yet (Task 04); total dirty covers every wallet plus quarantine.
    const checks = [
      { wallet: alice, amount: 900n, expectedBurn: 0n, context: "alice over-clean" },
      { wallet: alice, amount: 500n, expectedBurn: 500n, context: "alice exact-clean" },
      { wallet: bob, amount: 300n, expectedBurn: 300n, context: "bob remaining clean" },
      { wallet: carol, amount: 200n, expectedBurn: 0n, context: "quarantine tainted" },
    ] as const;

    let totalBurned = 0n;
    for (const { wallet, amount, expectedBurn, context } of checks) {
      const request = await requestUnwrap(harness, wallet, amount);
      assert.equal(
        await readCleartext(harness, request.unwrapRequestId),
        expectedBurn,
        `${context}: burn`,
      );
      const { clearValue } = await finalizeRequest(harness, request.unwrapRequestId);
      assert.equal(clearValue, expectedBurn, `${context}: finalize`);
      totalBurned += clearValue;
      assert.equal(
        await totalDirty(harness, trackedAddresses),
        600n,
        `${context}: total dirty conserved`,
      );
    }

    assert.equal(totalBurned, 800n);
    await assertWalletState(harness, aliceAddress, 400n, 400n, "conservation alice final");
    await assertWalletState(harness, bobAddress, 0n, 0n, "conservation bob final");
    await assertWalletState(harness, quarantine, 200n, 200n, "conservation quarantine final");
    assert.equal(await totalDirty(harness, trackedAddresses), 600n);
    assert.equal(await usdcMock.read.balanceOf([quarantine]), 0n);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 500n * rate);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 300n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), (1_400n - totalBurned) * rate);
    assert.equal(await readTotalSupply(harness), 1_400n - totalBurned);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
  });
});
