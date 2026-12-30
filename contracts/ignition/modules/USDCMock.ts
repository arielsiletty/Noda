import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("USDCMockModule", (m) => {
  const usdcMock = m.contract("USDCMock");

  return { usdcMock };
});
