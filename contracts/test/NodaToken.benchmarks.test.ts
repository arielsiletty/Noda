import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, type Hex } from "viem";

import { deployUSDCMock } from "./helpers/deploy.js";
import { encryptUint64 } from "./helpers/encryption.js";
import { createFhevmFixture } from "./helpers/fhevmFixture.js";

const UNWRAP_DELAY = 600n;

async function deployNodaHarness() {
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

type Harness = Awaited<ReturnType<typeof deployNodaHarness>>;
type Wallet = Harness["wallets"]["alice"];

interface Measurement {
  label: string;
  gasUsed: bigint;
  globalHCU: number;
  maxDepth: number;
}

async function measure(
  harness: Pick<Harness, "fhevm" | "publicClient">,
  label: string,
  txHash: Hex,
): Promise<Measurement> {
  const receipt = await harness.publicClient.getTransactionReceipt({ hash: txHash });
  assert.ok(receipt, `expected a receipt for ${label}`);
  const hcu = await harness.fhevm.computeTransactionHCU(txHash);
  return {
    label,
    gasUsed: receipt.gasUsed,
    globalHCU: hcu.globalHCU,
    maxDepth: hcu.maxHCUDepth,
  };
}

function report(measurements: readonly Measurement[]) {
  for (const row of measurements) {
    console.log(
      `${row.label}: gas=${row.gasUsed}, globalHCU=${row.globalHCU}, maxDepth=${row.maxDepth}`,
    );
  }
}

async function wrapFor(harness: Harness, wallet: Wallet, amount: bigint) {
  const { usdcMock, token, wallets } = harness;
  await usdcMock.write.mint([wallet.account.address, amount], {
    account: wallets.deployer.account,
  });
  await usdcMock.write.approve([token.address, amount], { account: wallet.account });
  return token.write.wrap([wallet.account.address, amount], { account: wallet.account });
}

async function encryptTransfer(
  harness: Harness,
  wallet: Wallet,
  amount: bigint,
): Promise<{ externalEuint64: Hex; inputProof: Hex }> {
  return encryptUint64(harness.fhevm, {
    value: amount,
    contractAddress: harness.token.address,
    userAddress: wallet.account.address,
  });
}

describe("NodaToken HCU and gas benchmarks", () => {
  it("measures plain ERC-7984 baseline and NodaToken wrap/transfer paths", async () => {
    const harness = await deployNodaHarness();
    const { viem, wallets, usdcMock, token } = harness;
    const { deployer, alice, bob } = wallets;
    const measurements: Measurement[] = [];

    const baseline = await viem.deployContract("ERC7984Baseline", [], {
      client: { wallet: deployer },
    });
    await baseline.write.mint([alice.account.address, 1_000n], {
      account: deployer.account,
    });

    const baselineColdInput = await encryptUint64(harness.fhevm, {
      value: 250n,
      contractAddress: baseline.address,
      userAddress: alice.account.address,
    });
    measurements.push(
      await measure(
        harness,
        "plainTransferColdRecipient",
        await baseline.write.confidentialTransfer(
          [bob.account.address, baselineColdInput.externalEuint64, baselineColdInput.inputProof],
          { account: alice.account },
        ),
      ),
    );

    const baselineWarmInput = await encryptUint64(harness.fhevm, {
      value: 100n,
      contractAddress: baseline.address,
      userAddress: alice.account.address,
    });
    measurements.push(
      await measure(
        harness,
        "plainTransferWarm",
        await baseline.write.confidentialTransfer(
          [bob.account.address, baselineWarmInput.externalEuint64, baselineWarmInput.inputProof],
          { account: alice.account },
        ),
      ),
    );

    await usdcMock.write.mint([alice.account.address, 1_500n], { account: deployer.account });
    await usdcMock.write.approve([token.address, 1_500n], { account: alice.account });
    measurements.push(
      await measure(
        harness,
        "wrapCold",
        await token.write.wrap([alice.account.address, 1_000n], { account: alice.account }),
      ),
    );
    measurements.push(
      await measure(
        harness,
        "wrapWarm",
        await token.write.wrap([alice.account.address, 500n], { account: alice.account }),
      ),
    );

    const coldTransferInput = await encryptUint64(harness.fhevm, {
      value: 250n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    measurements.push(
      await measure(
        harness,
        "nodaTransferCold",
        await token.write.confidentialTransfer(
          [bob.account.address, coldTransferInput.externalEuint64, coldTransferInput.inputProof],
          { account: alice.account },
        ),
      ),
    );

    const warmTransferInput = await encryptUint64(harness.fhevm, {
      value: 100n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    measurements.push(
      await measure(
        harness,
        "nodaTransferWarm",
        await token.write.confidentialTransfer(
          [bob.account.address, warmTransferInput.externalEuint64, warmTransferInput.inputProof],
          { account: alice.account },
        ),
      ),
    );

    report(measurements);

    assert.deepEqual(
      measurements.map((row) => [row.label, row.globalHCU, row.maxDepth]),
      [
        ["plainTransferColdRecipient", 586_064, 369_000],
        ["plainTransferWarm", 586_032, 369_000],
        ["wrapCold", 217_128, 217_032],
        ["wrapWarm", 586_064, 531_032],
        ["nodaTransferCold", 1_129_128, 588_000],
        ["nodaTransferWarm", 1_129_032, 588_000],
      ],
    );
    for (const row of measurements) {
      assert.ok(row.gasUsed > 0n, `${row.label} must consume gas`);
    }
  });

  it("measures clean unwrap request and finalize paths", async () => {
    const harness = await deployNodaHarness();
    const { fhevm, wallets, token, networkHelpers } = harness;
    const { deployer, alice } = wallets;
    const measurements: Measurement[] = [];

    await wrapFor(harness, alice, 1_000n);
    const encryptedAmount = await encryptUint64(fhevm, {
      value: 400n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    measurements.push(
      await measure(
        harness,
        "unwrapRequestClean",
        await token.write.unwrap(
          [
            alice.account.address,
            alice.account.address,
            encryptedAmount.externalEuint64,
            encryptedAmount.inputProof,
          ],
          { account: alice.account },
        ),
      ),
    );

    await networkHelpers.time.increase(Number(UNWRAP_DELAY));
    const unwrapRequestId = await getUnwrapRequestId(harness);
    const { clearValue, checkSignaturesArgs } =
      await fhevm.helpers.decryptPublicUint64WithSignatures({
        euint64: unwrapRequestId,
      });
    measurements.push(
      await measure(
        harness,
        "finalizeUnwrapClean",
        await token.write.finalizeUnwrap(
          [unwrapRequestId, clearValue, checkSignaturesArgs.decryptionProof],
          { account: deployer.account },
        ),
      ),
    );

    report(measurements);

    assert.equal(measurements[0].label, "unwrapRequestClean");
    assert.equal(measurements[0].globalHCU, 952_096);
    assert.equal(measurements[0].maxDepth, 735_032);
    assert.equal(measurements[1].globalHCU, 0);
    assert.equal(measurements[1].maxDepth, 0);
    assert.ok(measurements.every((row) => row.gasUsed > 0n));
  });

  it("measures returnDirty from a tainted wallet", async () => {
    const harness = await deployNodaHarness();
    const { fhevm, wallets, token } = harness;
    const { alice } = wallets;

    await wrapFor(harness, alice, 1_000n);
    const dirtyInput = await encryptUint64(fhevm, {
      value: 400n,
      contractAddress: token.address,
      userAddress: alice.account.address,
    });
    await token.write.setDirty(
      [alice.account.address, dirtyInput.externalEuint64, dirtyInput.inputProof],
      { account: alice.account },
    );

    const row = await measure(
      harness,
      "returnDirty",
      await token.write.returnDirty({ account: alice.account }),
    );
    report([row]);

    assert.equal(row.globalHCU, 1_129_096);
    assert.equal(row.maxDepth, 588_000);
    assert.ok(row.gasUsed > 0n);
    assert.equal(
      getAddress(await token.read.quarantine()),
      getAddress(wallets.carol.account.address),
    );
  });
});

async function getUnwrapRequestId(harness: Harness): Promise<Hex> {
  const events = await harness.publicClient.getContractEvents({
    address: harness.token.address,
    abi: harness.token.abi,
    eventName: "UnwrapRequested",
    fromBlock: 0n,
  });
  const event = events[events.length - 1];
  assert.ok(event, "expected UnwrapRequested event");
  assert.ok(event.args.unwrapRequestId, "expected unwrapRequestId");
  return event.args.unwrapRequestId;
}
