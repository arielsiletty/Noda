import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash, type Address, type Hex } from "viem";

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
type AclHarness = Awaited<ReturnType<typeof deployHarness>>;
type AnyHarness = Harness | AclHarness;
type Wallet = Harness["wallets"]["alice"];
type HandleType = "uint64" | "bool";

async function wrapFor(harness: AnyHarness, wallet: Wallet, amount: bigint) {
  const { usdcMock, token, wallets } = harness as Harness;
  await usdcMock.write.mint([wallet.account.address, amount], {
    account: wallets.deployer.account,
  });
  await usdcMock.write.approve([token.address, amount], { account: wallet.account });
  await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
}

async function transfer(harness: AnyHarness, sender: Wallet, to: Address, amount: bigint) {
  const { fhevm, token } = harness as Harness;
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

function allTestAccounts(harness: { wallets: Harness["wallets"] }): Address[] {
  const { wallets } = harness;
  return [
    wallets.deployer.account.address,
    wallets.alice.account.address,
    wallets.bob.account.address,
    wallets.carol.account.address,
    wallets.exchange.account.address,
    ...wallets.councilMembers.map((member) => member.account.address),
  ];
}

/**
 * Returns true when `account` can user-decrypt `handle`, false when the mock ACL rejects it.
 *
 * Unauthorized attempts are rejected by the SDK ACL check with `AclUserDecryptionError`:
 * `User <account> is not authorized to decrypt handle <handle>!`.
 */
async function canDecrypt(
  harness: { fhevm: Harness["fhevm"]; token: { address: Address } },
  account: Address,
  handle: Hex,
  type: HandleType,
): Promise<boolean> {
  assert.notEqual(handle, zeroHash, "canDecrypt requires an initialized ciphertext handle");
  try {
    if (type === "bool") {
      await decryptBool(harness.fhevm, {
        ebool: handle,
        contractAddress: harness.token.address,
        userAddress: account,
      });
    } else {
      await decryptUint64(harness.fhevm, {
        euint64: handle,
        contractAddress: harness.token.address,
        userAddress: account,
      });
    }
    return true;
  } catch (error) {
    assert.ok(error instanceof Error, "unauthorized decryption must reject with an Error");
    assert.match(
      error.message,
      /is not authorized to decrypt handle/,
      `expected an ACL rejection, got: ${error.message}`,
    );
    return false;
  }
}

async function assertCannotDecrypt(
  harness: AnyHarness,
  accounts: readonly Address[],
  handle: Hex,
  type: HandleType,
  label: string,
) {
  for (const account of accounts) {
    assert.equal(
      await canDecrypt(harness, account, handle, type),
      false,
      `${label} must stay hidden from ${account}`,
    );
  }
}

async function decryptExpectedUint64(
  harness: AnyHarness,
  account: Address,
  handle: Hex,
  expected: bigint,
  label: string,
) {
  assert.equal(await canDecrypt(harness, account, handle, "uint64"), true, `${label}: ACL`);
  assert.equal(
    await decryptUint64(harness.fhevm, {
      euint64: handle,
      contractAddress: harness.token.address,
      userAddress: account,
    }),
    expected,
    `${label}: cleartext`,
  );
}

async function decryptExpectedBool(
  harness: AnyHarness,
  account: Address,
  handle: Hex,
  expected: boolean,
  label: string,
) {
  assert.equal(await canDecrypt(harness, account, handle, "bool"), true, `${label}: ACL`);
  assert.equal(
    await decryptBool(harness.fhevm, {
      ebool: handle,
      contractAddress: harness.token.address,
      userAddress: account,
    }),
    expected,
    `${label}: cleartext`,
  );
}

async function cleartextUint64(harness: AnyHarness, handle: Hex) {
  assert.notEqual(handle, zeroHash, "expected an initialized ciphertext handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

async function readWalletDirty(harness: AnyHarness, account: Address) {
  const { token } = harness as Harness;
  return cleartextUint64(harness, await token.read.dirtyHandleOf([account]));
}

async function readDebt(harness: AnyHarness, caseId: bigint, account: Address) {
  const { token } = harness as Harness;
  const handle = await token.read.debtHandleOf([caseId, account]);
  if (handle === zeroHash) {
    return 0n;
  }
  return cleartextUint64(harness, handle as Hex);
}

async function readTransferHandles(harness: AnyHarness, txId: bigint) {
  const { token } = harness as Harness;
  const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([txId]);
  assert.notEqual(amountHandle, zeroHash, "expected an initialized transfer amount handle");
  assert.notEqual(dirtyHandle, zeroHash, "expected an initialized transfer dirty handle");
  return {
    from,
    to,
    prevOut,
    amountHandle: amountHandle as Hex,
    dirtyHandle: dirtyHandle as Hex,
  };
}

async function readBalance(harness: AnyHarness, account: Address) {
  const { token } = harness as Harness;
  const handle = await token.read.confidentialBalanceOf([account]);
  if (handle === zeroHash) {
    return 0n;
  }
  return decryptUint64(harness.fhevm, {
    euint64: handle,
    contractAddress: harness.token.address,
    userAddress: account,
  });
}

async function screenTransfer(harness: AnyHarness, txId: bigint, caller: Wallet) {
  const { publicClient, token } = harness as Harness;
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
  assert.ok(event.args.clean, "expected the Screened event to include the result handle");
  return { handle: event.args.clean as Hex, txHash: hash };
}

async function proveClean(harness: AnyHarness, owner: Wallet, verifier: Address) {
  const { publicClient, token } = harness as Harness;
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
  assert.ok(event);
  assert.equal(getAddress(event.args.owner as Address), getAddress(owner.account.address));
  assert.equal(getAddress(event.args.verifier as Address), getAddress(verifier));
  assert.ok(event.args.clean, "expected the CleanProof event to include the result handle");
  return { handle: event.args.clean as Hex, txHash: hash };
}

async function setWalletDirty(harness: AnyHarness, wallet: Wallet, amount: bigint) {
  if (amount === 0n) {
    return;
  }
  const setupTx = await transfer(harness, wallet, wallet.account.address, amount);
  const { token } = harness as Harness;
  await token.write.openCase([setupTx], { account: harness.council.account });
}

describe("NodaToken privacy matrix", () => {
  it("keeps each wallet balance decryptable only by its owner", async () => {
    const harness = await deployToken();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;
    const keeper = wallets.councilMembers[1];

    await wrapFor(harness, alice, 5_000_000n);
    await transfer(harness, alice, bob.account.address, 2_000_000n);

    const aliceBalance = (await token.read.confidentialBalanceOf([alice.account.address])) as Hex;
    const bobBalance = (await token.read.confidentialBalanceOf([bob.account.address])) as Hex;

    await decryptExpectedUint64(
      harness,
      alice.account.address,
      aliceBalance,
      3_000_000n,
      "alice balance",
    );
    await decryptExpectedUint64(
      harness,
      bob.account.address,
      bobBalance,
      2_000_000n,
      "bob balance",
    );

    const nonOwners = [
      deployer.account.address,
      carol.account.address,
      exchange.account.address,
      harness.council.account.address,
      keeper.account.address,
      harness.quarantine,
    ];
    await assertCannotDecrypt(harness, nonOwners, aliceBalance, "uint64", "alice balance");
    await assertCannotDecrypt(harness, nonOwners, bobBalance, "uint64", "bob balance");
    // The sender cannot decrypt the recipient's balance handle and vice versa.
    assert.equal(await canDecrypt(harness, bob.account.address, aliceBalance, "uint64"), false);
    assert.equal(await canDecrypt(harness, alice.account.address, bobBalance, "uint64"), false);
  });

  it("shows transfer amounts only to sender and recipient while keeping dirty handles contract-only", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;
    const keeper = wallets.councilMembers[1];

    await wrapFor(harness, alice, 4_000_000n);
    const tx1 = await transfer(harness, alice, bob.account.address, 2_000_000n);
    const tx2 = await transfer(harness, bob, carol.account.address, 1_000_000n);
    // Tracing only accepts pre-open transfers, so log a later tx before opening the case.
    await transfer(harness, alice, carol.account.address, 0n);
    await token.write.openCase([tx1], { account: harness.council.account });
    await token.write.trace([1n, tx2], { account: keeper.account });

    const tx1Handles = await readTransferHandles(harness, tx1);
    const tx2Handles = await readTransferHandles(harness, tx2);

    // Transfer amounts follow OZ base ACLs: sender and recipient only.
    await decryptExpectedUint64(
      harness,
      alice.account.address,
      tx1Handles.amountHandle,
      2_000_000n,
      "tx1 amount for sender",
    );
    await decryptExpectedUint64(
      harness,
      bob.account.address,
      tx1Handles.amountHandle,
      2_000_000n,
      "tx1 amount for recipient",
    );
    await assertCannotDecrypt(
      harness,
      [
        carol.account.address,
        exchange.account.address,
        harness.council.account.address,
        keeper.account.address,
        deployer.account.address,
      ],
      tx1Handles.amountHandle,
      "uint64",
      "tx1 amount",
    );

    await decryptExpectedUint64(
      harness,
      bob.account.address,
      tx2Handles.amountHandle,
      1_000_000n,
      "tx2 amount for sender",
    );
    await decryptExpectedUint64(
      harness,
      carol.account.address,
      tx2Handles.amountHandle,
      1_000_000n,
      "tx2 amount for recipient",
    );
    await assertCannotDecrypt(
      harness,
      [
        alice.account.address,
        exchange.account.address,
        harness.council.account.address,
        keeper.account.address,
        deployer.account.address,
      ],
      tx2Handles.amountHandle,
      "uint64",
      "tx2 amount",
    );

    // Transfer dirty annotations are historical internal values and must never be readable externally.
    const externals = allTestAccounts(harness);
    await assertCannotDecrypt(harness, externals, tx1Handles.dirtyHandle, "uint64", "tx1 dirty");
    await assertCannotDecrypt(harness, externals, tx2Handles.dirtyHandle, "uint64", "tx2 dirty");
    assert.equal(await cleartextUint64(harness, tx2Handles.dirtyHandle), 1_000_000n);

    // Wallet dirty handles are allowed to the token contract only.
    for (const account of [alice.account.address, bob.account.address, carol.account.address]) {
      assert.equal(
        await token.read.isDirtyAllowedFor([account, token.address]),
        true,
        "token contract must hold dirty ACL",
      );
      for (const who of externals) {
        assert.equal(
          await token.read.isDirtyAllowedFor([account, who]),
          false,
          `dirty ACL must deny ${who} for ${account}`,
        );
      }
      await assertCannotDecrypt(
        harness,
        [
          account,
          exchange.account.address,
          harness.council.account.address,
          keeper.account.address,
        ],
        (await token.read.dirtyHandleOf([account])) as Hex,
        "uint64",
        `wallet dirty for ${account}`,
      );
    }
  });

  it("grants screening results only to the transfer recipient and the token contract", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;
    const keeper = wallets.councilMembers[1];

    await wrapFor(harness, alice, 2_000_000n);
    const txId = await transfer(harness, alice, bob.account.address, 500_000n);
    const { handle } = await screenTransfer(harness, txId, bob);

    await decryptExpectedBool(harness, bob.account.address, handle, true, "screened transfer");
    assert.equal(await token.read.isBoolAllowedFor([handle, token.address]), true);
    assert.equal(await token.read.isBoolAllowedFor([handle, bob.account.address]), true);

    const outsiders = [
      deployer.account.address,
      alice.account.address,
      carol.account.address,
      exchange.account.address,
      harness.council.account.address,
      keeper.account.address,
      harness.quarantine,
    ];
    for (const outsider of outsiders) {
      assert.equal(await token.read.isBoolAllowedFor([handle, outsider]), false);
    }
    await assertCannotDecrypt(harness, outsiders, handle, "bool", "screening result");
  });

  it("grants clean proofs only to the chosen verifier and supports self-verification", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;
    const keeper = wallets.councilMembers[1];

    await wrapFor(harness, alice, 2_000_000n);
    const thirdPartyProof = await proveClean(harness, alice, exchange.account.address);
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      thirdPartyProof.handle,
      true,
      "third-party clean proof",
    );
    assert.equal(await token.read.isBoolAllowedFor([thirdPartyProof.handle, token.address]), true);
    assert.equal(
      await token.read.isBoolAllowedFor([thirdPartyProof.handle, exchange.account.address]),
      true,
    );

    const outsiders = [
      deployer.account.address,
      alice.account.address,
      bob.account.address,
      carol.account.address,
      harness.council.account.address,
      keeper.account.address,
      harness.quarantine,
    ];
    for (const outsider of outsiders) {
      assert.equal(await token.read.isBoolAllowedFor([thirdPartyProof.handle, outsider]), false);
    }
    await assertCannotDecrypt(
      harness,
      outsiders,
      thirdPartyProof.handle,
      "bool",
      "third-party proof",
    );

    // The verifier learns only the yes/no, never the balance or dirty handle.
    const aliceBalance = (await token.read.confidentialBalanceOf([alice.account.address])) as Hex;
    const aliceDirty = (await token.read.dirtyHandleOf([alice.account.address])) as Hex;
    assert.equal(
      await canDecrypt(harness, exchange.account.address, aliceBalance, "uint64"),
      false,
    );
    assert.equal(
      await token.read.isDirtyAllowedFor([alice.account.address, exchange.account.address]),
      false,
    );
    assert.equal(await canDecrypt(harness, exchange.account.address, aliceDirty, "uint64"), false);

    // Self-verification lets the owner read the result while strangers still cannot.
    await wrapFor(harness, bob, 3_000_000n);
    await setWalletDirty(harness, bob, 1_000_001n);
    const selfProof = await proveClean(harness, bob, bob.account.address);
    await decryptExpectedBool(
      harness,
      bob.account.address,
      selfProof.handle,
      false,
      "self clean proof",
    );
    assert.equal(
      await token.read.isBoolAllowedFor([selfProof.handle, exchange.account.address]),
      false,
    );
    await assertCannotDecrypt(
      harness,
      [alice.account.address, exchange.account.address, keeper.account.address],
      selfProof.handle,
      "bool",
      "self proof",
    );
  });

  it("keeps per-case debt handles hidden from every external account", async () => {
    const harness = await deployHarness();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;
    const keeper = wallets.councilMembers[1];

    await wrapFor(harness, alice, 5_000_000n);
    const originTx = await transfer(harness, alice, bob.account.address, 2_000_000n);
    await transfer(harness, bob, carol.account.address, 1_500_000n);

    // Bob already forwarded 1.5m, so only 0.5m can be tainted immediately and 1.5m becomes debt.
    await token.write.openCase([originTx], { account: harness.council.account });
    assert.equal(await readDebt(harness, 1n, bob.account.address), 1_500_000n);

    const debtHandle = (await token.read.debtHandleOf([1n, bob.account.address])) as Hex;
    assert.notEqual(debtHandle, zeroHash);
    assert.equal(await token.read.isDebtAllowedFor([1n, bob.account.address, token.address]), true);

    const externals = allTestAccounts(harness);
    for (const who of externals) {
      assert.equal(
        await token.read.isDebtAllowedFor([1n, bob.account.address, who]),
        false,
        `debt ACL must deny ${who}`,
      );
    }
    await assertCannotDecrypt(harness, externals, debtHandle, "uint64", "debt handle");

    // A public handle read grants no ACL to the caller.
    assert.equal(
      await token.read.isDebtAllowedFor([1n, bob.account.address, exchange.account.address]),
      false,
    );
    await assertCannotDecrypt(
      harness,
      [exchange.account.address, keeper.account.address, harness.council.account.address],
      debtHandle,
      "uint64",
      "debt handle after public view",
    );
  });

  it("exposes only public metadata and events that anyone can read", async () => {
    const harness = await deployToken();
    const { publicClient, wallets, token } = harness;
    const { alice, bob, carol } = wallets;

    await wrapFor(harness, alice, 3_000_000n);
    const tx1 = await transfer(harness, alice, bob.account.address, 2_000_000n);
    const tx2 = await transfer(harness, bob, carol.account.address, 500_000n);
    const tx3 = await transfer(harness, alice, carol.account.address, 100_000n);
    assert.deepEqual([tx1, tx2, tx3], [1n, 2n, 3n]);

    await token.write.openCase([tx1], { account: harness.council.account });
    await token.write.trace([1n, tx2], { account: wallets.deployer.account });
    const screened = await screenTransfer(harness, tx2, carol);
    await token.write.openCase([tx3], { account: harness.council.account });
    await token.write.clearCase([2n], { account: harness.council.account });

    // Public views work without any caller/account and return public metadata plus raw handles.
    const [from1, to1, prevOut1, amount1, dirty1] = (await publicClient.readContract({
      address: token.address,
      abi: token.abi,
      functionName: "getTransfer",
      args: [tx1],
    })) as readonly [Address, Address, bigint, Hex, Hex];
    assert.equal(getAddress(from1), getAddress(alice.account.address));
    assert.equal(getAddress(to1), getAddress(bob.account.address));
    assert.equal(prevOut1, 0n);
    assert.notEqual(amount1, zeroHash);
    assert.notEqual(dirty1, zeroHash);

    const [, , prevOut3] = (await publicClient.readContract({
      address: token.address,
      abi: token.abi,
      functionName: "getTransfer",
      args: [tx3],
    })) as readonly [Address, Address, bigint, Hex, Hex];
    assert.equal(prevOut3, tx1);

    const case1 = (await publicClient.readContract({
      address: token.address,
      abi: token.abi,
      functionName: "cases",
      args: [1n],
    })) as readonly [bigint, bigint, boolean, boolean];
    assert.deepEqual([...case1], [1n, 3n, true, true]);

    const cursor1 = await publicClient.readContract({
      address: token.address,
      abi: token.abi,
      functionName: "cursor",
      args: [1n, bob.account.address],
    });
    assert.equal(cursor1, tx2);

    const logged = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Logged",
      fromBlock: 0n,
    });
    assert.equal(logged.length, 3);
    assert.deepEqual(
      logged.map((event) => [
        event.args.transferId,
        getAddress(event.args.from as Address),
        getAddress(event.args.to as Address),
      ]),
      [
        [tx1, getAddress(alice.account.address), getAddress(bob.account.address)],
        [tx2, getAddress(bob.account.address), getAddress(carol.account.address)],
        [tx3, getAddress(alice.account.address), getAddress(carol.account.address)],
      ],
    );

    const caseOpened = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CaseOpened",
      fromBlock: 0n,
    });
    assert.deepEqual(
      caseOpened.map((event) => [event.args.caseId, event.args.originTx]),
      [
        [1n, tx1],
        [2n, tx3],
      ],
    );

    const traced = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Traced",
      fromBlock: 0n,
    });
    assert.deepEqual(
      traced.map((event) => [event.args.caseId, event.args.txId]),
      [[1n, tx2]],
    );

    const screenedEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Screened",
      fromBlock: 0n,
    });
    assert.equal(screenedEvents.length, 1);
    assert.equal(screenedEvents[0]?.args.txId, tx2);
    assert.equal(screenedEvents[0]?.args.clean, screened.handle);

    const cleared = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CaseCleared",
      fromBlock: 0n,
    });
    assert.deepEqual(
      cleared.map((event) => event.args.caseId),
      [2n],
    );

    // Events carry public ids/addresses or ciphertext handles, never cleartext amounts.
    const tx2Handles = await readTransferHandles(harness, tx2);
    assert.notEqual(screened.handle, tx2Handles.dirtyHandle);
    assert.equal("amount" in (logged[0]?.args ?? {}), false);
    assert.equal("dirty" in (logged[0]?.args ?? {}), false);
  });

  it("documents stale screening semantics: re-screen after a trace can flip clean to dirty", async () => {
    const harness = await deployToken();
    const { wallets, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;

    await wrapFor(harness, alice, 3_000_000n);
    const originTx = await transfer(harness, alice, bob.account.address, 2_500_000n);
    const depositTx = await transfer(harness, bob, exchange.account.address, 1_000_001n);
    const paddingTx = await transfer(harness, alice, carol.account.address, 0n);
    assert.deepEqual([originTx, depositTx, paddingTx], [1n, 2n, 3n]);

    const before = await screenTransfer(harness, depositTx, exchange);
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      before.handle,
      true,
      "stale screening before trace",
    );

    await token.write.openCase([originTx], { account: harness.council.account });
    await token.write.trace([1n, depositTx], { account: deployer.account });

    const after = await screenTransfer(harness, depositTx, exchange);
    assert.notEqual(after.handle, before.handle);
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      after.handle,
      false,
      "fresh screening after trace",
    );
    // The old result still decrypts to its point-in-time value; only the fresh one reflects new taint.
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      before.handle,
      true,
      "old screening handle remains point-in-time",
    );
    await assertCannotDecrypt(
      harness,
      [
        alice.account.address,
        carol.account.address,
        harness.council.account.address,
        deployer.account.address,
      ],
      after.handle,
      "bool",
      "fresh screening result",
    );
  });

  it("applies the dust boundary consistently to both screenTransfer and proveClean", async () => {
    const harness = await deployToken();
    const { wallets, token } = harness;
    const { alice, bob, carol, exchange } = wallets;

    const dust = await token.read.DUST();
    assert.equal(dust, 1_000_000n);
    await wrapFor(harness, alice, 20_000_000n);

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

      const proof = await proveClean(harness, alice, exchange.account.address);
      await decryptExpectedBool(
        harness,
        exchange.account.address,
        proof.handle,
        scenario.expected,
        `${scenario.label}: proveClean`,
      );
      assert.equal(
        await canDecrypt(harness, carol.account.address, proof.handle, "bool"),
        false,
        `${scenario.label}: proof hidden from carol`,
      );

      const amount = scenario.dirty === 0n ? 1n : scenario.dirty;
      const txId = await transfer(harness, alice, bob.account.address, amount);
      const txHandles = await readTransferHandles(harness, txId);
      assert.equal(
        await cleartextUint64(harness, txHandles.dirtyHandle),
        scenario.dirty,
        `${scenario.label}: transfer dirty`,
      );

      const screened = await screenTransfer(harness, txId, bob);
      await decryptExpectedBool(
        harness,
        bob.account.address,
        screened.handle,
        scenario.expected,
        `${scenario.label}: screenTransfer`,
      );
      assert.equal(
        await canDecrypt(harness, carol.account.address, screened.handle, "bool"),
        false,
        `${scenario.label}: screening hidden from carol`,
      );
    }
  });

  it("runs the mixed victim/thief/trace/exchange flow without leaking encrypted values to wrong roles", async () => {
    const harness = await deployHarness();
    const { wallets, token, quarantine } = harness;
    const victim = wallets.alice;
    const thief = wallets.bob;
    const intermediary = wallets.carol;
    const honest = wallets.deployer;
    const exchange = wallets.exchange;
    const council = harness.council;
    const keeper = wallets.councilMembers[1];

    await wrapFor(harness, victim, 10_000_000n);
    const theftTx = await transfer(harness, victim, thief.account.address, 9_000_000n);
    const splitTx = await transfer(harness, thief, intermediary.account.address, 4_000_000n);
    const taintedDepositTx = await transfer(harness, thief, exchange.account.address, 3_000_000n);

    await wrapFor(harness, honest, 2_000_000n);
    const honestDepositTx = await transfer(harness, honest, exchange.account.address, 500_000n);
    assert.deepEqual([theftTx, splitTx, taintedDepositTx, honestDepositTx], [1n, 2n, 3n, 4n]);

    await token.write.openCase([theftTx], { account: council.account });
    assert.equal(await readDebt(harness, 1n, thief.account.address), 7_000_000n);
    const debtBeforeTrace = (await token.read.debtHandleOf([1n, thief.account.address])) as Hex;
    await assertCannotDecrypt(
      harness,
      [
        thief.account.address,
        exchange.account.address,
        council.account.address,
        keeper.account.address,
      ],
      debtBeforeTrace,
      "uint64",
      "pre-trace debt",
    );

    await token.write.trace([1n, splitTx], { account: keeper.account });
    await token.write.trace([1n, taintedDepositTx], { account: keeper.account });

    // Taint reaches the intermediary and the exchange deposit; the honest sender stays clean.
    assert.equal(await readWalletDirty(harness, thief.account.address), 2_000_000n);
    assert.equal(await readWalletDirty(harness, intermediary.account.address), 4_000_000n);
    assert.equal(await readWalletDirty(harness, exchange.account.address), 3_000_000n);
    assert.equal(await readWalletDirty(harness, honest.account.address), 0n);
    assert.equal(
      await readTransferHandles(harness, taintedDepositTx).then((h) =>
        cleartextUint64(harness, h.dirtyHandle),
      ),
      3_000_000n,
    );

    // Exchange screening: tainted deposit false, honest deposit true, only the exchange decrypts.
    const taintedScreening = await screenTransfer(harness, taintedDepositTx, exchange);
    const honestScreening = await screenTransfer(harness, honestDepositTx, exchange);
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      taintedScreening.handle,
      false,
      "tainted deposit screening",
    );
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      honestScreening.handle,
      true,
      "honest deposit screening",
    );
    for (const handle of [taintedScreening.handle, honestScreening.handle]) {
      assert.equal(await token.read.isBoolAllowedFor([handle, token.address]), true);
      assert.equal(await token.read.isBoolAllowedFor([handle, exchange.account.address]), true);
      for (const outsider of [
        victim.account.address,
        thief.account.address,
        intermediary.account.address,
        honest.account.address,
        council.account.address,
        keeper.account.address,
        quarantine,
      ]) {
        assert.equal(await token.read.isBoolAllowedFor([handle, outsider]), false);
      }
      await assertCannotDecrypt(
        harness,
        [
          victim.account.address,
          thief.account.address,
          intermediary.account.address,
          council.account.address,
          keeper.account.address,
        ],
        handle,
        "bool",
        "exchange screening result",
      );
    }

    // Honest wallet proves clean to the exchange; tainted intermediary proves dirty.
    const honestProof = await proveClean(harness, honest, exchange.account.address);
    const taintedProof = await proveClean(harness, intermediary, exchange.account.address);
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      honestProof.handle,
      true,
      "honest wallet clean proof",
    );
    await decryptExpectedBool(
      harness,
      exchange.account.address,
      taintedProof.handle,
      false,
      "intermediary dirty proof",
    );
    for (const proof of [honestProof, taintedProof]) {
      assert.equal(await token.read.isBoolAllowedFor([proof.handle, token.address]), true);
      assert.equal(
        await token.read.isBoolAllowedFor([proof.handle, exchange.account.address]),
        true,
      );
      for (const outsider of [
        honest.account.address,
        intermediary.account.address,
        victim.account.address,
        council.account.address,
        keeper.account.address,
      ]) {
        assert.equal(await token.read.isBoolAllowedFor([proof.handle, outsider]), false);
      }
      await assertCannotDecrypt(
        harness,
        [
          honest.account.address,
          intermediary.account.address,
          council.account.address,
          keeper.account.address,
        ],
        proof.handle,
        "bool",
        "clean proof result",
      );
    }

    // Owner-only balances (decrypted by each owner to confirm expected amounts).
    assert.equal(await readBalance(harness, victim.account.address), 1_000_000n);
    assert.equal(await readBalance(harness, thief.account.address), 2_000_000n);
    assert.equal(await readBalance(harness, intermediary.account.address), 4_000_000n);
    assert.equal(await readBalance(harness, honest.account.address), 1_500_000n);
    assert.equal(await readBalance(harness, exchange.account.address), 3_500_000n);

    const victimBalance = (await token.read.confidentialBalanceOf([victim.account.address])) as Hex;
    const thiefBalance = (await token.read.confidentialBalanceOf([thief.account.address])) as Hex;
    await assertCannotDecrypt(
      harness,
      [
        thief.account.address,
        exchange.account.address,
        council.account.address,
        keeper.account.address,
      ],
      victimBalance,
      "uint64",
      "victim balance",
    );
    await assertCannotDecrypt(
      harness,
      [
        victim.account.address,
        exchange.account.address,
        council.account.address,
        keeper.account.address,
      ],
      thiefBalance,
      "uint64",
      "thief balance",
    );

    // Transfer amounts stay limited to their sender and recipient.
    const theftHandles = await readTransferHandles(harness, theftTx);
    const splitHandles = await readTransferHandles(harness, splitTx);
    const taintedHandles = await readTransferHandles(harness, taintedDepositTx);
    const honestHandles = await readTransferHandles(harness, honestDepositTx);

    await decryptExpectedUint64(
      harness,
      victim.account.address,
      theftHandles.amountHandle,
      9_000_000n,
      "theft amount sender",
    );
    await decryptExpectedUint64(
      harness,
      thief.account.address,
      theftHandles.amountHandle,
      9_000_000n,
      "theft amount recipient",
    );
    await assertCannotDecrypt(
      harness,
      [
        intermediary.account.address,
        exchange.account.address,
        council.account.address,
        keeper.account.address,
      ],
      theftHandles.amountHandle,
      "uint64",
      "theft amount",
    );

    await decryptExpectedUint64(
      harness,
      thief.account.address,
      splitHandles.amountHandle,
      4_000_000n,
      "split amount sender",
    );
    await decryptExpectedUint64(
      harness,
      intermediary.account.address,
      splitHandles.amountHandle,
      4_000_000n,
      "split amount recipient",
    );
    await assertCannotDecrypt(
      harness,
      [
        victim.account.address,
        exchange.account.address,
        council.account.address,
        keeper.account.address,
      ],
      splitHandles.amountHandle,
      "uint64",
      "split amount",
    );

    await decryptExpectedUint64(
      harness,
      thief.account.address,
      taintedHandles.amountHandle,
      3_000_000n,
      "tainted deposit amount sender",
    );
    await decryptExpectedUint64(
      harness,
      exchange.account.address,
      taintedHandles.amountHandle,
      3_000_000n,
      "tainted deposit amount recipient",
    );
    await assertCannotDecrypt(
      harness,
      [
        victim.account.address,
        intermediary.account.address,
        council.account.address,
        keeper.account.address,
      ],
      taintedHandles.amountHandle,
      "uint64",
      "tainted deposit amount",
    );

    await decryptExpectedUint64(
      harness,
      honest.account.address,
      honestHandles.amountHandle,
      500_000n,
      "honest deposit amount sender",
    );
    await decryptExpectedUint64(
      harness,
      exchange.account.address,
      honestHandles.amountHandle,
      500_000n,
      "honest deposit amount recipient",
    );
    await assertCannotDecrypt(
      harness,
      [
        victim.account.address,
        thief.account.address,
        intermediary.account.address,
        council.account.address,
        keeper.account.address,
      ],
      honestHandles.amountHandle,
      "uint64",
      "honest deposit amount",
    );

    // Transfer dirty handles, wallet dirty handles, and final debt handles stay contract-only.
    const external = [
      victim.account.address,
      thief.account.address,
      intermediary.account.address,
      honest.account.address,
      exchange.account.address,
      council.account.address,
      keeper.account.address,
      quarantine,
    ];
    for (const handles of [theftHandles, splitHandles, taintedHandles, honestHandles]) {
      await assertCannotDecrypt(harness, external, handles.dirtyHandle, "uint64", "transfer dirty");
    }
    for (const account of [
      victim.account.address,
      thief.account.address,
      intermediary.account.address,
      honest.account.address,
      exchange.account.address,
    ]) {
      const dirtyHandle = (await token.read.dirtyHandleOf([account])) as Hex;
      assert.equal(await token.read.isDirtyAllowedFor([account, token.address]), true);
      for (const who of external) {
        assert.equal(await token.read.isDirtyAllowedFor([account, who]), false);
      }
      await assertCannotDecrypt(harness, external, dirtyHandle, "uint64", "wallet dirty");
    }
    for (const account of [
      thief.account.address,
      intermediary.account.address,
      exchange.account.address,
    ]) {
      const debtHandle = (await token.read.debtHandleOf([1n, account])) as Hex;
      assert.notEqual(debtHandle, zeroHash);
      assert.equal(await token.read.isDebtAllowedFor([1n, account, token.address]), true);
      for (const who of external) {
        assert.equal(await token.read.isDebtAllowedFor([1n, account, who]), false);
      }
      await assertCannotDecrypt(harness, external, debtHandle, "uint64", "debt handle");
    }
  });
});
