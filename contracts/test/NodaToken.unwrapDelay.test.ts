import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const UNKNOWN_REQUEST_ID = `0x${"11".repeat(32)}` as Hex;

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

async function getLastUnwrapRequested(harness: Harness) {
  const events = await harness.publicClient.getContractEvents({
    address: harness.token.address,
    abi: harness.token.abi,
    eventName: "UnwrapRequested",
    fromBlock: 0n,
  });
  const event = events[events.length - 1];
  assert.ok(event, "expected UnwrapRequested event");
  return event;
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

  const event = await getLastUnwrapRequested(harness);
  assert.equal(getAddress(event.args.receiver ?? zeroAddress), getAddress(recipient));
  const unwrapRequestId = event.args.unwrapRequestId;
  assert.ok(unwrapRequestId);
  assert.notEqual(unwrapRequestId, zeroHash, "unwrap request id must never be zero");

  const block = await publicClient.getBlock({ blockNumber: event.blockNumber });
  return { txHash, unwrapRequestId, recipient, requestedAt: block.timestamp };
}

async function getFinalizeArgs(harness: Harness, unwrapRequestId: Hex) {
  const { fhevm } = harness;
  const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint64WithSignatures(
    {
      euint64: unwrapRequestId,
    },
  );
  return { clearValue, decryptionProof: checkSignaturesArgs.decryptionProof };
}

async function readCleartext(harness: Harness, handle: Hex) {
  assert.notEqual(handle, zeroHash, "expected an initialized ciphertext handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

async function getLastUnwrapFinalized(harness: Harness) {
  const events = await harness.publicClient.getContractEvents({
    address: harness.token.address,
    abi: harness.token.abi,
    eventName: "UnwrapFinalized",
    fromBlock: 0n,
  });
  const event = events[events.length - 1];
  assert.ok(event, "expected UnwrapFinalized event");
  return event;
}

describe("NodaToken unwrap delay and council hold", () => {
  it("blocks finalization before the delay, pays at the delay, and clears metadata", async () => {
    const harness = await deployHarness();
    const { viem, wallets, usdcMock, token, networkHelpers } = harness;
    const { deployer, alice, bob, councilMembers } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const councilAddress = councilMembers[0].account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    const request = await requestUnwrap(harness, alice, 400n, bobAddress);
    const availableAt = request.requestedAt + UNWRAP_DELAY;

    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    assert.equal(await token.read.unwrapAmount([request.unwrapRequestId]), request.unwrapRequestId);
    assert.equal(
      getAddress(await token.read.unwrapRequester([request.unwrapRequestId])),
      getAddress(bobAddress),
    );
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);

    const { clearValue, decryptionProof } = await getFinalizeArgs(harness, request.unwrapRequestId);
    assert.equal(clearValue, 400n);

    // Before maturity, finalization reverts and leaves the request intact.
    // Hardhat simulates the next block at latest + 1, so stop two seconds short.
    await networkHelpers.time.increaseTo(Number(availableAt - 2n));
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.finalizeUnwrap([request.unwrapRequestId, clearValue, decryptionProof], {
        account: deployer.account,
      }),
      token,
      "UnwrapNotYetFinalizable",
      [availableAt],
    );
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    assert.equal(
      getAddress(await token.read.unwrapRequester([request.unwrapRequestId])),
      getAddress(bobAddress),
    );
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);

    // The next block is mined at exactly requestedAt + unwrapDelay.
    await networkHelpers.time.increaseTo(Number(availableAt - 1n));
    const finalizeTx = await token.write.finalizeUnwrap(
      [request.unwrapRequestId, clearValue, decryptionProof],
      {
        account: deployer.account,
      },
    );
    const finalizeReceipt = await harness.publicClient.waitForTransactionReceipt({
      hash: finalizeTx,
    });
    const finalizeBlock = await harness.publicClient.getBlock({
      blockNumber: finalizeReceipt.blockNumber,
    });
    assert.equal(finalizeBlock.timestamp, availableAt);

    const finalized = await getLastUnwrapFinalized(harness);
    assert.equal(getAddress(finalized.args.receiver ?? zeroAddress), getAddress(bobAddress));
    assert.equal(finalized.args.unwrapRequestId, request.unwrapRequestId);
    assert.equal(finalized.args.cleartextAmount, 400n);

    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 400n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 600n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    assert.equal(
      getAddress(await token.read.unwrapRequester([request.unwrapRequestId])),
      zeroAddress,
    );

    // Request metadata is gone: re-finalizing and council controls both report not found.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.finalizeUnwrap([request.unwrapRequestId, clearValue, decryptionProof], {
        account: deployer.account,
      }),
      token,
      "UnwrapNotFound",
      [request.unwrapRequestId],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.holdUnwrap([request.unwrapRequestId], { account: councilAddress }),
      token,
      "UnwrapNotFound",
      [request.unwrapRequestId],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.releaseUnwrap([request.unwrapRequestId], { account: councilAddress }),
      token,
      "UnwrapNotFound",
      [request.unwrapRequestId],
    );

    const aliceBalanceHandle = await token.read.confidentialBalanceOf([aliceAddress]);
    assert.equal(await readCleartext(harness, aliceBalanceHandle), 600n);
  });

  it("lets only the council hold and release a pending unwrap", async () => {
    const harness = await deployHarness();
    const { viem, wallets, usdcMock, token, networkHelpers } = harness;
    const { deployer, alice, bob, councilMembers } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const councilAddress = councilMembers[0].account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    const request = await requestUnwrap(harness, alice, 250n, bobAddress);
    const availableAt = request.requestedAt + UNWRAP_DELAY;

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.holdUnwrap([request.unwrapRequestId], { account: alice.account }),
      token,
      "OnlyCouncil",
      [aliceAddress],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.releaseUnwrap([request.unwrapRequestId], { account: bob.account }),
      token,
      "OnlyCouncil",
      [bobAddress],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.holdUnwrap([UNKNOWN_REQUEST_ID], { account: councilAddress }),
      token,
      "UnwrapNotFound",
      [UNKNOWN_REQUEST_ID],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.releaseUnwrap([UNKNOWN_REQUEST_ID], { account: councilAddress }),
      token,
      "UnwrapNotFound",
      [UNKNOWN_REQUEST_ID],
    );

    assert.equal(await token.read.isUnwrapHeld([request.unwrapRequestId]), false);
    assert.equal(await token.read.isUnwrapHeld([UNKNOWN_REQUEST_ID]), false);

    const holdTx = token.write.holdUnwrap([request.unwrapRequestId], {
      account: councilAddress,
    });
    await viem.assertions.emitWithArgs(holdTx, token, "UnwrapHeldByCouncil", [
      request.unwrapRequestId,
    ]);
    assert.equal(await token.read.isUnwrapHeld([request.unwrapRequestId]), true);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);

    const { clearValue, decryptionProof } = await getFinalizeArgs(harness, request.unwrapRequestId);
    await networkHelpers.time.increaseTo(Number(availableAt + 10n));

    // Mature but held: finalization is blocked and the request stays pending.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.finalizeUnwrap([request.unwrapRequestId, clearValue, decryptionProof], {
        account: deployer.account,
      }),
      token,
      "UnwrapHeld",
      [request.unwrapRequestId],
    );
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);

    const releaseTx = token.write.releaseUnwrap([request.unwrapRequestId], {
      account: councilAddress,
    });
    await viem.assertions.emitWithArgs(releaseTx, token, "UnwrapReleasedByCouncil", [
      request.unwrapRequestId,
    ]);
    assert.equal(await token.read.isUnwrapHeld([request.unwrapRequestId]), false);

    await token.write.finalizeUnwrap([request.unwrapRequestId, clearValue, decryptionProof], {
      account: deployer.account,
    });
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 250n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 750n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    assert.equal(await token.read.isUnwrapHeld([request.unwrapRequestId]), false);
  });

  it("keeps consecutive rejected zero unwraps collision-free and does not brick the wrapper", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token, networkHelpers } = harness;
    const { alice } = wallets;
    const aliceAddress = alice.account.address;

    await wrapFor(harness, alice, 800n);
    await setDirty(harness, alice, 800n);

    // Two consecutive all-rejected (zero-burn) requests stay pending at the same time.
    const first = await requestUnwrap(harness, alice, 400n);
    const second = await requestUnwrap(harness, alice, 400n);
    assert.notEqual(
      first.unwrapRequestId,
      second.unwrapRequestId,
      "zero-burn requests must not collide on the wrapper request id",
    );
    assert.equal(await token.read.pendingUnwrapCount(), 2n);
    assert.equal(await readCleartext(harness, first.unwrapRequestId), 0n);
    assert.equal(await readCleartext(harness, second.unwrapRequestId), 0n);
    assert.equal(
      getAddress(await token.read.unwrapRequester([first.unwrapRequestId])),
      getAddress(aliceAddress),
    );
    assert.equal(
      getAddress(await token.read.unwrapRequester([second.unwrapRequestId])),
      getAddress(aliceAddress),
    );

    const firstArgs = await getFinalizeArgs(harness, first.unwrapRequestId);
    const secondArgs = await getFinalizeArgs(harness, second.unwrapRequestId);
    assert.equal(firstArgs.clearValue, 0n);
    assert.equal(secondArgs.clearValue, 0n);

    const availableAt = second.requestedAt + UNWRAP_DELAY;
    await networkHelpers.time.increaseTo(Number(availableAt));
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

    // The wrapper still accepts and finalizes fresh requests after two rejected ones.
    const third = await requestUnwrap(harness, alice, 800n);
    assert.notEqual(third.unwrapRequestId, first.unwrapRequestId);
    assert.notEqual(third.unwrapRequestId, second.unwrapRequestId);
    assert.equal(await readCleartext(harness, third.unwrapRequestId), 0n);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);

    const thirdArgs = await getFinalizeArgs(harness, third.unwrapRequestId);
    await networkHelpers.time.increaseTo(Number(third.requestedAt + UNWRAP_DELAY));
    await token.write.finalizeUnwrap(
      [third.unwrapRequestId, thirdArgs.clearValue, thirdArgs.decryptionProof],
      { account: wallets.deployer.account },
    );
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 800n);
  });

  it("records the delay metadata for the euint64 handle unwrap overload", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token, networkHelpers } = harness;
    const { deployer, alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    const balanceHandle = await token.read.confidentialBalanceOf([aliceAddress]);
    assert.notEqual(balanceHandle, zeroHash);

    await token.write.unwrap([aliceAddress, bobAddress, balanceHandle], {
      account: alice.account,
    });

    const event = await getLastUnwrapRequested(harness);
    const unwrapRequestId = event.args.unwrapRequestId;
    assert.ok(unwrapRequestId);
    assert.notEqual(unwrapRequestId, zeroHash);
    assert.equal(await token.read.pendingUnwrapCount(), 1n);

    const block = await harness.publicClient.getBlock({ blockNumber: event.blockNumber });
    const availableAt = block.timestamp + UNWRAP_DELAY;
    const { clearValue, decryptionProof } = await getFinalizeArgs(harness, unwrapRequestId);
    assert.equal(clearValue, 1_000n);

    await networkHelpers.time.increaseTo(Number(availableAt - 2n));
    await harness.viem.assertions.revertWithCustomErrorWithArgs(
      token.write.finalizeUnwrap([unwrapRequestId, clearValue, decryptionProof], {
        account: deployer.account,
      }),
      token,
      "UnwrapNotYetFinalizable",
      [availableAt],
    );

    await networkHelpers.time.increaseTo(Number(availableAt - 1n));
    const finalizeTx = await token.write.finalizeUnwrap(
      [unwrapRequestId, clearValue, decryptionProof],
      {
        account: deployer.account,
      },
    );
    const finalizeReceipt = await harness.publicClient.waitForTransactionReceipt({
      hash: finalizeTx,
    });
    const finalizeBlock = await harness.publicClient.getBlock({
      blockNumber: finalizeReceipt.blockNumber,
    });
    assert.equal(finalizeBlock.timestamp, availableAt);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 1_000n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 0n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
  });
});
