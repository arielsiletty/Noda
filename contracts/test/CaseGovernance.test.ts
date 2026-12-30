import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroHash, type Address, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

const OPEN_CASE = 0;
const CLEAR_CASE = 1;
const HOLD_UNWRAP = 2;
const RELEASE_UNWRAP = 3;

async function deployGovernance() {
  const fixture = await createFhevmFixture();
  const { viem, wallets } = fixture;
  const usdcMock = await deployUSDCMock(viem, { account: wallets.deployer });
  const members = wallets.councilMembers.map((member) => member.account.address);
  const council = await viem.deployContract("Council", [members], {
    client: { wallet: wallets.deployer },
  });
  const token = await viem.deployContract(
    "NodaToken",
    [usdcMock.address, council.address, wallets.exchange.account.address, UNWRAP_DELAY],
    { client: { wallet: wallets.deployer } },
  );
  await council.write.setNodaToken([token.address], {
    account: wallets.councilMembers[0].account,
  });

  return { ...fixture, usdcMock, council, token, members };
}

type Harness = Awaited<ReturnType<typeof deployGovernance>>;
type Wallet = Harness["wallets"]["alice"];

async function deployGovernanceHarness() {
  const fixture = await createFhevmFixture();
  const { viem, wallets } = fixture;
  const usdcMock = await deployUSDCMock(viem, { account: wallets.deployer });
  const members = wallets.councilMembers.map((member) => member.account.address);
  const council = await viem.deployContract("Council", [members], {
    client: { wallet: wallets.deployer },
  });
  const token = await viem.deployContract(
    "NodaTokenDirtyHarness",
    [usdcMock.address, council.address, wallets.exchange.account.address, UNWRAP_DELAY],
    { client: { wallet: wallets.deployer } },
  );
  await council.write.setNodaToken([token.address], {
    account: wallets.councilMembers[0].account,
  });

  return { ...fixture, usdcMock, council, token, members };
}

type TracedHarness = Awaited<ReturnType<typeof deployGovernanceHarness>>;

async function wrapFor(harness: Harness | TracedHarness, wallet: Wallet, amount: bigint) {
  const { usdcMock, wallets } = harness;
  const token = harness.token as Harness["token"];
  await usdcMock.write.mint([wallet.account.address, amount], {
    account: wallets.deployer.account,
  });
  await usdcMock.write.approve([token.address, amount], { account: wallet.account });
  await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
}

async function transfer(
  harness: Harness | TracedHarness,
  sender: Wallet,
  to: Address,
  amount: bigint,
) {
  const { fhevm } = harness;
  const token = harness.token as Harness["token"];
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

async function readCleartext(harness: Harness | TracedHarness, handle: Hex) {
  assert.notEqual(handle, zeroHash, "expected an initialized ciphertext handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

async function readBalance(harness: Harness | TracedHarness, address: Address) {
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

async function readDirty(harness: Harness | TracedHarness, address: Address) {
  const handle = await harness.token.read.dirtyHandleOf([address]);
  if (handle === zeroHash) {
    return 0n;
  }
  return readCleartext(harness, handle as Hex);
}

async function readDebt(harness: Harness | TracedHarness, caseId: bigint, address: Address) {
  const handle = await harness.token.read.debtHandleOf([caseId, address]);
  if (handle === zeroHash) {
    return 0n;
  }
  return readCleartext(harness, handle as Hex);
}

async function readTransferAmount(harness: Harness | TracedHarness, transferId: bigint) {
  const [, , , amountHandle] = await harness.token.read.getTransfer([transferId]);
  return readCleartext(harness, amountHandle as Hex);
}

async function readProposalStatus(harness: Harness | TracedHarness, proposalId: bigint) {
  const [kind, target, approvals, threshold, executed, cancelled, approvers] =
    await harness.council.read.proposalStatus([proposalId]);
  return {
    kind: Number(kind),
    target,
    approvals,
    threshold,
    executed,
    cancelled,
    approvers: approvers.map((address) => getAddress(address)),
  };
}

async function requestUnwrap(harness: Harness, wallet: Wallet, amount: bigint, recipient: Address) {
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
  const block = await publicClient.getBlock({ blockNumber: event.blockNumber });
  return { unwrapRequestId, requestedAt: block.timestamp };
}

async function getFinalizeArgs(harness: Harness, unwrapRequestId: Hex) {
  const { clearValue, checkSignaturesArgs } =
    await harness.fhevm.helpers.decryptPublicUint64WithSignatures({
      euint64: unwrapRequestId,
    });
  return { clearValue, decryptionProof: checkSignaturesArgs.decryptionProof };
}

describe("Council and NodaToken case governance", () => {
  it("opens a case through 2/5 approvals and rejects non-members, duplicate approvals, and closed proposals", async () => {
    const harness = await deployGovernance();
    const { viem, publicClient, wallets, council, token } = harness;
    const { alice, bob, carol, councilMembers } = wallets;
    const [member1, member2, member3] = councilMembers;
    const bobAddress = bob.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carol.account.address, 400n), 2n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.propose([OPEN_CASE, 1n], { account: alice.account }),
      council,
      "NotMember",
      [getAddress(alice.account.address)],
    );

    const proposeTx = council.write.propose([OPEN_CASE, 1n], { account: member1.account });
    await viem.assertions.emitWithArgs(proposeTx, council, "ProposalCreated", [
      1n,
      OPEN_CASE,
      1n,
      getAddress(member1.account.address),
    ]);
    await viem.assertions.emitWithArgs(proposeTx, council, "ProposalApproved", [
      1n,
      getAddress(member1.account.address),
      1n,
    ]);

    let status = await readProposalStatus(harness, 1n);
    assert.equal(status.kind, OPEN_CASE);
    assert.equal(status.target, 1n);
    assert.equal(status.approvals, 1n);
    assert.equal(status.threshold, 2n);
    assert.equal(status.executed, false);
    assert.deepEqual(status.approvers, [getAddress(member1.account.address)]);
    assert.equal(await token.read.caseCount(), 0n);
    assert.equal(await readDirty(harness, bobAddress), 0n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: alice.account }),
      council,
      "NotMember",
      [getAddress(alice.account.address)],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member1.account }),
      council,
      "AlreadyApproved",
      [1n, getAddress(member1.account.address)],
    );

    const approveTx = council.write.approve([1n], { account: member2.account });
    await viem.assertions.emitWithArgs(approveTx, council, "ProposalApproved", [
      1n,
      getAddress(member2.account.address),
      2n,
    ]);
    await viem.assertions.emitWithArgs(approveTx, council, "ProposalExecuted", [1n, OPEN_CASE, 1n]);

    status = await readProposalStatus(harness, 1n);
    assert.equal(status.approvals, 2n);
    assert.equal(status.executed, true);
    assert.deepEqual(status.approvers, [
      getAddress(member1.account.address),
      getAddress(member2.account.address),
    ]);

    assert.equal(await token.read.caseCount(), 1n);
    assert.equal(await token.read.caseOfOriginTx([1n]), 1n);
    assert.equal(await token.read.isCaseActive([1n]), true);
    assert.deepEqual(await token.read.getCase([1n]), [1n, 2n, true, false]);
    assert.equal(await readBalance(harness, bobAddress), 600n);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await readDirty(harness, carol.account.address), 0n);

    const openedEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CaseOpened",
      fromBlock: 0n,
    });
    assert.equal(openedEvents.length, 1);
    assert.equal(openedEvents[0]!.args.caseId, 1n);
    assert.equal(openedEvents[0]!.args.originTx, 1n);
    const appliedEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "Applied",
      fromBlock: 0n,
    });
    assert.equal(appliedEvents.length, 1);
    assert.equal(appliedEvents[0]!.args.caseId, 1n);
    assert.equal(getAddress(appliedEvents[0]!.args.account ?? bobAddress), getAddress(bobAddress));
    assert.equal(appliedEvents[0]!.args.viaTx, 1n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member3.account }),
      council,
      "ProposalClosed",
      [1n],
    );
    assert.equal(await readProposalStatus(harness, 1n).then((value) => value.approvals), 2n);
    assert.equal(await token.read.caseCount(), 1n);
  });

  it("clears a wrong report only after 3 distinct approvals and leaves applied taint in place", async () => {
    const harness = await deployGovernance();
    const { viem, publicClient, wallets, council, token } = harness;
    const { alice, bob, carol, councilMembers } = wallets;
    const [member1, member2, member3, member4] = councilMembers;
    const bobAddress = bob.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 1_000n), 1n);
    assert.equal(await transfer(harness, bob, carol.account.address, 400n), 2n);

    await council.write.propose([OPEN_CASE, 1n], { account: member1.account });
    await council.write.approve([1n], { account: member2.account });
    assert.equal(await token.read.isCaseActive([1n]), true);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);

    await council.write.propose([CLEAR_CASE, 1n], { account: member3.account });
    let status = await readProposalStatus(harness, 2n);
    assert.equal(status.kind, CLEAR_CASE);
    assert.equal(status.target, 1n);
    assert.equal(status.threshold, 3n);
    assert.equal(status.approvals, 1n);
    assert.equal(status.executed, false);

    await council.write.approve([2n], { account: member4.account });
    status = await readProposalStatus(harness, 2n);
    assert.equal(status.approvals, 2n);
    assert.equal(status.executed, false);
    assert.equal(await token.read.isCaseActive([1n]), true);
    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([2n], { account: member4.account }),
      council,
      "AlreadyApproved",
      [2n, getAddress(member4.account.address)],
    );

    // member2 did not propose this clear and supplies the third distinct approval.
    const clearTx = council.write.approve([2n], { account: member2.account });
    await viem.assertions.emitWithArgs(clearTx, council, "ProposalExecuted", [2n, CLEAR_CASE, 1n]);

    status = await readProposalStatus(harness, 2n);
    assert.equal(status.approvals, 3n);
    assert.equal(status.executed, true);
    assert.deepEqual(status.approvers, [
      getAddress(member2.account.address),
      getAddress(member3.account.address),
      getAddress(member4.account.address),
    ]);
    assert.deepEqual(await token.read.getCase([1n]), [1n, 2n, false, false]);
    assert.equal(await token.read.caseOfOriginTx([1n]), 1n);

    const clearedEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "CaseCleared",
      fromBlock: 0n,
    });
    assert.equal(clearedEvents.length, 1);
    assert.equal(clearedEvents[0]!.args.caseId, 1n);

    // MVP limitation: clearing deactivates the case but does not undo applied dirty/debt.
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 400n);
    assert.equal(await readDirty(harness, carol.account.address), 0n);
  });

  it("surfaces CaseAlreadyOpen atomically when a duplicate open proposal reaches threshold", async () => {
    const harness = await deployGovernance();
    const { viem, wallets, council, token } = harness;
    const { alice, bob, councilMembers } = wallets;
    const [member1, member2, member3] = councilMembers;

    await wrapFor(harness, alice, 100n);
    assert.equal(await transfer(harness, alice, bob.account.address, 100n), 1n);

    await council.write.propose([OPEN_CASE, 1n], { account: member1.account });
    await council.write.approve([1n], { account: member2.account });
    assert.equal(await token.read.caseCount(), 1n);

    await council.write.propose([OPEN_CASE, 1n], { account: member2.account });
    assert.equal((await readProposalStatus(harness, 2n)).executed, false);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([2n], { account: member3.account }),
      token,
      "CaseAlreadyOpen",
      [1n],
    );

    const status = await readProposalStatus(harness, 2n);
    assert.equal(status.approvals, 1n);
    assert.equal(status.executed, false);
    assert.deepEqual(status.approvers, [getAddress(member2.account.address)]);
    assert.equal(await token.read.caseCount(), 1n);
    assert.equal(await token.read.caseOfOriginTx([1n]), 1n);
    assert.equal(await readDirty(harness, bob.account.address), 100n);
  });

  it("tracks two active cases on one wallet, clears only the targeted case, and keeps taint accounting intact", async () => {
    const harness = await deployGovernance();
    const { wallets, council, token } = harness;
    const { alice, bob, carol, councilMembers } = wallets;
    const [member1, member2, member3] = councilMembers;
    const bobAddress = bob.account.address;

    await wrapFor(harness, alice, 1_000n);
    assert.equal(await transfer(harness, alice, bobAddress, 200n), 1n);
    assert.equal(await transfer(harness, alice, bobAddress, 500n), 2n);
    assert.equal(await transfer(harness, bob, carol.account.address, 100n), 3n);

    await council.write.propose([OPEN_CASE, 1n], { account: member1.account });
    await council.write.approve([1n], { account: member2.account });
    await council.write.propose([OPEN_CASE, 2n], { account: member1.account });
    await council.write.approve([2n], { account: member3.account });

    assert.equal(await token.read.caseCount(), 2n);
    assert.equal(await token.read.isCaseActive([1n]), true);
    assert.equal(await token.read.isCaseActive([2n]), true);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 100n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);

    await council.write.propose([CLEAR_CASE, 1n], { account: member2.account });
    await council.write.approve([3n], { account: member3.account });
    await council.write.approve([3n], { account: member1.account });

    assert.equal(await token.read.isCaseActive([1n]), false);
    assert.equal(await token.read.isCaseActive([2n]), true);
    assert.equal(await readDirty(harness, bobAddress), 600n);
    assert.equal(await readDebt(harness, 1n, bobAddress), 0n);
    assert.equal(await readDebt(harness, 2n, bobAddress), 100n);
    assert.equal(await token.read.cursor([1n, bobAddress]), 1n);
    assert.equal(await token.read.cursor([2n, bobAddress]), 2n);

    // All opened-case taint is conserved: cleared case 1's 200 hit remains in bob's dirty,
    // while case 2 contributes 400 dirty + 100 debt. Reported total = 200 + 500 = 700.
    assert.equal(await readTransferAmount(harness, 1n), 200n);
    assert.equal(await readTransferAmount(harness, 2n), 500n);
    const bobDirty = await readDirty(harness, bobAddress);
    const quarantineDirty = await readDirty(harness, wallets.exchange.account.address);
    const activeDebt = await readDebt(harness, 2n, bobAddress);
    const clearedDebt = await readDebt(harness, 1n, bobAddress);
    assert.equal(bobDirty + quarantineDirty + activeDebt + clearedDebt, 700n);
    assert.equal(activeDebt, 100n);
    assert.equal(clearedDebt, 0n);
  });

  it("holds and releases a pending unwrap through 2/5 Council proposals and blocks finalize while held", async () => {
    const harness = await deployGovernance();
    const { viem, publicClient, wallets, usdcMock, council, token, networkHelpers } = harness;
    const { deployer, alice, bob, councilMembers } = wallets;
    const [member1, member2, member3, member4] = councilMembers;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const rate = await token.read.rate();

    await wrapFor(harness, alice, 1_000n);
    const request = await requestUnwrap(harness, alice, 250n, bobAddress);
    const requestId = request.unwrapRequestId;
    const requestTarget = BigInt(requestId);

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.holdUnwrap([requestId], { account: alice.account }),
      token,
      "OnlyCouncil",
      [getAddress(aliceAddress)],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.releaseUnwrap([requestId], { account: bob.account }),
      token,
      "OnlyCouncil",
      [getAddress(bobAddress)],
    );

    await council.write.propose([HOLD_UNWRAP, requestTarget], { account: member1.account });
    let status = await readProposalStatus(harness, 1n);
    assert.equal(status.kind, HOLD_UNWRAP);
    assert.equal(status.target, requestTarget);
    assert.equal(status.threshold, 2n);
    assert.equal(status.approvals, 1n);
    assert.equal(status.executed, false);
    assert.equal(
      (
        await publicClient.getContractEvents({
          address: token.address,
          abi: token.abi,
          eventName: "UnwrapHeldByCouncil",
          fromBlock: 0n,
        })
      ).length,
      0,
    );

    await council.write.approve([1n], { account: member2.account });
    status = await readProposalStatus(harness, 1n);
    assert.equal(status.executed, true);
    const heldEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "UnwrapHeldByCouncil",
      fromBlock: 0n,
    });
    assert.equal(heldEvents.length, 1);
    assert.equal(heldEvents[0]!.args.unwrapRequestId, requestId);

    const finalizeArgs = await getFinalizeArgs(harness, requestId);
    assert.equal(finalizeArgs.clearValue, 250n);
    await networkHelpers.time.increaseTo(Number(request.requestedAt + UNWRAP_DELAY + 10n));

    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.finalizeUnwrap(
        [requestId, finalizeArgs.clearValue, finalizeArgs.decryptionProof],
        { account: deployer.account },
      ),
      token,
      "UnwrapHeld",
      [requestId],
    );
    assert.equal(await token.read.pendingUnwrapCount(), 1n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 1_000n);

    await council.write.propose([RELEASE_UNWRAP, requestTarget], { account: member3.account });
    status = await readProposalStatus(harness, 2n);
    assert.equal(status.kind, RELEASE_UNWRAP);
    assert.equal(status.threshold, 2n);
    assert.equal(status.executed, false);
    await council.write.approve([2n], { account: member4.account });
    assert.equal((await readProposalStatus(harness, 2n)).executed, true);

    const releasedEvents = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "UnwrapReleasedByCouncil",
      fromBlock: 0n,
    });
    assert.equal(releasedEvents.length, 1);
    assert.equal(releasedEvents[0]!.args.unwrapRequestId, requestId);

    await token.write.finalizeUnwrap(
      [requestId, finalizeArgs.clearValue, finalizeArgs.decryptionProof],
      { account: deployer.account },
    );
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 250n * rate);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 750n);
    assert.equal(await token.read.pendingUnwrapCount(), 0n);
  });

  it("rejects clearing a traced case through Council and rolls back the triggering approval", async () => {
    const harness = await deployGovernanceHarness();
    const { viem, wallets, council, token } = harness;
    const { alice, bob, deployer, councilMembers } = wallets;
    const [member1, member2, member3] = councilMembers;

    await wrapFor(harness, alice, 500n);
    assert.equal(await transfer(harness, alice, bob.account.address, 500n), 1n);
    await council.write.propose([OPEN_CASE, 1n], { account: member1.account });
    await council.write.approve([1n], { account: member2.account });
    assert.equal(await token.read.isCaseActive([1n]), true);

    // Task 05 will replace this harness marker with a real valid trace; this test pins the
    // Council-level rollback for CaseAlreadyTraced now and Task 05.4 will revisit with trace.
    await token.write.markCaseTraced([1n], { account: deployer.account });
    assert.deepEqual(await token.read.getCase([1n]), [1n, 1n, true, true]);

    await council.write.propose([CLEAR_CASE, 1n], { account: member1.account });
    await council.write.approve([2n], { account: member2.account });
    assert.equal((await readProposalStatus(harness, 2n)).executed, false);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([2n], { account: member3.account }),
      token,
      "CaseAlreadyTraced",
      [1n],
    );

    const status = await readProposalStatus(harness, 2n);
    assert.equal(status.approvals, 2n);
    assert.equal(status.executed, false);
    assert.deepEqual(status.approvers, [
      getAddress(member1.account.address),
      getAddress(member2.account.address),
    ]);
    assert.deepEqual(await token.read.getCase([1n]), [1n, 1n, true, true]);
  });
});
