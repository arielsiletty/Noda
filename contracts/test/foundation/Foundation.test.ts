import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { maxUint256 } from "viem";

import FoundationModule from "../../ignition/modules/Foundation.js";

describe("FoundationModule", () => {
  it("deploys USDCMock and SpikeProbe on the mock FHEVM stack", async () => {
    const { ignition, fhevm } = await network.create();

    const { usdcMock, spikeProbe } = await ignition.deploy(FoundationModule);

    assert.equal(await usdcMock.read.name(), "USD Coin (Mock)");
    assert.equal(await usdcMock.read.symbol(), "USDC");
    assert.equal(await usdcMock.read.decimals(), 6);
    assert.equal(await spikeProbe.read.decimals(), 6);
    assert.equal(await spikeProbe.read.rate(), 1n);
    assert.equal(await spikeProbe.read.confidentialProtocolId(), maxUint256);
    await fhevm.assertCoprocessorInitialized(spikeProbe.address, "SpikeProbe");
  });
});
