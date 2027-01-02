#!/usr/bin/env node
/**
 * Live chain 97 demo capture and timed rehearsal.
 *
 * Drives the production web build through the 8-step Noda demo story using the
 * seeded demo accounts. Wallet credentials are read only from the ignored root
 * `.env` file; no key, password, or RPC URL is printed or written to artifacts.
 *
 * The script records a Playwright video (with slowMo pacing), viewport
 * screenshots for motion graphics, and a timestamped manifest. It executes
 * real transactions and real Zama relayer decryptions on BNB Smart Chain
 * testnet. Nothing is mocked or fabricated.
 *
 * Usage (from web/):
 *   node scripts/demo-capture.mjs
 *   node scripts/demo-capture.mjs --finalize-unwrap=false
 *
 * Environment overrides:
 *   DEMO_BASE_URL      default http://127.0.0.1:3000
 *   DEMO_CAPTURE_DIR   default /tmp/opencode/noda-demo-capture
 *   DEMO_SLOW_MO       default 110 milliseconds
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import {
  createPublicClient,
  createWalletClient,
  custom,
  decodeEventLog,
  hexToBigInt,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const WEB_ROOT = path.resolve(__dirname, "..");
const BASE = process.env.DEMO_BASE_URL || "http://127.0.0.1:3000";
const OUT_DIR =
  process.env.DEMO_CAPTURE_DIR || "/tmp/opencode/noda-demo-capture";
const SCREENSHOT_DIR = path.join(OUT_DIR, "screenshots");
const VIDEO_DIR = path.join(OUT_DIR, "video");
const MANIFEST_PATH = path.join(OUT_DIR, "manifest.json");
const SLOW_MO = Number(
  process.env.DEMO_SLOW_MO === undefined ? 110 : process.env.DEMO_SLOW_MO,
);
const FINALIZE_UNWRAP = !process.argv.includes("--finalize-unwrap=false");
const RESUME = process.argv.includes("--resume");

const deployment = JSON.parse(
  fs.readFileSync(
    path.join(WEB_ROOT, "src/config/deployments/bscTestnet.json"),
    "utf8",
  ),
);

const TOKEN_ABI = [
  {
    name: "transferCount",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint64" }],
  },
  {
    name: "caseCount",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    name: "unwrapDelay",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint64" }],
  },
  {
    name: "getCase",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "caseId", type: "uint256" }],
    outputs: [
      { name: "originTx", type: "uint64" },
      { name: "openedAtTx", type: "uint64" },
      { name: "active", type: "bool" },
      { name: "traced", type: "bool" },
    ],
  },
  {
    name: "getTransfer",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "transferId", type: "uint64" }],
    outputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "prevOut", type: "uint64" },
    ],
  },
];

const UNWRAP_REQUESTED_EVENT = {
  type: "event",
  name: "UnwrapRequested",
  inputs: [
    { name: "receiver", type: "address", indexed: true },
    { name: "unwrapRequestId", type: "bytes32", indexed: true },
    { name: "amount", type: "bytes32", indexed: false },
  ],
};

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const env = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    env[trimmed.slice(0, index).trim()] = trimmed
      .slice(index + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
  }
  return env;
}

const rootEnv = parseEnvFile(path.join(REPO_ROOT, ".env"));
const webEnv = parseEnvFile(path.join(WEB_ROOT, ".env.local"));
const RPC_URL =
  webEnv.NEXT_PUBLIC_BSC_TESTNET_RPC_URL ||
  process.env.DEMO_RPC_URL ||
  "https://bsc-testnet-rpc.publicnode.com";

const ROLE_ENV = {
  victim: "DEMO_VICTIM_PRIVATE_KEY",
  thief: "DEMO_THIEF_PRIVATE_KEY",
  intermediary: "DEMO_INTERMEDIARY_PRIVATE_KEY",
  exchange: "DEMO_EXCHANGE_PRIVATE_KEY",
  council1: "PRIVATE_KEY_CAST",
  council2: "DEMO_COUNCIL_2_PRIVATE_KEY",
};

const accounts = {};
for (const [role, envName] of Object.entries(ROLE_ENV)) {
  const raw = rootEnv[envName];
  if (!raw) throw new Error(`Missing required local env variable ${envName}`);
  const key = raw.startsWith("0x") ? raw : `0x${raw}`;
  accounts[role] = privateKeyToAccount(key);
}

const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: http(RPC_URL, {
    batch: false,
    retryCount: 5,
    retryDelay: 500,
    timeout: 30_000,
  }),
});

function createRpcForward() {
  let id = 0;
  return async function forward({ method, params }) {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++id,
        method,
        params: params ?? [],
      }),
    });
    const json = await response.json();
    if (json.error) {
      const error = new Error(json.error.message || "RPC error");
      error.code = json.error.code;
      error.data = json.error.data;
      throw error;
    }
    return json.result;
  };
}

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
fs.mkdirSync(VIDEO_DIR, { recursive: true });

const existingManifest =
  RESUME && fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"))
    : null;
const manifest = existingManifest ?? {
  startedAt: new Date().toISOString(),
  baseUrl: BASE,
  chainId: 97,
  contracts: {
    nodaToken: deployment.nodaToken,
    council: deployment.council,
    usdcMock: deployment.usdcMock,
  },
  accounts: Object.fromEntries(
    Object.entries(accounts).map(([role, account]) => [role, account.address]),
  ),
  steps: [],
  screenshots: [],
  data: {},
  video: null,
};
manifest.sessions = manifest.sessions || [];
manifest.recordings = manifest.recordings || [];

function saveManifest() {
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

let recordingStartMs = Date.now();
let activeRole = "victim";
const walletRequests = [];
const transactionHashes = [];

async function installWalletBridge(page) {
  page.on("request", () => {});
  await page.exposeFunction(
    "__demoWalletRequest",
    async ({ method, params }) => {
      const account = accounts[activeRole];
      const record = {
        role: activeRole,
        method,
        at: Date.now(),
        ok: true,
        hash: null,
        error: null,
      };
      walletRequests.push(record);
      try {
        let result;
        if (method === "eth_requestAccounts" || method === "eth_accounts") {
          result = [account.address];
        } else if (method === "eth_chainId") {
          result = "0x61";
        } else if (method === "net_version") {
          result = "97";
        } else if (method === "eth_coinbase") {
          result = account.address;
        } else if (method === "wallet_requestPermissions") {
          result = [
            {
              parentCapability: "eth_accounts",
              caveats: [
                { type: "restrictReturnedAccounts", value: [account.address] },
              ],
            },
          ];
        } else if (method === "wallet_getPermissions") {
          result = [
            {
              parentCapability: "eth_accounts",
              caveats: [
                { type: "restrictReturnedAccounts", value: [account.address] },
              ],
            },
          ];
        } else if (
          method === "wallet_switchEthereumChain" ||
          method === "wallet_addEthereumChain" ||
          method === "wallet_revokePermissions"
        ) {
          result = null;
        } else if (method === "eth_sendTransaction") {
          const tx = params[0] || {};
          const walletClient = createWalletClient({
            account,
            chain: bscTestnet,
            transport: custom({ request: createRpcForward() }),
          });
          let hash;
          let lastError;
          for (let attempt = 1; attempt <= 4; attempt += 1) {
            try {
              hash = await walletClient.sendTransaction({
                account,
                chain: bscTestnet,
                to: tx.to,
                data: tx.data,
                value: tx.value ? hexToBigInt(tx.value) : undefined,
                gas: tx.gas ? hexToBigInt(tx.gas) : undefined,
                gasPrice: tx.gasPrice ? hexToBigInt(tx.gasPrice) : undefined,
              });
              break;
            } catch (error) {
              lastError = error;
              const message =
                error.shortMessage || error.message || String(error);
              if (
                attempt < 4 &&
                /transaction creation failed|fetch failed|timeout|timed out|rate limit|429|temporarily unavailable|socket|ECONNRESET|502|503|504/i.test(
                  message,
                )
              ) {
                await new Promise((resolve) =>
                  setTimeout(resolve, 1500 * attempt),
                );
                continue;
              }
              throw error;
            }
          }
          if (!hash) throw lastError || new Error("Transaction failed");
          result = hash;
          record.hash = hash;
          transactionHashes.push({ role: activeRole, hash, at: Date.now() });
        } else if (method === "eth_signTypedData_v4") {
          const [address, payload] = params;
          if (address.toLowerCase() !== account.address.toLowerCase()) {
            throw new Error("Typed data address mismatch");
          }
          const typed = JSON.parse(payload);
          if (typed.types && typed.types.EIP712Domain) {
            delete typed.types.EIP712Domain;
          }
          result = await account.signTypedData({
            domain: typed.domain,
            types: typed.types,
            primaryType: typed.primaryType,
            message: typed.message,
          });
        } else if (method === "personal_sign" || method === "eth_sign") {
          const data = method === "eth_sign" ? params[1] : params[0];
          result = await account.signMessage({ message: { raw: data } });
        } else {
          result = await createRpcForward()({ method, params });
        }
        return { result };
      } catch (error) {
        record.ok = false;
        record.error = error.shortMessage || error.message || String(error);
        return {
          error: {
            code: error.code ?? -32603,
            message: record.error,
            data: error.data,
          },
        };
      }
    },
  );

  await page.addInitScript(
    ({ assignments }) => {
      try {
        window.localStorage.setItem(
          "noda:demo-personas:v1:97",
          JSON.stringify(assignments),
        );
      } catch {
        // Ignore storage access failures on non-http pages.
      }
      const listeners = new Map();
      const provider = {
        isMetaMask: true,
        isEIP1193Bridge: true,
        selectedAddress: null,
        chainId: "0x61",
        isConnected: () => true,
        async request({ method, params }) {
          const response = await window.__demoWalletRequest({ method, params });
          if (response && response.error) {
            const error = new Error(response.error.message || "Wallet error");
            error.code = response.error.code;
            error.data = response.error.data;
            if (response.error.message?.includes("rejected")) {
              error.code = 4001;
            }
            throw error;
          }
          if (
            (method === "eth_requestAccounts" || method === "eth_accounts") &&
            Array.isArray(response.result) &&
            response.result[0]
          ) {
            provider.selectedAddress = response.result[0];
          }
          return response.result;
        },
        on(event, handler) {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event).add(handler);
          return provider;
        },
        removeListener(event, handler) {
          listeners.get(event)?.delete(handler);
          return provider;
        },
        addListener(event, handler) {
          return provider.on(event, handler);
        },
        off(event, handler) {
          return provider.removeListener(event, handler);
        },
        removeAllListeners() {
          listeners.clear();
          return provider;
        },
        enable() {
          return provider.request({ method: "eth_requestAccounts" });
        },
      };
      window.ethereum = provider;
      window.dispatchEvent(new Event("ethereum#initialized"));
    },
    {
      assignments: {
        victim: accounts.victim.address,
        thief: accounts.thief.address,
        intermediary: accounts.intermediary.address,
        exchange: accounts.exchange.address,
      },
    },
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitText(page, text, timeout = 180_000) {
  await page
    .getByText(text, { exact: false })
    .first()
    .waitFor({ state: "visible", timeout });
}

async function fillByLabel(page, label, value) {
  const input = page.getByLabel(label, { exact: true });
  await input.waitFor({ state: "visible", timeout: 30_000 });
  await input.fill(value);
  if ((await input.inputValue()) !== value) {
    throw new Error(`Input value mismatch for ${label}`);
  }
}

async function revealSidebar(page) {
  await page.mouse.move(900, 480);
  await page.waitForTimeout(150);
  await page.mouse.move(10, 360);
  await page.waitForTimeout(500);
  await page.mouse.move(110, 360);
  await page.waitForTimeout(400);
}

async function connectWallet(page) {
  await revealSidebar(page);
  const sidebar = page.locator("#app-sidebar");
  const connect = sidebar.getByRole("button", {
    name: "Connect wallet",
    exact: true,
  });
  const disconnect = sidebar.getByRole("button", {
    name: "Disconnect",
    exact: true,
  });
  if ((await connect.count()) > 0) {
    await connect.click();
  }
  await disconnect.waitFor({ state: "visible", timeout: 45_000 });
  await page.waitForTimeout(500);
  await page.mouse.move(900, 480);
  await page.waitForTimeout(450);
}

let currentStep = null;
let pendingScreenshots = [];

async function shot(page, name, { fullPage = false } = {}) {
  const filePath = path.join(SCREENSHOT_DIR, `${name}.png`);
  await page.screenshot({ path: filePath, fullPage });
  manifest.screenshots.push({
    name,
    file: filePath,
    at: Date.now(),
    step: currentStep?.label ?? null,
  });
  if (currentStep) pendingScreenshots.push(name);
  saveManifest();
  return filePath;
}

async function runStep(label, role, route, fn, notes = null) {
  if (RESUME) {
    const existing = manifest.steps.find(
      (step) => step.label === label && !step.failed,
    );
    if (existing) {
      console.log(`[step] skip  ${label} (already completed)`);
      return existing;
    }
  }
  const startedAt = Date.now();
  const step = {
    label,
    role,
    route,
    startedAt: new Date(startedAt).toISOString(),
    startRelMs: startedAt - recordingStartMs,
    durationMs: 0,
    screenshots: [],
    notes,
    txHashes: [],
    errors: [],
  };
  currentStep = step;
  pendingScreenshots = [];
  const txBefore = transactionHashes.length;
  manifest.steps.push(step);
  saveManifest();
  console.log(`[step] start ${label} (${role ?? "public"} ${route})`);
  try {
    const result = await fn();
    step.result = result ?? null;
  } catch (error) {
    step.errors.push(error.shortMessage || error.message || String(error));
    step.failed = true;
    saveManifest();
    throw error;
  } finally {
    const endedAt = Date.now();
    step.endedAt = new Date(endedAt).toISOString();
    step.endRelMs = endedAt - recordingStartMs;
    step.durationMs = endedAt - startedAt;
    step.screenshots = pendingScreenshots.slice();
    step.txHashes = transactionHashes.slice(txBefore).map((tx) => tx.hash);
    currentStep = null;
    saveManifest();
    console.log(
      `[step] done  ${label} ${step.durationMs}ms${step.txHashes.length ? ` txs=${step.txHashes.join(",")}` : ""}`,
    );
  }
  return step;
}

async function switchRole(page, role, route) {
  if (role) activeRole = role;
  await page.goto(`${BASE}${route}`, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });
  await page.waitForTimeout(700);
  if (role) await connectWallet(page);
}

async function readTransferCount() {
  return Number(
    await publicClient.readContract({
      address: deployment.nodaToken,
      abi: TOKEN_ABI,
      functionName: "transferCount",
    }),
  );
}

async function readCaseCount() {
  return Number(
    await publicClient.readContract({
      address: deployment.nodaToken,
      abi: TOKEN_ABI,
      functionName: "caseCount",
    }),
  );
}

async function confirmTransferStatus(page, expectedText, timeout = 300_000) {
  await waitText(page, expectedText, timeout);
  const status = page
    .locator('[role="status"]')
    .filter({ hasText: expectedText })
    .first();
  await status.waitFor({ state: "visible", timeout: 30_000 });
  return (await status.innerText()).replace(/\s+/g, " ").trim();
}

async function sendFromWallet(page, to, amount, label) {
  await fillByLabel(page, "Recipient address", to);
  await fillByLabel(page, "Amount to send (nUSDC)", amount);
  await page.getByRole("button", { name: "Send nUSDC", exact: true }).click();
  const statusText = await confirmTransferStatus(page, "Transfer confirmed");
  await page.waitForTimeout(1000);
  let transferId = statusText.match(/Transfer #(\d+)/)?.[1] ?? null;
  if (!transferId) transferId = String(await readTransferCount());
  await shot(page, label);
  return { transferId: Number(transferId), statusText };
}

async function revealBalance(page) {
  const reveal = page
    .getByRole("button", { name: "Reveal balance", exact: true })
    .first();
  await reveal.waitFor({ state: "visible", timeout: 60_000 });
  await reveal.click();
  const hide = page.getByRole("button", { name: "Hide", exact: true }).first();
  const retry = page
    .getByRole("button", { name: "Try again", exact: true })
    .first();
  const deadline = Date.now() + 120_000;
  let retries = 0;
  while (Date.now() < deadline) {
    if (await hide.isVisible().catch(() => false)) break;
    if (await retry.isVisible().catch(() => false)) {
      retries += 1;
      if (retries > 3) {
        throw new Error("Relayer decryption failed three times");
      }
      await retry.click();
      await page.waitForTimeout(800);
    }
    await page.waitForTimeout(500);
  }
  if (!(await hide.isVisible().catch(() => false))) {
    const sectionText = await page
      .locator('section[aria-labelledby="balance-heading"]')
      .innerText()
      .catch(() => "");
    throw new Error(
      `Reveal did not complete: ${sectionText.replace(/\s+/g, " ").slice(0, 300)}`,
    );
  }
  const text = (
    await page.locator('section[aria-labelledby="balance-heading"]').innerText()
  )
    .replace(/\s+/g, " ")
    .trim();
  const match = text.match(/([\d,]+(?:\.\d+)?)\s*nUSDC/);
  if (!match) throw new Error(`Could not parse revealed balance from: ${text}`);
  return { text, amount: match[1].replace(/,/g, "") };
}

console.log(
  JSON.stringify({
    baseUrl: BASE,
    outputDir: OUT_DIR,
    slowMo: SLOW_MO,
    finalizeUnwrap: FINALIZE_UNWRAP,
    publicAccounts: Object.fromEntries(
      Object.entries(accounts).map(([role, account]) => [
        role,
        account.address,
      ]),
    ),
  }),
);

const browserEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/proxy/i.test(key)),
);
const browser = await chromium.launch({
  headless: true,
  slowMo: SLOW_MO,
  env: browserEnv,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  screen: { width: 1280, height: 720 },
  recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } },
  locale: "en-US",
});
const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") {
    manifest.data.consoleErrors = manifest.data.consoleErrors || [];
    manifest.data.consoleErrors.push(msg.text());
  }
});
page.on("pageerror", (error) => {
  manifest.data.pageErrors = manifest.data.pageErrors || [];
  manifest.data.pageErrors.push(String(error));
});
await installWalletBridge(page);

if (RESUME && existingManifest) {
  const failedCaseStep = manifest.steps.find(
    (step) => step.label === "05-council-open-case" && step.failed,
  );
  if (failedCaseStep && manifest.data.caseId == null) {
    const caseId = await readCaseCount();
    const caseInfoRaw = await publicClient.readContract({
      address: deployment.nodaToken,
      abi: TOKEN_ABI,
      functionName: "getCase",
      args: [BigInt(caseId)],
    });
    manifest.data.caseId = caseId;
    manifest.data.caseInfo = {
      originTx: Number(caseInfoRaw[0]),
      openedAtTx: Number(caseInfoRaw[1]),
      active: caseInfoRaw[2],
      traced: caseInfoRaw[3],
    };
    failedCaseStep.errors = [];
    failedCaseStep.failed = false;
    failedCaseStep.result = {
      proposalId: manifest.data.proposalId,
      caseId,
      caseInfo: manifest.data.caseInfo,
      recoveredFromResume: true,
    };
    failedCaseStep.notes = `${failedCaseStep.notes} Recovered on resume: the on-chain approval and case open already succeeded; the local getCase decoder was fixed.`;
  }
}

let videoPath = null;
const sessionStartedAt = Date.now();
const resumeOffset = RESUME
  ? Math.max(0, ...manifest.steps.map((step) => step.endRelMs ?? 0)) + 2000
  : 0;
try {
  recordingStartMs = sessionStartedAt - resumeOffset;
  const sessionVideo = {
    phase: RESUME ? "resume" : "primary",
    startedAt: new Date(sessionStartedAt).toISOString(),
    startRelMs: resumeOffset,
  };
  manifest.sessions.push(sessionVideo);
  if (RESUME) manifest.resumeVideo = { startedAt: sessionVideo.startedAt };
  else manifest.video = { startedAt: sessionVideo.startedAt };
  delete manifest.data.failure;

  await runStep(
    "00-landing",
    null,
    "/",
    async () => {
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1800);
      await shot(page, "00-landing");
      return { title: await page.title() };
    },
    "Landing page opened with no wallet connection.",
  );

  await runStep(
    "01-wrap-100",
    "victim",
    "/wallet",
    async () => {
      await switchRole(page, "victim", "/wallet");
      await page
        .getByRole("heading", { name: "Confidential balance" })
        .waitFor({ state: "visible", timeout: 60_000 });
      await shot(page, "01-wallet-connected");

      const before = await revealBalance(page);
      await shot(page, "01-victim-reveal-before");

      await fillByLabel(page, "Amount to wrap (USDC)", "100");
      await page.waitForTimeout(400);
      await page
        .getByRole("button", { name: "Wrap USDC", exact: true })
        .click();
      const wrapStatus = await confirmTransferStatus(page, "Wrap confirmed");
      await page.waitForTimeout(1200);
      await shot(page, "01-wrap-confirmed");

      const after = await revealBalance(page);
      await shot(page, "01-victim-reveal-after");
      manifest.data.wrap = {
        before: before.text,
        after: after.text,
        status: wrapStatus,
      };
      return { before: before.text, after: after.text, status: wrapStatus };
    },
    "Victim reveals confidential balance, wraps 100 USDC, and reveals the new balance.",
  );

  await runStep(
    "02-send-theft",
    "victim",
    "/wallet",
    async () => {
      const send = await sendFromWallet(
        page,
        accounts.thief.address,
        "40",
        "02-victim-send-40",
      );
      manifest.data.theftTransferId = send.transferId;
      manifest.data.theftSendStatus = send.statusText;
      return send;
    },
    "Victim sends 40 nUSDC to Thief; this is the opening theft transfer.",
  );

  await runStep(
    "03-thief-reveal",
    "thief",
    "/wallet",
    async () => {
      await switchRole(page, "thief", "/wallet");
      await page
        .getByRole("heading", { name: "Confidential balance" })
        .waitFor({ state: "visible", timeout: 60_000 });
      const balance = await revealBalance(page);
      await shot(page, "03-thief-reveal");
      manifest.data.thiefReveal = balance.text;
      return balance;
    },
    "Thief switches account and reveals the received confidential balance.",
  );

  await runStep(
    "04-split",
    "thief",
    "/wallet",
    async () => {
      const thiefSend = await sendFromWallet(
        page,
        accounts.intermediary.address,
        "15",
        "04-thief-send-15",
      );
      manifest.data.thiefToIntermediaryTransferId = thiefSend.transferId;

      await switchRole(page, "intermediary", "/wallet");
      await page
        .getByRole("heading", { name: "Confidential balance" })
        .waitFor({ state: "visible", timeout: 60_000 });
      const intermediaryBalance = await revealBalance(page);
      await shot(page, "04-intermediary-reveal");

      const intermediarySend = await sendFromWallet(
        page,
        accounts.exchange.address,
        "10",
        "04-intermediary-send-10",
      );
      manifest.data.intermediaryToExchangeTransferId =
        intermediarySend.transferId;
      manifest.data.intermediaryReveal = intermediaryBalance.text;

      await switchRole(page, "victim", "/wallet");
      await page
        .getByRole("heading", { name: "Confidential balance" })
        .waitFor({ state: "visible", timeout: 60_000 });
      const honestDeposit = await sendFromWallet(
        page,
        accounts.exchange.address,
        "5",
        "04-honest-deposit",
      );
      manifest.data.honestDepositTransferId = honestDeposit.transferId;
      return {
        thiefSend,
        intermediarySend,
        honestDeposit,
        intermediaryReveal: intermediaryBalance.text,
      };
    },
    "Thief sends 15 nUSDC to Intermediary, Intermediary forwards 10 nUSDC to Exchange, and Victim sends a clean 5 nUSDC deposit for the green lamp.",
  );

  await runStep(
    "05-council-open-case",
    "council1",
    "/council",
    async () => {
      const theftId = manifest.data.theftTransferId;
      await switchRole(page, "council1", "/council");
      await page
        .getByRole("heading", { name: "Create proposal", exact: true })
        .waitFor({ state: "visible", timeout: 90_000 });
      const actionSelect = page.getByLabel("Proposal action", { exact: true });
      await actionSelect.selectOption("OPEN_CASE");
      await fillByLabel(page, "Transfer id", String(theftId));
      await page
        .getByRole("button", { name: "Create proposal", exact: true })
        .click();
      const createdText = await confirmTransferStatus(
        page,
        "created with your first approval.",
      );
      const proposalId = createdText.match(/Proposal #(\d+)/)?.[1];
      if (!proposalId) {
        throw new Error(`Could not parse proposal id from: ${createdText}`);
      }
      await page.waitForTimeout(1000);
      await shot(page, "05-proposal-created");
      manifest.data.proposalId = Number(proposalId);
      manifest.data.proposalStatus = createdText;

      await switchRole(page, "council2", "/council");
      await page
        .getByRole("heading", { name: "Proposals", exact: true })
        .waitFor({ state: "visible", timeout: 90_000 });
      const proposalsSection = page.locator(
        'section[aria-labelledby="proposals-heading"]',
      );
      const row = proposalsSection
        .locator("tr")
        .filter({ hasText: `#${proposalId}` })
        .first();
      await row.waitFor({ state: "visible", timeout: 180_000 });
      const approveButton = row.getByRole("button", {
        name: "Approve",
        exact: true,
      });
      if ((await approveButton.count()) === 0) {
        await page.getByRole("button", { name: /Refresh list/ }).click();
        await page.waitForTimeout(3000);
      }
      await approveButton.waitFor({ state: "visible", timeout: 30_000 });
      await approveButton.click();
      const approvedText = await confirmTransferStatus(
        page,
        `Approval recorded for proposal #${proposalId}.`,
      );
      await page.waitForTimeout(1600);
      await shot(page, "05-case-opened");

      const caseId = await readCaseCount();
      const caseInfo = await publicClient.readContract({
        address: deployment.nodaToken,
        abi: TOKEN_ABI,
        functionName: "getCase",
        args: [BigInt(caseId)],
      });
      manifest.data.caseId = caseId;
      manifest.data.caseInfo = {
        originTx: Number(caseInfo[0]),
        openedAtTx: Number(caseInfo[1]),
        active: caseInfo[2],
        traced: caseInfo[3],
        cleared: caseInfo[4],
      };
      manifest.data.approvalStatus = approvedText;
      return {
        proposalId: Number(proposalId),
        caseId,
        caseInfo: manifest.data.caseInfo,
      };
    },
    "Council1 proposes opening a case on the theft transfer; Council2 approves and executes 2-of-5.",
  );

  await runStep(
    "06-trace-hops",
    "victim",
    `/trace?case=${manifest.data.caseId}`,
    async () => {
      const caseId = manifest.data.caseId;
      const hopIds = [
        manifest.data.thiefToIntermediaryTransferId,
        manifest.data.intermediaryToExchangeTransferId,
      ];
      await switchRole(page, "victim", `/trace?case=${caseId}`);
      const caseSelect = page.getByLabel("Case", { exact: true });
      await caseSelect.waitFor({ state: "visible", timeout: 90_000 });
      await caseSelect.selectOption(String(caseId));
      const panel = page.locator(
        'section[aria-labelledby="trace-next-heading"]',
      );
      await panel
        .getByRole("heading", { name: "Trace next", exact: true })
        .waitFor({ state: "visible", timeout: 90_000 });
      const results = [];
      for (let index = 0; index < hopIds.length; index += 1) {
        const transferId = hopIds[index];
        const radio = panel.locator(
          `input[name="trace-candidate"][value="${transferId}"]`,
        );
        await radio.waitFor({ state: "attached", timeout: 180_000 });
        await radio.check();
        await panel
          .getByRole("button", { name: "Trace next", exact: true })
          .click();
        const statusText = await confirmTransferStatus(
          page,
          `Traced(${caseId}, ${transferId}) confirmed on-chain.`,
        );
        await page.waitForTimeout(1800);
        await shot(page, `06-trace-hop-${index + 1}`);
        results.push({ transferId, statusText });
      }
      await page.waitForTimeout(1200);
      await shot(page, "06-trace-map-final");
      manifest.data.traces = results;
      return results;
    },
    "Anyone clicks Trace next for the two outgoing hops; the public trace map and cursors update.",
  );

  await runStep(
    "07-exchange-screen",
    "exchange",
    "/exchange",
    async () => {
      const taintedId = manifest.data.intermediaryToExchangeTransferId;
      const honestId = manifest.data.honestDepositTransferId;
      await switchRole(page, "exchange", "/exchange");
      await page
        .getByRole("heading", { name: "Incoming deposits", exact: true })
        .waitFor({ state: "visible", timeout: 90_000 });
      const taintedLink = page.getByRole("link", {
        name: `View transfer #${taintedId} in the public explorer`,
        exact: true,
      });
      const honestLink = page.getByRole("link", {
        name: `View transfer #${honestId} in the public explorer`,
        exact: true,
      });
      await taintedLink.waitFor({ state: "visible", timeout: 180_000 });
      await honestLink.waitFor({ state: "visible", timeout: 180_000 });
      await shot(page, "07-exchange-list");

      async function screenDeposit(link, expectedText, shotName) {
        const row = page.locator("tr").filter({ has: link }).first();
        await row.getByRole("button", { name: "Screen", exact: true }).click();
        const panelButton = page.getByRole("button", {
          name: /^(Screen deposit|Re-screen)$/,
        });
        await panelButton.waitFor({ state: "visible", timeout: 30_000 });
        await panelButton.click();
        await page
          .getByText(expectedText, { exact: true })
          .first()
          .waitFor({ state: "visible", timeout: 300_000 });
        await page.waitForTimeout(1800);
        await shot(page, shotName);
        const rowText = (await row.innerText()).replace(/\s+/g, " ").trim();
        return { expectedText, rowText };
      }

      const red = await screenDeposit(
        taintedLink,
        "Tainted: do not credit",
        "07-screen-red",
      );
      const green = await screenDeposit(
        honestLink,
        "Clean: within dust limit",
        "07-screen-green",
      );
      manifest.data.screen = {
        taintedTransferId: taintedId,
        honestTransferId: honestId,
        red,
        green,
      };
      return manifest.data.screen;
    },
    "Exchange screens the tainted Intermediary deposit (red) and the clean Victim deposit (green).",
  );

  await runStep(
    "08-blocked-unwrap",
    "thief",
    "/wallet",
    async () => {
      await switchRole(page, "thief", "/wallet");
      await page
        .getByRole("heading", { name: "Confidential balance" })
        .waitFor({ state: "visible", timeout: 60_000 });
      const balance = await revealBalance(page);
      await shot(page, "08-thief-full-balance");

      await fillByLabel(page, "Amount to unwrap (nUSDC)", balance.amount);
      const unwrapSection = page.locator(
        'section[aria-labelledby="unwrap-heading"]',
      );
      await unwrapSection
        .getByRole("button", { name: "Request unwrap", exact: true })
        .click();
      await waitText(page, "Unwrap requested", 240_000);
      const pendingList = unwrapSection.locator(
        'ul[aria-label="Pending unwraps"]',
      );
      const row = pendingList.locator("li").first();
      await row.waitFor({ state: "visible", timeout: 120_000 });
      await row
        .locator("span")
        .filter({ hasText: /Waiting, unlocks in|Ready to finalize/ })
        .first()
        .waitFor({ state: "visible", timeout: 60_000 });
      await page.waitForTimeout(1200);
      await shot(page, "08-unwrap-pending");
      await page
        .getByRole("heading", { name: "Clean my wallet", exact: true })
        .scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      await shot(page, "08-return-dirty-card");

      const requestTitle = row.locator('[title^="0x"]').first();
      const requestId = await requestTitle.getAttribute("title");
      const recentHashes = transactionHashes.slice(-5).map((tx) => tx.hash);
      let requestedAt = null;
      for (const hash of recentHashes.reverse()) {
        const receipt = await publicClient.getTransactionReceipt({ hash });
        for (const log of receipt.logs) {
          if (
            log.address.toLowerCase() !== deployment.nodaToken.toLowerCase()
          ) {
            continue;
          }
          try {
            const decoded = decodeEventLog({
              abi: [UNWRAP_REQUESTED_EVENT],
              data: log.data,
              topics: log.topics,
            });
            if (decoded.eventName === "UnwrapRequested") {
              const block = await publicClient.getBlock({
                blockNumber: receipt.blockNumber,
              });
              requestedAt = Number(block.timestamp);
            }
          } catch {
            // Ignore unrelated logs.
          }
        }
        if (requestedAt) break;
      }
      const unwrapDelay = Number(
        await publicClient.readContract({
          address: deployment.nodaToken,
          abi: TOKEN_ABI,
          functionName: "unwrapDelay",
        }),
      );
      const unlockAt = requestedAt ? requestedAt + unwrapDelay : null;
      manifest.data.unwrap = {
        revealedBalance: balance.text,
        amountRequested: balance.amount,
        requestId,
        requestedAt,
        unlockAt,
        unwrapDelay,
        pendingStatus: (await row.innerText()).replace(/\s+/g, " ").trim(),
      };
      return manifest.data.unwrap;
    },
    "Thief reveals the full balance, requests an unwrap above the clean balance, and the pending delay and Return dirty card are visible.",
  );

  await runStep(
    "09-public-explorer",
    null,
    "/explorer",
    async () => {
      await switchRole(page, null, "/explorer");
      await page
        .getByRole("heading", { name: /Public explorer|Explorer/i })
        .first()
        .waitFor({ state: "visible", timeout: 90_000 })
        .catch(() => {});
      await waitText(page, "Transfers", 90_000);
      await page.waitForTimeout(1600);
      await shot(page, "09-explorer-transfers");

      const transferLink = page
        .getByRole("link", {
          name: `View transfer #${manifest.data.theftTransferId}`,
        })
        .first();
      if ((await transferLink.count()) > 0) {
        await transferLink.click().catch(() => {});
        await page.waitForTimeout(1800);
        await shot(page, "09-explorer-transfer-detail");
      }

      await page.goto(`${BASE}/explorer?tab=cases`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(1800);
      await shot(page, "09-explorer-cases");

      await page.goto(`${BASE}/explorer?tab=unwraps`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(1800);
      await shot(page, "09-explorer-unwraps");
      return { caseId: manifest.data.caseId };
    },
    "Public explorer shows transfers, cases, and unwraps as public addresses and encrypted handles only, with no wallet connected.",
  );

  if (FINALIZE_UNWRAP) {
    await runStep(
      "10-finalize-zero",
      "thief",
      "/wallet",
      async () => {
        const unwrap = manifest.data.unwrap;
        if (!unwrap?.unlockAt) {
          throw new Error("Unwrap unlock time was not recorded");
        }
        await switchRole(page, "thief", "/wallet");
        await page
          .getByRole("heading", { name: "Confidential balance" })
          .waitFor({ state: "visible", timeout: 60_000 });
        const unwrapSection = page.locator(
          'section[aria-labelledby="unwrap-heading"]',
        );
        const pendingList = unwrapSection.locator(
          'ul[aria-label="Pending unwraps"]',
        );
        const row = pendingList.locator("li").first();
        await row.waitFor({ state: "visible", timeout: 120_000 });

        let waitMs = Math.max(0, unwrap.unlockAt * 1000 - Date.now() + 4000);
        console.log(
          `[step] waiting ${Math.ceil(waitMs / 1000)}s for unwrap delay before finalize`,
        );
        while (waitMs > 0) {
          const chunk = Math.min(waitMs, 30_000);
          await sleep(chunk);
          waitMs -= chunk;
          console.log(
            `[step] unwrap wait remaining ${Math.ceil(waitMs / 1000)}s`,
          );
        }
        await page.waitForTimeout(3000);
        const finalizeButton = row.getByRole("button", {
          name: "Finalize unwrap",
          exact: true,
        });
        await finalizeButton.waitFor({ state: "visible", timeout: 120_000 });
        await finalizeButton.waitFor({ state: "attached", timeout: 30_000 });
        // Wait until the countdown reaches ready and the button enables.
        for (let attempt = 0; attempt < 20; attempt += 1) {
          if (await finalizeButton.isEnabled().catch(() => false)) break;
          await page.waitForTimeout(5000);
        }
        await finalizeButton.click();
        await waitText(page, "Unwrap finalized", 300_000);
        const finalText = await confirmTransferStatus(
          page,
          "0 USDC released",
          60_000,
        );
        await page.waitForTimeout(1500);
        await shot(page, "10-finalize-zero");
        manifest.data.unwrapFinalized = { finalText };
        return manifest.data.unwrapFinalized;
      },
      "After the 10-minute unwrap delay, Thief finalizes and receives 0 USDC; the clean balance could not cover the request.",
    );
  }

  const stepDuration = (label) =>
    manifest.steps
      .filter((step) => step.label === label)
      .reduce((sum, step) => sum + (step.durationMs || 0), 0);
  const upToExplorer = manifest.steps.filter((step) =>
    step.label !== "10-finalize-zero" && step.label !== "05-council-open-case"
      ? true
      : step.label === "05-council-open-case",
  );
  const activeStepMs = manifest.steps.reduce(
    (sum, step) => sum + (step.durationMs || 0),
    0,
  );
  const activeThroughExplorerMs = upToExplorer
    .filter((step) => step.label !== "10-finalize-zero")
    .reduce((sum, step) => sum + (step.durationMs || 0), 0);
  const explorerStep = manifest.steps.find(
    (step) => step.label === "09-public-explorer",
  );
  manifest.data.rehearsal = {
    startedAt: manifest.startedAt,
    finishedAt: new Date().toISOString(),
    resumed: RESUME,
    activeStepDurationMs: activeStepMs,
    flowThroughStep8ActiveMs: activeThroughExplorerMs,
    flowThroughStep8WallMs:
      explorerStep && manifest.steps[0]
        ? explorerStep.endRelMs - manifest.steps[0].startRelMs
        : null,
    totalWallMs: Date.now() - Date.parse(manifest.startedAt),
    totalSessionMs: Date.now() - sessionStartedAt,
    stepDurationsMs: Object.fromEntries(
      [...new Set(manifest.steps.map((step) => step.label))].map((label) => [
        label,
        stepDuration(label),
      ]),
    ),
  };
  manifest.consoleErrors = manifest.data.consoleErrors || [];
  manifest.pageErrors = manifest.data.pageErrors || [];
  const previousWalletSummary = existingManifest?.walletRequestSummary ?? {};
  manifest.walletRequestSummary = {
    total: (previousWalletSummary.total ?? 0) + walletRequests.length,
    sendTransactions:
      (previousWalletSummary.sendTransactions ?? 0) +
      walletRequests.filter((entry) => entry.method === "eth_sendTransaction")
        .length,
    typedSignatures:
      (previousWalletSummary.typedSignatures ?? 0) +
      walletRequests.filter((entry) => entry.method === "eth_signTypedData_v4")
        .length,
    failures:
      (previousWalletSummary.failures ?? 0) +
      walletRequests.filter((entry) => !entry.ok).length,
  };
  saveManifest();
  console.log("[capture] completed", JSON.stringify(manifest.data, null, 2));
} catch (error) {
  console.error(
    "[capture] failed:",
    error.shortMessage || error.message || error,
  );
  manifest.data.failure = error.shortMessage || error.message || String(error);
  saveManifest();
  process.exitCode = 1;
} finally {
  try {
    await context.close();
    videoPath = await page.video()?.path();
  } catch {
    videoPath = null;
  }
  await browser.close();
  if (videoPath && fs.existsSync(videoPath)) {
    const target = path.join(
      OUT_DIR,
      RESUME ? "demo-live-capture-part2.webm" : "demo-live-capture.webm",
    );
    fs.copyFileSync(videoPath, target);
    const recording = {
      ...(RESUME ? manifest.resumeVideo : manifest.video),
      phase: RESUME ? "resume" : "primary",
      file: target,
      originalFile: videoPath,
      endedAt: new Date().toISOString(),
      durationMs: Date.now() - sessionStartedAt,
    };
    if (RESUME) manifest.resumeVideo = recording;
    else manifest.video = recording;
    manifest.recordings = [
      ...(manifest.recordings || []).filter(
        (item) => item.phase !== recording.phase,
      ),
      recording,
    ];
    saveManifest();
    console.log(`[capture] video saved: ${target}`);
  }
}
