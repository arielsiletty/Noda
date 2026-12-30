import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const MAX_UINT48 = 2 ** 48 - 1;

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
  caller: Wallet,
  from: Address,
  recipient: Address,
  amount: bigint,
) {
  const { fhevm, publicClient, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: caller.account.address,
  });
  const txHash = await token.write.unwrap(
    [from, recipient, input.externalEuint64, input.inputProof],
    { account: caller.account },
  );

  const events = await publicClient.getContractEvents({
    address: token.address,
    abi: token.abi,
    eventName: "UnwrapRequested",
    fromBlock: 0n,
  });
  const event = events[events.length - 1];
  assert.ok(event, "expected UnwrapRequested event");
  const unwrapRequestId = event.args.unwrapRequestId;
  assert.ok(unwrapRequestId);
  assert.notEqual(unwrapRequestId, zeroHash, "unwrap request id must never be zero");

  return { txHash, unwrapRequestId };
}

async function finalizeRequest(harness: Harness, unwrapRequestId: Hex) {
  const { fhevm, token, wallets, networkHelpers } = harness;
  await networkHelpers.time.increase(Number(UNWRAP_DELAY));
  const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint64WithSignatures(
    {
      euint64: unwrapRequestId,
    },
  );

  await token.write.finalizeUnwrap(
    [unwrapRequestId, clearValue, checkSignaturesArgs.decryptionProof],
    { account: wallets.deployer.account },
  );

  return clearValue;
}

describe("NodaToken quarantine and returnDirty", () => {
  it("returns exactly the caller dirty balance, conserves taint, logs prevOut, and leaves clean balance unwrappable", async () => {
    const harness = await deployHarness();
    const { viem, wallets, usdcMock, token } = harness;
    const { alice, bob, carol } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const quarantine = getAddress(await token.read.quarantine());
    const rate = await token.read.rate();

    assert.equal(quarantine, getAddress(carol.account.address));

    await wrapFor(harness, alice, 1_000n);
    await transfer(harness, alice, bobAddress, 100n);
    await setDirty(harness, alice, 400n);

    await assertWalletState(harness, aliceAddress, 900n, 400n, "before returnDirty");
    await assertWalletState(harness, bobAddress, 100n, 0n, "bob before returnDirty");
    await assertWalletState(harness, quarantine, 0n, 0n, "quarantine before returnDirty");

    const dirtyBefore =
      (await readDirty(harness, aliceAddress)) +
      (await readDirty(harness, bobAddress)) +
      (await readDirty(harness, quarantine));
    assert.equal(dirtyBefore, 400n);
    assert.notEqual(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    assert.equal(await token.read.transferCount(), 1n);
    assert.equal(await token.read.lastOut([aliceAddress]), 1n);

    const simulation = await token.simulate.returnDirty({ account: alice.account.address });
    assert.equal(simulation.result, 2n);

    const returnTx = await token.write.returnDirty({ account: alice.account });
    await viem.assertions.emitWithArgs(returnTx, token, "DirtyReturned", [
      aliceAddress,
      quarantine,
      2n,
    ]);
    await viem.assertions.emitWithArgs(returnTx, token, "Logged", [2n, aliceAddress, quarantine]);

    assert.equal(await token.read.transferCount(), 2n);
    assert.equal(await token.read.lastOut([aliceAddress]), 2n);

    const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([2n]);
    assert.equal(getAddress(from), getAddress(aliceAddress));
    assert.equal(getAddress(to), getAddress(quarantine));
    assert.equal(prevOut, 1n);
    assert.equal(await readCleartext(harness, amountHandle as Hex), 400n);
    assert.equal(await readCleartext(harness, dirtyHandle as Hex), 400n);

    await assertWalletState(harness, aliceAddress, 500n, 0n, "alice after returnDirty");
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine after returnDirty");
    await assertWalletState(harness, bobAddress, 100n, 0n, "bob after returnDirty");
    assert.notEqual(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);

    const dirtyAfter =
      (await readDirty(harness, aliceAddress)) +
      (await readDirty(harness, bobAddress)) +
      (await readDirty(harness, quarantine));
    assert.equal(dirtyAfter, dirtyBefore, "taint conservation across returnDirty");

    // The dirty log handle is never decryptable by transfer parties or quarantine.
    for (const party of [aliceAddress, quarantine, bobAddress]) {
      await assert.rejects(
        decryptUint64(harness.fhevm, {
          euint64: dirtyHandle as Hex,
          contractAddress: token.address,
          userAddress: party,
        }),
        `dirty log handle must not be decryptable by ${party}`,
      );
    }

    // Quarantine receives no ACL on dirty state (contract-only allowThis).
    assert.equal(await token.read.isDirtyAllowedFor([quarantine, quarantine]), false);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, aliceAddress]), false);
    await assert.rejects(
      decryptUint64(harness.fhevm, {
        euint64: (await token.read.dirtyHandleOf([quarantine])) as Hex,
        contractAddress: token.address,
        userAddress: quarantine,
      }),
      "quarantine must not decrypt its own dirty handle",
    );

    // After returning the taint, the wallet can unwrap its full remaining clean balance.
    const { unwrapRequestId } = await requestUnwrap(
      harness,
      alice,
      aliceAddress,
      aliceAddress,
      500n,
    );
    assert.equal(await readCleartext(harness, unwrapRequestId), 500n);
    await assertWalletState(harness, aliceAddress, 0n, 0n, "alice after unwrap request");

    const clearValue = await finalizeRequest(harness, unwrapRequestId);
    assert.equal(clearValue, 500n);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 500n * rate);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 500n);
    assert.equal(await token.read.transferCount(), 2n, "burn must not add a transfer log entry");
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    await assertWalletState(harness, aliceAddress, 0n, 0n, "alice after finalize");
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine still tainted");
    assert.equal(
      await readCleartext(harness, (await token.read.confidentialTotalSupply()) as Hex),
      500n,
    );
  });

  it("treats never-tainted callers as a silent no-op and logs zero for initialized zero dirty", async () => {
    const harness = await deployHarness();
    const { viem, publicClient, wallets, token } = harness;
    const { alice } = wallets;
    const aliceAddress = alice.account.address;
    const quarantine = getAddress(await token.read.quarantine());

    await wrapFor(harness, alice, 500n);
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    await assertWalletState(harness, aliceAddress, 500n, 0n, "fresh clean wallet");
    await assertWalletState(harness, quarantine, 0n, 0n, "untouched quarantine");

    const noopSimulation = await token.simulate.returnDirty({ account: alice.account.address });
    assert.equal(noopSimulation.result, 0n);
    const noopTx = await token.write.returnDirty({ account: alice.account });
    const noopReceipt = await publicClient.waitForTransactionReceipt({ hash: noopTx });
    assert.equal(noopReceipt.logs.length, 0, "no-op must emit no events");
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([aliceAddress]), 0n);
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    await assertWalletState(harness, aliceAddress, 500n, 0n, "after no-op");
    await assertWalletState(harness, quarantine, 0n, 0n, "quarantine after no-op");

    const noopEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "DirtyReturned",
      fromBlock: 0n,
    });
    assert.equal(noopEvents.length, 0);

    // Once the dirty handle exists it is transferred even when its encrypted value is zero.
    await setDirty(harness, alice, 0n);
    assert.notEqual(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);

    const firstSimulation = await token.simulate.returnDirty({ account: alice.account.address });
    assert.equal(firstSimulation.result, 1n);
    const firstTx = await token.write.returnDirty({ account: alice.account });
    await viem.assertions.emitWithArgs(firstTx, token, "DirtyReturned", [
      aliceAddress,
      quarantine,
      1n,
    ]);
    await viem.assertions.emitWithArgs(firstTx, token, "Logged", [1n, aliceAddress, quarantine]);
    assert.equal(await token.read.transferCount(), 1n);
    assert.equal(await token.read.lastOut([aliceAddress]), 1n);

    let [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([1n]);
    assert.equal(getAddress(from), getAddress(aliceAddress));
    assert.equal(getAddress(to), getAddress(quarantine));
    assert.equal(prevOut, 0n);
    assert.equal(await readCleartext(harness, amountHandle as Hex), 0n);
    assert.equal(await readCleartext(harness, dirtyHandle as Hex), 0n);
    await assertWalletState(harness, aliceAddress, 500n, 0n, "after zero-handle transfer");
    await assertWalletState(harness, quarantine, 0n, 0n, "quarantine after zero-handle transfer");

    // A repeated call still uses the initialized zero handle and appends another zero log entry.
    const secondSimulation = await token.simulate.returnDirty({ account: alice.account.address });
    assert.equal(secondSimulation.result, 2n);
    const secondTx = await token.write.returnDirty({ account: alice.account });
    await viem.assertions.emitWithArgs(secondTx, token, "DirtyReturned", [
      aliceAddress,
      quarantine,
      2n,
    ]);
    await viem.assertions.emitWithArgs(secondTx, token, "Logged", [2n, aliceAddress, quarantine]);
    assert.equal(await token.read.transferCount(), 2n);
    assert.equal(await token.read.lastOut([aliceAddress]), 2n);

    [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([2n]);
    assert.equal(getAddress(from), getAddress(aliceAddress));
    assert.equal(getAddress(to), getAddress(quarantine));
    assert.equal(prevOut, 1n);
    assert.equal(await readCleartext(harness, amountHandle as Hex), 0n);
    assert.equal(await readCleartext(harness, dirtyHandle as Hex), 0n);
    await assertWalletState(harness, aliceAddress, 500n, 0n, "after second zero transfer");
    await assertWalletState(harness, quarantine, 0n, 0n, "quarantine after second zero transfer");

    const confidentialEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    // One wrap mint plus two zero-amount returnDirty transfers.
    assert.equal(confidentialEvents.length, 3);
    for (const event of confidentialEvents.slice(-2)) {
      assert.ok(event.args.from);
      assert.ok(event.args.to);
      assert.ok(event.args.amount);
      assert.equal(getAddress(event.args.from), getAddress(aliceAddress));
      assert.equal(getAddress(event.args.to), getAddress(quarantine));
      assert.equal(await readCleartext(harness, event.args.amount as Hex), 0n);
    }
  });

  it("keeps quarantine taint locked when an operator unwraps from quarantine", async () => {
    const harness = await deployHarness();
    const { wallets, usdcMock, token } = harness;
    const { deployer, alice, carol, exchange } = wallets;
    const quarantine = getAddress(await token.read.quarantine());
    const exchangeAddress = exchange.account.address;
    const rate = await token.read.rate();

    assert.equal(quarantine, getAddress(carol.account.address));

    // Give quarantine some clean balance first so only the clean part can ever leave.
    await wrapFor(harness, carol, 100n);
    await wrapFor(harness, alice, 400n);
    await setDirty(harness, alice, 400n);
    await token.write.returnDirty({ account: alice.account });

    await assertWalletState(harness, alice.account.address, 0n, 0n, "sender drained to quarantine");
    await assertWalletState(harness, quarantine, 500n, 400n, "quarantine funded");
    assert.equal(await token.read.isDirtyAllowedFor([quarantine, quarantine]), false);
    assert.equal(await token.read.isDirtyAllowedFor([quarantine, deployer.account.address]), false);

    await token.write.setOperator([deployer.account.address, MAX_UINT48], {
      account: carol.account,
    });

    const firstRequest = await requestUnwrap(harness, deployer, quarantine, exchangeAddress, 100n);
    assert.equal(
      await readCleartext(harness, firstRequest.unwrapRequestId),
      100n,
      "unwrap burns at most quarantine clean balance",
    );
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine after clean burn");
    assert.equal(await token.read.pendingUnwrapCount(), 1n);

    const firstPaid = await finalizeRequest(harness, firstRequest.unwrapRequestId);
    assert.equal(firstPaid, 100n);
    assert.equal(await usdcMock.read.balanceOf([exchangeAddress]), 100n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 400n);

    const secondRequest = await requestUnwrap(harness, deployer, quarantine, exchangeAddress, 200n);
    assert.equal(
      await readCleartext(harness, secondRequest.unwrapRequestId),
      0n,
      "tainted balance cannot be burned",
    );
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine after rejected burn");

    const secondPaid = await finalizeRequest(harness, secondRequest.unwrapRequestId);
    assert.equal(secondPaid, 0n);
    assert.equal(await usdcMock.read.balanceOf([exchangeAddress]), 100n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 400n);
    assert.equal(await token.read.transferCount(), 1n, "burn and finalize must not log transfers");
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    await assertWalletState(harness, quarantine, 400n, 400n, "quarantine taint locked");
    assert.equal(
      await readCleartext(harness, (await token.read.confidentialTotalSupply()) as Hex),
      400n,
    );
    assert.equal(
      getAddress(await token.read.unwrapRequester([secondRequest.unwrapRequestId])),
      zeroAddress,
    );
  });
});
