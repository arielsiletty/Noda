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

describe("NodaToken trace debt propagation", () => {
  it("propagates taint across a 2-hop chain and conserves taint through trace and returnDirty", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, deployer } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const deployerAddress = deployer.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 400n), 2n);
    assert.equal(await transfer(harness, carol, deployerAddress, 150n), 3n);
    // Padding transfer makes openedAtTx (4) strictly greater than the pre-open downstream ids.
    assert.equal(await transfer(harness, alice, carolAddress, 0n), 4n);

    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readBalance(harness, carolAddress), 250n);
    assert.equal(await readBalance(harness, deployerAddress), 150n);
    assert.equal(await readTransferDirty(harness, 2n), 0n);
    assert.equal(await readTransferDirty(harness, 3n), 0n);

    await token.write.openCase([1n], { account: council.account });

    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await readDirty(harness, carolAddress), 0n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 0n);
    await assertDirtyWithinBalance(harness);
    const beforeTrace = await assertInvariantTwo(harness, 1_000n);
    assert.equal(beforeTrace.walletDirty, 600n);
    assert.equal(beforeTrace.totalDebt, 400n);

    // First hop: Bob's 400 debt moves onto his outgoing 400 transfer to Carol.
    const firstTraceTx = token.write.trace([1n, 2n], { account: alice.account });
    await viem.assertions.emitWithArgs(firstTraceTx, token, "Applied", [
      1n,
      getAddress(carolAddress),
      2n,
    ]);
    await viem.assertions.emitWithArgs(firstTraceTx, token, "Traced", [1n, 2n]);

    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    // Transfer.dirty is a historical annotation equal to the taint that moved on this transfer; it is
    // excluded from invariant 2 because the same taint is also counted at the recipient.
    assert.equal(await readTransferDirty(harness, 2n), 400n);
    assert.equal(await readDirty(harness, carolAddress), 250n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 150n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 2n);
    await assertDirtyWithinBalance(harness);
    const afterFirstTrace = await assertInvariantTwo(harness, 1_000n);
    assert.equal(afterFirstTrace.walletDirty, 850n);
    assert.equal(afterFirstTrace.totalDebt, 150n);
    assert.equal(
      afterFirstTrace.walletDirty + afterFirstTrace.quarantineDirty + afterFirstTrace.totalDebt,
      beforeTrace.walletDirty + beforeTrace.quarantineDirty + beforeTrace.totalDebt,
      "trace must conserve wallet dirty + quarantine dirty + active-case debt",
    );

    // No keeper or participant gets ACL access to the handles touched by trace.
    const bobDebtHandle = (await token.read.debtHandleOf([1n, bobAddress])) as Hex;
    const carolDirtyHandle = (await token.read.dirtyHandleOf([carolAddress])) as Hex;
    const transferDirtyHandle = (await token.read.getTransfer([2n]))[4] as Hex;
    for (const handle of [bobDebtHandle, carolDirtyHandle, transferDirtyHandle]) {
      for (const party of [
        alice.account.address,
        bobAddress,
        carolAddress,
        deployerAddress,
        council.account.address,
      ]) {
        await assert.rejects(
          decryptUint64(harness.fhevm, {
            euint64: handle,
            contractAddress: token.address,
            userAddress: party,
          }),
          `trace handle ${handle} must stay non-decryptable by ${party}`,
        );
      }
    }

    // Second hop: Carol's 150 debt moves onto her outgoing 150 transfer to Deployer.
    const secondTraceTx = token.write.trace([1n, 3n], { account: bob.account });
    await viem.assertions.emitWithArgs(secondTraceTx, token, "Applied", [
      1n,
      getAddress(deployerAddress),
      3n,
    ]);
    await viem.assertions.emitWithArgs(secondTraceTx, token, "Traced", [1n, 3n]);

    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 3n);
    assert.equal(await readTransferDirty(harness, 3n), 150n);
    assert.equal(await readDirty(harness, deployerAddress), 150n);
    assert.equal(await readDebt(harness, 1n, deployerAddress), 0n);
    assert.equal(await token.read.cursor([1n, deployerAddress]), 3n);
    await assertDirtyWithinBalance(harness);
    const afterSecondTrace = await assertInvariantTwo(harness, 1_000n);
    assert.equal(afterSecondTrace.walletDirty, 1_000n);
    assert.equal(afterSecondTrace.totalDebt, 0n);
    assert.equal(
      afterSecondTrace.walletDirty + afterSecondTrace.quarantineDirty + afterSecondTrace.totalDebt,
      beforeTrace.walletDirty + beforeTrace.quarantineDirty + beforeTrace.totalDebt,
    );

    // ReturnDirty moves Carol's taint to quarantine without changing invariant 2.
    await token.write.returnDirty({ account: carol.account });
    assert.equal(await readDirty(harness, carolAddress), 0n);
    await assertDirtyWithinBalance(harness);
    const afterReturn = await assertInvariantTwo(harness, 1_000n);
    assert.equal(afterReturn.quarantineDirty, 250n);
    assert.equal(afterReturn.walletDirty, 750n);
    assert.equal(afterReturn.totalDebt, 0n);
  });

  it("moves partial transfer amounts, leaves sender debt for later transfers, and splits recipient into dirty plus debt", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, deployer } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const deployerAddress = deployer.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 400n), 1n);
    assert.equal(await transfer(harness, bob, carolAddress, 100n), 2n);
    assert.equal(await transfer(harness, bob, deployerAddress, 50n), 3n);
    assert.equal(await transfer(harness, carol, deployerAddress, 60n), 4n);
    // Padding transfer keeps every downstream id strictly below openedAtTx (5).
    assert.equal(await transfer(harness, alice, bobAddress, 0n), 5n);

    assert.equal(await readBalance(harness, bobAddress), 250n);
    assert.equal(await readBalance(harness, carolAddress), 40n);
    assert.equal(await readBalance(harness, deployerAddress), 110n);

    await token.write.openCase([1n], { account: council.account });
    assert.equal(await readDirty(harness, bobAddress), 250n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 150n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    await assertDirtyWithinBalance(harness);
    const beforeTrace = await assertInvariantTwo(harness, 400n);
    assert.equal(beforeTrace.walletDirty, 250n);
    assert.equal(beforeTrace.totalDebt, 150n);

    // Bob's 100 transfer is smaller than his 150 debt: move 100, keep 50 debt for his next transfer.
    await token.write.trace([1n, 2n], { account: alice.account });
    assert.equal(await readDebt(harness, 1n, bobAddress), 50n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 2n);
    assert.equal(await readTransferDirty(harness, 2n), 100n);
    // Carol holds only 40; 40 becomes dirty and the remaining 60 is recorded as new debt.
    assert.equal(await readDirty(harness, carolAddress), 40n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 60n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 2n);
    await assertDirtyWithinBalance(harness);
    const afterFirstTrace = await assertInvariantTwo(harness, 400n);
    assert.equal(afterFirstTrace.walletDirty, 290n);
    assert.equal(afterFirstTrace.totalDebt, 110n);

    // Bob's next outgoing 50 transfer consumes the leftover 50 sender debt.
    await token.write.trace([1n, 3n], { account: alice.account });
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 3n);
    assert.equal(await readTransferDirty(harness, 3n), 50n);
    assert.equal(await readDirty(harness, deployerAddress), 50n);
    assert.equal(await readDebt(harness, 1n, deployerAddress), 0n);
    assert.equal(await token.read.cursor([1n, deployerAddress]), 3n);
    // Carol's debt is untouched by Bob's second trace; her own outgoing transfer is still untraced.
    assert.equal(await readDebt(harness, 1n, carolAddress), 60n);
    assert.equal(await readTransferDirty(harness, 4n), 0n);
    await assertDirtyWithinBalance(harness);
    const afterSecondTrace = await assertInvariantTwo(harness, 400n);
    assert.equal(afterSecondTrace.walletDirty, 340n);
    assert.equal(afterSecondTrace.totalDebt, 60n);

    // Tracing Carol's 60 transfer later moves her remaining debt to Deployer, whose cursor stays seeded once.
    await token.write.trace([1n, 4n], { account: carol.account });
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 4n);
    assert.equal(await readTransferDirty(harness, 4n), 60n);
    assert.equal(await readDirty(harness, deployerAddress), 110n);
    assert.equal(await readDebt(harness, 1n, deployerAddress), 0n);
    assert.equal(await token.read.cursor([1n, deployerAddress]), 3n);
    await assertDirtyWithinBalance(harness);
    const afterThirdTrace = await assertInvariantTwo(harness, 400n);
    assert.equal(afterThirdTrace.walletDirty, 400n);
    assert.equal(afterThirdTrace.totalDebt, 0n);
  });

  it("propagates two overlapping cases independently and accumulates transfer dirty without exceeding balance", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 300n), 1n);
    assert.equal(await transfer(harness, alice, bobAddress, 200n), 2n);
    assert.equal(await transfer(harness, bob, carolAddress, 250n), 3n);
    assert.equal(await transfer(harness, alice, carolAddress, 0n), 4n);

    assert.equal(await readBalance(harness, bobAddress), 250n);
    assert.equal(await readBalance(harness, carolAddress), 250n);

    // Case 1 hits Bob's full clean 250 and stores 50 debt.
    await token.write.openCase([1n], { account: council.account });
    // Case 2 sees Bob's dirty 250 on balance 250 (clean 0), so all 200 becomes debt.
    await token.write.openCase([2n], { account: council.account });
    assert.equal(await readDirty(harness, bobAddress), 250n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 50n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 200n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);
    await assertDirtyWithinBalance(harness);
    const beforeTrace = await assertInvariantTwo(harness, 500n);
    assert.equal(beforeTrace.walletDirty, 250n);
    assert.equal(beforeTrace.totalDebt, 250n);

    // Tracing Bob's shared outgoing transfer for case 1 moves only case 1's 50 debt.
    const caseOneTraceTx = token.write.trace([1n, 3n], { account: alice.account });
    await viem.assertions.emitWithArgs(caseOneTraceTx, token, "Applied", [
      1n,
      getAddress(carolAddress),
      3n,
    ]);
    await viem.assertions.emitWithArgs(caseOneTraceTx, token, "Traced", [1n, 3n]);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 3n);
    assert.equal(await readTransferDirty(harness, 3n), 50n);
    assert.equal(await readDirty(harness, carolAddress), 50n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 0n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 3n);
    // Case 2's debt and cursor are untouched by case 1's trace.
    assert.equal(await readDebt(harness, 2n, bobAddress), 200n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);
    assert.equal(await readDebt(harness, 2n, carolAddress), 0n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 0n);
    await assertDirtyWithinBalance(harness);
    const afterCaseOne = await assertInvariantTwo(harness, 500n);
    assert.equal(afterCaseOne.walletDirty, 300n);
    assert.equal(afterCaseOne.totalDebt, 200n);

    // Tracing the same transfer for case 2 accumulates 200 more into the shared Transfer.dirty handle.
    const caseTwoTraceTx = token.write.trace([2n, 3n], { account: bob.account });
    await viem.assertions.emitWithArgs(caseTwoTraceTx, token, "Applied", [
      2n,
      getAddress(carolAddress),
      3n,
    ]);
    await viem.assertions.emitWithArgs(caseTwoTraceTx, token, "Traced", [2n, 3n]);
    assert.equal(await readDebt(harness, 2n, bobAddress), 0n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 3n);
    assert.equal(await readTransferDirty(harness, 3n), 250n);
    // Carol was already dirty 50 from case 1; case 2 hits her remaining clean 200.
    assert.equal(await readDirty(harness, carolAddress), 250n);
    assert.equal(await readDebt(harness, 2n, carolAddress), 0n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 3n);
    await assertDirtyWithinBalance(harness);
    const afterCaseTwo = await assertInvariantTwo(harness, 500n);
    assert.equal(afterCaseTwo.walletDirty, 500n);
    assert.equal(afterCaseTwo.totalDebt, 0n);
  });
});
