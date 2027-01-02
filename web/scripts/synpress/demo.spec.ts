import fs from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { testWithSynpress } from "@synthetixio/synpress";
import {
  metaMaskFixtures,
  type MetaMask,
} from "@synthetixio/synpress/playwright";
import { createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { loadDemoEnv, normalizePrivateKey, requireEnv } from "./load-env";
import demoWalletSetup from "./wallet-setup/demo.setup";

const test = testWithSynpress(metaMaskFixtures(demoWalletSetup, 120));

const webRoot = process.cwd();
const deployment = JSON.parse(
  fs.readFileSync(
    path.join(webRoot, "src/config/deployments/bscTestnet.json"),
    "utf8",
  ),
) as { nodaToken: `0x${string}` };

const env = loadDemoEnv();
const rpcUrl =
  env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL ||
  "https://bsc-testnet-rpc.publicnode.com";
const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: http(rpcUrl, { batch: false, retryCount: 4, timeout: 30_000 }),
});

const addresses = {
  victim: privateKeyToAccount(
    normalizePrivateKey(
      requireEnv(
        env,
        "DEMO_VICTIM_PRIVATE_KEY",
        "The victim demo signer is required.",
      ),
    ),
  ).address,
  thief: privateKeyToAccount(
    normalizePrivateKey(
      requireEnv(
        env,
        "DEMO_THIEF_PRIVATE_KEY",
        "The thief demo signer is required.",
      ),
    ),
  ).address,
  intermediary: privateKeyToAccount(
    normalizePrivateKey(
      requireEnv(
        env,
        "DEMO_INTERMEDIARY_PRIVATE_KEY",
        "The intermediary demo signer is required.",
      ),
    ),
  ).address,
  exchange: privateKeyToAccount(
    normalizePrivateKey(
      requireEnv(
        env,
        "DEMO_EXCHANGE_PRIVATE_KEY",
        "The exchange demo signer is required.",
      ),
    ),
  ).address,
  council1: privateKeyToAccount(
    normalizePrivateKey(
      requireEnv(
        env,
        "PRIVATE_KEY_CAST",
        "The council member 1 signer is required.",
      ),
    ),
  ).address,
  council2: privateKeyToAccount(
    normalizePrivateKey(
      requireEnv(
        env,
        "DEMO_COUNCIL_2_PRIVATE_KEY",
        "The council member 2 signer is required.",
      ),
    ),
  ).address,
};

const personaAssignments = {
  victim: addresses.victim,
  thief: addresses.thief,
  intermediary: addresses.intermediary,
  exchange: addresses.exchange,
};

const screenshotDir = path.join(webRoot, ".demo-capture/synpress-screenshots");

async function shot(page: Page, name: string) {
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({
    path: path.join(screenshotDir, `${name}.png`),
    fullPage: false,
  });
}

async function revealSidebar(page: Page) {
  await page.mouse.move(900, 480);
  await page.waitForTimeout(150);
  await page.mouse.move(10, 360);
  await page.waitForTimeout(500);
  await page.mouse.move(110, 360);
  await page.waitForTimeout(400);
}

async function ensureBscTestnet(metamask: MetaMask) {
  try {
    await metamask.switchNetwork("BNB Smart Chain Testnet", true);
  } catch {
    await metamask.addNetwork({
      name: "BNB Smart Chain Testnet",
      rpcUrl,
      chainId: 97,
      symbol: "tBNB",
      blockExplorerUrl: "https://testnet.bscscan.com",
    });
    await metamask.switchNetwork("BNB Smart Chain Testnet", true);
  }
}

async function assumeRole(
  page: Page,
  metamask: MetaMask,
  accountName: string,
  address: string,
  route: string,
) {
  await metamask.switchAccount(accountName);
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  await revealSidebar(page);
  const sidebar = page.locator("#app-sidebar");
  const disconnect = sidebar.getByRole("button", {
    name: "Disconnect",
    exact: true,
  });
  if ((await disconnect.count()) > 0) {
    await disconnect.click();
    await page.waitForTimeout(600);
    await revealSidebar(page);
  }
  const connect = sidebar.getByRole("button", {
    name: "Connect wallet",
    exact: true,
  });
  await connect.waitFor({ state: "visible", timeout: 30_000 });
  const clickPromise = connect.click();
  await metamask.connectToDapp([address]);
  await clickPromise;
  await disconnect.waitFor({ state: "visible", timeout: 45_000 });
  await page.mouse.move(900, 480);
  await page.waitForTimeout(500);
}

async function disconnectWallet(page: Page) {
  await revealSidebar(page);
  const sidebar = page.locator("#app-sidebar");
  const disconnect = sidebar.getByRole("button", {
    name: "Disconnect",
    exact: true,
  });
  if ((await disconnect.count()) > 0) {
    await disconnect.click();
    await sidebar
      .getByRole("button", { name: "Connect wallet", exact: true })
      .waitFor({ state: "visible", timeout: 30_000 });
  }
  await page.mouse.move(900, 480);
  await page.waitForTimeout(400);
}

async function confirmStatus(page: Page, text: string, timeout = 300_000) {
  const status = page
    .locator('[role="status"]')
    .filter({ hasText: text })
    .first();
  await status.waitFor({ state: "visible", timeout });
  return (await status.innerText()).replace(/\s+/g, " ").trim();
}

async function fillByLabel(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true });
  await input.waitFor({ state: "visible", timeout: 30_000 });
  await input.fill(value);
}

async function revealBalance(page: Page, metamask: MetaMask) {
  const reveal = page
    .getByRole("button", { name: "Reveal balance", exact: true })
    .first();
  await reveal.waitFor({ state: "visible", timeout: 60_000 });
  await reveal.click();
  await metamask.confirmSignature();
  const hide = page.getByRole("button", { name: "Hide", exact: true }).first();
  await hide.waitFor({ state: "visible", timeout: 120_000 });
  const text = (
    await page.locator('section[aria-labelledby="balance-heading"]').innerText()
  )
    .replace(/\s+/g, " ")
    .trim();
  const match = text.match(/([\d,]+(?:\.\d+)?)\s*nUSDC/);
  if (!match) throw new Error(`Could not parse revealed balance: ${text}`);
  return { text, amount: match[1].replace(/,/g, "") };
}

async function sendFromWallet(
  page: Page,
  metamask: MetaMask,
  to: string,
  amount: string,
) {
  await fillByLabel(page, "Recipient address", to);
  await fillByLabel(page, "Amount to send (nUSDC)", amount);
  const clickPromise = page
    .getByRole("button", { name: "Send nUSDC", exact: true })
    .click();
  await metamask.confirmTransaction();
  await clickPromise;
  const status = await confirmStatus(page, "Transfer confirmed");
  const transferId = Number(status.match(/Transfer #(\d+)/)?.[1]);
  if (!Number.isFinite(transferId)) {
    throw new Error(`Could not parse transfer id from: ${status}`);
  }
  return { transferId, status };
}

async function screenDeposit(
  page: Page,
  metamask: MetaMask,
  linkName: string,
  expectedText: string,
) {
  const link = page.getByRole("link", { name: linkName, exact: true });
  await link.waitFor({ state: "visible", timeout: 180_000 });
  const row = page.locator("tr").filter({ has: link }).first();
  await row.getByRole("button", { name: "Screen", exact: true }).click();
  const panelButton = page.getByRole("button", {
    name: /^(Screen deposit|Re-screen)$/,
  });
  await panelButton.waitFor({ state: "visible", timeout: 30_000 });
  const clickPromise = panelButton.click();
  await metamask.confirmTransaction();
  await clickPromise;
  await metamask.confirmSignature();
  await page
    .getByText(expectedText, { exact: true })
    .first()
    .waitFor({ state: "visible", timeout: 300_000 });
  await page.waitForTimeout(1200);
  return (await row.innerText()).replace(/\s+/g, " ").trim();
}

test("live 8-step confidential compliance flow on BNB Smart Chain testnet", async ({
  page,
  metamask,
}) => {
  test.setTimeout(22 * 60 * 1000);
  await page.addInitScript(
    ({ assignments }) => {
      try {
        window.localStorage.setItem(
          "noda:demo-personas:v1:97",
          JSON.stringify(assignments),
        );
      } catch {
        // Ignore storage failures on non-http pages.
      }
    },
    { assignments: personaAssignments },
  );

  await ensureBscTestnet(metamask);

  // Step 1: victim wraps 100 USDC into confidential nUSDC and reveals it.
  await assumeRole(page, metamask, "Victim", addresses.victim, "/wallet");
  await page
    .getByRole("heading", { name: "Confidential balance" })
    .waitFor({ state: "visible", timeout: 60_000 });
  await revealBalance(page, metamask);
  await fillByLabel(page, "Amount to wrap (USDC)", "100");
  const wrapClick = page
    .getByRole("button", { name: "Wrap USDC", exact: true })
    .click();
  await metamask.approveTokenPermission({ spendLimit: "max" });
  await metamask.confirmTransaction();
  await wrapClick;
  await confirmStatus(page, "Wrap confirmed");
  await revealBalance(page, metamask);
  await shot(page, "01-wrap");

  // Step 2: victim sends 40 nUSDC to the thief (theft origin transfer).
  const theft = await sendFromWallet(page, metamask, addresses.thief, "40");
  await shot(page, "02-send");

  // Step 3: thief reveals and forwards 15; intermediary forwards 10 to exchange;
  // victim sends a clean 5 deposit to exchange before the case opens.
  await assumeRole(page, metamask, "Thief", addresses.thief, "/wallet");
  await page
    .getByRole("heading", { name: "Confidential balance" })
    .waitFor({ state: "visible", timeout: 60_000 });
  await revealBalance(page, metamask);
  const hopOne = await sendFromWallet(
    page,
    metamask,
    addresses.intermediary,
    "15",
  );

  await assumeRole(
    page,
    metamask,
    "Intermediary",
    addresses.intermediary,
    "/wallet",
  );
  await page
    .getByRole("heading", { name: "Confidential balance" })
    .waitFor({ state: "visible", timeout: 60_000 });
  await revealBalance(page, metamask);
  const hopTwo = await sendFromWallet(page, metamask, addresses.exchange, "10");

  await assumeRole(page, metamask, "Victim", addresses.victim, "/wallet");
  const honestDeposit = await sendFromWallet(
    page,
    metamask,
    addresses.exchange,
    "5",
  );
  await shot(page, "03-split");

  // Step 4: council opens a case on the theft transfer with 2 of 5 approvals.
  await assumeRole(page, metamask, "Council1", addresses.council1, "/council");
  await page
    .getByRole("heading", { name: "Create proposal", exact: true })
    .waitFor({ state: "visible", timeout: 90_000 });
  await page
    .getByLabel("Proposal action", { exact: true })
    .selectOption("OPEN_CASE");
  await fillByLabel(page, "Transfer id", String(theft.transferId));
  const proposeClick = page
    .getByRole("button", { name: "Create proposal", exact: true })
    .click();
  await metamask.confirmTransaction();
  await proposeClick;
  const created = await confirmStatus(
    page,
    "created with your first approval.",
  );
  const proposalId = Number(created.match(/Proposal #(\d+)/)?.[1]);
  if (!Number.isFinite(proposalId)) {
    throw new Error(`Could not parse proposal id from: ${created}`);
  }

  await assumeRole(page, metamask, "Council2", addresses.council2, "/council");
  await page
    .getByRole("heading", { name: "Proposals", exact: true })
    .waitFor({ state: "visible", timeout: 90_000 });
  const proposalsSection = page.locator(
    'section[aria-labelledby="proposals-heading"]',
  );
  const proposalRow = proposalsSection
    .locator("tr")
    .filter({ hasText: `#${proposalId}` })
    .first();
  await proposalRow.waitFor({ state: "visible", timeout: 180_000 });
  const approve = proposalRow.getByRole("button", {
    name: "Approve",
    exact: true,
  });
  if ((await approve.count()) === 0) {
    await page.getByRole("button", { name: /Refresh list/ }).click();
    await page.waitForTimeout(3000);
  }
  const approveClick = approve.click();
  await metamask.confirmTransaction();
  await approveClick;
  await confirmStatus(page, `Approval recorded for proposal #${proposalId}.`);
  const caseId = Number(
    await publicClient.readContract({
      address: deployment.nodaToken,
      abi: [
        {
          name: "caseCount",
          type: "function",
          stateMutability: "view",
          inputs: [],
          outputs: [{ type: "uint256" }],
        },
      ] as const,
      functionName: "caseCount",
    }),
  );
  await shot(page, "04-council");

  // Step 5: anyone advances the public trace for the two pre-open hops.
  await assumeRole(
    page,
    metamask,
    "Victim",
    addresses.victim,
    `/trace?case=${caseId}`,
  );
  const caseSelect = page.getByLabel("Case", { exact: true });
  await caseSelect.waitFor({ state: "visible", timeout: 90_000 });
  await caseSelect.selectOption(String(caseId));
  const tracePanel = page.locator(
    'section[aria-labelledby="trace-next-heading"]',
  );
  await tracePanel
    .getByRole("heading", { name: "Trace next", exact: true })
    .waitFor({ state: "visible", timeout: 90_000 });
  for (const transferId of [hopOne.transferId, hopTwo.transferId]) {
    const radio = tracePanel.locator(
      `input[name="trace-candidate"][value="${transferId}"]`,
    );
    await radio.waitFor({ state: "attached", timeout: 180_000 });
    await radio.check();
    const traceClick = tracePanel
      .getByRole("button", { name: "Trace next", exact: true })
      .click();
    await metamask.confirmTransaction();
    await traceClick;
    await confirmStatus(
      page,
      `Traced(${caseId}, ${transferId}) confirmed on-chain.`,
    );
  }
  await shot(page, "05-trace");

  // Step 6: exchange screens the tainted deposit (red) and clean deposit (green).
  await assumeRole(page, metamask, "Exchange", addresses.exchange, "/exchange");
  await page
    .getByRole("heading", { name: "Incoming deposits", exact: true })
    .waitFor({ state: "visible", timeout: 90_000 });
  await shot(page, "06-exchange-list");
  const redRow = await screenDeposit(
    page,
    metamask,
    `View transfer #${hopTwo.transferId} in the public explorer`,
    "Tainted: do not credit",
  );
  expect(redRow).toContain("Tainted");
  await shot(page, "06-screen-red");
  const greenRow = await screenDeposit(
    page,
    metamask,
    `View transfer #${honestDeposit.transferId} in the public explorer`,
    "Clean: within dust limit",
  );
  expect(greenRow).toContain("Clean");
  await shot(page, "06-screen-green");

  // Step 7: thief requests a full unwrap above the clean balance; after the
  // 10 minute delay finalization releases 0 USDC.
  await assumeRole(page, metamask, "Thief", addresses.thief, "/wallet");
  await page
    .getByRole("heading", { name: "Confidential balance" })
    .waitFor({ state: "visible", timeout: 60_000 });
  const fullBalance = await revealBalance(page, metamask);
  await fillByLabel(page, "Amount to unwrap (nUSDC)", fullBalance.amount);
  const unwrapSection = page.locator(
    'section[aria-labelledby="unwrap-heading"]',
  );
  const requestClick = unwrapSection
    .getByRole("button", { name: "Request unwrap", exact: true })
    .click();
  await metamask.confirmTransaction();
  await requestClick;
  await confirmStatus(page, "Unwrap requested");
  const pendingRow = unwrapSection
    .locator('ul[aria-label="Pending unwraps"]')
    .locator("li")
    .first();
  await pendingRow.waitFor({ state: "visible", timeout: 120_000 });
  await page
    .getByRole("heading", { name: "Clean my wallet", exact: true })
    .scrollIntoViewIfNeeded();
  await shot(page, "07-unwrap-pending");
  const finalizeButton = pendingRow.getByRole("button", {
    name: "Finalize unwrap",
    exact: true,
  });
  await finalizeButton.waitFor({ state: "visible", timeout: 120_000 });
  await expect(finalizeButton).toBeEnabled({ timeout: 11 * 60 * 1000 });
  await page.waitForTimeout(1500);
  const finalizeClick = finalizeButton.click();
  await metamask.confirmTransaction();
  await finalizeClick;
  await confirmStatus(page, "Unwrap finalized");
  await confirmStatus(page, "0 USDC released");
  await shot(page, "07-finalize-zero");

  // Step 8: public explorer needs no wallet connection and shows only public
  // addresses and encrypted handles.
  await disconnectWallet(page);
  await page.goto("/explorer", { waitUntil: "domcontentloaded" });
  await page
    .getByText("Transfers", { exact: false })
    .first()
    .waitFor({ state: "visible", timeout: 90_000 });
  await page.waitForTimeout(1600);
  await shot(page, "08-explorer-transfers");
  await page.goto("/explorer?tab=cases", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1600);
  await shot(page, "08-explorer-cases");
  await page.goto("/explorer?tab=unwraps", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1600);
  await shot(page, "08-explorer-unwraps");
});
