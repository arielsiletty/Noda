import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { zeroHash, type Account, type Address, type Hash, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { decryptUint64, encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

describe("NodaToken transfer-and-call mitigation", () => {
  it("disables all transfer-and-call entry points without mutating state", async () => {
    const { fhevm, publicClient, viem, wallets } = await createFhevmFixture();
    const { deployer, alice, bob, carol, councilMembers } = wallets;

    const usdcMock = await deployUSDCMock(viem, { account: deployer });
    const token = await viem.deployContract(
      "NodaToken",
      [usdcMock.address, councilMembers[0].account.address, carol.account.address, UNWRAP_DELAY],
      { client: { wallet: deployer } },
    );

    await usdcMock.write.mint([alice.account.address, 1_000n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_000n], { account: alice.account });
    await token.write.wrap([alice.account.address, 1_000n], { account: alice.account });

    const aliceInput = await encryptUint64(fhevm, {
      value: 100n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    const bobInput = await encryptUint64(fhevm, {
      value: 100n,
      contractAddress: token.address,
      userAddress: bob.account.address,
    });

    const events = await publicClient.getContractEvents({
      address: token.address,
      abi: token.abi,
      eventName: "ConfidentialTransfer",
      fromBlock: 0n,
    });
    const wrappedHandle = events[events.length - 1].args.amount;
    assert.ok(wrappedHandle);

    // The disabled overrides are `pure` in the ABI, so Hardhat's `.write` type omits them.
    const disabledWrites = token.write as unknown as {
      confidentialTransferAndCall: (
        args: readonly [Address, Hex, Hex] | readonly [Address, Hex, Hex, Hex],
        options: { account: Account },
      ) => Promise<Hash>;
      confidentialTransferFromAndCall: (
        args: readonly [Address, Address, Hex, Hex] | readonly [Address, Address, Hex, Hex, Hex],
        options: { account: Account },
      ) => Promise<Hash>;
    };

    await viem.assertions.revertWithCustomError(
      disabledWrites.confidentialTransferAndCall(
        [bob.account.address, aliceInput.externalEuint64, aliceInput.inputProof, "0x"],
        { account: alice.account },
      ),
      token,
      "TransferAndCallDisabled",
    );

    await viem.assertions.revertWithCustomError(
      disabledWrites.confidentialTransferAndCall([bob.account.address, wrappedHandle, "0x"], {
        account: alice.account,
      }),
      token,
      "TransferAndCallDisabled",
    );

    const maxUntil = 2 ** 48 - 1;
    await token.write.setOperator([bob.account.address, maxUntil], { account: alice.account });

    await viem.assertions.revertWithCustomError(
      disabledWrites.confidentialTransferFromAndCall(
        [
          alice.account.address,
          carol.account.address,
          bobInput.externalEuint64,
          bobInput.inputProof,
          "0x",
        ],
        { account: bob.account },
      ),
      token,
      "TransferAndCallDisabled",
    );

    await viem.assertions.revertWithCustomError(
      disabledWrites.confidentialTransferFromAndCall(
        [alice.account.address, carol.account.address, wrappedHandle, "0x"],
        { account: bob.account },
      ),
      token,
      "TransferAndCallDisabled",
    );

    assert.equal(await token.read.transferCount(), 0n);
    assert.equal(await token.read.lastOut([alice.account.address]), 0n);
    assert.equal(await token.read.dirtyHandleOf([alice.account.address]), zeroHash);
    assert.equal(await token.read.dirtyHandleOf([bob.account.address]), zeroHash);
    assert.equal(await token.read.dirtyHandleOf([carol.account.address]), zeroHash);
    assert.equal(
      await decryptUint64(fhevm, {
        euint64: await token.read.confidentialBalanceOf([alice.account.address]),
        contractAddress: token.address,
        userAddress: alice.account.address,
      }),
      1_000n,
    );
    assert.equal(
      await token.read.confidentialBalanceOf([bob.account.address]),
      "0x0000000000000000000000000000000000000000000000000000000000000000",
    );
    assert.equal(
      await token.read.confidentialBalanceOf([carol.account.address]),
      "0x0000000000000000000000000000000000000000000000000000000000000000",
    );
  });
});
