import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const MAX_UINT64 = (1n << 64n) - 1n;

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

type TraceErrorName =
  | "AddressNotOnTrace"
  | "CaseNotActive"
  | "TraceOutOfOrder"
  | "TransferAfterCaseOpen"
  | "TransferSkipped"
  | "UnknownTransfer";

async function assertNotTraceable(
  harness: Harness,
  caseId: bigint,
  txId: bigint,
  errorName: TraceErrorName,
  errorArgs: readonly unknown[],
) {
  const { viem, token, wallets } = harness;
  assert.equal(
    await token.read.isTraceable([caseId, txId]),
    false,
    `isTraceable(${caseId}, ${txId}) must be false`,
  );
  await viem.assertions.revertWithCustomErrorWithArgs(
    token.write.trace([caseId, txId], { account: wallets.alice.account }),
    token,
    errorName,
    errorArgs as never,
  );
}

describe("NodaToken trace assist views", () => {
  it("isTraceable mirrors every trace validation and the happy path without mutating state", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    const originTx = await transfer(harness, alice, bob.account.address, 400n);
    const carolOffTraceTx = await transfer(harness, carol, exchange.account.address, 5n);
    const firstOut = await transfer(harness, bob, carolAddress, 100n);
    const secondOut = await transfer(harness, bob, exchange.account.address, 50n);
    const atOpenOut = await transfer(harness, bob, carolAddress, 25n);
    assert.deepEqual(
      [originTx, carolOffTraceTx, firstOut, secondOut, atOpenOut],
      [1n, 2n, 3n, 4n, 5n],
    );

    // openCase snapshots transferCount == 5, so atOpenOut (id 5) is on the openedAtTx boundary.
    await token.write.openCase([originTx], { account: council.account });
    assert.equal(await token.read.caseTraced([1n]), false);
    assert.equal(await token.read.isTraceable([1n, firstOut]), true);

    for (const missingCase of [0n, 99n]) {
      await assertNotTraceable(harness, missingCase, firstOut, "CaseNotActive", [missingCase]);
    }
    for (const invalidTx of [0n, 6n, MAX_UINT64]) {
      await assertNotTraceable(harness, 1n, invalidTx, "UnknownTransfer", [invalidTx]);
    }
    await assertNotTraceable(harness, 1n, carolOffTraceTx, "AddressNotOnTrace", [
      1n,
      getAddress(carolAddress),
    ]);
    await assertNotTraceable(harness, 1n, secondOut, "TransferSkipped", [secondOut, 1n]);

    // Failed view/trace checks leave public state untouched.
    assert.equal(await token.read.caseTraced([1n]), false);
    assert.deepEqual(await token.read.cases([1n]), [1n, 5n, true, false]);
    assert.equal(await token.read.cursor([1n, bob.account.address]), 1n);

    // Happy path matches trace exactly.
    await token.write.trace([1n, firstOut], { account: alice.account });
    assert.equal(await token.read.caseTraced([1n]), true);
    assert.equal(await token.read.isTraceable([1n, firstOut]), false);
    await assertNotTraceable(harness, 1n, firstOut, "TraceOutOfOrder", [firstOut, firstOut]);

    assert.equal(await token.read.isTraceable([1n, secondOut]), true);
    await token.write.trace([1n, secondOut], { account: alice.account });

    // atOpenOut has an eligible predecessor now, but its id equals openedAtTx.
    await assertNotTraceable(harness, 1n, atOpenOut, "TransferAfterCaseOpen", [atOpenOut, 5n]);
    assert.equal(await token.read.cursor([1n, bob.account.address]), secondOut);
  });

  it("returns false for cleared or unknown cases and reports caseTraced transitions", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob, carol } = wallets;

    await wrapFor(harness, alice, 500n);
    const originTx = await transfer(harness, alice, bob.account.address, 200n);
    const downstreamTx = await transfer(harness, bob, carol.account.address, 50n);
    const paddingTx = await transfer(harness, alice, carol.account.address, 10n);
    assert.deepEqual([originTx, downstreamTx, paddingTx], [1n, 2n, 3n]);

    assert.equal(await token.read.caseTraced([0n]), false);
    assert.equal(await token.read.caseTraced([1n]), false);
    await token.write.openCase([originTx], { account: council.account });
    assert.equal(await token.read.caseTraced([1n]), false);
    assert.equal(await token.read.isTraceable([1n, downstreamTx]), true);

    await token.write.clearCase([1n], { account: council.account });
    assert.equal(await token.read.caseTraced([1n]), false);
    assert.equal(await token.read.isCaseActive([1n]), false);
    assert.equal(await token.read.isTraceable([1n, downstreamTx]), false);
    await assertNotTraceable(harness, 1n, downstreamTx, "CaseNotActive", [1n]);

    await token.write.openCase([paddingTx], { account: council.account });
    assert.equal(await token.read.caseTraced([2n]), false);
    assert.equal(await token.read.isTraceable([2n, downstreamTx]), false);
  });

  it("getTransfer returns metadata and raw handles with no ACL side effects", async () => {
    const harness = await deployToken();
    const { fhevm, wallets, token, council } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 1_000n);
    const originTx = await transfer(harness, alice, bob.account.address, 400n);
    const tracedTx = await transfer(harness, bob, carol.account.address, 100n);
    const paddingTx = await transfer(harness, alice, carol.account.address, 10n);
    assert.deepEqual([originTx, tracedTx, paddingTx], [1n, 2n, 3n]);

    await token.write.openCase([originTx], { account: council.account });
    await token.write.trace([1n, tracedTx], { account: alice.account });

    const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([tracedTx]);
    assert.equal(getAddress(from), getAddress(bob.account.address));
    assert.equal(getAddress(to), getAddress(carol.account.address));
    assert.equal(prevOut, 0n);
    assert.notEqual(amountHandle, zeroHash);
    assert.notEqual(dirtyHandle, zeroHash);
    assert.notEqual(amountHandle, dirtyHandle);

    // Repeated reads return stable handles; cleartext DB confirms propagation values.
    const [, , , amountHandleAgain, dirtyHandleAgain] = await token.read.getTransfer([tracedTx]);
    assert.equal(amountHandleAgain, amountHandle);
    assert.equal(dirtyHandleAgain, dirtyHandle);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: amountHandle as Hex }), 100n);
    assert.equal(await fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as Hex }), 100n);

    // The amount remains decryptable only by the transfer parties, as ERC-7984 granted at transfer time.
    for (const party of [bob, carol]) {
      assert.equal(
        await decryptUint64(fhevm, {
          euint64: amountHandle as Hex,
          contractAddress: token.address,
          userAddress: party.account.address,
        }),
        100n,
      );
    }
    for (const outsider of [alice, exchange, council, deployer]) {
      await assert.rejects(
        decryptUint64(fhevm, {
          euint64: amountHandle as Hex,
          contractAddress: token.address,
          userAddress: outsider.account.address,
        }),
        `amount handle must stay hidden from ${outsider.account.address}`,
      );
    }

    // Reading getTransfer never grants dirty-handle ACL access to any external actor.
    for (const outsider of [alice, bob, carol, exchange, council, deployer]) {
      await assert.rejects(
        decryptUint64(fhevm, {
          euint64: dirtyHandle as Hex,
          contractAddress: token.address,
          userAddress: outsider.account.address,
        }),
        `dirty handle must stay hidden from ${outsider.account.address}`,
      );
    }

    // Unknown ids return zero metadata and zero handles rather than reverting.
    for (const missingId of [0n, paddingTx + 1n, MAX_UINT64]) {
      const [missingFrom, missingTo, missingPrevOut, missingAmount, missingDirty] =
        await token.read.getTransfer([missingId]);
      assert.equal(getAddress(missingFrom), zeroAddress);
      assert.equal(getAddress(missingTo), zeroAddress);
      assert.equal(missingPrevOut, 0n);
      assert.equal(missingAmount, zeroHash);
      assert.equal(missingDirty, zeroHash);
    }
  });

  it("supports the off-chain Logged event scan for the next eligible outgoing transfer", async () => {
    const harness = await deployToken();
    const { publicClient, wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const bobAddress = bob.account.address;

    await wrapFor(harness, alice, 1_000n);
    const originTx = await transfer(harness, alice, bobAddress, 400n);
    const firstOut = await transfer(harness, bob, carol.account.address, 100n);
    const interleavedTx = await transfer(harness, alice, carol.account.address, 10n);
    const secondOut = await transfer(harness, bob, exchange.account.address, 50n);
    const paddingTx = await transfer(harness, alice, bobAddress, 5n);
    assert.deepEqual(
      [originTx, firstOut, interleavedTx, secondOut, paddingTx],
      [1n, 2n, 3n, 4n, 5n],
    );

    await token.write.openCase([originTx], { account: council.account });

    // Off-chain algorithm: read Logged events for the sender, sort by id, and take the smallest
    // id > cursor whose prevOut <= cursor and id < openedAtTx (isTraceable confirms the same result).
    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Logged",
      fromBlock: 0n,
    });
    const outgoing = events
      .filter((event) => event.args.from && getAddress(event.args.from) === getAddress(bobAddress))
      .map((event) => event.args.transferId)
      .filter((txId): txId is bigint => txId !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    async function nextEligible() {
      const caseId = 1n;
      const cursor = await token.read.cursor([caseId, bobAddress]);
      const [, openedAtTx] = await token.read.cases([caseId]);
      for (const txId of outgoing) {
        if (txId <= cursor || txId >= openedAtTx) {
          continue;
        }
        const [, , prevOut] = await token.read.getTransfer([txId]);
        if (prevOut <= cursor) {
          assert.equal(await token.read.isTraceable([caseId, txId]), true);
          return txId;
        }
      }
      return 0n;
    }

    assert.equal(await nextEligible(), firstOut);
    await token.write.trace([1n, firstOut], { account: alice.account });

    assert.equal(await nextEligible(), secondOut);
    await token.write.trace([1n, secondOut], { account: alice.account });

    assert.equal(await nextEligible(), 0n);
    assert.equal(await token.read.cursor([1n, bobAddress]), secondOut);
  });
});
