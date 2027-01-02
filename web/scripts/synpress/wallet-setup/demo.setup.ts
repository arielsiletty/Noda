import { defineWalletSetup } from "@synthetixio/synpress";
import { MetaMask } from "@synthetixio/synpress/playwright";
import { loadDemoEnv, requireEnv } from "../load-env";

const env = loadDemoEnv();
const password = requireEnv(
  env,
  "SYNPRESS_WALLET_PASSWORD",
  "Set a local MetaMask password for the Synpress wallet cache.",
);
const seedPhrase = requireEnv(
  env,
  "SYNPRESS_WALLET_SEED_PHRASE",
  "Set a local 12-word mnemonic used only to bootstrap the throwaway Synpress wallet cache. The demo roles are imported from the private keys below.",
);
const accountKeys = [
  [
    "Victim",
    requireEnv(
      env,
      "DEMO_VICTIM_PRIVATE_KEY",
      "The victim demo signer is required for the live Synpress flow.",
    ),
  ],
  [
    "Thief",
    requireEnv(
      env,
      "DEMO_THIEF_PRIVATE_KEY",
      "The thief demo signer is required for the live Synpress flow.",
    ),
  ],
  [
    "Intermediary",
    requireEnv(
      env,
      "DEMO_INTERMEDIARY_PRIVATE_KEY",
      "The intermediary demo signer is required for the live Synpress flow.",
    ),
  ],
  [
    "Exchange",
    requireEnv(
      env,
      "DEMO_EXCHANGE_PRIVATE_KEY",
      "The exchange demo signer is required for the live Synpress flow.",
    ),
  ],
  [
    "Council1",
    requireEnv(
      env,
      "PRIVATE_KEY_CAST",
      "The council member 1 signer is required for the live Synpress flow.",
    ),
  ],
  [
    "Council2",
    requireEnv(
      env,
      "DEMO_COUNCIL_2_PRIVATE_KEY",
      "The council member 2 signer is required for the live Synpress flow.",
    ),
  ],
];

// prettier-ignore
export default defineWalletSetup(
  password,
  async (context, walletPage) => {
    const metamask = new MetaMask(context as never, walletPage as never, password);
    await metamask.importWallet(seedPhrase);
    await metamask.importWalletFromPrivateKey(accountKeys[0][1]);
    await metamask.renameAccount("Account 2", accountKeys[0][0]);
    await metamask.importWalletFromPrivateKey(accountKeys[1][1]);
    await metamask.renameAccount("Account 3", accountKeys[1][0]);
    await metamask.importWalletFromPrivateKey(accountKeys[2][1]);
    await metamask.renameAccount("Account 4", accountKeys[2][0]);
    await metamask.importWalletFromPrivateKey(accountKeys[3][1]);
    await metamask.renameAccount("Account 5", accountKeys[3][0]);
    await metamask.importWalletFromPrivateKey(accountKeys[4][1]);
    await metamask.renameAccount("Account 6", accountKeys[4][0]);
    await metamask.importWalletFromPrivateKey(accountKeys[5][1]);
    await metamask.renameAccount("Account 7", accountKeys[5][0]);
  }
);
