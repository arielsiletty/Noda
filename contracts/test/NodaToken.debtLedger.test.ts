import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const RANDOM_DEBT_SEED = 0x64656274;
const RANDOM_DEBT_STATES = 12;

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

async function encryptFor(harness: Harness, wallet: Wallet, value: bigint) {
  return encryptUint64(harness.fhevm, {
    value,
    contractAddress: harness.token.address,
    userAddress: wallet.account.address,
  });
}

async function setDirtyForTest(harness: Harness, wallet: Wallet, amount: bigint) {
  const { token } = harness;
  const input = await encryptFor(harness, wallet, amount);
  await token.write.setDirty([wallet.account.address, input.externalEuint64, input.inputProof], {
    account: wallet.account,
  });
}

async function applyTaint(
  harness: Harness,
  caller: Wallet,
  caseId: bigint,
  account: Address,
  value: bigint,
  viaTx: bigint,
) {
  const { token } = harness;
  const input = await encryptFor(harness, caller, value);
  return token.write.applyTaint([caseId, account, input.externalEuint64, input.inputProof, viaTx], {
    account: caller.account,
  });
}

async function addDebt(
  harness: Harness,
  caller: Wallet,
  caseId: bigint,
  account: Address,
  value: bigint,
) {
  const { token } = harness;
  const input = await encryptFor(harness, caller, value);
  return token.write.addDebt([caseId, account, input.externalEuint64, input.inputProof], {
    account: caller.account,
  });
}

async function subDebt(
  harness: Harness,
  caller: Wallet,
  caseId: bigint,
  account: Address,
  value: bigint,
) {
  const { token } = harness;
  const input = await encryptFor(harness, caller, value);
  return token.write.subDebt([caseId, account, input.externalEuint64, input.inputProof], {
    account: caller.account,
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

async function readDebt(harness: Harness, caseId: bigint, address: Address) {
  const handle = await harness.token.read.debtHandleOf([caseId, address]);
  if (handle === zeroHash) {
    return 0n;
  }
  return readCleartext(harness, handle as Hex);
}

async function assertNoUserAccess(harness: Harness, caseId: bigint, account: Address) {
  const { token, wallets, council } = harness;
  assert.equal(await token.read.isDebtAllowedFor([caseId, account, token.address]), true);
  for (const party of [
    account,
    wallets.alice.account.address,
    wallets.bob.account.address,
    wallets.deployer.account.address,
    council.account.address,
  ]) {
    assert.equal(
      await token.read.isDebtAllowedFor([caseId, account, party]),
      false,
      `debt handle must not be allowed for ${party}`,
    );
  }
}

function createPrng(seed: number) {
  let state = seed >>> 0;

  const nextUint32 = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };

  return {
    nextBigInt(minInclusive: bigint, maxInclusive: bigint) {
      assert.ok(maxInclusive >= minInclusive, "maxInclusive must be >= minInclusive");
      const span = maxInclusive - minInclusive + 1n;
      return minInclusive + (BigInt(nextUint32()) % span);
    },
  };
}

describe("NodaToken encrypted debt ledger", () => {
  it("lazily initializes per-case debt handles to encrypted zero and grants only allowThis", async () => {
    const harness = await deployHarness();
    const { fhevm, wallets, token, council } = harness;
    const { alice, bob, deployer } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;

    assert.equal(await token.read.debtHandleOf([1n, aliceAddress]), zeroHash);
    assert.equal(await token.read.isDebtAllowedFor([1n, aliceAddress, token.address]), false);
    assert.equal(await token.read.isDebtAllowedFor([1n, aliceAddress, aliceAddress]), false);
    assert.equal(await readDebt(harness, 1n, aliceAddress), 0n);

    await token.write.debtOf([1n, aliceAddress], { account: deployer.account });

    const firstHandle = await token.read.debtHandleOf([1n, aliceAddress]);
    assert.notEqual(firstHandle, zeroHash);
    assert.equal(await readCleartext(harness, firstHandle as Hex), 0n);
    await assertNoUserAccess(harness, 1n, aliceAddress);
    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: firstHandle as Hex,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
    );

    // Repeated lazy reads keep the existing handle instead of reinitializing it.
    await token.write.debtOf([1n, aliceAddress], { account: bob.account });
    assert.equal(await token.read.debtHandleOf([1n, aliceAddress]), firstHandle);

    // Debt entries are isolated per case and per account.
    assert.equal(await token.read.debtHandleOf([1n, bobAddress]), zeroHash);
    assert.equal(await token.read.debtHandleOf([2n, aliceAddress]), zeroHash);
    assert.equal(await token.read.isDebtAllowedFor([2n, aliceAddress, token.address]), false);

    await token.write.debtOf([2n, aliceAddress], { account: deployer.account });
    await token.write.debtOf([1n, bobAddress], { account: deployer.account });

    const secondCaseHandle = await token.read.debtHandleOf([2n, aliceAddress]);
    const bobHandle = await token.read.debtHandleOf([1n, bobAddress]);
    assert.notEqual(secondCaseHandle, zeroHash);
    assert.notEqual(bobHandle, zeroHash);
    assert.notEqual(secondCaseHandle, firstHandle);
    assert.notEqual(bobHandle, firstHandle);
    assert.notEqual(bobHandle, secondCaseHandle);
    assert.equal(await readCleartext(harness, secondCaseHandle as Hex), 0n);
    assert.equal(await readCleartext(harness, bobHandle as Hex), 0n);
    assert.equal(await token.read.debtHandleOf([1n, aliceAddress]), firstHandle);
    await assertNoUserAccess(harness, 2n, aliceAddress);
    await assertNoUserAccess(harness, 1n, bobAddress);
  });

  it("accumulates and subtracts encrypted debt through _addDebt/_subDebt with allowThis only", async () => {
    const harness = await deployHarness();
    const { fhevm, wallets, token, council } = harness;
    const { alice, bob, deployer } = wallets;
    const bobAddress = bob.account.address;

    assert.equal(await token.read.debtHandleOf([1n, bobAddress]), zeroHash);

    await addDebt(harness, deployer, 1n, bobAddress, 250n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 250n);
    await assertNoUserAccess(harness, 1n, bobAddress);
    const firstHandle = await token.read.debtHandleOf([1n, bobAddress]);
    assert.notEqual(firstHandle, zeroHash);

    await addDebt(harness, deployer, 1n, bobAddress, 75n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 325n);
    const secondHandle = await token.read.debtHandleOf([1n, bobAddress]);
    assert.notEqual(secondHandle, zeroHash);
    await assertNoUserAccess(harness, 1n, bobAddress);

    await subDebt(harness, deployer, 1n, bobAddress, 125n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 200n);
    await assertNoUserAccess(harness, 1n, bobAddress);

    await subDebt(harness, deployer, 1n, bobAddress, 200n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    const finalHandle = await token.read.debtHandleOf([1n, bobAddress]);
    assert.notEqual(finalHandle, zeroHash);
    assert.equal(await readCleartext(harness, finalHandle as Hex), 0n);
    await assertNoUserAccess(harness, 1n, bobAddress);

    // A subsequent lazy read returns the latest stored handle without overwriting it.
    await token.write.debtOf([1n, bobAddress], { account: deployer.account });
    assert.equal(await token.read.debtHandleOf([1n, bobAddress]), finalHandle);

    // Add/sub operations do not seed trace cursors or touch other debt entries.
    assert.equal(await token.read.cursor([1n, bobAddress]), 0n);
    assert.equal(await token.read.debtHandleOf([2n, bobAddress]), zeroHash);
    assert.equal(await token.read.debtHandleOf([1n, alice.account.address]), zeroHash);

    for (const party of [
      bobAddress,
      alice.account.address,
      deployer.account.address,
      council.account.address,
    ]) {
      await assert.rejects(
        decryptUint64(fhevm, {
          euint64: finalHandle as Hex,
          contractAddress: token.address,
          userAddress: party,
        }),
        `debt handle must not be decryptable by ${party}`,
      );
    }
  });

  it("applies taint up to the clean balance, records the remainder as debt, and seeds cursor once", async () => {
    const harness = await deployHarness();
    const { viem, fhevm, wallets, token, council } = harness;
    const { alice, bob, carol, deployer } = wallets;
    const aliceAddress = alice.account.address;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);

    // Full hit: 300 of 300 applied value lands on alice's clean balance.
    const firstTx = await applyTaint(harness, deployer, 1n, aliceAddress, 300n, 5n);
    await viem.assertions.emitWithArgs(firstTx, token, "Applied", [
      1n,
      getAddress(aliceAddress),
      5n,
    ]);
    assert.equal(await readBalance(harness, aliceAddress), 1_000n);
    assert.equal(await readDirty(harness, aliceAddress), 300n);
    assert.equal(await readDebt(harness, 1n, aliceAddress), 0n);
    assert.equal(await token.read.cursor([1n, aliceAddress]), 5n);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, token.address]), true);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, aliceAddress]), false);
    await assertNoUserAccess(harness, 1n, aliceAddress);

    // Pre-existing dirty 600 leaves clean 400; applying 500 hits 400 and records 100 as debt.
    await setDirtyForTest(harness, alice, 600n);
    const secondTx = await applyTaint(harness, deployer, 2n, aliceAddress, 500n, 12n);
    await viem.assertions.emitWithArgs(secondTx, token, "Applied", [
      2n,
      getAddress(aliceAddress),
      12n,
    ]);
    const hitSecond = 1_000n - 600n;
    const debtSecond = await readDebt(harness, 2n, aliceAddress);
    assert.equal(hitSecond + debtSecond, 500n);
    assert.equal(hitSecond, 400n);
    assert.equal(debtSecond, 100n);
    assert.equal(await readDirty(harness, aliceAddress), 1_000n);
    assert.equal(await readDebt(harness, 1n, aliceAddress), 0n);
    assert.equal(await token.read.cursor([2n, aliceAddress]), 12n);
    assert.equal(await token.read.cursor([1n, aliceAddress]), 5n);
    assert.ok(
      (await readDirty(harness, aliceAddress)) <= (await readBalance(harness, aliceAddress)),
    );

    // A second _apply for the same case preserves the original cursor and accumulates debt.
    const thirdTx = await applyTaint(harness, deployer, 2n, aliceAddress, 250n, 20n);
    await viem.assertions.emitWithArgs(thirdTx, token, "Applied", [
      2n,
      getAddress(aliceAddress),
      20n,
    ]);
    assert.equal(await readDirty(harness, aliceAddress), 1_000n);
    assert.equal(await readDebt(harness, 2n, aliceAddress), 350n);
    assert.equal(await token.read.cursor([2n, aliceAddress]), 12n);
    assert.equal(await token.read.cursor([1n, aliceAddress]), 5n);
    assert.equal(await readDebt(harness, 1n, aliceAddress), 0n);

    // An empty wallet cannot be dirtied directly, so the full value becomes debt.
    const emptyTx = await applyTaint(harness, deployer, 1n, carolAddress, 100n, 7n);
    await viem.assertions.emitWithArgs(emptyTx, token, "Applied", [
      1n,
      getAddress(carolAddress),
      7n,
    ]);
    assert.equal(await readBalance(harness, carolAddress), 0n);
    assert.equal(await readDirty(harness, carolAddress), 0n);
    assert.equal(await readDebt(harness, 1n, carolAddress), 100n);
    assert.equal(await token.read.cursor([1n, carolAddress]), 7n);
    assert.equal(await readDebt(harness, 1n, aliceAddress), 0n);
    assert.equal(await readDebt(harness, 2n, aliceAddress), 350n);
    await assertNoUserAccess(harness, 1n, carolAddress);

    const debtHandle = await token.read.debtHandleOf([2n, aliceAddress]);
    assert.notEqual(debtHandle, zeroHash);
    for (const party of [
      aliceAddress,
      bob.account.address,
      deployer.account.address,
      council.account.address,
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
  });

  it("conserves value and dirty <= balance across seeded random clean/dirty states", async () => {
    const harness = await deployHarness();
    const { token, wallets } = harness;
    const { alice, deployer } = wallets;
    const aliceAddress = alice.account.address;
    const balance = 10_000n;
    const prng = createPrng(RANDOM_DEBT_SEED);
    const applied: { caseId: bigint; viaTx: bigint; debt: bigint }[] = [];

    await wrapFor(harness, alice, balance);

    for (let index = 0; index < RANDOM_DEBT_STATES; index += 1) {
      const dirtyMode = index % 4;
      let dirty: bigint;
      if (dirtyMode === 0) {
        dirty = 0n;
      } else if (dirtyMode === 1) {
        dirty = balance;
      } else if (dirtyMode === 2) {
        dirty = prng.nextBigInt(0n, balance);
      } else {
        dirty = prng.nextBigInt(balance / 2n, balance);
      }

      const valueMode = index % 5;
      const clean = balance - dirty;
      let value: bigint;
      if (valueMode === 0) {
        value = 0n;
      } else if (valueMode === 1) {
        value = clean;
      } else if (valueMode === 2) {
        value = clean + 1n;
      } else if (valueMode === 3) {
        value = balance * 2n + 5n;
      } else {
        value = prng.nextBigInt(0n, balance * 2n + 100n);
      }

      const caseId = BigInt(index + 1);
      const viaTx = 100n + BigInt(index);
      const expectedHit = value < clean ? value : clean;
      const expectedRemainder = value - expectedHit;
      const expectedDirty = dirty + expectedHit;
      const label =
        `seed=${RANDOM_DEBT_SEED} (0x${RANDOM_DEBT_SEED.toString(16)}) ` +
        `state=${index} balance=${balance} dirty=${dirty} value=${value}`;

      try {
        await setDirtyForTest(harness, alice, dirty);
        assert.equal(await readDirty(harness, aliceAddress), dirty, `${label}: seeded dirty`);

        await applyTaint(harness, deployer, caseId, aliceAddress, value, viaTx);

        assert.equal(await readBalance(harness, aliceAddress), balance, `${label}: balance`);
        assert.equal(await readDirty(harness, aliceAddress), expectedDirty, `${label}: dirty`);
        assert.equal(
          await readDebt(harness, caseId, aliceAddress),
          expectedRemainder,
          `${label}: debt`,
        );
        assert.equal(await token.read.cursor([caseId, aliceAddress]), viaTx, `${label}: cursor`);
        assert.ok(expectedDirty <= balance, `${label}: dirty <= balance`);
        assert.equal(expectedHit + expectedRemainder, value, `${label}: hit + remainder == value`);
        await assertNoUserAccess(harness, caseId, aliceAddress);

        applied.push({ caseId, viaTx, debt: expectedRemainder });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`debt ledger property failed at ${label}: ${reason}`, { cause: error });
      }
    }

    // Every case kept its own debt and cursor after later cases overwrote dirty state.
    for (const entry of applied) {
      assert.equal(await readDebt(harness, entry.caseId, aliceAddress), entry.debt);
      assert.equal(await token.read.cursor([entry.caseId, aliceAddress]), entry.viaTx);
    }
  });
});
