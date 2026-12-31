import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const MAX_UINT64 = (1n << 64n) - 1n;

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

  return { ...fixture, usdcMock, token, council: wallets.councilMembers[0] };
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

async function transfer(harness: Harness, sender: Wallet, to: Address, amount: bigint) {
  const { fhevm, token } = harness;
  const input = await encryptUint64(fhevm, {
    value: amount,
    contractAddress: token.address,
    userAddress: sender.account.address,
  });
  const txHash = await token.write.confidentialTransfer(
    [to, input.externalEuint64, input.inputProof],
    { account: sender.account },
  );
  return { txHash, transferId: await token.read.transferCount() };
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

async function readCase(harness: Harness, caseId: bigint) {
  const [originTx, openedAtTx, active, traced] = await harness.token.read.cases([caseId]);
  return { originTx, openedAtTx, active, traced };
}

describe("NodaToken cases", () => {
  it("opens cases only through council with monotonic ids, metadata, events, and openedAtTx snapshots", async () => {
    const harness = await deployHarness();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    const first = await transfer(harness, alice, bobAddress, 400n);
    assert.equal(first.transferId, 1n);
    const second = await transfer(harness, bob, carolAddress, 100n);
    assert.equal(second.transferId, 2n);
    assert.equal(await token.read.caseCount(), 0n);

    const emptyCase = await readCase(harness, 1n);
    assert.deepEqual(emptyCase, {
      originTx: 0n,
      openedAtTx: 0n,
      active: false,
      traced: false,
    });
    assert.deepEqual(await token.read.getCase([1n]), [0n, 0n, false, false]);
    assert.equal(await token.read.isCaseActive([1n]), false);
    assert.equal(await token.read.caseOfOriginTx([1n]), 0n);

    for (const outsider of [aliceAddress, bobAddress]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.openCase([1n], { account: outsider }),
        token,
        "OnlyCouncil",
        [getAddress(outsider)],
      );
    }

    for (const invalidOrigin of [0n, 3n, MAX_UINT64]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.openCase([invalidOrigin], { account: council.account }),
        token,
        "UnknownTransfer",
        [invalidOrigin],
      );
    }
    assert.equal(await token.read.caseCount(), 0n);

    const openTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(openTx, token, "Applied", [1n, getAddress(bobAddress), 1n]);
    await viem.assertions.emitWithArgs(openTx, token, "CaseOpened", [1n, 1n]);

    assert.equal(await token.read.caseCount(), 1n);
    assert.equal(await token.read.caseOfOriginTx([1n]), 1n);
    assert.equal(await token.read.caseOfOriginTx([2n]), 0n);
    assert.equal(await token.read.isCaseActive([1n]), true);
    const firstCase = await readCase(harness, 1n);
    assert.deepEqual(firstCase, {
      originTx: 1n,
      openedAtTx: 2n,
      active: true,
      traced: false,
    });
    assert.deepEqual(await token.read.getCase([1n]), [1n, 2n, true, false]);

    // Later transfers advance transferCount but must not change the snapshot taken at opening.
    const third = await transfer(harness, carol, exchange.account.address, 10n);
    assert.equal(third.transferId, 3n);
    assert.equal((await readCase(harness, 1n)).openedAtTx, 2n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.openCase([1n], { account: council.account }),
      token,
      "CaseAlreadyOpen",
      [1n],
    );
    assert.equal(await token.read.caseCount(), 1n);

    const secondOpenTx = token.write.openCase([2n], { account: council.account });
    await viem.assertions.emitWithArgs(secondOpenTx, token, "Applied", [
      2n,
      getAddress(carolAddress),
      2n,
    ]);
    await viem.assertions.emitWithArgs(secondOpenTx, token, "CaseOpened", [2n, 2n]);

    assert.equal(await token.read.caseCount(), 2n);
    assert.equal(await token.read.caseOfOriginTx([2n]), 2n);
    assert.deepEqual(await readCase(harness, 2n), {
      originTx: 2n,
      openedAtTx: 3n,
      active: true,
      traced: false,
    });
    assert.deepEqual(await readCase(harness, 1n), firstCase);
    assert.equal(await token.read.isCaseActive([2n]), true);
  });

  it("clears only active untraced cases through council and rejects repeat, unknown, and traced clears", async () => {
    const harness = await deployHarness();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const aliceAddress = alice.account.address;

    await wrapFor(harness, alice, 1_000n);
    await transfer(harness, alice, bob.account.address, 400n);
    await transfer(harness, bob, carol.account.address, 100n);
    await transfer(harness, carol, exchange.account.address, 50n);
    // Padding keeps the traceable transfer id 3 below openedAtTx (4).
    await transfer(harness, alice, wallets.deployer.account.address, 0n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.clearCase([0n], { account: alice.account }),
      token,
      "OnlyCouncil",
      [getAddress(aliceAddress)],
    );

    for (const missingCase of [0n, 99n]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.clearCase([missingCase], { account: council.account }),
        token,
        "CaseNotActive",
        [missingCase],
      );
    }

    await token.write.openCase([1n], { account: council.account });
    await token.write.openCase([2n], { account: council.account });
    assert.equal(await token.read.caseCount(), 2n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.clearCase([1n], { account: alice.account }),
      token,
      "OnlyCouncil",
      [getAddress(aliceAddress)],
    );

    const clearTx = token.write.clearCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(clearTx, token, "CaseCleared", [1n]);

    assert.equal(await token.read.isCaseActive([1n]), false);
    assert.deepEqual(await readCase(harness, 1n), {
      originTx: 1n,
      openedAtTx: 4n,
      active: false,
      traced: false,
    });
    assert.equal(await token.read.caseOfOriginTx([1n]), 1n);
    assert.equal(await token.read.isCaseActive([2n]), true);
    assert.equal((await readCase(harness, 2n)).active, true);

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.clearCase([1n], { account: council.account }),
      token,
      "CaseNotActive",
      [1n],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.openCase([1n], { account: council.account }),
      token,
      "CaseAlreadyOpen",
      [1n],
    );

    // A real trace on case 2's downstream transfer blocks clearing that case.
    await token.write.trace([2n, 3n], { account: wallets.deployer.account });
    assert.deepEqual(await readCase(harness, 2n), {
      originTx: 2n,
      openedAtTx: 4n,
      active: true,
      traced: true,
    });
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.clearCase([2n], { account: council.account }),
      token,
      "CaseAlreadyTraced",
      [2n],
    );
    assert.equal(await token.read.isCaseActive([2n]), true);
    assert.equal(await token.read.caseOfOriginTx([2n]), 2n);

    // The traced guard is per case: a later case can still be opened and cleared.
    await token.write.openCase([3n], { account: council.account });
    assert.equal(await token.read.caseCount(), 3n);
    const thirdClearTx = token.write.clearCase([3n], { account: council.account });
    await viem.assertions.emitWithArgs(thirdClearTx, token, "CaseCleared", [3n]);
    assert.equal(await token.read.isCaseActive([3n]), false);
    assert.equal((await readCase(harness, 3n)).traced, false);
  });

  it("applies origin taint, records the unapplied remainder as debt, and seeds the cursor on open", async () => {
    const harness = await deployHarness();
    const { viem, fhevm, wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const carolAddress = carol.account.address;
    const councilAddress = council.account.address;

    await wrapFor(harness, alice, 1_000n);
    await transfer(harness, alice, bobAddress, 1_000n);
    await transfer(harness, bob, carolAddress, 400n);

    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 0n);
    assert.equal(await token.read.debtHandleOf([1n, bobAddress]), zeroHash);
    assert.equal(await token.read.cursor([1n, bobAddress]), 0n);

    const openTx = token.write.openCase([1n], { account: council.account });
    await viem.assertions.emitWithArgs(openTx, token, "Applied", [1n, getAddress(bobAddress), 1n]);
    await viem.assertions.emitWithArgs(openTx, token, "CaseOpened", [1n, 1n]);

    // 1000 of origin value: 600 lands on bob's clean balance, the 400 already sent becomes debt.
    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await readDirty(harness, carolAddress), 0n);
    assert.equal(await readBalance(harness, carolAddress), 400n);
    assert.equal(await token.read.debtHandleOf([1n, carolAddress]), zeroHash);
    assert.equal(await token.read.debtHandleOf([1n, aliceAddress]), zeroHash);
    assert.equal(await token.read.debtHandleOf([2n, bobAddress]), zeroHash);

    const debtHandle = await token.read.debtHandleOf([1n, bobAddress]);
    assert.notEqual(debtHandle, zeroHash);
    for (const party of [
      bobAddress,
      carolAddress,
      councilAddress,
      wallets.deployer.account.address,
    ]) {
      await assert.rejects(
        decryptUint64(fhevm, {
          euint64: debtHandle as Hex,
          contractAddress: token.address,
          userAddress: party,
        }),
        `debt handle must not be decryptable by ${party}`,
      );
    }

    // A zero-amount logged transfer is a valid origin: opening applies zero taint and still seeds.
    const zeroTransfer = await transfer(harness, bob, carolAddress, 0n);
    assert.equal(zeroTransfer.transferId, 3n);
    const zeroOpenTx = token.write.openCase([3n], { account: council.account });
    await viem.assertions.emitWithArgs(zeroOpenTx, token, "Applied", [
      2n,
      getAddress(carolAddress),
      3n,
    ]);
    await viem.assertions.emitWithArgs(zeroOpenTx, token, "CaseOpened", [2n, 3n]);

    assert.equal(await token.read.caseCount(), 2n);
    assert.equal(await token.read.caseOfOriginTx([3n]), 2n);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await readDirty(harness, carolAddress), 0n);
    assert.equal(await readDebt(harness, 2n, carolAddress), 0n);
    assert.equal(await token.read.cursor([2n, carolAddress]), 3n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 0n);
    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.ok((await readDirty(harness, bobAddress)) <= (await readBalance(harness, bobAddress)));
  });
});
