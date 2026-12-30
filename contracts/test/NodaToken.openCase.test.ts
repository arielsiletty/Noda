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
  const token = await viem.deployContract(
    "NodaToken",
    [
      usdcMock.address,
      wallets.councilMembers[0].account.address,
      wallets.exchange.account.address,
      UNWRAP_DELAY,
    ],
    { client: { wallet: wallets.deployer } },
  );

  return { ...fixture, usdcMock, token, council: wallets.councilMembers[0] };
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

function trackedAccounts(harness: Harness) {
  const { wallets } = harness;
  return [
    wallets.deployer.account.address,
    wallets.alice.account.address,
    wallets.bob.account.address,
    wallets.carol.account.address,
    ...wallets.councilMembers.map((member) => member.account.address),
  ];
}

async function assertDirtyWithinBalance(harness: Harness) {
  const accounts = [...trackedAccounts(harness), harness.wallets.exchange.account.address];
  for (const account of accounts) {
    const balance = await readBalance(harness, account);
    const dirty = await readDirty(harness, account);
    assert.ok(dirty <= balance, `dirty ${dirty} must be <= balance ${balance} for ${account}`);
  }
}

async function assertInvariantTwo(harness: Harness, expectedReported?: bigint) {
  const { token, wallets } = harness;
  const accounts = trackedAccounts(harness);
  const quarantine = wallets.exchange.account.address;

  let walletDirty = 0n;
  for (const account of accounts) {
    walletDirty += await readDirty(harness, account);
  }
  const quarantineDirty = await readDirty(harness, quarantine);

  let totalDebt = 0n;
  let reported = 0n;
  const caseCount = await token.read.caseCount();
  for (let caseId = 1n; caseId <= caseCount; caseId += 1n) {
    const [originTx, , active] = await token.read.cases([caseId]);
    if (!active) {
      continue;
    }
    for (const account of accounts) {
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

async function assertOpenedCase(
  harness: Harness,
  caseId: bigint,
  originTx: bigint,
  recipient: Address,
) {
  const { token } = harness;
  assert.equal(await token.read.caseOfOriginTx([originTx]), caseId);
  const [storedOrigin, , active, traced] = await token.read.cases([caseId]);
  assert.equal(storedOrigin, originTx);
  assert.equal(active, true);
  assert.equal(traced, false, "opening a case must leave traced false");
  assert.notEqual(await token.read.debtHandleOf([caseId, recipient]), zeroHash);
  assert.equal(await token.read.cursor([caseId, recipient]), originTx);
}

describe("NodaToken openCase direct dirtying", () => {
  it("direct hit: taints the origin recipient's full remaining balance with zero debt", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob } = wallets;
    const bobAddress = bob.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);

    assert.equal(await readBalance(harness, bobAddress), 1_000n);
    assert.equal(await readDirty(harness, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 0n);

    const openTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(openTx, token, "Applied", [1n, getAddress(bobAddress), 1n]);
    await viem.assertions.emitWithArgs(openTx, token, "CaseOpened", [1n, 1n]);

    assert.equal(await readBalance(harness, bobAddress), 1_000n);
    assert.equal(await readDirty(harness, bobAddress), 1_000n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await token.read.isCaseActive([1n]), true);
    await assertOpenedCase(harness, 1n, 1n, bobAddress);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_000n);
    assert.equal(invariant.walletDirty, 1_000n);
    assert.equal(invariant.totalDebt, 0n);
  });

  it("partial: taints the remaining balance and stores already-forwarded funds as debt", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 400n), 2n);

    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 0n);
    assert.equal(await readBalance(harness, carolAddress), 400n);
    assert.equal(await readDirty(harness, carolAddress), 0n);

    const openTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(openTx, token, "Applied", [1n, getAddress(bobAddress), 1n]);
    await viem.assertions.emitWithArgs(openTx, token, "CaseOpened", [1n, 1n]);

    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await readBalance(harness, carolAddress), 400n);
    assert.equal(await readDirty(harness, carolAddress), 0n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 0n);
    assert.equal(await token.read.caseOfOriginTx([1n]), 1n);
    await assertOpenedCase(harness, 1n, 1n, bobAddress);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_000n);
    assert.equal(invariant.walletDirty, 600n);
    assert.equal(invariant.totalDebt, 400n);
  });

  it("nothing left: records the full reported amount as debt when the wallet is empty", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 1_000n), 2n);

    assert.equal(await readBalance(harness, bobAddress), 0n);
    assert.equal(await readDirty(harness, bobAddress), 0n);
    assert.equal(await readBalance(harness, carolAddress), 1_000n);
    assert.equal(await readDirty(harness, carolAddress), 0n);

    const openTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(openTx, token, "Applied", [1n, getAddress(bobAddress), 1n]);
    await viem.assertions.emitWithArgs(openTx, token, "CaseOpened", [1n, 1n]);

    assert.equal(await readBalance(harness, bobAddress), 0n);
    assert.equal(await readDirty(harness, bobAddress), 0n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 1_000n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await readDirty(harness, carolAddress), 0n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 0n);
    await assertOpenedCase(harness, 1n, 1n, bobAddress);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_000n);
    assert.equal(invariant.walletDirty, 0n);
    assert.equal(invariant.totalDebt, 1_000n);
  });

  it("already dirty: hits only the clean balance and keeps per-case cursor/debt isolated", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;

    // Bob ends with balance 600 and pre-existing dirty 200 from case 1 before case 2 opens.
    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 200n), 1n);
    assert.equal(await transfer(harness, alice, bobAddress, 500n), 2n);
    assert.equal(await transfer(harness, bob, carolAddress, 100n), 3n);

    const firstOpenTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(firstOpenTx, token, "Applied", [
      1n,
      getAddress(bobAddress),
      1n,
    ]);
    await viem.assertions.emitWithArgs(firstOpenTx, token, "CaseOpened", [1n, 1n]);

    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 200n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);

    // Case 2 value 500 on dirty 200 / balance 600 (clean 400): hit 400, remainder 100 debt.
    const secondOpenTx = token.write.openCase([2n], { account: council.account });
    await viem.assertions.emitWithArgs(secondOpenTx, token, "Applied", [
      2n,
      getAddress(bobAddress),
      2n,
    ]);
    await viem.assertions.emitWithArgs(secondOpenTx, token, "CaseOpened", [2n, 2n]);

    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 100n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);

    // The earlier case's cursor and debt remain queryable and are not overwritten by case 2.
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    await assertOpenedCase(harness, 1n, 1n, bobAddress);
    await assertOpenedCase(harness, 2n, 2n, bobAddress);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 700n);
    assert.equal(invariant.walletDirty, 600n);
    assert.equal(invariant.totalDebt, 100n);
  });

  it("zero-moved origin: applies zero taint and zero debt while still seeding the cursor", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob } = wallets;
    const bobAddress = bob.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 0n), 1n);
    assert.equal(await readTransferAmount(harness, 1n), 0n);
    assert.equal(await readBalance(harness, bobAddress), 0n);

    const openTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(openTx, token, "Applied", [1n, getAddress(bobAddress), 1n]);
    await viem.assertions.emitWithArgs(openTx, token, "CaseOpened", [1n, 1n]);

    assert.equal(await readBalance(harness, bobAddress), 0n);
    assert.equal(await readDirty(harness, bobAddress), 0n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    await assertOpenedCase(harness, 1n, 1n, bobAddress);
    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 0n);
    assert.equal(invariant.walletDirty, 0n);
    assert.equal(invariant.totalDebt, 0n);
  });

  it("keeps superseded debt and cursor state queryable after later transfers and cases", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 400n), 2n);

    await token.write.openCase([1n], { account: council.account });
    const firstDebtHandle = await token.read.debtHandleOf([1n, bobAddress]);
    assert.notEqual(firstDebtHandle, zeroHash);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);

    // Later activity changes wallets and opens a second case on a downstream transfer.
    assert.equal(await transfer(harness, bob, carolAddress, 100n), 3n);
    const secondOpenTx = token.write.openCase([3n], { account: council.account });
    await viem.assertions.emitWithArgs(secondOpenTx, token, "Applied", [
      2n,
      getAddress(carolAddress),
      3n,
    ]);
    await viem.assertions.emitWithArgs(secondOpenTx, token, "CaseOpened", [2n, 3n]);

    assert.equal(await readBalance(harness, bobAddress), 500n);
    assert.equal(await readDirty(harness, bobAddress), 500n);
    assert.equal(await readBalance(harness, carolAddress), 500n);
    assert.equal(await readDirty(harness, carolAddress), 200n);

    // Case 1's encrypted debt handle and public cursor were not overwritten by case 2 or transfers.
    assert.equal(await token.read.debtHandleOf([1n, bobAddress]), firstDebtHandle);
    assert.equal(await readCleartext(harness, firstDebtHandle as Hex), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 3n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 0n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 0n);
    await assertOpenedCase(harness, 1n, 1n, bobAddress);
    await assertOpenedCase(harness, 2n, 3n, carolAddress);

    for (const party of [
      bobAddress,
      carolAddress,
      council.account.address,
      wallets.deployer.account.address,
    ]) {
      await assert.rejects(
        decryptUint64(harness.fhevm, {
          euint64: firstDebtHandle as Hex,
          contractAddress: token.address,
          userAddress: party,
        }),
        `superseded debt handle must stay non-decryptable by ${party}`,
      );
    }

    await assertDirtyWithinBalance(harness);
    const invariant = await assertInvariantTwo(harness, 1_100n);
    assert.equal(invariant.walletDirty, 700n);
    assert.equal(invariant.totalDebt, 400n);
  });
});
