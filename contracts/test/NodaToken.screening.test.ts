import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptBool, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;
const MAX_UINT64 = (1n << 64n) - 1n;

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

async function deployHarness() {
  const fixture = await createFhevmFixture();
  const { viem, wallets } = fixture;
  const usdcMock = await deployUSDCMock(viem, { account: wallets.deployer });
  const quarantine = wallets.councilMembers[4].account.address;
  const token = await viem.deployContract(
    "NodaTokenDirtyHarness",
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

async function readTransferDirty(harness: Harness, txId: bigint) {
  const [, , , , dirtyHandle] = await harness.token.read.getTransfer([txId]);
  assert.notEqual(dirtyHandle, zeroHash, "expected an initialized dirty handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as Hex });
}

async function screenTransfer(harness: Harness, txId: bigint, caller: Wallet) {
  const { publicClient, token } = harness;
  const hash = await token.write.screenTransfer([txId], { account: caller.account });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const events = await publicClient.getContractEvents({
    address: token.address,
    abi: token.abi,
    eventName: "Screened",
    fromBlock: receipt.blockNumber,
    toBlock: receipt.blockNumber,
  });
  const event = events.find((candidate) => candidate.args.txId === txId);
  assert.ok(event, "expected a Screened event for the transfer");
  assert.equal(event.args.txId, txId);
  assert.ok(event.args.clean, "expected the Screened event to include the result handle");

  return { handle: event.args.clean as Hex, txHash: hash };
}

async function decryptScreened(harness: Harness, handle: Hex, account: Address): Promise<boolean> {
  return decryptBool(harness.fhevm, {
    ebool: handle,
    contractAddress: harness.token.address,
    userAddress: account,
  });
}

describe("NodaToken transfer screening", () => {
  it("screens a clean transfer as clean and grants decryption only to its recipient", async () => {
    const harness = await deployToken();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 1_000n);
    const txId = await transfer(harness, alice, bob.account.address, 100n);
    assert.equal(txId, 1n);

    const { handle } = await screenTransfer(harness, txId, bob);
    assert.equal(await decryptScreened(harness, handle, bob.account.address), true);

    const outsiders = [
      deployer,
      alice,
      carol,
      exchange,
      harness.council,
      wallets.councilMembers[1],
      wallets.councilMembers[2],
      wallets.councilMembers[3],
      wallets.councilMembers[4],
    ];
    for (const outsider of outsiders) {
      await assert.rejects(
        decryptScreened(harness, handle, outsider.account.address),
        `screening result must stay hidden from ${outsider.account.address}`,
      );
    }

    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Screened",
      fromBlock: 0n,
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].args.txId, txId);
    assert.equal(events[0].args.clean, handle);
  });

  it("applies the DUST boundary: 0, 500k, and DUST pass; DUST + 1 and full dirty fail", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, bob } = wallets;

    const dust = await token.read.DUST();
    assert.equal(dust, 1_000_000n);

    await wrapFor(harness, alice, 10_000_000n);

    const scenarios: Array<{ label: string; dirty: bigint; expected: boolean }> = [
      { label: "clean (0)", dirty: 0n, expected: true },
      { label: "0.5 nUSDC (500k)", dirty: 500_000n, expected: true },
      { label: "exactly DUST (1 nUSDC)", dirty: dust, expected: true },
      { label: "DUST + 1", dirty: dust + 1n, expected: false },
      { label: "fully dirty (2 nUSDC)", dirty: 2_000_000n, expected: false },
    ];

    for (const scenario of scenarios) {
      // A self-transfer followed by openCase clean-caps the sender's dirty balance to exactly the
      // requested amount, without touching its balance; the next transfer moves that exact taint.
      const setupTx = await transfer(harness, alice, alice.account.address, scenario.dirty);
      await token.write.openCase([setupTx], { account: council.account });

      const amount = scenario.dirty === 0n ? 1n : scenario.dirty;
      const txId = await transfer(harness, alice, bob.account.address, amount);
      assert.equal(
        await readTransferDirty(harness, txId),
        scenario.dirty,
        `${scenario.label}: transfer dirty`,
      );

      const { handle } = await screenTransfer(harness, txId, bob);
      assert.equal(
        await decryptScreened(harness, handle, bob.account.address),
        scenario.expected,
        `${scenario.label}: screening result`,
      );
    }
  });

  it("rejects unknown transfer ids and non-recipient callers with ordered custom errors", async () => {
    const harness = await deployToken();
    const { wallets, token, viem } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 1_000n);
    const txId = await transfer(harness, alice, bob.account.address, 100n);
    assert.equal(txId, 1n);

    for (const unknown of [0n, 2n, MAX_UINT64]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.screenTransfer([unknown], { account: bob.account }),
        token,
        "UnknownTransfer",
        [unknown],
      );
    }

    // Unknown-id validation runs before the recipient check, even for a non-recipient caller.
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.screenTransfer([2n], { account: alice.account }),
      token,
      "UnknownTransfer",
      [2n],
    );

    const nonRecipients = [
      deployer,
      alice,
      carol,
      exchange,
      harness.council,
      wallets.councilMembers[1],
      wallets.councilMembers[4],
    ];
    for (const caller of nonRecipients) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.screenTransfer([txId], { account: caller.account }),
        token,
        "NotTransferRecipient",
        [txId, getAddress(caller.account.address)],
      );
    }

    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Screened",
      fromBlock: 0n,
    });
    assert.equal(events.length, 0);
  });

  it("screens stale results again: a later trace makes a previously clean transfer dirty", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 2_000_000n);
    const originTx = await transfer(harness, alice, bob.account.address, 1_500_000n);
    const depositTx = await transfer(harness, bob, exchange.account.address, 1_000_001n);
    // Padding keeps depositTx (2) strictly below openedAtTx (3), so it is traceable.
    const paddingTx = await transfer(harness, alice, carol.account.address, 0n);
    assert.deepEqual([originTx, depositTx, paddingTx], [1n, 2n, 3n]);
    assert.equal(await readTransferDirty(harness, depositTx), 0n);

    const before = await screenTransfer(harness, depositTx, exchange);
    assert.equal(await decryptScreened(harness, before.handle, exchange.account.address), true);

    await token.write.openCase([originTx], { account: council.account });
    await token.write.trace([1n, depositTx], { account: deployer.account });
    assert.equal(await readTransferDirty(harness, depositTx), 1_000_001n);

    const after = await screenTransfer(harness, depositTx, exchange);
    assert.notEqual(after.handle, before.handle);
    assert.equal(await decryptScreened(harness, after.handle, exchange.account.address), false);
  });

  it("grants the screening result ACL only to the recipient and the token contract", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await harness.usdcMock.write.mint([alice.account.address, 1_000n], {
      account: deployer.account,
    });
    await harness.usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    const input = await encryptUint64(harness.fhevm, {
      value: 100n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.confidentialTransfer(
      [bob.account.address, input.externalEuint64, input.inputProof],
      { account: alice.account },
    );
    const txId = await token.read.transferCount();
    const hash = await token.write.screenTransfer([txId], { account: bob.account });
    const receipt = await harness.publicClient.waitForTransactionReceipt({ hash });
    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Screened",
      fromBlock: receipt.blockNumber,
      toBlock: receipt.blockNumber,
    });
    const event = events.find((candidate) => candidate.args.txId === txId);
    assert.ok(event?.args.clean, "expected a Screened event with a result handle");
    const handle = event.args.clean as Hex;

    assert.equal(await token.read.isBoolAllowedFor([handle, token.address]), true);
    assert.equal(await token.read.isBoolAllowedFor([handle, bob.account.address]), true);
    assert.equal(
      await decryptBool(harness.fhevm, {
        ebool: handle,
        contractAddress: token.address,
        userAddress: bob.account.address,
      }),
      true,
    );

    const denied = [
      deployer.account.address,
      alice.account.address,
      carol.account.address,
      exchange.account.address,
      harness.council.account.address,
      wallets.councilMembers[1].account.address,
      wallets.councilMembers[2].account.address,
      wallets.councilMembers[3].account.address,
      harness.quarantine,
    ];
    for (const account of denied) {
      assert.equal(
        await token.read.isBoolAllowedFor([handle, account]),
        false,
        `ACL must deny ${account}`,
      );
      await assert.rejects(
        decryptBool(harness.fhevm, {
          ebool: handle,
          contractAddress: token.address,
          userAddress: account,
        }),
      );
    }
  });
});
