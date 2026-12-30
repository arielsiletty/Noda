import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const RANDOM_SEED = 0x6e6f6461;
const RANDOM_STEPS = 100;
const RANDOM_UNWRAP_SEED = 0x756e7772;
const RANDOM_UNWRAP_STATES = 6;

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

interface InvariantSnapshot {
  balances: Map<Address, bigint>;
  dirty: Map<Address, bigint>;
  totalDirty: bigint;
  totalBalance: bigint;
}

function getInvariantWallets(wallets: Harness["wallets"]): readonly Wallet[] {
  return [wallets.alice, wallets.bob, wallets.carol, wallets.exchange, wallets.councilMembers[0]];
}

async function wrapFor(harness: Harness, wallet: Wallet, amount: bigint) {
  const { usdcMock, token, wallets } = harness;
  await usdcMock.write.mint([wallet.account.address, amount], {
    account: wallets.deployer.account,
  });
  await usdcMock.write.approve([token.address, amount], { account: wallet.account });
  await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
}

async function setDirtyForTest(harness: Harness, wallet: Wallet, amount: bigint) {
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
  await token.write.unwrap(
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
  const unwrapRequestId = event.args.unwrapRequestId;
  assert.ok(unwrapRequestId);
  assert.notEqual(unwrapRequestId, zeroHash, "unwrap request id must never be zero");
  return unwrapRequestId;
}

async function finalizeUnwrapRequest(harness: Harness, unwrapRequestId: Hex) {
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

async function totalDirty(harness: Harness, addresses: readonly Address[]) {
  let total = 0n;
  for (const address of new Set(addresses)) {
    total += await readDirty(harness, address);
  }
  return total;
}

async function assertInvariants(
  harness: Harness,
  addresses: readonly Address[],
  options: { expectedTotalDirty?: bigint; context?: string } = {},
): Promise<InvariantSnapshot> {
  const context = options.context ? `${options.context}: ` : "";
  const balances = new Map<Address, bigint>();
  const dirty = new Map<Address, bigint>();
  let totalDirty = 0n;
  let totalBalance = 0n;

  for (const address of addresses) {
    const balance = await readBalance(harness, address);
    const dirtyValue = await readDirty(harness, address);
    balances.set(address, balance);
    dirty.set(address, dirtyValue);
    totalBalance += balance;
    totalDirty += dirtyValue;

    assert.ok(
      dirtyValue <= balance,
      `${context}dirty ${dirtyValue} exceeds balance ${balance} for ${address}`,
    );
  }

  if (options.expectedTotalDirty !== undefined) {
    assert.equal(
      totalDirty,
      options.expectedTotalDirty,
      `${context}total dirty changed from ${options.expectedTotalDirty} to ${totalDirty}`,
    );
  }

  return { balances, dirty, totalDirty, totalBalance };
}

function assertSnapshotUnchanged(
  before: InvariantSnapshot,
  after: InvariantSnapshot,
  context: string,
) {
  for (const address of before.balances.keys()) {
    assert.equal(
      after.balances.get(address),
      before.balances.get(address),
      `${context}: balance changed for ${address}`,
    );
    assert.equal(
      after.dirty.get(address),
      before.dirty.get(address),
      `${context}: dirty changed for ${address}`,
    );
  }
  assert.equal(after.totalBalance, before.totalBalance, `${context}: total balance changed`);
  assert.equal(after.totalDirty, before.totalDirty, `${context}: total dirty changed`);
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
    nextInt(maxExclusive: number) {
      assert.ok(
        Number.isInteger(maxExclusive) && maxExclusive > 0,
        "maxExclusive must be positive",
      );
      return Math.floor((nextUint32() / 0x1_0000_0000) * maxExclusive);
    },
    nextBigInt(minInclusive: bigint, maxInclusive: bigint) {
      assert.ok(maxInclusive >= minInclusive, "maxInclusive must be >= minInclusive");
      const span = maxInclusive - minInclusive + 1n;
      return minInclusive + (BigInt(nextUint32()) % span);
    },
  };
}

type StepKind = "random" | "zero" | "self" | "overBalance";

function stepKindFor(step: number): StepKind {
  if (step % 20 === 4) return "zero";
  if (step % 20 === 9) return "self";
  if (step % 20 === 14) return "overBalance";
  return "random";
}

describe("NodaToken core invariants", () => {
  it("splits 1000 taint across 5 wallets while conserving total dirty", async () => {
    const harness = await deployHarness();
    const { token } = harness;
    const wallets = getInvariantWallets(harness.wallets);
    const [alice, ...recipients] = wallets;
    assert.ok(alice);
    const addresses = wallets.map((wallet) => wallet.account.address);
    const aliceAddress = alice.account.address;

    await wrapFor(harness, alice, 1_000n);
    await setDirtyForTest(harness, alice, 1_000n);

    let snapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 1_000n,
      context: "initial taint",
    });
    assert.equal(snapshot.dirty.get(aliceAddress), 1_000n);

    for (const [index, recipient] of recipients.entries()) {
      const recipientAddress = recipient.account.address;
      await transfer(harness, alice, recipientAddress, 200n);

      snapshot = await assertInvariants(harness, addresses, {
        expectedTotalDirty: 1_000n,
        context: `split step ${index + 1}`,
      });
      assert.equal(snapshot.balances.get(aliceAddress), 1_000n - 200n * BigInt(index + 1));
      assert.equal(snapshot.dirty.get(aliceAddress), 1_000n - 200n * BigInt(index + 1));
      assert.equal(snapshot.balances.get(recipientAddress), 200n);
      assert.equal(snapshot.dirty.get(recipientAddress), 200n);
    }

    assert.equal(snapshot.totalDirty, 1_000n);
    assert.equal(snapshot.dirty.get(aliceAddress), 200n);
    for (const recipient of recipients) {
      assert.equal(snapshot.dirty.get(recipient.account.address), 200n);
    }
    assert.equal(await token.read.transferCount(), 4n);
  });

  it("mixes taint with clean funds and sends taint out first when over the dirty amount", async () => {
    const harness = await deployHarness();
    const { token } = harness;
    const wallets = getInvariantWallets(harness.wallets);
    const [alice, bob] = wallets;
    assert.ok(alice);
    assert.ok(bob);
    const addresses = [alice.account.address, bob.account.address];

    await wrapFor(harness, alice, 1_000n);
    await setDirtyForTest(harness, alice, 400n);
    await assertInvariants(harness, addresses, {
      expectedTotalDirty: 400n,
      context: "initial dirty wallet",
    });

    // Wrapping clean funds adds balance only and leaves total taint unchanged.
    await wrapFor(harness, bob, 500n);
    let snapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 400n,
      context: "after clean wrap",
    });
    assert.equal(snapshot.balances.get(bob.account.address), 500n);
    assert.equal(snapshot.dirty.get(bob.account.address), 0n);

    // Clean funds enter the dirty wallet; its existing taint stays intact.
    await transfer(harness, bob, alice.account.address, 500n);
    snapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 400n,
      context: "after clean funds enter dirty wallet",
    });
    assert.equal(snapshot.balances.get(alice.account.address), 1_500n);
    assert.equal(snapshot.dirty.get(alice.account.address), 400n);
    assert.equal(snapshot.balances.get(bob.account.address), 0n);
    assert.equal(snapshot.dirty.get(bob.account.address), 0n);

    // Sending 600 moves all 400 taint first plus 200 clean funds.
    await transfer(harness, alice, bob.account.address, 600n);
    snapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 400n,
      context: "after sending more than dirty",
    });
    assert.equal(snapshot.balances.get(alice.account.address), 900n);
    assert.equal(snapshot.dirty.get(alice.account.address), 0n);
    assert.equal(snapshot.balances.get(bob.account.address), 600n);
    assert.equal(snapshot.dirty.get(bob.account.address), 400n);

    assert.equal(await token.read.transferCount(), 2n);
    const [, , , amountHandle, dirtyHandle] = await token.read.getTransfer([2n]);
    assert.equal(await readCleartext(harness, amountHandle), 600n);
    assert.equal(await readCleartext(harness, dirtyHandle), 400n);
  });

  it("conserves taint on repeated back-and-forth transfers between two wallets", async () => {
    const harness = await deployHarness();
    const { token } = harness;
    const wallets = getInvariantWallets(harness.wallets);
    const [alice, bob] = wallets;
    assert.ok(alice);
    assert.ok(bob);
    const addresses = [alice.account.address, bob.account.address];

    await wrapFor(harness, alice, 1_000n);
    await setDirtyForTest(harness, alice, 600n);
    await wrapFor(harness, bob, 500n);

    await assertInvariants(harness, addresses, {
      expectedTotalDirty: 600n,
      context: "back-and-forth initial",
    });

    const steps = [
      { from: alice, to: bob, amount: 300n },
      { from: bob, to: alice, amount: 500n },
      { from: alice, to: bob, amount: 400n },
      { from: bob, to: alice, amount: 200n },
      { from: alice, to: bob, amount: 50n },
      { from: bob, to: alice, amount: 100n },
    ];

    for (const [index, step] of steps.entries()) {
      await transfer(harness, step.from, step.to.account.address, step.amount);
      await assertInvariants(harness, addresses, {
        expectedTotalDirty: 600n,
        context: `back-and-forth step ${index + 1}`,
      });
    }

    const finalSnapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 600n,
      context: "back-and-forth final",
    });
    assert.equal(finalSnapshot.balances.get(alice.account.address), 1_050n);
    assert.equal(finalSnapshot.dirty.get(alice.account.address), 450n);
    assert.equal(finalSnapshot.balances.get(bob.account.address), 450n);
    assert.equal(finalSnapshot.dirty.get(bob.account.address), 150n);
    assert.equal(await token.read.transferCount(), BigInt(steps.length));
  });

  it("leaves no negative or torn state after zero, self, and over-balance transfers", async () => {
    const harness = await deployHarness();
    const { token } = harness;
    const wallets = getInvariantWallets(harness.wallets);
    const [alice, bob] = wallets;
    assert.ok(alice);
    assert.ok(bob);
    const addresses = [alice.account.address, bob.account.address];

    await wrapFor(harness, alice, 1_000n);
    await setDirtyForTest(harness, alice, 600n);
    await wrapFor(harness, bob, 500n);
    await setDirtyForTest(harness, bob, 200n);

    let snapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 800n,
      context: "edge initial",
    });

    await transfer(harness, alice, bob.account.address, 0n);
    let next = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 800n,
      context: "after zero transfer",
    });
    assertSnapshotUnchanged(snapshot, next, "zero transfer");

    snapshot = next;
    await transfer(harness, alice, alice.account.address, 400n);
    next = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 800n,
      context: "after self transfer",
    });
    assertSnapshotUnchanged(snapshot, next, "self transfer");

    snapshot = next;
    await transfer(harness, alice, bob.account.address, 5_000n);
    next = await assertInvariants(harness, addresses, {
      expectedTotalDirty: 800n,
      context: "after over-balance transfer",
    });
    assertSnapshotUnchanged(snapshot, next, "over-balance transfer");

    assert.equal(await token.read.transferCount(), 3n);
    const [, , , zeroAmountHandle, zeroDirtyHandle] = await token.read.getTransfer([1n]);
    assert.equal(await readCleartext(harness, zeroAmountHandle), 0n);
    assert.equal(await readCleartext(harness, zeroDirtyHandle), 0n);
    const [, , , overAmountHandle, overDirtyHandle] = await token.read.getTransfer([3n]);
    assert.equal(await readCleartext(harness, overAmountHandle), 0n);
    assert.equal(await readCleartext(harness, overDirtyHandle), 0n);
  });

  it("holds invariants through 100 seeded randomized transfers over 5 wallets", async () => {
    const harness = await deployHarness();
    const { token } = harness;
    const wallets = getInvariantWallets(harness.wallets);
    const addresses = wallets.map((wallet) => wallet.account.address);
    const prng = createPrng(RANDOM_SEED);

    const initialBalances = [4_000n, 3_000n, 2_000n, 1_000n, 500n] as const;
    for (const [index, wallet] of wallets.entries()) {
      const amount = initialBalances[index];
      assert.ok(amount !== undefined);
      await wrapFor(harness, wallet, amount);
    }

    const initialTaints = [
      { index: 0, amount: 1_000n },
      { index: 1, amount: 600n },
      { index: 2, amount: 200n },
    ] as const;
    for (const { index, amount } of initialTaints) {
      const wallet = wallets[index];
      assert.ok(wallet);
      await setDirtyForTest(harness, wallet, amount);
    }

    const expectedTotalDirty = 1_800n;
    let snapshot = await assertInvariants(harness, addresses, {
      expectedTotalDirty,
      context: `seed=${RANDOM_SEED} initial`,
    });
    const expectedTotalBalance = snapshot.totalBalance;
    assert.equal(expectedTotalBalance, 10_500n);

    const counts: Record<StepKind, number> = {
      random: 0,
      zero: 0,
      self: 0,
      overBalance: 0,
    };

    for (let step = 0; step < RANDOM_STEPS; step += 1) {
      const context = `seed=${RANDOM_SEED} (0x${RANDOM_SEED.toString(16)}) step=${step}`;
      try {
        const kind = stepKindFor(step);
        counts[kind] += 1;

        const senderIndex = prng.nextInt(wallets.length);
        const sender = wallets[senderIndex];
        assert.ok(sender);
        const senderAddress = sender.account.address;
        const senderBalance = snapshot.balances.get(senderAddress) ?? 0n;

        let recipientIndex = prng.nextInt(wallets.length);
        if (kind === "self") {
          recipientIndex = senderIndex;
        } else if (recipientIndex === senderIndex) {
          recipientIndex = (recipientIndex + 1) % wallets.length;
        }
        const recipient = wallets[recipientIndex];
        assert.ok(recipient);

        let amount: bigint;
        if (kind === "zero") {
          amount = 0n;
        } else if (kind === "self") {
          amount = senderBalance > 0n ? prng.nextBigInt(1n, senderBalance) : 0n;
        } else if (kind === "overBalance") {
          amount = senderBalance + prng.nextBigInt(1n, 500n);
        } else {
          amount = prng.nextBigInt(1n, 1_000n);
        }

        await transfer(harness, sender, recipient.account.address, amount);
        const next = await assertInvariants(harness, addresses, {
          expectedTotalDirty,
          context: `${context} kind=${kind} from=${senderIndex} to=${recipientIndex} amount=${amount}`,
        });
        assert.equal(next.totalBalance, expectedTotalBalance, `${context}: total balance changed`);

        if (kind !== "random") {
          assertSnapshotUnchanged(snapshot, next, `${context} kind=${kind}`);
        }
        snapshot = next;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `randomized invariant sequence failed at seed ${RANDOM_SEED} (0x${RANDOM_SEED.toString(16)}) step ${step}: ${reason}`,
          { cause: error },
        );
      }
    }

    assert.ok(counts.zero > 0, "random mix must include zero transfers");
    assert.ok(counts.self > 0, "random mix must include self-transfers");
    assert.ok(counts.overBalance > 0, "random mix must include over-balance transfers");
    assert.equal(await token.read.transferCount(), BigInt(RANDOM_STEPS));
    assert.equal(snapshot.totalDirty, expectedTotalDirty);
  });

  it("holds invariant 3 across randomized wallet states: only clean balance burns and pays out", async () => {
    const harness = await deployHarness();
    const { usdcMock, token, wallets } = harness;
    const rate = await token.read.rate();
    const quarantine = wallets.carol.account.address;
    const stateWallets = [
      wallets.alice,
      wallets.bob,
      wallets.exchange,
      wallets.councilMembers[1],
      wallets.councilMembers[2],
      wallets.councilMembers[3],
    ] as const;
    const trackedAddresses = [...stateWallets.map((wallet) => wallet.account.address), quarantine];
    const prng = createPrng(RANDOM_UNWRAP_SEED);

    const states = stateWallets.map((wallet, index) => {
      let balance: bigint;
      let dirty: bigint;
      if (index === 0) {
        balance = 800n;
        dirty = 0n;
      } else if (index === 1) {
        balance = 1_000n;
        dirty = 1_000n;
      } else if (index === 2) {
        balance = 800n;
        dirty = 300n;
      } else {
        balance = prng.nextBigInt(1n, 1_200n);
        const mode = prng.nextInt(5);
        if (mode === 0) {
          dirty = 0n;
        } else if (mode === 1) {
          dirty = balance;
        } else {
          dirty = prng.nextBigInt(0n, balance);
        }
      }
      return { wallet, address: wallet.account.address, balance, dirty };
    });
    assert.equal(states.length, RANDOM_UNWRAP_STATES);

    for (const [index, state] of states.entries()) {
      await wrapFor(harness, state.wallet, state.balance);
      if (state.dirty > 0n) {
        await setDirtyForTest(harness, state.wallet, state.dirty);
      }
      assert.equal(
        await readBalance(harness, state.address),
        state.balance,
        `state=${index}: initial balance`,
      );
      assert.equal(
        await readDirty(harness, state.address),
        state.dirty,
        `state=${index}: initial dirty`,
      );
    }

    const initialTotalBalance = states.reduce((sum, state) => sum + state.balance, 0n);
    const initialTotalDirty = states.reduce((sum, state) => sum + state.dirty, 0n);
    const initialTotalClean = initialTotalBalance - initialTotalDirty;
    const initialSupply = await readTotalSupply(harness);
    const initialUnderlying = await usdcMock.read.balanceOf([token.address]);
    assert.equal(initialSupply, initialTotalBalance);
    assert.equal(initialUnderlying, initialTotalBalance * rate);
    assert.equal(await totalDirty(harness, trackedAddresses), initialTotalDirty);

    const probeModes = ["one", "clean", "cleanPlus", "balance", "overBalance", "random"] as const;
    const seenRequestIds = new Set<string>();
    let totalBurned = 0n;
    let totalPaidUnderlying = 0n;

    for (const [index, state] of states.entries()) {
      const { wallet, address, balance, dirty } = state;
      const initialClean = balance - dirty;
      const label =
        `seed=${RANDOM_UNWRAP_SEED} (0x${RANDOM_UNWRAP_SEED.toString(16)}) ` +
        `state=${index} balance=${balance} dirty=${dirty}`;
      try {
        const selectedMode =
          probeModes[(index + prng.nextInt(probeModes.length)) % probeModes.length];
        assert.ok(selectedMode !== undefined);

        let requested1: bigint;
        if (initialClean === 0n || selectedMode === "one") {
          requested1 = 1n;
        } else if (selectedMode === "clean") {
          requested1 = initialClean;
        } else if (selectedMode === "cleanPlus") {
          requested1 = initialClean + 1n;
        } else if (selectedMode === "balance") {
          requested1 = balance;
        } else if (selectedMode === "overBalance") {
          requested1 = balance + 10n;
        } else {
          requested1 = prng.nextBigInt(1n, balance + 20n);
        }

        const expectedBurn1 = requested1 <= initialClean ? requested1 : 0n;
        const request1 = await requestUnwrap(harness, wallet, requested1);
        assert.equal(seenRequestIds.has(request1), false, `${label}: duplicate probe 1 request id`);
        seenRequestIds.add(request1);
        assert.equal(
          await readCleartext(harness, request1),
          expectedBurn1,
          `${label}: probe 1=${requested1} burn`,
        );
        const burn1 = await finalizeUnwrapRequest(harness, request1);
        assert.equal(burn1, expectedBurn1, `${label}: probe 1=${requested1} finalize`);
        assert.ok(burn1 <= initialClean, `${label}: probe 1 burn exceeds clean balance`);
        assert.ok(burn1 * rate <= initialClean * rate, `${label}: probe 1 payout exceeds clean`);

        const balanceAfter1 = balance - burn1;
        const cleanAfter1 = balanceAfter1 - dirty;
        assert.equal(
          await readBalance(harness, address),
          balanceAfter1,
          `${label}: balance after probe 1`,
        );
        assert.equal(await readDirty(harness, address), dirty, `${label}: dirty after probe 1`);
        assert.ok(dirty <= balanceAfter1, `${label}: dirty > balance after probe 1`);
        assert.equal(
          await usdcMock.read.balanceOf([address]),
          burn1 * rate,
          `${label}: probe 1 payout`,
        );

        const requested2 = cleanAfter1 > 0n ? cleanAfter1 : 1n;
        const request2 = await requestUnwrap(harness, wallet, requested2);
        assert.equal(seenRequestIds.has(request2), false, `${label}: duplicate probe 2 request id`);
        seenRequestIds.add(request2);
        assert.equal(
          await readCleartext(harness, request2),
          cleanAfter1,
          `${label}: probe 2=${requested2} burn`,
        );
        const burn2 = await finalizeUnwrapRequest(harness, request2);
        assert.equal(burn2, cleanAfter1, `${label}: probe 2=${requested2} finalize`);

        const balanceAfter2 = balanceAfter1 - burn2;
        assert.equal(
          await readBalance(harness, address),
          balanceAfter2,
          `${label}: balance after probe 2`,
        );
        assert.equal(await readDirty(harness, address), dirty, `${label}: dirty after probe 2`);
        assert.equal(balanceAfter2, dirty, `${label}: remaining balance must equal dirty`);
        assert.equal(
          burn1 + burn2,
          initialClean,
          `${label}: total burn must equal initial clean balance`,
        );

        totalBurned += burn1 + burn2;
        totalPaidUnderlying += (burn1 + burn2) * rate;
        assert.equal(
          await usdcMock.read.balanceOf([address]),
          (burn1 + burn2) * rate,
          `${label}: cumulative underlying payout`,
        );
        assert.equal(
          await readTotalSupply(harness),
          initialSupply - totalBurned,
          `${label}: total supply after probes`,
        );
        assert.equal(
          await usdcMock.read.balanceOf([token.address]),
          initialUnderlying - totalPaidUnderlying,
          `${label}: wrapper underlying after probes`,
        );
        assert.equal(
          await totalDirty(harness, trackedAddresses),
          initialTotalDirty,
          `${label}: dirty conservation`,
        );
        assert.equal(await token.read.pendingUnwrapCount(), 0n, `${label}: pending unwrap count`);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`randomized unwrap invariant failed at ${label}: ${reason}`, {
          cause: error,
        });
      }
    }

    assert.equal(totalBurned, initialTotalClean, "total burned must equal total clean balance");
    assert.equal(
      totalPaidUnderlying,
      initialTotalClean * rate,
      "total underlying payout must equal clean balance * rate",
    );
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
    assert.equal(await totalDirty(harness, trackedAddresses), initialTotalDirty);
  });
});
