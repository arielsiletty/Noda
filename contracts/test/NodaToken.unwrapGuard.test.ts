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

  assert.equal(
    getAddress(await token.read.unwrapRequester([unwrapRequestId])),
    getAddress(recipient),
  );
  assert.equal(await token.read.unwrapAmount([unwrapRequestId]), unwrapRequestId);

  return { txHash, unwrapRequestId, recipient };
}

async function finalizeRequest(harness: Harness, unwrapRequestId: Hex) {
  const { fhevm, token, wallets, networkHelpers } = harness;
  // T3.2 enforces unwrapDelay before finalization; mature each request before proving it.
  await networkHelpers.time.increase(Number(UNWRAP_DELAY));
  const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint64WithSignatures(
    {
      euint64: unwrapRequestId,
    },
  );

  const txHash = await token.write.finalizeUnwrap(
    [unwrapRequestId, clearValue, checkSignaturesArgs.decryptionProof],
    { account: wallets.deployer.account },
  );

  return { txHash, clearValue };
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

describe("NodaToken clean-only unwrap guard", () => {
  it("unwraps a fully clean wallet and pays underlying to the receiver after finalize", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    await assertWalletState(harness, aliceAddress, 1_000n, 0n, "clean initial");
    assert.equal(await readTotalSupply(harness), 1_000n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);

    const { unwrapRequestId } = await requestUnwrap(harness, alice, 400n, bobAddress);

    // The burn happens on request; underlying stays in the wrapper until finalize.
    assert.equal(unwrapRequestId, await token.read.unwrapAmount([unwrapRequestId]));
    assert.equal(
      getAddress(await token.read.unwrapRequester([unwrapRequestId])),
      getAddress(bobAddress),
    );
    await assertWalletState(harness, aliceAddress, 600n, 0n, "clean after request");
    assert.equal(await readTotalSupply(harness), 600n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);

    const { clearValue } = await finalizeRequest(harness, unwrapRequestId);
    assert.equal(clearValue, 400n);
    assert.equal(clearValue * rate, 400n);

    const finalEvent = await getLastUnwrapFinalized(harness);
    assert.equal(getAddress(finalEvent.args.receiver ?? zeroAddress), getAddress(bobAddress));
    assert.equal(finalEvent.args.unwrapRequestId, unwrapRequestId);
    assert.equal(finalEvent.args.cleartextAmount, 400n);

    // Request metadata is consumed and the public underlying is paid to the receiver.
    assert.equal(getAddress(await token.read.unwrapRequester([unwrapRequestId])), zeroAddress);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 600n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), clearValue * rate);
    await assertWalletState(harness, aliceAddress, 600n, 0n, "clean after finalize");
    assert.equal(await readTotalSupply(harness), 600n);
  });

  it("clamps partially tainted wallets to all-or-nothing clean balance", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const rate = await token.read.rate();

    const cases = [
      { wallet: alice, requested: 500n, expectedBurn: 500n },
      { wallet: bob, requested: 600n, expectedBurn: 0n },
      { wallet: carol, requested: 800n, expectedBurn: 0n },
      { wallet: exchange, requested: 1_000n, expectedBurn: 0n },
    ] as const;

    const dirtyHandles = new Map<Address, Hex>();
    for (const testCase of cases) {
      const address = testCase.wallet.account.address;
      await wrapFor(harness, testCase.wallet, 800n);
      await setDirty(harness, testCase.wallet, 300n);
      const dirtyHandle = await token.read.dirtyHandleOf([address]);
      assert.notEqual(dirtyHandle, zeroHash);
      dirtyHandles.set(address, dirtyHandle as Hex);
      await assertWalletState(harness, address, 800n, 300n, "partial initial");
    }

    const totalWrapped = 4n * 800n;
    assert.equal(await readTotalSupply(harness), totalWrapped);
    assert.equal(await usdcMock.read.balanceOf([token.address]), totalWrapped);

    const requests = [];
    for (const testCase of cases) {
      const { wallet, requested, expectedBurn } = testCase;
      const address = wallet.account.address;
      const request = await requestUnwrap(harness, wallet, requested);
      requests.push({ ...request, address, requested, expectedBurn });

      assert.equal(await readCleartext(harness, request.unwrapRequestId), expectedBurn);
      await assertWalletState(
        harness,
        address,
        800n - expectedBurn,
        300n,
        `partial after request ${requested}`,
      );
      assert.equal(
        await token.read.dirtyHandleOf([address]),
        dirtyHandles.get(address),
        "burn must not rewrite the sender dirty handle",
      );
    }

    assert.equal(await readTotalSupply(harness), totalWrapped - 500n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), totalWrapped);

    let totalPaid = 0n;
    for (const request of requests) {
      const { clearValue } = await finalizeRequest(harness, request.unwrapRequestId);
      assert.equal(clearValue, request.expectedBurn, "finalized burn equals clamp result");
      totalPaid += clearValue * rate;

      assert.equal(
        getAddress(await token.read.unwrapRequester([request.unwrapRequestId])),
        zeroAddress,
      );
      assert.equal(
        await usdcMock.read.balanceOf([request.address]),
        clearValue * rate,
        "underlying payout equals burned clean amount times rate",
      );
      assert.equal(
        await token.read.dirtyHandleOf([request.address]),
        dirtyHandles.get(request.address),
        "burn and finalize must not rewrite the dirty handle",
      );
      await assertWalletState(
        harness,
        request.address,
        800n - request.expectedBurn,
        300n,
        `partial after finalize ${request.requested}`,
      );
    }

    assert.equal(totalPaid, 500n);
    assert.equal(await readTotalSupply(harness), totalWrapped - 500n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), totalWrapped - 500n);

    // Alice's clean balance is fully drained into taint, so even 1 more unit burns zero.
    const extraRequest = await requestUnwrap(harness, alice, 1n);
    assert.equal(await readCleartext(harness, extraRequest.unwrapRequestId), 0n);
    const { clearValue: extraPaid } = await finalizeRequest(harness, extraRequest.unwrapRequestId);
    assert.equal(extraPaid, 0n);
    assert.equal(await usdcMock.read.balanceOf([alice.account.address]), 500n);
    await assertWalletState(harness, alice.account.address, 300n, 300n, "partial drained");
  });

  it("blocks fully tainted wallets from unwrapping any amount", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { alice } = wallets;
    const aliceAddress = alice.account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 800n);
    await setDirty(harness, alice, 800n);
    const dirtyHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(dirtyHandle, zeroHash);
    await assertWalletState(harness, aliceAddress, 800n, 800n, "fully tainted initial");
    assert.equal(await readTotalSupply(harness), 800n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 800n);

    const requestedAmounts = [1n, 400n, 800n] as const;
    const seenRequestIds = new Set<Hex>();

    for (const requested of requestedAmounts) {
      const { unwrapRequestId } = await requestUnwrap(harness, alice, requested);
      assert.equal(
        seenRequestIds.has(unwrapRequestId),
        false,
        `unwrap request id collided for amount ${requested}`,
      );
      seenRequestIds.add(unwrapRequestId);

      assert.equal(await readCleartext(harness, unwrapRequestId), 0n);
      await assertWalletState(
        harness,
        aliceAddress,
        800n,
        800n,
        `fully tainted after request ${requested}`,
      );
      assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);
      assert.equal(await readTotalSupply(harness), 800n);

      const { clearValue } = await finalizeRequest(harness, unwrapRequestId);
      assert.equal(clearValue, 0n);
      assert.equal(clearValue * rate, 0n);
      assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 0n);
      assert.equal(await usdcMock.read.balanceOf([token.address]), 800n);
      await assertWalletState(
        harness,
        aliceAddress,
        800n,
        800n,
        `fully tainted after finalize ${requested}`,
      );
      assert.equal(await token.read.dirtyHandleOf([aliceAddress]), dirtyHandle);
      assert.equal(await readTotalSupply(harness), 800n);
    }

    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([aliceAddress]), 0n);
  });
});
