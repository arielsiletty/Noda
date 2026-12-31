import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

async function deployToken() {
  const fixture = await createFhevmFixture();
  const { viem, wallets } = fixture;
  const usdcMock = await deployUSDCMock(viem, { account: wallets.deployer });
  const quarantine = wallets.councilMembers[4].account.address;
  const token = await viem.deployContract(
    "NodaToken",
    [usdcMock.address, wallets.councilMembers[0].account.address, quarantine, UNWRAP_DELAY],
    { client: { wallet: wallets.deployer } },
  );

  return {
    ...fixture,
    usdcMock,
    token,
    council: wallets.councilMembers[0],
    quarantine,
  };
}

type Harness = Awaited<ReturnType<typeof deployToken>>;
type Wallet = Harness["wallets"]["alice"];

async function wrapFor(harness: Harness, wallet: Wallet, amount: bigint) {
  const { usdcMock, token, wallets } = harness;
  await usdcMock.write.mint([wallet.account.address, amount], {
    account: wallets.deployer.account,
  });
  await usdcMock.write.approve([token.address, amount], { account: wallet.account });
  await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
}

async function transfer(harness: Harness, sender: Wallet, to: Address, amount: bigint) {
  const { fhevm, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: sender.account.address,
  });
  await token.write.confidentialTransfer([to, input.externalEuint64, input.inputProof], {
    account: sender.account,
  });
  return token.read.transferCount();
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

async function readDebt(harness: Harness, caseId: bigint, address: Address) {
  const handle = await harness.token.read.debtHandleOf([caseId, address]);
  if (handle === zeroHash) {
    return 0n;
  }
  return readCleartext(harness, handle as Hex);
}

async function readTransferAmount(harness: Harness, transferId: bigint) {
  const [, , , amountHandle] = await harness.token.read.getTransfer([transferId]);
  return readCleartext(harness, amountHandle as Hex);
}

async function readTransferDirty(harness: Harness, transferId: bigint) {
  const [, , , , dirtyHandle] = await harness.token.read.getTransfer([transferId]);
  return readCleartext(harness, dirtyHandle as Hex);
}

function trackedAccounts(harness: Harness) {
  const { wallets } = harness;
  return [
    wallets.deployer.account.address,
    wallets.alice.account.address,
    wallets.bob.account.address,
    wallets.carol.account.address,
    ...wallets.councilMembers.slice(0, 4).map((member) => member.account.address),
    wallets.exchange.account.address,
  ];
}

async function assertDirtyWithinBalance(harness: Harness) {
  const accounts = [...trackedAccounts(harness), harness.quarantine];
  for (const account of accounts) {
    const balance = await readBalance(harness, account);
    const dirty = await readDirty(harness, account);
    assert.ok(dirty <= balance, `dirty ${dirty} must be <= balance ${balance} for ${account}`);
  }
}

// Invariant 2 excludes `Transfer.dirty`: it is a historical per-transfer annotation of moved taint
// and counting it alongside wallet dirty and case debt would double-count. Tests assert transfer
// dirty separately where relevant.
async function assertInvariantTwo(harness: Harness, expectedReported?: bigint) {
  const { token } = harness;
  const accounts = trackedAccounts(harness);
  const allAccounts = [...accounts, harness.quarantine];

  let walletDirty = 0n;
  for (const account of accounts) {
    walletDirty += await readDirty(harness, account);
  }
  const quarantineDirty = await readDirty(harness, harness.quarantine);

  let totalDebt = 0n;
  let reported = 0n;
  const caseCount = await token.read.caseCount();
  for (let caseId = 1n; caseId <= caseCount; caseId += 1n) {
    const [originTx, , active] = await token.read.cases([caseId]);
    if (!active) {
      continue;
    }
    for (const account of allAccounts) {
      totalDebt += await readDebt(harness, caseId, account);
    }
    reported += await readTransferAmount(harness, originTx);
  }

  assert.equal(
    walletDirty + quarantineDirty + totalDebt,
    reported,
    "invariant 2: wallet dirty + quarantine dirty + active-case debt must equal reported total",
  );
  if (expectedReported !== undefined) {
    assert.equal(reported, expectedReported, "active reported total");
  }

  return { walletDirty, quarantineDirty, totalDebt, reported };
}

async function assertWallet(
  harness: Harness,
  address: Address,
  expectedBalance: bigint,
  expectedDirty: bigint,
  context: string,
) {
  assert.equal(await readBalance(harness, address), expectedBalance, `${context}: balance`);
  assert.equal(await readDirty(harness, address), expectedDirty, `${context}: dirty`);
}

async function requestUnwrap(harness: Harness, wallet: Wallet, amount: bigint) {
  const { fhevm, publicClient, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: wallet.account.address,
  });
  await token.write.unwrap(
    [wallet.account.address, wallet.account.address, input.externalEuint64, input.inputProof],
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
  const unwrapRequestId = event.args.unwrapRequestId;
  assert.ok(unwrapRequestId);
  assert.notEqual(unwrapRequestId, zeroHash);
  return unwrapRequestId;
}

async function finalizeUnwrap(harness: Harness, unwrapRequestId: Hex) {
  await harness.networkHelpers.time.increase(Number(UNWRAP_DELAY));
  const { clearValue, checkSignaturesArgs } =
    await harness.fhevm.helpers.decryptPublicUint64WithSignatures({
      euint64: unwrapRequestId,
    });
  await harness.token.write.finalizeUnwrap(
    [unwrapRequestId, clearValue, checkSignaturesArgs.decryptionProof],
    { account: harness.wallets.deployer.account },
  );
  return clearValue;
}

describe("NodaToken trace scenarios", () => {
  it("PRD 5.3 table: case opened at theft time propagates taint on dirty-first transfers and blocks thief unwrap", async () => {
    const harness = await deployToken();
    const { wallets, token, council, usdcMock } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const exchangeAddress = exchange.account.address;

    await wrapFor(harness, alice, 1_000n);
    await wrapFor(harness, carol, 500n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);

    // No downstream transfers exist yet, so openedAtTx is 1 and later transfers are direct dirty-first moves.
    await token.write.openCase([1n], { account: council.account });
    await assertWallet(harness, bobAddress, 1_000n, 1_000n, "thief after open");
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    await assertInvariantTwo(harness, 1_000n);

    assert.equal(await transfer(harness, bob, carolAddress, 400n), 2n);
    await assertWallet(harness, bobAddress, 600n, 600n, "thief after sending 400");
    await assertWallet(harness, carolAddress, 900n, 400n, "intermediary after receiving 400");
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 1_000n);

    assert.equal(await transfer(harness, carol, exchangeAddress, 100n), 3n);
    await assertWallet(harness, carolAddress, 800n, 300n, "intermediary after sending 100");
    await assertWallet(harness, exchangeAddress, 100n, 100n, "exchange after receiving 100");
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 1_000n);

    // A fully tainted thief cannot unwrap: the request clamps to a zero burn and pays nothing.
    const underlyingBefore = await usdcMock.read.balanceOf([token.address]);
    const requestId = await requestUnwrap(harness, bob, 600n);
    await assertWallet(harness, bobAddress, 600n, 600n, "thief after blocked unwrap request");
    assert.equal(await finalizeUnwrap(harness, requestId), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), underlyingBefore);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    await assertWallet(harness, bobAddress, 600n, 600n, "thief after blocked unwrap finalize");
    await assertInvariantTwo(harness, 1_000n);
  });

  it("late report with trace reproduces the PRD 5.3 final numbers through intermediary clean funds", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol, deployer, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const exchangeAddress = exchange.account.address;
    const deployerAddress = deployer.account.address;

    await wrapFor(harness, alice, 1_000n);
    await wrapFor(harness, carol, 500n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 400n), 2n);
    assert.equal(await transfer(harness, carol, exchangeAddress, 100n), 3n);
    // Padding transfer keeps the downstream transfer ids (2 and 3) strictly below openedAtTx (4).
    assert.equal(await transfer(harness, alice, deployerAddress, 0n), 4n);

    await assertWallet(harness, bobAddress, 600n, 0n, "thief before report");
    await assertWallet(harness, carolAddress, 800n, 0n, "intermediary before report");
    await assertWallet(harness, exchangeAddress, 100n, 0n, "exchange before report");

    await token.write.openCase([1n], { account: council.account });
    await assertWallet(harness, bobAddress, 600n, 600n, "thief after open");
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    await assertInvariantTwo(harness, 1_000n);

    await token.write.trace([1n, 2n], { account: deployer.account });
    await assertWallet(harness, bobAddress, 600n, 600n, "thief after trace");
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    assert.equal(await readTransferDirty(harness, 2n), 400n);
    await assertWallet(harness, carolAddress, 800n, 400n, "intermediary after incoming trace");
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 2n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 1_000n);

    await token.write.trace([1n, 3n], { account: exchange.account });
    await assertWallet(harness, carolAddress, 800n, 300n, "intermediary after outgoing trace");
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 3n);
    assert.equal(await readTransferDirty(harness, 3n), 100n);
    await assertWallet(harness, exchangeAddress, 100n, 100n, "exchange after outgoing trace");
    assert.equal(await readDebt(harness, 1n, exchangeAddress), 0n);
    assert.equal(await token.read.cursor([1n, exchangeAddress]), 3n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 1_000n);
  });

  it("propagates taint across three hops and seeds each cursor along the chain", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol, deployer, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const deployerAddress = deployer.account.address;
    const exchangeAddress = exchange.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 600n), 2n);
    assert.equal(await transfer(harness, carol, deployerAddress, 400n), 3n);
    assert.equal(await transfer(harness, deployer, exchangeAddress, 150n), 4n);
    // Padding transfer keeps downstream ids 2..4 below openedAtTx (5).
    assert.equal(await transfer(harness, alice, carolAddress, 0n), 5n);

    await token.write.openCase([1n], { account: council.account });
    assert.equal(await readDirty(harness, bobAddress), 400n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 600n);
    await assertInvariantTwo(harness, 1_000n);

    await token.write.trace([1n, 2n], { account: deployer.account });
    assert.equal(await readTransferDirty(harness, 2n), 600n);
    await assertWallet(harness, bobAddress, 400n, 400n, "hop 1 sender");
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    await assertWallet(harness, carolAddress, 200n, 200n, "hop 1 recipient");
    assert.equal(await readDebt(harness, 1n, carolAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    await assertInvariantTwo(harness, 1_000n);

    await token.write.trace([1n, 3n], { account: exchange.account });
    assert.equal(await readTransferDirty(harness, 3n), 400n);
    await assertWallet(harness, carolAddress, 200n, 200n, "hop 2 sender");
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    await assertWallet(harness, deployerAddress, 250n, 250n, "hop 2 recipient");
    assert.equal(await readDebt(harness, 1n, deployerAddress), 150n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 3n);
    await assertInvariantTwo(harness, 1_000n);

    await token.write.trace([1n, 4n], { account: alice.account });
    assert.equal(await readTransferDirty(harness, 4n), 150n);
    await assertWallet(harness, deployerAddress, 250n, 250n, "hop 3 sender");
    assert.equal(await readDebt(harness, 1n, deployerAddress), 0n);
    // The final recipient's dirt is the minimum amount along the stolen-funds chain (150).
    await assertWallet(harness, exchangeAddress, 150n, 150n, "hop 3 recipient");
    assert.equal(await readDebt(harness, 1n, exchangeAddress), 0n);
    assert.deepEqual(
      [
        await token.read.cursor([1n, bobAddress]),
        await token.read.cursor([1n, carolAddress]),
        await token.read.cursor([1n, deployerAddress]),
        await token.read.cursor([1n, exchangeAddress]),
      ],
      [2n, 3n, 4n, 4n],
    );
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_000n);
    assert.equal(invariant.totalDebt, 0n);
  });

  it("splits stolen funds across four wallets and taints each recipient by 250", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol, deployer, exchange, councilMembers } = wallets;
    const bobAddress = bob.account.address;
    const splitRecipients = [
      carol.account.address,
      deployer.account.address,
      exchange.account.address,
      councilMembers[1].account.address,
    ];

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    const transferIds: bigint[] = [];
    for (const [index, recipient] of splitRecipients.entries()) {
      transferIds.push(await transfer(harness, bob, recipient, 250n));
      assert.equal(transferIds[index], BigInt(index + 2));
    }
    // Padding transfer keeps split ids 2..5 below openedAtTx (6).
    assert.equal(await transfer(harness, alice, carol.account.address, 0n), 6n);

    await token.write.openCase([1n], { account: council.account });
    await assertWallet(harness, bobAddress, 0n, 0n, "thief after open");
    assert.equal(await readDebt(harness, 1n, bobAddress), 1_000n);
    await assertInvariantTwo(harness, 1_000n);

    for (const [index, transferId] of transferIds.entries()) {
      await token.write.trace([1n, transferId], { account: alice.account });
      assert.equal(await readTransferDirty(harness, transferId), 250n);
      assert.equal(await readDebt(harness, 1n, bobAddress), 1_000n - 250n * BigInt(index + 1));
      await assertWallet(harness, splitRecipients[index]!, 250n, 250n, `split recipient ${index}`);
      await assertInvariantTwo(harness, 1_000n);
    }

    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 5n);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_000n);
    assert.equal(invariant.totalDebt, 0n);
  });

  it("mixes clean funds, sends taint out first, and leaves the intermediary with 300 clean", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol, deployer, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const exchangeAddress = exchange.account.address;
    const deployerAddress = deployer.account.address;

    await wrapFor(harness, alice, 1_000n);
    await wrapFor(harness, carol, 500n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 400n), 2n);
    // Padding keeps the tainted-history transfer id 2 below openedAtTx (3).
    assert.equal(await transfer(harness, alice, deployerAddress, 0n), 3n);
    await assertWallet(harness, carolAddress, 900n, 0n, "intermediary before report");

    await token.write.openCase([1n], { account: council.account });
    await assertInvariantTwo(harness, 1_000n);

    // Trace moves the full 400 to the intermediary, which had 500 clean before receiving it.
    await token.write.trace([1n, 2n], { account: deployer.account });
    await assertWallet(harness, bobAddress, 600n, 600n, "thief after trace");
    await assertWallet(harness, carolAddress, 900n, 400n, "intermediary after trace");
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    await assertInvariantTwo(harness, 1_000n);

    // The intermediary then sends 600 of the mixed 900 balance to the final recipient.
    assert.equal(await transfer(harness, carol, exchangeAddress, 600n), 4n);
    await assertWallet(harness, carolAddress, 300n, 0n, "intermediary after mixing send");
    await assertWallet(harness, exchangeAddress, 600n, 400n, "final recipient after mixing send");
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_000n);
    assert.equal(invariant.totalDebt, 0n);
  });

  it("rejects every ordering attack and inactive-case trace without mutating state", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, deployer: deployerWallet, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const exchangeAddress = exchange.account.address;
    const deployerAddress = deployerWallet.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 100n), 2n);
    assert.equal(await transfer(harness, bob, exchangeAddress, 100n), 3n);
    // Zero-amount transfer from an off-trace account: both an AddressNotOnTrace target and zero case origin.
    assert.equal(await transfer(harness, deployerWallet, exchangeAddress, 0n), 4n);

    await token.write.openCase([1n], { account: council.account });
    await assertWallet(harness, bobAddress, 800n, 800n, "thief after open");
    assert.equal(await readDebt(harness, 1n, bobAddress), 200n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    await assertInvariantTwo(harness, 1_000n);

    // Skipping the first outgoing transfer is rejected.
    assert.equal(await token.read.isTraceable([1n, 3n]), false);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, 3n], { account: alice.account }),
      token,
      "TransferSkipped",
      [3n, 1n],
    );

    // Sender with no cursor yet is not on the trace.
    assert.equal(await token.read.isTraceable([1n, 4n]), false);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, 4n], { account: alice.account }),
      token,
      "AddressNotOnTrace",
      [1n, getAddress(deployerAddress)],
    );

    // First eligible transfer succeeds.
    await token.write.trace([1n, 2n], { account: deployerWallet.account });
    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 100n);
    await assertWallet(harness, carolAddress, 100n, 100n, "carol after first trace");
    await assertInvariantTwo(harness, 1_000n);

    // Re-tracing the same transfer is out of order.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, 2n], { account: alice.account }),
      token,
      "TraceOutOfOrder",
      [2n, 2n],
    );

    // Post-open transfer from an on-trace address is rejected because openedAtTx is 4.
    assert.equal(await transfer(harness, carol, exchangeAddress, 10n), 5n);
    assert.equal(await token.read.isTraceable([1n, 5n]), false);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, 5n], { account: alice.account }),
      token,
      "TransferAfterCaseOpen",
      [5n, 4n],
    );

    // Clearing a zero-taint case deactivates it; tracing it then fails with CaseNotActive.
    await token.write.openCase([4n], { account: council.account });
    await token.write.clearCase([2n], { account: council.account });
    assert.equal(await token.read.isTraceable([2n, 2n]), false);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([2n, 2n], { account: alice.account }),
      token,
      "CaseNotActive",
      [2n],
    );

    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 100n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 1_000n);
  });

  it("traces two cases through the same intermediary with isolated per-case debt and cursors", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol, deployer, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const exchangeAddress = exchange.account.address;
    const deployerAddress = deployer.account.address;

    await wrapFor(harness, alice, 500n);
    assert.equal(await transfer(harness, alice, bobAddress, 300n), 1n);
    assert.equal(await transfer(harness, alice, bobAddress, 200n), 2n);
    assert.equal(await transfer(harness, bob, carolAddress, 250n), 3n);
    assert.equal(await transfer(harness, carol, exchangeAddress, 100n), 4n);
    // Padding keeps transfers 3 and 4 below openedAtTx (5).
    assert.equal(await transfer(harness, alice, deployerAddress, 0n), 5n);

    await assertWallet(harness, bobAddress, 250n, 0n, "thief before cases");
    await assertWallet(harness, carolAddress, 150n, 0n, "intermediary before cases");
    await assertWallet(harness, exchangeAddress, 100n, 0n, "exchange before cases");

    await token.write.openCase([1n], { account: council.account });
    await token.write.openCase([2n], { account: council.account });
    await assertWallet(harness, bobAddress, 250n, 250n, "thief after both opens");
    assert.equal(await readDebt(harness, 1n, bobAddress), 50n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 200n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);
    await assertInvariantTwo(harness, 500n);

    // Case A moves only its own 50 debt through thief -> intermediary.
    await token.write.trace([1n, 3n], { account: deployer.account });
    assert.equal(await readTransferDirty(harness, 3n), 50n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 3n);
    // Case B's debt and cursor were untouched.
    assert.equal(await readDebt(harness, 2n, bobAddress), 200n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);
    await assertWallet(harness, carolAddress, 150n, 50n, "intermediary after case A inbound");
    assert.equal(await token.read.cursor([1n, carolAddress]), 3n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 0n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 500n);

    // Case B moves its 200 debt through the same transfer; intermediary splits hit 100 plus 100 debt.
    await token.write.trace([2n, 3n], { account: deployer.account });
    assert.equal(await readTransferDirty(harness, 3n), 250n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 0n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 3n);
    await assertWallet(harness, carolAddress, 150n, 150n, "intermediary after case B inbound");
    assert.equal(await readDebt(harness, 2n, carolAddress), 100n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 3n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 500n);

    // Case A carries its 50 of attributed dirty onward to the exchange.
    await token.write.trace([1n, 4n], { account: deployer.account });
    assert.equal(await readTransferDirty(harness, 4n), 50n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 4n);
    await assertWallet(harness, carolAddress, 150n, 100n, "intermediary after case A outbound");
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await readDebt(harness, 2n, carolAddress), 100n);
    await assertWallet(harness, exchangeAddress, 100n, 50n, "exchange after case A outbound");
    assert.equal(await token.read.cursor([1n, exchangeAddress]), 4n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 500n);

    // Case B carries its remaining 100 debt onward; exchange absorbs 50 and keeps 50 debt.
    await token.write.trace([2n, 4n], { account: deployer.account });
    assert.equal(await readTransferDirty(harness, 4n), 150n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 4n);
    assert.equal(await readDebt(harness, 2n, carolAddress), 0n);
    await assertWallet(harness, carolAddress, 150n, 100n, "intermediary after case B outbound");
    await assertWallet(harness, exchangeAddress, 100n, 100n, "exchange after case B outbound");
    assert.equal(await readDebt(harness, 2n, exchangeAddress), 50n);
    assert.equal(await token.read.cursor([2n, exchangeAddress]), 4n);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 500n);
    assert.equal(invariant.totalDebt, 50n);
  });

  it("blocks council clear with CaseAlreadyTraced after any real trace executes", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, deployer, exchange } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const exchangeAddress = exchange.account.address;
    const deployerAddress = deployer.account.address;

    await wrapFor(harness, alice, 500n);
    assert.equal(await transfer(harness, alice, bobAddress, 500n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 100n), 2n);
    // Padding keeps the traceable transfer id 2 below openedAtTx (3).
    assert.equal(await transfer(harness, alice, deployerAddress, 0n), 3n);

    await token.write.openCase([1n], { account: council.account });
    assert.equal(await token.read.caseTraced([1n]), false);
    await assertInvariantTwo(harness, 500n);

    await token.write.trace([1n, 2n], { account: exchange.account });
    assert.equal(await token.read.caseTraced([1n]), true);
    await assertWallet(harness, bobAddress, 400n, 400n, "thief after trace");
    await assertWallet(harness, carolAddress, 100n, 100n, "intermediary after trace");
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    await assertWallet(harness, exchangeAddress, 0n, 0n, "exchange untouched");
    await assertInvariantTwo(harness, 500n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.clearCase([1n], { account: council.account }),
      token,
      "CaseAlreadyTraced",
      [1n],
    );
    assert.deepEqual(await token.read.cases([1n]), [1n, 3n, true, true]);
    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    await assertDirtyWithinBalance(harness);
    await assertInvariantTwo(harness, 500n);
  });
});
