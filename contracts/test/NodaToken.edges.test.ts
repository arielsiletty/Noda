import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Address, type Hash, type Hex } from "viem";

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

async function transfer(harness: Harness, sender: Wallet, to: Address, amount: bigint) {
  const { fhevm, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: sender.account.address,
  });
  return token.write.confidentialTransfer([to, input.externalEuint64, input.inputProof], {
    account: sender.account,
  });
}

async function unwrap(harness: Harness, wallet: Wallet, amount: bigint) {
  const { fhevm, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: wallet.account.address,
  });
  return token.write.unwrap(
    [wallet.account.address, wallet.account.address, input.externalEuint64, input.inputProof],
    { account: wallet.account },
  );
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
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

async function readTotalSupply(harness: Harness) {
  const handle = await harness.token.read.confidentialTotalSupply();
  if (handle === zeroHash) {
    return 0n;
  }
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

async function getTransferEvent(harness: Harness, eventName: "ConfidentialTransfer") {
  const events = await harness.publicClient.getContractEvents({
    address: harness.token.address,
    abi: harness.token.abi,
    eventName,
    fromBlock: 0n,
  });
  const event = events[events.length - 1];
  assert.ok(event, `expected ${eventName} event`);
  return event;
}

async function getUnwrapEvents(harness: Harness) {
  return harness.publicClient.getContractEvents({
    address: harness.token.address,
    abi: harness.token.abi,
    eventName: "UnwrapRequested",
    fromBlock: 0n,
  });
}

async function assertLoggedTransfer(
  harness: Harness,
  transferId: bigint,
  from: Address,
  to: Address,
  prevOut: bigint,
  expectedAmount: bigint,
  expectedDirty: bigint,
) {
  const [loggedFrom, loggedTo, loggedPrevOut, amountHandle, dirtyHandle] =
    await harness.token.read.getTransfer([transferId]);
  assert.equal(getAddress(loggedFrom), getAddress(from));
  assert.equal(getAddress(loggedTo), getAddress(to));
  assert.equal(loggedPrevOut, prevOut);
  assert.equal(await readCleartext(harness, amountHandle), expectedAmount);
  assert.equal(await readCleartext(harness, dirtyHandle), expectedDirty);
}

async function assertLoggedEvent(
  harness: Harness,
  txHash: Hash,
  transferId: bigint,
  from: Address,
  to: Address,
) {
  await harness.viem.assertions.emitWithArgs(txHash, harness.token, "Logged", [
    transferId,
    from,
    to,
  ]);
}

describe("NodaToken boundary edges", () => {
  it("mints clean balance without changing dirty or logging a transfer", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { alice } = wallets;

    await wrapFor(harness, alice, 1_000n);

    assert.equal(await readBalance(harness, alice.account.address), 1_000n);
    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);
    assert.equal(await readDirty(harness, alice.account.address), 0n);
    assert.equal(await readTotalSupply(harness), 1_000n);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);

    let event = await getTransferEvent(harness, "ConfidentialTransfer");
    assert.equal(getAddress(event.args.from ?? zeroAddress), zeroAddress);
    assert.equal(getAddress(event.args.to ?? zeroAddress), getAddress(alice.account.address));
    assert.ok(event.args.amount);
    assert.equal(await readCleartext(harness, event.args.amount), 1_000n);

    await setDirty(harness, alice, 400n);
    const dirtyHandle = await token.read.dirtyHandleOf([alice.account.address]);
    assert.notEqual(dirtyHandle, zeroHash);

    await wrapFor(harness, alice, 600n);

    assert.equal(await readBalance(harness, alice.account.address), 1_600n);
    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), dirtyHandle);
    assert.equal(await readDirty(harness, alice.account.address), 400n);
    assert.equal(await readTotalSupply(harness), 1_600n);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);
    assert.ok(
      (await readDirty(harness, alice.account.address)) <=
        (await readBalance(harness, alice.account.address)),
    );

    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    assert.equal(events.length, 2);
    event = events[events.length - 1];
    assert.ok(event);
    assert.equal(getAddress(event.args.from ?? zeroAddress), zeroAddress);
    assert.equal(getAddress(event.args.to ?? zeroAddress), getAddress(alice.account.address));
    assert.ok(event.args.amount);
    assert.equal(await readCleartext(harness, event.args.amount), 600n);
  });

  it("burns only clean funds, never reduces dirty, and never logs a transfer", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { alice } = wallets;

    await wrapFor(harness, alice, 1_000n);
    await setDirty(harness, alice, 600n);

    // Over-clean burn request: 500 requested, only 400 clean available, so 0 is burned.
    await unwrap(harness, alice, 500n);
    let events = await getUnwrapEvents(harness);
    let request = events[events.length - 1];
    assert.ok(request);
    assert.ok(request.args.unwrapRequestId);
    assert.equal(await readCleartext(harness, request.args.unwrapRequestId), 0n);
    assert.equal(await readBalance(harness, alice.account.address), 1_000n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);
    assert.equal(await readTotalSupply(harness), 1_000n);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);

    // Exact clean burn: 400 succeeds and dirty stays at 600, so dirty == remaining balance.
    await unwrap(harness, alice, 400n);
    events = await getUnwrapEvents(harness);
    request = events[events.length - 1];
    assert.ok(request);
    assert.ok(request.args.unwrapRequestId);
    assert.equal(await readCleartext(harness, request.args.unwrapRequestId), 400n);
    assert.equal(await readBalance(harness, alice.account.address), 600n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);
    assert.equal(await readTotalSupply(harness), 600n);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);
    assert.ok(
      (await readDirty(harness, alice.account.address)) <=
        (await readBalance(harness, alice.account.address)),
    );

    // No clean balance remains, so any positive burn request continues to move zero.
    await unwrap(harness, alice, 1n);
    events = await getUnwrapEvents(harness);
    request = events[events.length - 1];
    assert.ok(request);
    assert.ok(request.args.unwrapRequestId);
    assert.equal(await readCleartext(harness, request.args.unwrapRequestId), 0n);
    assert.equal(await readBalance(harness, alice.account.address), 600n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);
    assert.equal(await readTotalSupply(harness), 600n);
    assert.equal(await token.read.transferCount(), 0n);
  });

  it("handles a burn from a fresh wallet with uninitialized balance and dirty handles", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { alice } = wallets;

    assert.equal(await token.read.confidentialBalanceOf([alice.account.address]), zeroHash);
    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);

    await unwrap(harness, alice, 100n);

    const events = await getUnwrapEvents(harness);
    const request = events[events.length - 1];
    assert.ok(request);
    assert.ok(request.args.unwrapRequestId);
    assert.equal(await readCleartext(harness, request.args.unwrapRequestId), 0n);
    assert.equal(await readBalance(harness, alice.account.address), 0n);
    assert.equal(await readDirty(harness, alice.account.address), 0n);
    assert.equal(await readTotalSupply(harness), 0n);
    assert.notEqual(await token.read.confidentialBalanceOf([alice.account.address]), zeroHash);
    assert.notEqual(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);
  });

  it("logs zero-amount transfers with initialized zero handles and preserved taint", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { alice, bob } = wallets;

    await wrapFor(harness, alice, 1_000n);
    await setDirty(harness, alice, 600n);

    const txHash = await transfer(harness, alice, bob.account.address, 0n);

    const event = await getTransferEvent(harness, "ConfidentialTransfer");
    assert.equal(getAddress(event.args.from ?? zeroAddress), getAddress(alice.account.address));
    assert.equal(getAddress(event.args.to ?? zeroAddress), getAddress(bob.account.address));
    assert.ok(event.args.amount);
    assert.equal(await readCleartext(harness, event.args.amount), 0n);

    assert.equal(await readBalance(harness, alice.account.address), 1_000n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);
    assert.equal(await readBalance(harness, bob.account.address), 0n);
    assert.equal(await readDirty(harness, bob.account.address), 0n);
    assert.ok(
      (await readDirty(harness, alice.account.address)) <=
        (await readBalance(harness, alice.account.address)),
    );
    assert.ok(
      (await readDirty(harness, bob.account.address)) <=
        (await readBalance(harness, bob.account.address)),
    );
    assert.equal(await token.read.transferCount(), 1n);
    assert.equal(await token.read.lastOut([alice.account.address]), 1n);
    assert.equal(await token.read.lastOut([bob.account.address]), 0n);
    await assertLoggedEvent(harness, txHash, 1n, alice.account.address, bob.account.address);
    await assertLoggedTransfer(harness, 1n, alice.account.address, bob.account.address, 0n, 0n, 0n);
  });

  it("logs over-balance transfers as zero and keeps the sender prevOut chain coherent", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { alice, bob } = wallets;

    await wrapFor(harness, alice, 1_000n);
    await setDirty(harness, alice, 600n);
    await wrapFor(harness, bob, 500n);
    await setDirty(harness, bob, 200n);

    const firstHash = await transfer(harness, alice, bob.account.address, 100n);
    await assertLoggedEvent(harness, firstHash, 1n, alice.account.address, bob.account.address);
    await assertLoggedTransfer(
      harness,
      1n,
      alice.account.address,
      bob.account.address,
      0n,
      100n,
      100n,
    );

    const overBalanceHash = await transfer(harness, alice, bob.account.address, 1_500n);

    const event = await getTransferEvent(harness, "ConfidentialTransfer");
    assert.equal(getAddress(event.args.from ?? zeroAddress), getAddress(alice.account.address));
    assert.equal(getAddress(event.args.to ?? zeroAddress), getAddress(bob.account.address));
    assert.ok(event.args.amount);
    assert.equal(await readCleartext(harness, event.args.amount), 0n);

    assert.equal(await readBalance(harness, alice.account.address), 900n);
    assert.equal(await readDirty(harness, alice.account.address), 500n);
    assert.equal(await readBalance(harness, bob.account.address), 600n);
    assert.equal(await readDirty(harness, bob.account.address), 300n);
    assert.equal(await token.read.transferCount(), 2n);
    assert.equal(await token.read.lastOut([alice.account.address]), 2n);
    assert.equal(await token.read.lastOut([bob.account.address]), 0n);
    await assertLoggedEvent(
      harness,
      overBalanceHash,
      2n,
      alice.account.address,
      bob.account.address,
    );
    await assertLoggedTransfer(harness, 2n, alice.account.address, bob.account.address, 1n, 0n, 0n);

    const thirdHash = await transfer(harness, alice, bob.account.address, 50n);
    await assertLoggedEvent(harness, thirdHash, 3n, alice.account.address, bob.account.address);
    await assertLoggedTransfer(
      harness,
      3n,
      alice.account.address,
      bob.account.address,
      2n,
      50n,
      50n,
    );
    assert.equal(await readBalance(harness, alice.account.address), 850n);
    assert.equal(await readDirty(harness, alice.account.address), 450n);
    assert.equal(await readBalance(harness, bob.account.address), 650n);
    assert.equal(await readDirty(harness, bob.account.address), 350n);
    assert.equal(await token.read.transferCount(), 3n);
    assert.equal(await token.read.lastOut([alice.account.address]), 3n);
    assert.ok(
      (await readDirty(harness, alice.account.address)) <=
        (await readBalance(harness, alice.account.address)),
    );
    assert.ok(
      (await readDirty(harness, bob.account.address)) <=
        (await readBalance(harness, bob.account.address)),
    );
  });

  it("self-transfers preserve balance and dirty while logging a prevOut chain", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { alice } = wallets;

    await wrapFor(harness, alice, 1_000n);
    await setDirty(harness, alice, 600n);

    let txHash = await transfer(harness, alice, alice.account.address, 400n);
    await assertLoggedEvent(harness, txHash, 1n, alice.account.address, alice.account.address);
    await assertLoggedTransfer(
      harness,
      1n,
      alice.account.address,
      alice.account.address,
      0n,
      400n,
      400n,
    );
    assert.equal(await readBalance(harness, alice.account.address), 1_000n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);

    // Over-balance self-transfer moves and taints nothing but still advances the chain.
    txHash = await transfer(harness, alice, alice.account.address, 1_500n);
    await assertLoggedEvent(harness, txHash, 2n, alice.account.address, alice.account.address);
    await assertLoggedTransfer(
      harness,
      2n,
      alice.account.address,
      alice.account.address,
      1n,
      0n,
      0n,
    );
    assert.equal(await readBalance(harness, alice.account.address), 1_000n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);

    txHash = await transfer(harness, alice, alice.account.address, 200n);
    await assertLoggedEvent(harness, txHash, 3n, alice.account.address, alice.account.address);
    await assertLoggedTransfer(
      harness,
      3n,
      alice.account.address,
      alice.account.address,
      2n,
      200n,
      200n,
    );
    assert.equal(await readBalance(harness, alice.account.address), 1_000n);
    assert.equal(await readDirty(harness, alice.account.address), 600n);
    assert.equal(await token.read.transferCount(), 3n);
    assert.equal(await token.read.lastOut([alice.account.address]), 3n);
    assert.ok(
      (await readDirty(harness, alice.account.address)) <=
        (await readBalance(harness, alice.account.address)),
    );
  });
});
