import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, type Address } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { encryptUint64 } from "./helpers/encryption.js";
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

async function readCase(harness: Harness, caseId: bigint) {
  const [originTx, openedAtTx, active, traced] = await harness.token.read.cases([caseId]);
  return { originTx, openedAtTx, active, traced };
}

describe("NodaToken trace ordering", () => {
  it("rejects inactive/unknown cases, unknown transfers, and senders not on the trace", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 500n);
    const originTx = await transfer(harness, alice, bob.account.address, 100n);
    const downstreamTx = await transfer(harness, bob, carolAddress, 50n);
    const offTraceTx = await transfer(harness, carol, exchange.account.address, 10n);
    assert.deepEqual([originTx, downstreamTx, offTraceTx], [1n, 2n, 3n]);

    await token.write.openCase([originTx], { account: council.account });

    // Any caller reaches the trace validations; there is no council/owner restriction.
    for (const missingCase of [0n, 99n]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.trace([missingCase, downstreamTx], { account: alice.account }),
        token,
        "CaseNotActive",
        [missingCase],
      );
    }

    for (const invalidTx of [0n, 4n, MAX_UINT64]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.trace([1n, invalidTx], { account: alice.account }),
        token,
        "UnknownTransfer",
        [invalidTx],
      );
    }

    // Carol has not been reached by any trace yet, so her cursor is still zero even though she sent a transfer.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, offTraceTx], { account: alice.account }),
      token,
      "AddressNotOnTrace",
      [1n, getAddress(carolAddress)],
    );

    assert.deepEqual(await readCase(harness, 1n), {
      originTx: 1n,
      openedAtTx: 3n,
      active: true,
      traced: false,
    });
    assert.equal(await token.read.cursor([1n, bob.account.address]), 1n);

    await token.write.clearCase([1n], { account: council.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, downstreamTx], { account: alice.account }),
      token,
      "CaseNotActive",
      [1n],
    );
    assert.deepEqual(await readCase(harness, 1n), {
      originTx: 1n,
      openedAtTx: 3n,
      active: false,
      traced: false,
    });
  });

  it("traces pre-open transfers strictly in order, permissionlessly, advancing cursor and marking traced", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 1_000n);
    const originTx = await transfer(harness, alice, bob.account.address, 400n);
    const firstOut = await transfer(harness, bob, carol.account.address, 100n);
    const secondOut = await transfer(harness, bob, exchange.account.address, 50n);
    const paddingTx = await transfer(harness, alice, carol.account.address, 20n);
    assert.deepEqual([originTx, firstOut, secondOut, paddingTx], [1n, 2n, 3n, 4n]);

    // All downstream transfers happen before openCase, so openedAtTx (4) is greater than their ids.
    await token.write.openCase([originTx], { account: council.account });
    assert.deepEqual(await readCase(harness, 1n), {
      originTx: 1n,
      openedAtTx: 4n,
      active: true,
      traced: false,
    });
    assert.equal(await token.read.cursor([1n, bob.account.address]), 1n);

    // Cannot skip bob's first outgoing transfer to jump to his second.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, secondOut], { account: alice.account }),
      token,
      "TransferSkipped",
      [secondOut, 1n],
    );
    assert.equal((await readCase(harness, 1n)).traced, false);
    assert.equal(await token.read.cursor([1n, bob.account.address]), 1n);

    // Any non-council EOA can act as keeper.
    const firstTraceTx = token.write.trace([1n, firstOut], { account: carol.account });
    await viem.assertions.emitWithArgs(firstTraceTx, token, "Traced", [1n, firstOut]);

    assert.deepEqual(await readCase(harness, 1n), {
      originTx: 1n,
      openedAtTx: 4n,
      active: true,
      traced: true,
    });
    assert.equal(await token.read.cursor([1n, bob.account.address]), firstOut);

    // Once any trace lands, the council can no longer clear the case.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.clearCase([1n], { account: council.account }),
      token,
      "CaseAlreadyTraced",
      [1n],
    );

    // Re-tracing the same transfer reverts.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, firstOut], { account: bob.account }),
      token,
      "TraceOutOfOrder",
      [firstOut, firstOut],
    );

    const secondTraceTx = token.write.trace([1n, secondOut], { account: exchange.account });
    await viem.assertions.emitWithArgs(secondTraceTx, token, "Traced", [1n, secondOut]);
    assert.equal(await token.read.cursor([1n, bob.account.address]), secondOut);

    // Going backwards along the sender's outgoing chain is rejected.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, firstOut], { account: alice.account }),
      token,
      "TraceOutOfOrder",
      [firstOut, secondOut],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, secondOut], { account: alice.account }),
      token,
      "TraceOutOfOrder",
      [secondOut, secondOut],
    );
    assert.equal(await token.read.cursor([1n, bob.account.address]), secondOut);
    assert.deepEqual(await readCase(harness, 1n), {
      originTx: 1n,
      openedAtTx: 4n,
      active: true,
      traced: true,
    });
  });

  it("rejects transfers at or after openedAtTx with TransferAfterCaseOpen", async () => {
    const harness = await deployToken();
    const { viem, wallets, token, council } = harness;
    const { alice, bob, carol, exchange } = wallets;
    const carolAddress = carol.account.address;

    await wrapFor(harness, alice, 1_000n);
    await transfer(harness, alice, bob.account.address, 400n);
    const firstOut = await transfer(harness, bob, carolAddress, 100n);
    const secondOut = await transfer(harness, bob, exchange.account.address, 50n);
    const atOpenOut = await transfer(harness, bob, carolAddress, 25n);
    assert.deepEqual([firstOut, secondOut, atOpenOut], [2n, 3n, 4n]);

    // openCase snapshots transferCount == 4 into openedAtTx.
    await token.write.openCase([1n], { account: council.account });
    assert.equal((await readCase(harness, 1n)).openedAtTx, 4n);

    await token.write.trace([1n, firstOut], { account: alice.account });
    await token.write.trace([1n, secondOut], { account: alice.account });
    assert.equal(await token.read.cursor([1n, bob.account.address]), secondOut);
    assert.equal(await token.read.cursor([1n, carolAddress]), firstOut);

    // A pre-open transfer whose id equals openedAtTx is treated as at/after open and cannot be traced.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, atOpenOut], { account: alice.account }),
      token,
      "TransferAfterCaseOpen",
      [atOpenOut, 4n],
    );
    assert.equal(await token.read.cursor([1n, bob.account.address]), secondOut);

    // Carol is on the trace (cursor seeded by tracing tx 2); her first transfer happens after open.
    const postOpenTx = await transfer(harness, carol, exchange.account.address, 5n);
    assert.equal(postOpenTx, 5n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, postOpenTx], { account: alice.account }),
      token,
      "TransferAfterCaseOpen",
      [postOpenTx, 4n],
    );
    assert.equal(await token.read.cursor([1n, carolAddress]), firstOut);

    // Bob's post-open transfer is also rejected; its predecessor is untraced, so skipped wins first.
    const bobPostOpenTx = await transfer(harness, bob, carolAddress, 10n);
    assert.equal(bobPostOpenTx, 6n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.trace([1n, bobPostOpenTx], { account: alice.account }),
      token,
      "TransferSkipped",
      [bobPostOpenTx, secondOut],
    );
  });
});
