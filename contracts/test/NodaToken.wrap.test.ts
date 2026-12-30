import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress, zeroHash, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const ONE_USDC = 1_000_000n;
const WRAP_AMOUNT = 1_000n * ONE_USDC;
const TRANSFER_AMOUNT = 250n * ONE_USDC;
const UNWRAP_DELAY = 600n;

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

async function readCleartext(harness: Harness, handle: Hex) {
  assert.notEqual(handle, zeroHash, "expected an initialized ciphertext handle");
  return harness.fhevm.cleartextDb.readUint64({ euint64: handle });
}

describe("NodaToken wrap flow", () => {
  it("wraps USDCMock into the exact confidential balance at a 1:1 rate with 6 decimals", async () => {
    const harness = await deployHarness();
    const { fhevm, publicClient, wallets, usdcMock, token } = harness;
    const { deployer, alice } = wallets;
    const aliceAddress = alice.account.address;

    assert.equal(await token.read.rate(), 1n);
    assert.equal(await token.read.decimals(), 6);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 0n);
    assert.equal(await token.read.confidentialBalanceOf([aliceAddress]), zeroHash);

    await usdcMock.write.mint([aliceAddress, WRAP_AMOUNT], { account: deployer.account });
    await usdcMock.write.approve([token.address, WRAP_AMOUNT], { account: alice.account });
    assert.equal(await usdcMock.read.allowance([aliceAddress, token.address]), WRAP_AMOUNT);

    await token.write.wrap([aliceAddress, WRAP_AMOUNT], { account: alice.account });

    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), WRAP_AMOUNT);
    assert.equal(await usdcMock.read.allowance([aliceAddress, token.address]), 0n);
    assert.equal(await usdcMock.read.totalSupply(), WRAP_AMOUNT);

    const balanceHandle = await token.read.confidentialBalanceOf([aliceAddress]);
    assert.notEqual(balanceHandle, zeroHash);
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: balanceHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
      WRAP_AMOUNT,
    );

    const totalSupplyHandle = await token.read.confidentialTotalSupply();
    assert.notEqual(totalSupplyHandle, zeroHash);
    assert.equal(await readCleartext(harness, totalSupplyHandle), WRAP_AMOUNT);

    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([aliceAddress]), 0n);

    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    assert.equal(events.length, 1);
    const event = events[0];
    assert.ok(event);
    assert.equal(getAddress(event.args.from ?? zeroAddress), zeroAddress);
    assert.equal(getAddress(event.args.to ?? zeroAddress), getAddress(aliceAddress));
    assert.ok(event.args.amount);
    assert.equal(await readCleartext(harness, event.args.amount), WRAP_AMOUNT);
  });

  it("mints to the chosen recipient when the caller wraps for someone else", async () => {
    const harness = await deployHarness();
    const { fhevm, publicClient, wallets, usdcMock, token } = harness;
    const { deployer, alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;
    const amount = 500n * ONE_USDC;

    await usdcMock.write.mint([aliceAddress, amount], { account: deployer.account });
    await usdcMock.write.approve([token.address, amount], { account: alice.account });
    await token.write.wrap([bobAddress, amount], { account: alice.account });

    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([bobAddress]), 0n);
    assert.equal(await usdcMock.read.balanceOf([token.address]), amount);

    assert.equal(await token.read.confidentialBalanceOf([aliceAddress]), zeroHash);
    const bobHandle = await token.read.confidentialBalanceOf([bobAddress]);
    assert.notEqual(bobHandle, zeroHash);
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: bobHandle,
        contractAddress: token.address,
        userAddress: bobAddress,
      }),
      amount,
    );

    // The caller pays the underlying but only the chosen recipient owns the balance handle.
    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: bobHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
    );

    assert.equal(await readCleartext(harness, await token.read.confidentialTotalSupply()), amount);
    assert.equal(await token.read.dirtyHandleOf([bobAddress]), zeroHash);
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([aliceAddress]), 0n);
    assert.equal(await token.read.lastOut([bobAddress]), 0n);

    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    assert.equal(events.length, 1);
    const event = events[0];
    assert.ok(event);
    assert.equal(getAddress(event.args.from ?? zeroAddress), zeroAddress);
    assert.equal(getAddress(event.args.to ?? zeroAddress), getAddress(bobAddress));
    assert.ok(event.args.amount);
    assert.equal(await readCleartext(harness, event.args.amount), amount);
  });

  it("keeps wrapped balances clean, verified through the dirty-state harness", async () => {
    const harness = await deployHarness();
    const { fhevm, wallets, usdcMock, token } = harness;
    const { deployer, alice } = wallets;
    const aliceAddress = alice.account.address;

    await usdcMock.write.mint([aliceAddress, WRAP_AMOUNT], { account: deployer.account });
    await usdcMock.write.approve([token.address, WRAP_AMOUNT], { account: alice.account });
    await token.write.wrap([aliceAddress, WRAP_AMOUNT], { account: alice.account });

    // Cross-task verification: this asserts clean mint through the Task 02 feature 02 harness;
    // re-verify via the Task 03 clean-only unwrap/quarantine path when it lands.
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);

    await token.write.dirtyOf([aliceAddress], { account: alice.account });
    const dirtyHandle = await token.read.dirtyHandleOf([aliceAddress]);
    assert.notEqual(dirtyHandle, zeroHash);
    assert.equal(await readCleartext(harness, dirtyHandle), 0n);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, token.address]), true);
    assert.equal(await token.read.isDirtyAllowedFor([aliceAddress, aliceAddress]), false);
    await assert.rejects(
      decryptUint64(fhevm, {
        euint64: dirtyHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
    );
  });

  it("reverts wraps without approval using the underlying ERC20 allowance error", async () => {
    const { viem, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice } = wallets;
    const amount = 100n * ONE_USDC;

    await usdcMock.write.mint([alice.account.address, amount], { account: deployer.account });

    // SafeERC20 bubbles USDCMock's ERC20InsufficientAllowance(spender, allowance, needed).
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.wrap([alice.account.address, amount], { account: alice.account }),
      usdcMock,
      "ERC20InsufficientAllowance",
      [token.address, 0n, amount],
    );

    assert.equal(await usdcMock.read.balanceOf([alice.account.address]), amount);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 0n);
    assert.equal(await token.read.confidentialBalanceOf([alice.account.address]), zeroHash);
    assert.equal(await token.read.confidentialTotalSupply(), zeroHash);
    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);
    assert.equal(await token.read.transferCount(), 0n);
  });

  it("reverts wraps above allowance and above balance with underlying ERC20 errors", async () => {
    const { viem, wallets, usdcMock, token } = await deployHarness();
    const { deployer, alice } = wallets;
    const aliceAddress = alice.account.address;
    const balance = 500n * ONE_USDC;
    const lowAllowance = 100n * ONE_USDC;
    const requestedBeyondAllowance = 200n * ONE_USDC;
    const requestedBeyondBalance = 600n * ONE_USDC;

    await usdcMock.write.mint([aliceAddress, balance], { account: deployer.account });
    await usdcMock.write.approve([token.address, lowAllowance], { account: alice.account });

    // SafeERC20 bubbles USDCMock's ERC20InsufficientAllowance(spender, allowance, needed).
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.wrap([aliceAddress, requestedBeyondAllowance], { account: alice.account }),
      usdcMock,
      "ERC20InsufficientAllowance",
      [token.address, lowAllowance, requestedBeyondAllowance],
    );
    assert.equal(await usdcMock.read.allowance([aliceAddress, token.address]), lowAllowance);

    const ampleAllowance = 1_000n * ONE_USDC;
    await usdcMock.write.approve([token.address, ampleAllowance], { account: alice.account });

    // SafeERC20 bubbles USDCMock's ERC20InsufficientBalance(sender, balance, needed).
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.wrap([aliceAddress, requestedBeyondBalance], { account: alice.account }),
      usdcMock,
      "ERC20InsufficientBalance",
      [aliceAddress, balance, requestedBeyondBalance],
    );
    assert.equal(await usdcMock.read.allowance([aliceAddress, token.address]), ampleAllowance);
    assert.equal(await usdcMock.read.balanceOf([aliceAddress]), balance);
    assert.equal(await usdcMock.read.balanceOf([token.address]), 0n);
    assert.equal(await usdcMock.read.totalSupply(), balance);
    assert.equal(await token.read.confidentialBalanceOf([aliceAddress]), zeroHash);
    assert.equal(await token.read.confidentialTotalSupply(), zeroHash);
    assert.equal(await token.read.dirtyHandleOf([aliceAddress]), zeroHash);
    assert.equal(await token.read.transferCount(), 0n);
  });

  it("only allows the balance owner to decrypt an alice wrap handle", async () => {
    const harness = await deployHarness();
    const { fhevm, wallets, usdcMock, token } = harness;
    const { deployer, alice, bob, carol, exchange } = wallets;
    const aliceAddress = alice.account.address;

    await usdcMock.write.mint([aliceAddress, WRAP_AMOUNT], { account: deployer.account });
    await usdcMock.write.approve([token.address, WRAP_AMOUNT], { account: alice.account });
    await token.write.wrap([aliceAddress, WRAP_AMOUNT], { account: alice.account });

    const balanceHandle = await token.read.confidentialBalanceOf([aliceAddress]);
    assert.notEqual(balanceHandle, zeroHash);

    assert.equal(
      await decryptUint64(fhevm, {
        euint64: balanceHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
      WRAP_AMOUNT,
    );

    for (const unauthorized of [bob, carol, exchange, deployer]) {
      await assert.rejects(
        decryptUint64(fhevm, {
          euint64: balanceHandle,
          contractAddress: token.address,
          userAddress: unauthorized.account.address,
        }),
        `unauthorized user ${unauthorized.account.address} must not decrypt alice's balance`,
      );
    }
  });

  it("wraps then transfers confidentially and keeps encrypted total supply consistent", async () => {
    const harness = await deployHarness();
    const { fhevm, wallets, usdcMock, token } = harness;
    const { deployer, alice, bob } = wallets;
    const aliceAddress = alice.account.address;
    const bobAddress = bob.account.address;

    assert.equal(await token.read.confidentialTotalSupply(), zeroHash);

    await usdcMock.write.mint([aliceAddress, WRAP_AMOUNT], { account: deployer.account });
    await usdcMock.write.approve([token.address, WRAP_AMOUNT], { account: alice.account });
    await token.write.wrap([aliceAddress, WRAP_AMOUNT], { account: alice.account });

    const totalSupplyAfterWrap = await token.read.confidentialTotalSupply();
    assert.notEqual(totalSupplyAfterWrap, zeroHash);
    assert.equal(await readCleartext(harness, totalSupplyAfterWrap), WRAP_AMOUNT);

    const transferInput = await encryptUint64(fhevm, {
      value: TRANSFER_AMOUNT,
      contractAddress: token.address,
      userAddress: aliceAddress,
    });
    await token.write.confidentialTransfer(
      [bobAddress, transferInput.externalEuint64, transferInput.inputProof],
      { account: alice.account },
    );

    const aliceBalanceHandle = await token.read.confidentialBalanceOf([aliceAddress]);
    const bobBalanceHandle = await token.read.confidentialBalanceOf([bobAddress]);
    assert.notEqual(aliceBalanceHandle, zeroHash);
    assert.notEqual(bobBalanceHandle, zeroHash);

    assert.equal(
      await decryptUint64(fhevm, {
        euint64: aliceBalanceHandle,
        contractAddress: token.address,
        userAddress: aliceAddress,
      }),
      WRAP_AMOUNT - TRANSFER_AMOUNT,
    );
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: bobBalanceHandle,
        contractAddress: token.address,
        userAddress: bobAddress,
      }),
      TRANSFER_AMOUNT,
    );

    // Minting changed encrypted total supply from zero to the wrapped amount; a transfer conserves it.
    assert.equal(await token.read.confidentialTotalSupply(), totalSupplyAfterWrap);
    assert.equal(await readCleartext(harness, totalSupplyAfterWrap), WRAP_AMOUNT);

    for (const holder of [aliceAddress, bobAddress]) {
      const dirtyHandle = await token.read.dirtyHandleOf([holder]);
      assert.notEqual(dirtyHandle, zeroHash);
      assert.equal(await readCleartext(harness, dirtyHandle), 0n);
    }

    assert.equal(await token.read.transferCount(), 1n);
    assert.equal(await token.read.lastOut([aliceAddress]), 1n);
    assert.equal(await token.read.lastOut([bobAddress]), 0n);

    const [from, to, prevOut, amountHandle, dirtyHandle] = await token.read.getTransfer([1n]);
    assert.equal(getAddress(from), getAddress(aliceAddress));
    assert.equal(getAddress(to), getAddress(bobAddress));
    assert.equal(prevOut, 0n);
    assert.equal(await readCleartext(harness, amountHandle), TRANSFER_AMOUNT);
    assert.equal(await readCleartext(harness, dirtyHandle), 0n);
  });
});
