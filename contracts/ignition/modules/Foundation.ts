import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("FoundationModule", (m) => {
  const usdcMock = m.contract("USDCMock");
  const spikeProbe = m.contract("SpikeProbe", [usdcMock]);

  return { usdcMock, spikeProbe };
});
