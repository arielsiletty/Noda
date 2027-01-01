import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress } from "viem";

import NodaModule from "../../ignition/modules/Noda.js";

const DEMO_UNWRAP_DELAY = 600;
const CUSTOM_UNWRAP_DELAY = 900;

async function createDeploymentFixture() {
  const { ignition, viem, fhevm } = await network.create();
  const wallets = await viem.getWalletClients();
  const [deployer, member1, member2, member3, member4, quarantineWallet, outsider] = wallets;
  const councilMembers = [deployer, member1, member2, member3, member4].map(
    (wallet) => wallet.account.address,
  );
  const quarantine = quarantineWallet.account.address;
  return { ignition, fhevm, wallets, councilMembers, quarantine, outsider };
}

describe("NodaModule", () => {
  it("deploys, wires, and exposes the configured roles", async () => {
    const { ignition, fhevm, councilMembers, quarantine, outsider } =
      await createDeploymentFixture();

    const { usdcMock, council, nodaToken } = await ignition.deploy(NodaModule, {
      parameters: {
        NodaModule: {
          councilMembers,
          quarantine,
          unwrapDelay: CUSTOM_UNWRAP_DELAY,
        },
      },
    });

    assert.equal(getAddress(await nodaToken.read.council()), getAddress(council.address));
    assert.equal(getAddress(await council.read.nodaToken()), getAddress(nodaToken.address));
    assert.equal(getAddress(await nodaToken.read.quarantine()), getAddress(quarantine));
    assert.equal(await nodaToken.read.unwrapDelay(), BigInt(CUSTOM_UNWRAP_DELAY));
    assert.equal(getAddress(await nodaToken.read.underlying()), getAddress(usdcMock.address));
    assert.equal(await nodaToken.read.symbol(), "nUSDC");

    const members = await council.read.getMembers();
    assert.deepEqual(
      members.map((member) => getAddress(member)),
      councilMembers.map((member) => getAddress(member)),
    );
    for (const member of councilMembers) {
      assert.equal(await council.read.isMember([member]), true);
    }
    assert.equal(await council.read.isMember([outsider.account.address]), false);

    await fhevm.assertCoprocessorInitialized(nodaToken.address, "NodaToken");
  });

  it("defaults unwrapDelay to the 600 second demo value", async () => {
    const { ignition, councilMembers, quarantine } = await createDeploymentFixture();

    const { nodaToken } = await ignition.deploy(NodaModule, {
      parameters: {
        NodaModule: {
          councilMembers,
          quarantine,
        },
      },
    });

    assert.equal(await nodaToken.read.unwrapDelay(), BigInt(DEMO_UNWRAP_DELAY));
  });
});
