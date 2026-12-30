import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, maxUint256, zeroAddress } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

describe("NodaToken deployment", () => {
  it("deploys with USDCMock and exposes wrapper metadata and operational addresses", async () => {
    const { viem, fhevm, wallets } = await createFhevmFixture();
    const { deployer, carol, councilMembers } = wallets;
    const usdcMock = await deployUSDCMock(viem, { account: deployer });
    const council = councilMembers[0].account.address;
    const quarantine = carol.account.address;

    const token = await viem.deployContract(
      "NodaToken",
      [usdcMock.address, council, quarantine, UNWRAP_DELAY],
      { client: { wallet: deployer } },
    );

    assert.equal(await token.read.name(), "Noda USDC");
    assert.equal(await token.read.symbol(), "nUSDC");
    assert.equal(await token.read.decimals(), 6);
    assert.equal(await token.read.rate(), 1n);
    assert.equal(getAddress(await token.read.underlying()), getAddress(usdcMock.address));
    assert.equal(getAddress(await token.read.council()), getAddress(council));
    assert.equal(getAddress(await token.read.quarantine()), getAddress(quarantine));
    assert.equal(await token.read.unwrapDelay(), UNWRAP_DELAY);
    assert.equal(await token.read.confidentialProtocolId(), maxUint256);
    await fhevm.assertCoprocessorInitialized(token.address, "NodaToken");
  });

  it("rejects zero underlying, council, and quarantine addresses", async () => {
    const { viem, wallets } = await createFhevmFixture();
    const { deployer, carol, councilMembers } = wallets;
    const usdcMock = await deployUSDCMock(viem, { account: deployer });
    const council = councilMembers[0].account.address;
    const quarantine = carol.account.address;

    const validToken = await viem.deployContract(
      "NodaToken",
      [usdcMock.address, council, quarantine, UNWRAP_DELAY],
      { client: { wallet: deployer } },
    );

    await viem.assertions.revertWithCustomError(
      viem.deployContract("NodaToken", [zeroAddress, council, quarantine, UNWRAP_DELAY], {
        client: { wallet: deployer },
      }),
      validToken,
      "ZeroAddress",
    );
    await viem.assertions.revertWithCustomError(
      viem.deployContract("NodaToken", [usdcMock.address, zeroAddress, quarantine, UNWRAP_DELAY], {
        client: { wallet: deployer },
      }),
      validToken,
      "ZeroAddress",
    );
    await viem.assertions.revertWithCustomError(
      viem.deployContract("NodaToken", [usdcMock.address, council, zeroAddress, UNWRAP_DELAY], {
        client: { wallet: deployer },
      }),
      validToken,
      "ZeroAddress",
    );
  });
});
