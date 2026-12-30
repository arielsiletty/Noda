import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { zeroAddress } from "viem";

import USDCMockModule from "../../ignition/modules/USDCMock.js";

const ONE_USDC = 1_000_000n;
const MINT_AMOUNT = 1_000n * ONE_USDC;

describe("USDCMock", () => {
  it("exposes mock USDC metadata with 6 decimals", async () => {
    const { viem } = await network.create();
    const usdcMock = await viem.deployContract("USDCMock");

    assert.equal(await usdcMock.read.name(), "USD Coin (Mock)");
    assert.equal(await usdcMock.read.symbol(), "USDC");
    assert.equal(await usdcMock.read.decimals(), 6);
    assert.equal(await usdcMock.read.totalSupply(), 0n);
  });

  it("mints through the public faucet and emits Transfer from the zero address", async () => {
    const { viem } = await network.create();
    const [, alice] = await viem.getWalletClients();
    const usdcMock = await viem.deployContract("USDCMock");

    const hash = await usdcMock.write.mint([alice.account.address, MINT_AMOUNT]);

    await viem.assertions.emitWithArgs(hash, usdcMock, "Transfer", [
      zeroAddress,
      alice.account.address,
      MINT_AMOUNT,
    ]);
    assert.equal(await usdcMock.read.balanceOf([alice.account.address]), MINT_AMOUNT);
    assert.equal(await usdcMock.read.totalSupply(), MINT_AMOUNT);
  });

  it("rejects faucet mints above the per-transaction cap", async () => {
    const { viem } = await network.create();
    const [, alice] = await viem.getWalletClients();
    const usdcMock = await viem.deployContract("USDCMock");
    const cap = await usdcMock.read.MAX_FAUCET_MINT();

    assert.equal(cap, MINT_AMOUNT);
    await viem.assertions.revertWithCustomErrorWithArgs(
      usdcMock.write.mint([alice.account.address, cap + 1n]),
      usdcMock,
      "FaucetAmountExceedsCap",
      [cap + 1n, cap],
    );
    assert.equal(await usdcMock.read.balanceOf([alice.account.address]), 0n);
  });

  it("transfers minted tokens between accounts", async () => {
    const { viem } = await network.create();
    const [, alice, bob] = await viem.getWalletClients();
    const usdcMock = await viem.deployContract("USDCMock");
    const transferAmount = 250n * ONE_USDC;

    await usdcMock.write.mint([alice.account.address, MINT_AMOUNT], {
      account: alice.account,
    });
    const hash = await usdcMock.write.transfer([bob.account.address, transferAmount], {
      account: alice.account,
    });

    await viem.assertions.emitWithArgs(hash, usdcMock, "Transfer", [
      alice.account.address,
      bob.account.address,
      transferAmount,
    ]);
    assert.equal(
      await usdcMock.read.balanceOf([alice.account.address]),
      MINT_AMOUNT - transferAmount,
    );
    assert.equal(await usdcMock.read.balanceOf([bob.account.address]), transferAmount);
  });

  it("deploys through the USDCMock Ignition module", async () => {
    const { ignition } = await network.create();

    const { usdcMock } = await ignition.deploy(USDCMockModule);

    assert.ok(usdcMock.address);
    assert.equal(await usdcMock.read.name(), "USD Coin (Mock)");
    assert.equal(await usdcMock.read.decimals(), 6);
  });
});
