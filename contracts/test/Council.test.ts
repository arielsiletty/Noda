import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, maxUint256, zeroAddress, type Address, type Hex } from "viem";

import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const OPEN_CASE = 0;
const CLEAR_CASE = 1;
const HOLD_UNWRAP = 2;
const RELEASE_UNWRAP = 3;

const MAX_UINT64 = (1n << 64n) - 1n;
const HOLD_REQUEST_ID = `0x${"ab".repeat(32)}` as Hex;
const MAX_REQUEST_ID = `0x${"ff".repeat(32)}` as Hex;

async function deployCouncil() {
  const fixture = await createFhevmFixture();
  const { viem, wallets } = fixture;
  const members = wallets.councilMembers.map((member) => member.account.address);
  const council = await viem.deployContract("Council", [members], {
    client: { wallet: wallets.deployer },
  });
  const stub = await viem.deployContract("CouncilTargetStub", [], {
    client: { wallet: wallets.deployer },
  });

  return { ...fixture, council, stub, members };
}

type Harness = Awaited<ReturnType<typeof deployCouncil>>;

async function bindToken(harness: Harness) {
  const { council, stub, wallets } = harness;
  await council.write.setNodaToken([stub.address], {
    account: wallets.councilMembers[0].account,
  });
}

async function readStatus(harness: Harness, proposalId: bigint) {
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

function addresses(values: readonly Address[]) {
  return values.map((address) => getAddress(address));
}

describe("Council governance", () => {
  it("deploys with exactly five distinct members and exposes per-kind thresholds", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, members } = harness;
    const { deployer, alice } = wallets;

    assert.deepEqual(addresses(await council.read.getMembers()), addresses(members));
    for (const member of members) {
      assert.equal(await council.read.isMember([member]), true);
    }
    assert.equal(await council.read.isMember([alice.account.address]), false);
    assert.equal(await council.read.MEMBER_COUNT(), 5n);
    assert.equal(await council.read.OPEN_THRESHOLD(), 2n);
    assert.equal(await council.read.CLEAR_THRESHOLD(), 3n);
    assert.equal(await council.read.HOLD_THRESHOLD(), 2n);
    assert.equal(await council.read.RELEASE_THRESHOLD(), 2n);
    assert.equal(await council.read.thresholdOf([OPEN_CASE]), 2n);
    assert.equal(await council.read.thresholdOf([CLEAR_CASE]), 3n);
    assert.equal(await council.read.thresholdOf([HOLD_UNWRAP]), 2n);
    assert.equal(await council.read.thresholdOf([RELEASE_UNWRAP]), 2n);
    assert.equal(await council.read.proposalCount(), 0n);
    assert.equal(getAddress(await council.read.nodaToken()), zeroAddress);

    const deployWith = (initialMembers: Address[]) =>
      viem.deployContract("Council", [initialMembers], { client: { wallet: deployer } });

    for (const invalid of [
      [] as Address[],
      members.slice(0, 4),
      [...members, alice.account.address],
    ]) {
      await viem.assertions.revertWithCustomError(deployWith(invalid), council, "InvalidMemberSet");
    }

    const duplicateMembers = [members[0], members[0], members[1], members[2], members[3]];
    await viem.assertions.revertWithCustomError(
      deployWith(duplicateMembers),
      council,
      "InvalidMemberSet",
    );

    const zeroMember = [zeroAddress, members[1], members[2], members[3], members[4]];
    await viem.assertions.revertWithCustomError(deployWith(zeroMember), council, "ZeroAddress");
  });

  it("binds the token exactly once from a council member and emits TokenBound", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2] = wallets.councilMembers;
    const outsider = wallets.alice;

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.setNodaToken([stub.address], { account: outsider.account }),
      council,
      "NotMember",
      [outsider.account.address],
    );
    await viem.assertions.revertWithCustomError(
      council.write.setNodaToken([zeroAddress], { account: member1.account }),
      council,
      "ZeroAddress",
    );

    const bindTx = council.write.setNodaToken([stub.address], { account: member1.account });
    await viem.assertions.emitWithArgs(bindTx, council, "TokenBound", [getAddress(stub.address)]);
    assert.equal(getAddress(await council.read.nodaToken()), getAddress(stub.address));

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.setNodaToken([stub.address], { account: member2.account }),
      council,
      "TokenAlreadyBound",
      [getAddress(stub.address)],
    );
    assert.equal(getAddress(await council.read.nodaToken()), getAddress(stub.address));
  });

  it("records the proposer approval and opens a case on the second distinct approval", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2, member3] = wallets.councilMembers;
    const outsider = wallets.bob;

    await bindToken(harness);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.propose([OPEN_CASE, 42n], { account: outsider.account }),
      council,
      "NotMember",
      [outsider.account.address],
    );

    const proposeTx = council.write.propose([OPEN_CASE, 42n], { account: member1.account });
    await viem.assertions.emitWithArgs(proposeTx, council, "ProposalCreated", [
      1n,
      OPEN_CASE,
      42n,
      getAddress(member1.account.address),
    ]);
    await viem.assertions.emitWithArgs(proposeTx, council, "ProposalApproved", [
      1n,
      getAddress(member1.account.address),
      1n,
    ]);

    assert.equal(await council.read.proposalCount(), 1n);
    assert.equal(await stub.read.openCalls(), 0n);
    let status = await readStatus(harness, 1n);
    assert.deepEqual(status, {
      kind: OPEN_CASE,
      target: 42n,
      approvals: 1n,
      threshold: 2n,
      executed: false,
      cancelled: false,
      approvers: [getAddress(member1.account.address)],
    });

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member1.account }),
      council,
      "AlreadyApproved",
      [1n, getAddress(member1.account.address)],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: outsider.account }),
      council,
      "NotMember",
      [outsider.account.address],
    );
    for (const missingId of [0n, 99n]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        council.write.approve([missingId], { account: member2.account }),
        council,
        "ProposalNotFound",
        [missingId],
      );
      await viem.assertions.revertWithCustomErrorWithArgs(
        council.read.proposalStatus([missingId]),
        council,
        "ProposalNotFound",
        [missingId],
      );
    }

    const approveTx = council.write.approve([1n], { account: member2.account });
    await viem.assertions.emitWithArgs(approveTx, council, "ProposalApproved", [
      1n,
      getAddress(member2.account.address),
      2n,
    ]);
    await viem.assertions.emitWithArgs(approveTx, council, "ProposalExecuted", [
      1n,
      OPEN_CASE,
      42n,
    ]);

    status = await readStatus(harness, 1n);
    assert.deepEqual(status, {
      kind: OPEN_CASE,
      target: 42n,
      approvals: 2n,
      threshold: 2n,
      executed: true,
      cancelled: false,
      approvers: [getAddress(member1.account.address), getAddress(member2.account.address)],
    });
    assert.equal(await stub.read.openCalls(), 1n);
    assert.equal(await stub.read.lastOriginTx(), 42n);
    assert.equal(await stub.read.caseCount(), 1n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member3.account }),
      council,
      "ProposalClosed",
      [1n],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member2.account }),
      council,
      "ProposalClosed",
      [1n],
    );
    assert.equal(await stub.read.openCalls(), 1n);

    // A fresh proposal still executes independently after proposal 1 is closed.
    await council.write.propose([OPEN_CASE, 7n], { account: member3.account });
    assert.equal(await council.read.proposalCount(), 2n);
    await council.write.approve([2n], { account: member2.account });
    assert.equal(await stub.read.openCalls(), 2n);
    assert.equal(await stub.read.lastOriginTx(), 7n);
    assert.equal((await readStatus(harness, 2n)).executed, true);
  });

  it("requires three distinct approvals to clear a case", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2, member3, member4] = wallets.councilMembers;
    await bindToken(harness);

    await viem.assertions.emitWithArgs(
      council.write.propose([CLEAR_CASE, 7n], { account: member1.account }),
      council,
      "ProposalCreated",
      [1n, CLEAR_CASE, 7n, getAddress(member1.account.address)],
    );
    assert.equal((await readStatus(harness, 1n)).threshold, 3n);

    await viem.assertions.emitWithArgs(
      council.write.approve([1n], { account: member2.account }),
      council,
      "ProposalApproved",
      [1n, getAddress(member2.account.address), 2n],
    );
    let status = await readStatus(harness, 1n);
    assert.equal(status.approvals, 2n);
    assert.equal(status.executed, false);
    assert.equal(await stub.read.clearCalls(), 0n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member2.account }),
      council,
      "AlreadyApproved",
      [1n, getAddress(member2.account.address)],
    );

    const clearTx = council.write.approve([1n], { account: member3.account });
    await viem.assertions.emitWithArgs(clearTx, council, "ProposalApproved", [
      1n,
      getAddress(member3.account.address),
      3n,
    ]);
    await viem.assertions.emitWithArgs(clearTx, council, "ProposalExecuted", [1n, CLEAR_CASE, 7n]);

    status = await readStatus(harness, 1n);
    assert.equal(status.approvals, 3n);
    assert.equal(status.executed, true);
    assert.deepEqual(status.approvers, [
      getAddress(member1.account.address),
      getAddress(member2.account.address),
      getAddress(member3.account.address),
    ]);
    assert.equal(await stub.read.clearCalls(), 1n);
    assert.equal(await stub.read.lastCaseId(), 7n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.approve([1n], { account: member4.account }),
      council,
      "ProposalClosed",
      [1n],
    );
    assert.equal(await stub.read.clearCalls(), 1n);
  });

  it("holds and releases unwrap requests through full-width bytes32 targets at 2/5", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2, member3] = wallets.councilMembers;
    await bindToken(harness);

    const holdTarget = BigInt(HOLD_REQUEST_ID);
    await viem.assertions.emitWithArgs(
      council.write.propose([HOLD_UNWRAP, holdTarget], { account: member1.account }),
      council,
      "ProposalCreated",
      [1n, HOLD_UNWRAP, holdTarget, getAddress(member1.account.address)],
    );
    assert.equal((await readStatus(harness, 1n)).executed, false);
    await council.write.approve([1n], { account: member2.account });
    assert.equal((await readStatus(harness, 1n)).executed, true);
    assert.equal(await stub.read.holdCalls(), 1n);
    assert.equal(await stub.read.lastUnwrapRequestId(), HOLD_REQUEST_ID);

    const releaseTarget = BigInt(MAX_REQUEST_ID);
    await viem.assertions.emitWithArgs(
      council.write.propose([RELEASE_UNWRAP, releaseTarget], { account: member2.account }),
      council,
      "ProposalCreated",
      [2n, RELEASE_UNWRAP, releaseTarget, getAddress(member2.account.address)],
    );
    assert.equal((await readStatus(harness, 2n)).executed, false);
    await viem.assertions.emitWithArgs(
      council.write.approve([2n], { account: member3.account }),
      council,
      "ProposalExecuted",
      [2n, RELEASE_UNWRAP, releaseTarget],
    );
    assert.equal((await readStatus(harness, 2n)).executed, true);
    assert.equal(await stub.read.releaseCalls(), 1n);
    assert.equal(await stub.read.lastUnwrapRequestId(), MAX_REQUEST_ID);
  });

  it("reverts TokenNotBound at threshold before binding and rolls back the approval", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2] = wallets.councilMembers;

    await council.write.propose([OPEN_CASE, 5n], { account: member1.account });
    await viem.assertions.revertWithCustomError(
      council.write.approve([1n], { account: member2.account }),
      council,
      "TokenNotBound",
    );

    let status = await readStatus(harness, 1n);
    assert.equal(status.approvals, 1n);
    assert.equal(status.executed, false);
    assert.deepEqual(status.approvers, [getAddress(member1.account.address)]);

    await bindToken(harness);
    await council.write.approve([1n], { account: member2.account });
    status = await readStatus(harness, 1n);
    assert.equal(status.approvals, 2n);
    assert.equal(status.executed, true);
    assert.equal(await stub.read.openCalls(), 1n);
    assert.equal(await stub.read.lastOriginTx(), 5n);
  });

  it("rejects OPEN_CASE targets above uint64 and accepts boundary values", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2] = wallets.councilMembers;
    await bindToken(harness);

    const tooLarge = MAX_UINT64 + 1n;
    await viem.assertions.revertWithCustomErrorWithArgs(
      council.write.propose([OPEN_CASE, tooLarge], { account: member1.account }),
      council,
      "InvalidTarget",
      [tooLarge],
    );
    assert.equal(await council.read.proposalCount(), 0n);

    await council.write.propose([OPEN_CASE, MAX_UINT64], { account: member1.account });
    await council.write.approve([1n], { account: member2.account });
    assert.equal(await stub.read.lastOriginTx(), MAX_UINT64);

    await council.write.propose([HOLD_UNWRAP, maxUint256], { account: member1.account });
    assert.equal((await readStatus(harness, 2n)).target, maxUint256);
  });

  it("surfaces token call failures and rolls back the triggering approval", async () => {
    const harness = await deployCouncil();
    const { viem, wallets, council, stub } = harness;
    const [member1, member2] = wallets.councilMembers;
    await bindToken(harness);

    await council.write.propose([OPEN_CASE, 9n], { account: member1.account });
    await stub.write.setShouldRevert([true], { account: wallets.deployer.account });

    await viem.assertions.revertWithCustomError(
      council.write.approve([1n], { account: member2.account }),
      stub,
      "StubRevert",
    );

    let status = await readStatus(harness, 1n);
    assert.equal(status.approvals, 1n);
    assert.equal(status.executed, false);
    assert.deepEqual(status.approvers, [getAddress(member1.account.address)]);
    assert.equal(await stub.read.openCalls(), 0n);

    await stub.write.setShouldRevert([false], { account: wallets.deployer.account });
    await council.write.approve([1n], { account: member2.account });
    status = await readStatus(harness, 1n);
    assert.equal(status.approvals, 2n);
    assert.equal(status.executed, true);
    assert.equal(await stub.read.openCalls(), 1n);
    assert.equal(await stub.read.lastOriginTx(), 9n);
  });
});
