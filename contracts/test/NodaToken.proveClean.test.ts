import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptBool, decryptUint64, encryptUint64 } from "./helpers/encryption.js";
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

async function setWalletDirty(harness: Harness, wallet: Wallet, amount: bigint) {
  if (amount === 0n) {
    return;
  }
  const setupTx = await transfer(harness, wallet, wallet.account.address, amount);
  await harness.token.write.openCase([setupTx], { account: harness.council.account });
}

async function readWalletDirty(harness: Harness, account: Address) {
  const handle = await harness.token.read.dirtyHandleOf([account]);
  assert.notEqual(handle, zeroHash, "expected an initialized dirty handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle as Hex });
}

async function proveClean(harness: Harness, owner: Wallet, verifier: Address) {
  const { publicClient, token } = harness;
  const hash = await token.write.proveClean([verifier], { account: owner.account });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const events = await publicClient.getContractEvents({
    address: token.address,
    abi: token.abi,
    eventName: "CleanProof",
    fromBlock: receipt.blockNumber,
    toBlock: receipt.blockNumber,
  });
  assert.equal(events.length, 1, "expected one CleanProof event");
  const event = events[0];
  const eventOwner = event.args.owner;
  const eventVerifier = event.args.verifier;
  assert.ok(eventOwner);
  assert.ok(eventVerifier);
  assert.equal(getAddress(eventOwner), getAddress(owner.account.address));
  assert.equal(getAddress(eventVerifier), getAddress(verifier));
  assert.ok(event.args.clean, "expected the CleanProof event to include the result handle");

  return { handle: event.args.clean as Hex, txHash: hash };
}

async function decryptProof(
  harness: { fhevm: Harness["fhevm"]; token: { address: Address } },
  handle: Hex,
  account: Address,
): Promise<boolean> {
  return decryptBool(harness.fhevm, {
    ebool: handle,
    contractAddress: harness.token.address,
    userAddress: account,
  });
}

describe("NodaToken clean proof", () => {
  it("proves a clean wallet as clean and grants decryption only to the chosen verifier", async () => {
    const harness = await deployToken();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);

    const { handle } = await proveClean(harness, alice, exchange.account.address);
    assert.notEqual(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);
    assert.equal(await readWalletDirty(harness, alice.account.address), 0n);
    assert.equal(await decryptProof(harness, handle, exchange.account.address), true);

    const outsiders = [
      deployer,
      alice,
      bob,
      carol,
      harness.council,
      wallets.councilMembers[1],
      wallets.councilMembers[2],
      wallets.councilMembers[3],
      wallets.councilMembers[4],
    ];
    for (const outsider of outsiders) {
      await assert.rejects(
        decryptProof(harness, handle, outsider.account.address),
        `clean proof must stay hidden from ${outsider.account.address}`,
      );
    }

    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CleanProof",
      fromBlock: 0n,
    });
    assert.equal(events.length, 1);
    assert.equal(getAddress(events[0].args.owner as Address), getAddress(alice.account.address));
    assert.equal(
      getAddress(events[0].args.verifier as Address),
      getAddress(exchange.account.address),
    );
    assert.equal(events[0].args.clean, handle);
  });

  it("applies the DUST boundary: 0, 500k, and DUST pass; DUST + 1 and full dirty fail", async () => {
    const harness = await deployToken();
    const { wallets, token } = harness;
    const { alice, bob, exchange } = wallets;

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
      await setWalletDirty(harness, alice, scenario.dirty);
      if (scenario.dirty > 0n) {
        assert.equal(
          await readWalletDirty(harness, alice.account.address),
          scenario.dirty,
          `${scenario.label}: wallet dirty`,
        );
      }

      const { handle } = await proveClean(harness, alice, exchange.account.address);
      assert.equal(
        await decryptProof(harness, handle, exchange.account.address),
        scenario.expected,
        `${scenario.label}: clean proof result`,
      );

      // Drain the wallet's dirty balance so the next scenario starts clean again.
      if (scenario.dirty > 0n) {
        await transfer(harness, alice, bob.account.address, scenario.dirty);
        assert.equal(await readWalletDirty(harness, alice.account.address), 0n);
      }
    }

    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CleanProof",
      fromBlock: 0n,
    });
    assert.equal(events.length, scenarios.length);
  });

  it("lets a self-verifying owner decrypt its own clean and dirty results", async () => {
    const harness = await deployToken();
    const { wallets } = harness;
    const { alice, exchange } = wallets;

    await wrapFor(harness, alice, 5_000_000n);

    const cleanProof = await proveClean(harness, alice, alice.account.address);
    assert.equal(await decryptProof(harness, cleanProof.handle, alice.account.address), true);
    await assert.rejects(decryptProof(harness, cleanProof.handle, exchange.account.address));

    await setWalletDirty(harness, alice, 1_000_001n);
    const dirtyProof = await proveClean(harness, alice, alice.account.address);
    assert.notEqual(dirtyProof.handle, cleanProof.handle);
    assert.equal(await decryptProof(harness, dirtyProof.handle, alice.account.address), false);
    await assert.rejects(decryptProof(harness, dirtyProof.handle, exchange.account.address));
  });

  it("rejects the zero verifier before initializing any dirty handle or emitting an event", async () => {
    const harness = await deployToken();
    const { wallets, token, viem } = harness;
    const { alice } = wallets;

    await wrapFor(harness, alice, 1_000n);
    await viem.assertions.revertWithCustomError(
      token.write.proveClean([zeroAddress], { account: alice.account }),
      token,
      "InvalidVerifier",
    );

    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);
    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CleanProof",
      fromBlock: 0n,
    });
    assert.equal(events.length, 0);
  });

  it("issues fresh handles and re-evaluates after a later case dirties the wallet", async () => {
    const harness = await deployToken();
    const { wallets, token, council } = harness;
    const { alice, exchange } = wallets;

    await wrapFor(harness, alice, 5_000_000n);
    const originTx = await transfer(harness, alice, alice.account.address, 1_000_001n);

    const before = await proveClean(harness, alice, exchange.account.address);
    assert.equal(await decryptProof(harness, before.handle, exchange.account.address), true);

    await token.write.openCase([originTx], { account: council.account });
    assert.equal(await readWalletDirty(harness, alice.account.address), 1_000_001n);

    const after = await proveClean(harness, alice, exchange.account.address);
    assert.notEqual(after.handle, before.handle);
    assert.equal(await decryptProof(harness, after.handle, exchange.account.address), false);

    const events = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CleanProof",
      fromBlock: 0n,
    });
    assert.equal(events.length, 2);
    assert.equal(events[0].args.clean, before.handle);
    assert.equal(events[1].args.clean, after.handle);
  });

  it("grants the proof ACL only to the verifier and token contract without exposing balances or dirty", async () => {
    const harness = await deployHarness();
    const { wallets, token, council, quarantine } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await harness.usdcMock.write.mint([alice.account.address, 2_000_000n], {
      account: deployer.account,
    });
    await harness.usdcMock.write.approve([token.address, 2_000_000n], {
      account: alice.account,
    });
    await token.write.wrap([alice.account.address, 2_000_000n], { account: alice.account });

    const input = await encryptUint64(harness.fhevm, {
      value: 1_000n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.confidentialTransfer(
      [alice.account.address, input.externalEuint64, input.inputProof],
      { account: alice.account },
    );
    const setupTx = await token.read.transferCount();
    await token.write.openCase([setupTx], { account: council.account });

    const dirtyHandle = await token.read.dirtyHandleOf([alice.account.address]);
    assert.equal(
      await harness.fhevm.cleartextDb.readUint64({ euint64: dirtyHandle as Hex }),
      1_000n,
    );

    const hash = await token.write.proveClean([exchange.account.address], {
      account: alice.account,
    });
    const receipt = await harness.publicClient.waitForTransactionReceipt({ hash });
    const proofEvents = await harness.publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CleanProof",
      fromBlock: receipt.blockNumber,
      toBlock: receipt.blockNumber,
    });
    assert.equal(proofEvents.length, 1);
    const handle = proofEvents[0].args.clean as Hex;
    assert.ok(handle);

    assert.equal(await token.read.isBoolAllowedFor([handle, token.address]), true);
    assert.equal(await token.read.isBoolAllowedFor([handle, exchange.account.address]), true);
    assert.equal(await decryptProof(harness, handle, exchange.account.address), true);

    const denied = [
      deployer.account.address,
      alice.account.address,
      bob.account.address,
      carol.account.address,
      council.account.address,
      wallets.councilMembers[1].account.address,
      wallets.councilMembers[2].account.address,
      wallets.councilMembers[3].account.address,
      quarantine,
    ];
    for (const account of denied) {
      assert.equal(
        await token.read.isBoolAllowedFor([handle, account]),
        false,
        `proof ACL must deny ${account}`,
      );
      await assert.rejects(
        decryptProof(harness, handle, account),
        `proof must stay hidden from ${account}`,
      );
    }

    // Verifier gets only the yes/no; dirty stays contract-only and balance stays owner-only.
    assert.equal(await token.read.isDirtyAllowedFor([alice.account.address, token.address]), true);
    for (const account of [
      alice.account.address,
      exchange.account.address,
      council.account.address,
    ]) {
      assert.equal(
        await token.read.isDirtyAllowedFor([alice.account.address, account]),
        false,
        `dirty ACL must deny ${account}`,
      );
    }

    const balanceHandle = await token.read.confidentialBalanceOf([alice.account.address]);
    assert.equal(
      await decryptUint64(harness.fhevm, {
        euint64: balanceHandle,
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      2_000_000n,
    );
    for (const account of [
      exchange.account.address,
      council.account.address,
      bob.account.address,
    ]) {
      await assert.rejects(
        decryptUint64(harness.fhevm, {
          euint64: balanceHandle,
          contractAddress: token.address,
          userAddress: account,
        }),
        `balance must stay hidden from ${account}`,
      );
    }
  });
});
