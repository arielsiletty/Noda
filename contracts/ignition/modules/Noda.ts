import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export const DEFAULT_UNWRAP_DELAY = 600;

export default buildModule("NodaModule", (m) => {
  const councilMembers = m.getParameter<string[]>("councilMembers");
  const quarantine = m.getParameter<string>("quarantine");
  const unwrapDelay = m.getParameter<number>("unwrapDelay", DEFAULT_UNWRAP_DELAY);

  const usdcMockDeployment = m.contract("USDCMock", [], {
    id: "USDCMockDeployment",
  });
  const councilDeployment = m.contract("Council", [councilMembers], {
    id: "CouncilDeployment",
  });
  const nodaTokenDeployment = m.contract(
    "NodaToken",
    [usdcMockDeployment, councilDeployment, quarantine, unwrapDelay],
    { id: "NodaTokenDeployment" },
  );

  const usdcMock = m.contractAt("USDCMock", usdcMockDeployment, { id: "USDCMock" });
  const council = m.contractAt("Council", councilDeployment, { id: "Council" });
  const nodaToken = m.contractAt("NodaToken", nodaTokenDeployment, {
    id: "NodaToken",
  });

  // The deployer (account 0) must be one of `councilMembers`; `setNodaToken` is member-only.
  m.call(council, "setNodaToken", [nodaToken], {
    id: "BindNodaToken",
    from: m.getAccount(0),
  });

  return { usdcMock, council, nodaToken };
});
