import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bscTestnet as fhevmBscTestnet, sepolia as fhevmSepolia } from "@fhevm/sdk/chains";
import { createFhevmClient, setFhevmRuntimeConfig } from "@fhevm/sdk/viem";
import { network } from "hardhat";
import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  http,
  isAddress,
  parseEther,
  parseEventLogs,
  parseUnits,
  type Account,
  type Address,
  type Chain,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type Transport,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBscTestnet, sepolia as viemSepolia } from "viem/chains";

const USDC_DECIMALS = 6;
const EXPECTED_CHAIN_ID = 97;

const contractsRoot = fileURLToPath(new URL("..", import.meta.url));
const defaultConfigPath = resolve(contractsRoot, "seed/demo-bscTestnet.json");
const defaultDeploymentDirectory = resolve(contractsRoot, "ignition/deployments/chain-97");

const usdcAbi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "mint",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "MAX_FAUCET_MINT",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const councilAbi = [
  {
    type: "function",
    name: "getMembers",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address[]" }],
  },
  {
    type: "function",
    name: "proposalStatus",
    stateMutability: "view",
    inputs: [{ name: "proposalId", type: "uint256" }],
    outputs: [
      { name: "kind", type: "uint8" },
      { name: "target", type: "uint256" },
      { name: "approvals", type: "uint256" },
      { name: "threshold", type: "uint256" },
      { name: "executed", type: "bool" },
      { name: "cancelled", type: "bool" },
      { name: "approvers", type: "address[]" },
    ],
  },
  {
    type: "function",
    name: "propose",
    stateMutability: "nonpayable",
    inputs: [
      { name: "kind", type: "uint8" },
      { name: "target", type: "uint256" },
    ],
    outputs: [{ name: "proposalId", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [{ name: "proposalId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "event",
    name: "ProposalCreated",
    inputs: [
      { name: "proposalId", type: "uint256", indexed: true },
      { name: "kind", type: "uint8", indexed: true },
      { name: "target", type: "uint256", indexed: true },
      { name: "proposer", type: "address", indexed: false },
    ],
  },
] as const;

const tokenAbi = [
  {
    type: "function",
    name: "council",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "underlying",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "quarantine",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "unwrapDelay",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "transferCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "caseCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "caseOfOriginTx",
    stateMutability: "view",
    inputs: [{ name: "originTx", type: "uint64" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "lastOut",
    stateMutability: "view",
    inputs: [{ name: "sender", type: "address" }],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "cursor",
    stateMutability: "view",
    inputs: [
      { name: "caseId", type: "uint256" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "getTransfer",
    stateMutability: "view",
    inputs: [{ name: "transferId", type: "uint64" }],
    outputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "prevOut", type: "uint64" },
      { name: "amountHandle", type: "bytes32" },
      { name: "dirtyHandle", type: "bytes32" },
    ],
  },
  {
    type: "function",
    name: "getCase",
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
    type: "function",
    name: "isTraceable",
    stateMutability: "view",
    inputs: [
      { name: "caseId", type: "uint256" },
      { name: "txId", type: "uint64" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "wrap",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "confidentialTransfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "encryptedAmount", type: "bytes32" },
      { name: "inputProof", type: "bytes" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "trace",
    stateMutability: "nonpayable",
    inputs: [
      { name: "caseId", type: "uint256" },
      { name: "txId", type: "uint64" },
    ],
    outputs: [],
  },
  {
    type: "event",
    name: "Logged",
    inputs: [
      { name: "transferId", type: "uint64", indexed: true },
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "CaseOpened",
    inputs: [
      { name: "caseId", type: "uint256", indexed: true },
      { name: "originTx", type: "uint64", indexed: true },
    ],
  },
  {
    type: "event",
    name: "Traced",
    inputs: [
      { name: "caseId", type: "uint256", indexed: true },
      { name: "txId", type: "uint64", indexed: true },
    ],
  },
] as const;

type SeedConfig = {
  accounts: {
    council1: string;
    council2: string;
    victim: string;
    thief: string;
    intermediary: string;
    exchange: string;
  };
  funding: {
    council2: string;
    victim: string;
    thief: string;
    intermediary: string;
    exchange: string;
  };
  amounts: {
    victimUsdcMint: string;
    exchangeUsdcMint: string;
    victimUsdcWrap: string;
    honestDeposit: string;
    theftTransfer: string;
    thiefToIntermediary: string;
    intermediaryToExchangeTraced: string;
    intermediaryToExchangeUntraced: string;
    secondHonestDeposit: string;
    freshTheftTransfer: string;
  };
};

type DeploymentAddresses = Record<string, string>;
type SeedWallet = WalletClient<Transport, Chain, Account>;

type TransferRecord = {
  id: string;
  label: string;
  amountUsdc: string;
  from: Address;
  to: Address;
  txHash: Hash;
  blockNumber: string;
};

type TraceRecord = {
  caseId: string;
  transferId: string;
  txHash: Hash;
  blockNumber: string;
};

type TxRecord = {
  txHash: Hash;
  blockNumber: string;
};

type SeedSummary = {
  chainId: number;
  contracts: {
    usdcMock: Address;
    council: Address;
    nodaToken: Address;
  };
  accounts: Record<string, Address>;
  funding: {
    source: string;
    transactions: Array<{ account: string; address: Address; amountTbnb: string } & TxRecord>;
  };
  mint: {
    transactions: Array<{ recipient: string; address: Address; amountUsdc: string } & TxRecord>;
  };
  wrap: {
    approveTx: TxRecord;
    wrapTx: TxRecord;
    amountUsdc: string;
  };
  transfers: TransferRecord[];
  councilCase: {
    proposalId: string;
    proposeTx: TxRecord;
    approveTx: TxRecord;
    caseId: string;
    originTransferId: string;
    openedAtTransferId: string;
  };
  traces: TraceRecord[];
  freshTheftTransfer: TransferRecord;
  liveState: {
    caseId: string;
    tracedTransferIds: string[];
    untracedEligibleTransferId: string;
    unscreenedTaintedDepositTransferId: string;
    unscreenedCleanDepositTransferIds: string[];
    freshUnopenedCaseTransferId: string;
  };
};

const usdAmount = (value: string, label: string): bigint => {
  assert.match(value, /^\d+(\.\d{1,6})?$/, `${label} must be a non-negative USDC amount`);
  const amount = parseUnits(value, USDC_DECIMALS);
  assert.ok(amount > 0n, `${label} must be greater than zero`);
  return amount;
};

const tbnbAmount = (value: string, label: string): bigint => {
  assert.match(value, /^\d+(\.\d{1,18})?$/, `${label} must be a non-negative tBNB amount`);
  const amount = parseEther(value);
  assert.ok(amount > 0n, `${label} must be greater than zero`);
  return amount;
};

const normalizedAddress = (value: unknown, label: string): Address => {
  if (typeof value !== "string" || !isAddress(value)) {
    throw new Error(`${label} must be a valid address.`);
  }
  return getAddress(value);
};

const requireAddress = (addresses: DeploymentAddresses, key: string): Address => {
  const value = addresses[key];
  assert.ok(value !== undefined && isAddress(value), `Deployment output is missing ${key}`);
  return getAddress(value);
};

const sanitizeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/https?:\/\/[^\s"'`]+/g, "<rpc-url>");
};

const readPrivateKey = (name: string): Hex => {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`Missing required signer environment variable ${name}.`);
  }
  const key = value.startsWith("0x") ? value : `0x${value}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error(`${name} must be a 32-byte hex private key.`);
  }
  return key as Hex;
};

const makeDemoWallet = (name: string, provider: Parameters<typeof custom>[0]): SeedWallet => {
  const account = privateKeyToAccount(readPrivateKey(name));
  return createWalletClient({
    account,
    chain: viemBscTestnet,
    transport: custom(provider),
  });
};

const waitForTx = async (
  publicClient: PublicClient,
  hash: Hash,
  label: string,
): Promise<TransactionReceipt> => {
  const receipt = await publicClient.waitForTransactionReceipt({
    hash,
    confirmations: 1,
    timeout: 180_000,
  });
  if (receipt.status !== "success") {
    throw new Error(`${label} transaction ${hash} reverted.`);
  }
  console.log(`  ${label}: ${hash} (block ${receipt.blockNumber})`);
  return receipt;
};

const sendTx = async (
  publicClient: PublicClient,
  wallet: SeedWallet,
  label: string,
  request: {
    address: Address;
    abi: typeof usdcAbi | typeof councilAbi | typeof tokenAbi;
    functionName: string;
    args?: readonly unknown[];
  },
): Promise<{ hash: Hash; receipt: TransactionReceipt }> => {
  const hash = await wallet.writeContract({
    address: request.address,
    abi: request.abi,
    functionName: request.functionName,
    args: request.args,
    account: wallet.account,
    chain: viemBscTestnet,
  } as never);
  const receipt = await waitForTx(publicClient, hash, label);
  return { hash, receipt };
};

const txRecord = (hash: Hash, receipt: TransactionReceipt): TxRecord => ({
  txHash: hash,
  blockNumber: receipt.blockNumber.toString(),
});

async function main(): Promise<void> {
  const configPath = process.env.SEED_CONFIG ? resolve(process.env.SEED_CONFIG) : defaultConfigPath;
  const deploymentDirectory = process.env.NODA_DEPLOYMENT_DIR
    ? resolve(process.env.NODA_DEPLOYMENT_DIR)
    : defaultDeploymentDirectory;
  const deploymentFile = resolve(deploymentDirectory, "deployed_addresses.json");
  const stateFile = process.env.SEED_STATE_FILE
    ? resolve(process.env.SEED_STATE_FILE)
    : resolve(deploymentDirectory, "seed-state.json");

  const config = JSON.parse(await readFile(configPath, "utf8")) as SeedConfig;
  const addresses = JSON.parse(await readFile(deploymentFile, "utf8")) as DeploymentAddresses;

  const accountSpec = {
    council1: normalizedAddress(config.accounts.council1, "accounts.council1"),
    council2: normalizedAddress(config.accounts.council2, "accounts.council2"),
    victim: normalizedAddress(config.accounts.victim, "accounts.victim"),
    thief: normalizedAddress(config.accounts.thief, "accounts.thief"),
    intermediary: normalizedAddress(config.accounts.intermediary, "accounts.intermediary"),
    exchange: normalizedAddress(config.accounts.exchange, "accounts.exchange"),
  };
  assert.equal(
    new Set(Object.values(accountSpec).map((address) => address.toLowerCase())).size,
    Object.keys(accountSpec).length,
    "Seed accounts must be distinct addresses",
  );

  const usdcMock = requireAddress(addresses, "NodaModule#USDCMock");
  const council = requireAddress(addresses, "NodaModule#Council");
  const nodaToken = requireAddress(addresses, "NodaModule#NodaToken");

  const connection = await network.create("bscTestnet");
  try {
    const publicClient = (await connection.viem.getPublicClient()) as PublicClient;
    const chainId = await publicClient.getChainId();
    assert.equal(chainId, EXPECTED_CHAIN_ID, "Seed script must run on BNB Smart Chain testnet");

    const [walletClients, members, tokenCouncil, tokenUnderlying] = await Promise.all([
      connection.viem.getWalletClients(),
      publicClient.readContract({
        address: council,
        abi: councilAbi,
        functionName: "getMembers",
      }),
      publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "council",
      }),
      publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "underlying",
      }),
    ]);
    const council1Wallet = walletClients[0];
    assert.ok(council1Wallet?.account, "Hardhat network config must provide the deployer account");
    const deployerWallet = council1Wallet as unknown as SeedWallet;
    const deployerAddress = getAddress(deployerWallet.account.address);
    assert.equal(
      deployerAddress,
      accountSpec.council1,
      "Deployer account must match accounts.council1",
    );
    assert.equal(
      getAddress(tokenCouncil),
      council,
      "NodaToken council must match the deployed Council",
    );
    assert.equal(getAddress(tokenUnderlying), usdcMock, "NodaToken underlying must match USDCMock");
    const memberSet = new Set(members.map((member) => getAddress(member).toLowerCase()));
    assert.ok(
      memberSet.has(accountSpec.council1.toLowerCase()),
      "council1 is not a council member",
    );
    assert.ok(
      memberSet.has(accountSpec.council2.toLowerCase()),
      "council2 is not a council member",
    );

    const [transferCount, caseCount] = await Promise.all([
      publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "transferCount",
      }),
      publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "caseCount",
      }),
    ]);
    assert.equal(transferCount, 0n, "Seed requires a fresh token state (transferCount must be 0)");
    assert.equal(caseCount, 0n, "Seed requires a fresh token state (caseCount must be 0)");

    const council2Wallet = makeDemoWallet("DEMO_COUNCIL_2_PRIVATE_KEY", connection.provider);
    const victimWallet = makeDemoWallet("DEMO_VICTIM_PRIVATE_KEY", connection.provider);
    const thiefWallet = makeDemoWallet("DEMO_THIEF_PRIVATE_KEY", connection.provider);
    const intermediaryWallet = makeDemoWallet("DEMO_INTERMEDIARY_PRIVATE_KEY", connection.provider);
    const exchangeAccount = privateKeyToAccount(readPrivateKey("DEMO_EXCHANGE_PRIVATE_KEY"));
    assert.equal(getAddress(council2Wallet.account.address), accountSpec.council2);
    assert.equal(getAddress(victimWallet.account.address), accountSpec.victim);
    assert.equal(getAddress(thiefWallet.account.address), accountSpec.thief);
    assert.equal(getAddress(intermediaryWallet.account.address), accountSpec.intermediary);
    assert.equal(getAddress(exchangeAccount.address), accountSpec.exchange);

    setFhevmRuntimeConfig({});
    const sepoliaClient = createPublicClient({ chain: viemSepolia, transport: http() });
    const fhevmClient = createFhevmClient({
      publicClient,
      chain: fhevmBscTestnet,
      options: { keyVerification: { chain: fhevmSepolia, client: sepoliaClient } },
    });
    await fhevmClient.ready;

    console.log("1. Funding demo accounts from deployer");
    const fundingTransactions: SeedSummary["funding"]["transactions"] = [];
    const fundingPlan = [
      { key: "council2", address: accountSpec.council2 },
      { key: "victim", address: accountSpec.victim },
      { key: "thief", address: accountSpec.thief },
      { key: "intermediary", address: accountSpec.intermediary },
      { key: "exchange", address: accountSpec.exchange },
    ] as const;
    let totalFundingNeeded = 0n;
    for (const plan of fundingPlan) {
      const target = tbnbAmount(config.funding[plan.key], `funding.${plan.key}`);
      const current = await publicClient.getBalance({ address: plan.address });
      if (current < target) {
        totalFundingNeeded += target - current;
      }
    }
    const deployerBalance = await publicClient.getBalance({ address: deployerAddress });
    assert.ok(
      deployerBalance > totalFundingNeeded,
      "Deployer tBNB balance is too low to fund the seed accounts",
    );
    for (const plan of fundingPlan) {
      const target = tbnbAmount(config.funding[plan.key], `funding.${plan.key}`);
      const current = await publicClient.getBalance({ address: plan.address });
      if (current >= target) {
        console.log(`  ${plan.key} already funded; skipping`);
        continue;
      }
      const value = target - current;
      const hash = await deployerWallet.sendTransaction({
        to: plan.address,
        value,
        account: deployerWallet.account,
        chain: viemBscTestnet,
      });
      const receipt = await waitForTx(publicClient, hash, `fund ${plan.key}`);
      fundingTransactions.push({
        account: plan.key,
        address: plan.address,
        amountTbnb: config.funding[plan.key],
        ...txRecord(hash, receipt),
      });
    }

    console.log("2. Minting USDCMock through the public faucet");
    const mintTransactions: SeedSummary["mint"]["transactions"] = [];
    const faucetCap = await publicClient.readContract({
      address: usdcMock,
      abi: usdcAbi,
      functionName: "MAX_FAUCET_MINT",
    });
    const mintPlan = [
      {
        key: "victim" as const,
        address: accountSpec.victim,
        value: config.amounts.victimUsdcMint,
      },
      {
        key: "exchange" as const,
        address: accountSpec.exchange,
        value: config.amounts.exchangeUsdcMint,
      },
    ];
    for (const plan of mintPlan) {
      const amount = usdAmount(plan.value, `amounts.${plan.key}UsdcMint`);
      assert.ok(amount <= faucetCap, `${plan.key} mint amount exceeds USDCMock faucet cap`);
      const { hash, receipt } = await sendTx(
        publicClient,
        deployerWallet,
        `mint ${plan.key} USDC`,
        {
          address: usdcMock,
          abi: usdcAbi,
          functionName: "mint",
          args: [plan.address, amount],
        },
      );
      mintTransactions.push({
        recipient: plan.key,
        address: plan.address,
        amountUsdc: plan.value,
        ...txRecord(hash, receipt),
      });
    }

    console.log("3. Approving and wrapping USDCMock from Victim");
    const wrapAmount = usdAmount(config.amounts.victimUsdcWrap, "amounts.victimUsdcWrap");
    const wrapApprove = await sendTx(publicClient, victimWallet, "approve USDCMock", {
      address: usdcMock,
      abi: usdcAbi,
      functionName: "approve",
      args: [nodaToken, wrapAmount],
    });
    const wrap = await sendTx(publicClient, victimWallet, "wrap nUSDC", {
      address: nodaToken,
      abi: tokenAbi,
      functionName: "wrap",
      args: [accountSpec.victim, wrapAmount],
    });

    console.log("4. Creating pre-case transfers");
    const transfers: TransferRecord[] = [];
    const expectedTransferSequence = [
      {
        label: "honestDeposit",
        amountKey: "honestDeposit",
        fromWallet: victimWallet,
        from: accountSpec.victim,
        to: accountSpec.exchange,
      },
      {
        label: "theftTransfer",
        amountKey: "theftTransfer",
        fromWallet: victimWallet,
        from: accountSpec.victim,
        to: accountSpec.thief,
      },
      {
        label: "thiefToIntermediary",
        amountKey: "thiefToIntermediary",
        fromWallet: thiefWallet,
        from: accountSpec.thief,
        to: accountSpec.intermediary,
      },
      {
        label: "intermediaryToExchangeTraced",
        amountKey: "intermediaryToExchangeTraced",
        fromWallet: intermediaryWallet,
        from: accountSpec.intermediary,
        to: accountSpec.exchange,
      },
      {
        label: "intermediaryToExchangeUntraced",
        amountKey: "intermediaryToExchangeUntraced",
        fromWallet: intermediaryWallet,
        from: accountSpec.intermediary,
        to: accountSpec.exchange,
      },
      {
        label: "secondHonestDeposit",
        amountKey: "secondHonestDeposit",
        fromWallet: victimWallet,
        from: accountSpec.victim,
        to: accountSpec.exchange,
      },
    ] as const;

    const confidentialTransfer = async (
      parameters: {
        label: string;
        amountKey: keyof SeedConfig["amounts"];
        fromWallet: SeedWallet;
        from: Address;
        to: Address;
      },
      expectedTransferId: bigint,
    ): Promise<TransferRecord> => {
      const amountUsdc = config.amounts[parameters.amountKey];
      const amount = usdAmount(amountUsdc, `amounts.${parameters.amountKey}`);
      const encrypted = await fhevmClient.encryptValue({
        value: { type: "uint64", value: amount },
        contractAddress: nodaToken,
        userAddress: parameters.from,
      });
      const { hash, receipt } = await sendTx(
        publicClient,
        parameters.fromWallet,
        `transfer ${parameters.label}`,
        {
          address: nodaToken,
          abi: tokenAbi,
          functionName: "confidentialTransfer",
          args: [parameters.to, encrypted.encryptedValue as Hex, encrypted.inputProof],
        },
      );
      const loggedEvents = parseEventLogs({
        abi: tokenAbi,
        eventName: "Logged",
        logs: receipt.logs,
      });
      assert.equal(loggedEvents.length, 1, `${parameters.label} must emit one Logged event`);
      const logged = loggedEvents[0];
      assert.ok(logged !== undefined, `${parameters.label} Logged event is missing`);
      assert.equal(logged.args.transferId, expectedTransferId);
      assert.equal(getAddress(logged.args.from), parameters.from);
      assert.equal(getAddress(logged.args.to), parameters.to);
      console.log(`  logged transfer #${logged.args.transferId} (${parameters.label})`);
      return {
        id: logged.args.transferId.toString(),
        label: parameters.label,
        amountUsdc,
        from: parameters.from,
        to: parameters.to,
        ...txRecord(hash, receipt),
      };
    };

    for (let index = 0; index < expectedTransferSequence.length; index += 1) {
      const transfer = expectedTransferSequence[index];
      assert.ok(transfer !== undefined);
      transfers.push(await confidentialTransfer(transfer, BigInt(index + 1)));
    }

    console.log("5. Opening case on theft transfer #2 via 2-of-5 council approval");
    const originTx = 2n;
    const propose = await sendTx(publicClient, deployerWallet, "propose OPEN_CASE", {
      address: council,
      abi: councilAbi,
      functionName: "propose",
      args: [0, originTx],
    });
    const createdEvents = parseEventLogs({
      abi: councilAbi,
      eventName: "ProposalCreated",
      logs: propose.receipt.logs,
    });
    assert.equal(createdEvents.length, 1, "OPEN_CASE proposal must emit ProposalCreated");
    const proposalId = createdEvents[0]?.args.proposalId;
    assert.ok(proposalId !== undefined, "Proposal id is missing");
    console.log(`  proposal #${proposalId} created`);
    const caseApprove = await sendTx(publicClient, council2Wallet, "approve OPEN_CASE", {
      address: council,
      abi: councilAbi,
      functionName: "approve",
      args: [proposalId],
    });
    const openedEvents = parseEventLogs({
      abi: tokenAbi,
      eventName: "CaseOpened",
      logs: caseApprove.receipt.logs,
    });
    assert.equal(openedEvents.length, 1, "Case approval must emit CaseOpened");
    const caseId = openedEvents[0]?.args.caseId;
    assert.ok(caseId !== undefined, "Case id is missing");
    assert.equal(openedEvents[0]?.args.originTx, originTx);
    const proposalStatus = await publicClient.readContract({
      address: council,
      abi: councilAbi,
      functionName: "proposalStatus",
      args: [proposalId],
    });
    assert.equal(proposalStatus[4], true, "OPEN_CASE proposal must be executed");
    console.log(`  case #${caseId} opened on transfer #${originTx}`);

    console.log("6. Tracing transfers #3 and #4, leaving #5 for the live demo");
    const traces: TraceRecord[] = [];
    for (const txId of [3n, 4n]) {
      const traceable = await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "isTraceable",
        args: [caseId, txId],
      });
      assert.equal(traceable, true, `Transfer #${txId} must be traceable before tracing`);
      const trace = await sendTx(publicClient, deployerWallet, `trace transfer #${txId}`, {
        address: nodaToken,
        abi: tokenAbi,
        functionName: "trace",
        args: [caseId, txId],
      });
      const tracedEvents = parseEventLogs({
        abi: tokenAbi,
        eventName: "Traced",
        logs: trace.receipt.logs,
      });
      assert.equal(tracedEvents.length, 1, `Trace #${txId} must emit Traced`);
      assert.equal(tracedEvents[0]?.args.caseId, caseId);
      assert.equal(tracedEvents[0]?.args.txId, txId);
      traces.push({
        caseId: caseId.toString(),
        transferId: txId.toString(),
        ...txRecord(trace.hash, trace.receipt),
      });
    }

    console.log("7. Creating fresh unopened theft transfer #7");
    const freshTheftTransfer = await confidentialTransfer(
      {
        label: "freshTheftTransfer",
        amountKey: "freshTheftTransfer",
        fromWallet: victimWallet,
        from: accountSpec.victim,
        to: accountSpec.thief,
      },
      7n,
    );

    console.log("8. Verifying final public seed state");
    const finalTransferCount = await publicClient.readContract({
      address: nodaToken,
      abi: tokenAbi,
      functionName: "transferCount",
    });
    const finalCaseCount = await publicClient.readContract({
      address: nodaToken,
      abi: tokenAbi,
      functionName: "caseCount",
    });
    assert.equal(finalTransferCount, 7n);
    assert.equal(finalCaseCount, 1n);
    const caseData = await publicClient.readContract({
      address: nodaToken,
      abi: tokenAbi,
      functionName: "getCase",
      args: [caseId],
    });
    assert.equal(caseData[0], 2n, "Case origin must be theft transfer #2");
    assert.equal(caseData[1], 6n, "Case openedAtTx must snapshot transferCount 6");
    assert.equal(caseData[2], true, "Case must be active");
    assert.equal(caseData[3], true, "Case must be traced");

    const expectedTransfers = [
      { id: 1n, from: accountSpec.victim, to: accountSpec.exchange, prevOut: 0n },
      { id: 2n, from: accountSpec.victim, to: accountSpec.thief, prevOut: 1n },
      { id: 3n, from: accountSpec.thief, to: accountSpec.intermediary, prevOut: 0n },
      { id: 4n, from: accountSpec.intermediary, to: accountSpec.exchange, prevOut: 0n },
      { id: 5n, from: accountSpec.intermediary, to: accountSpec.exchange, prevOut: 4n },
      { id: 6n, from: accountSpec.victim, to: accountSpec.exchange, prevOut: 2n },
      { id: 7n, from: accountSpec.victim, to: accountSpec.thief, prevOut: 6n },
    ];
    for (const expected of expectedTransfers) {
      const transferRecord = await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "getTransfer",
        args: [expected.id],
      });
      assert.equal(getAddress(transferRecord[0]), expected.from);
      assert.equal(getAddress(transferRecord[1]), expected.to);
      assert.equal(transferRecord[2], expected.prevOut);
    }

    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "caseOfOriginTx",
        args: [2n],
      }),
      caseId,
    );
    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "caseOfOriginTx",
        args: [7n],
      }),
      0n,
    );
    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "cursor",
        args: [caseId, accountSpec.thief],
      }),
      3n,
    );
    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "cursor",
        args: [caseId, accountSpec.intermediary],
      }),
      4n,
    );
    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "isTraceable",
        args: [caseId, 5n],
      }),
      true,
      "Transfer #5 must remain traceable for the live demo",
    );
    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "isTraceable",
        args: [caseId, 4n],
      }),
      false,
      "Transfer #4 must already be traced",
    );
    assert.equal(
      await publicClient.readContract({
        address: nodaToken,
        abi: tokenAbi,
        functionName: "isTraceable",
        args: [caseId, 7n],
      }),
      false,
      "Transfer #7 must be after the case opening snapshot",
    );

    const victimUsdcBalance = await publicClient.readContract({
      address: usdcMock,
      abi: usdcAbi,
      functionName: "balanceOf",
      args: [accountSpec.victim],
    });
    const exchangeUsdcBalance = await publicClient.readContract({
      address: usdcMock,
      abi: usdcAbi,
      functionName: "balanceOf",
      args: [accountSpec.exchange],
    });
    assert.equal(victimUsdcBalance, parseUnits("400", USDC_DECIMALS));
    assert.equal(exchangeUsdcBalance, parseUnits("1000", USDC_DECIMALS));

    const summary: SeedSummary = {
      chainId,
      contracts: { usdcMock, council, nodaToken },
      accounts: accountSpec,
      funding: { source: "deployer transfer", transactions: fundingTransactions },
      mint: { transactions: mintTransactions },
      wrap: {
        approveTx: txRecord(wrapApprove.hash, wrapApprove.receipt),
        wrapTx: txRecord(wrap.hash, wrap.receipt),
        amountUsdc: config.amounts.victimUsdcWrap,
      },
      transfers,
      councilCase: {
        proposalId: proposalId.toString(),
        proposeTx: txRecord(propose.hash, propose.receipt),
        approveTx: txRecord(caseApprove.hash, caseApprove.receipt),
        caseId: caseId.toString(),
        originTransferId: originTx.toString(),
        openedAtTransferId: caseData[1].toString(),
      },
      traces,
      freshTheftTransfer,
      liveState: {
        caseId: caseId.toString(),
        tracedTransferIds: ["3", "4"],
        untracedEligibleTransferId: "5",
        unscreenedTaintedDepositTransferId: "4",
        unscreenedCleanDepositTransferIds: ["1", "6"],
        freshUnopenedCaseTransferId: "7",
      },
    };

    await writeFile(stateFile, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    console.log(`Seed complete. State written to ${stateFile}`);
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await connection.close();
  }
}

const flushOutput = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 50);
  });

main()
  .then(async () => {
    await flushOutput();
    process.exit(0);
  })
  .catch(async (error: unknown) => {
    console.error(`Seed failed: ${sanitizeError(error)}`);
    await flushOutput();
    process.exit(1);
  });
