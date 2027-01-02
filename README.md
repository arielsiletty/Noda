# Noda Ikut

<p align="center">
  <img src="assets/nodanoda.png" alt="Noda Ikut logo" width="96" height="96" />
</p>

**Confidential balances on BNB Smart Chain with encrypted taint that follows stolen funds, without revealing anyone's amounts.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Network: BNB Smart Chain Testnet 97](https://img.shields.io/badge/Network-BNB%20Smart%20Chain%20Testnet%2097-F0B90B)](https://testnet.bscscan.com/)
[![Zama FHEVM 0.14.9](https://img.shields.io/badge/Zama-FHEVM%200.14.9-FFD207)](https://docs.zama.org/protocol)
[![Next.js 16.5.3](https://img.shields.io/badge/Next.js-16.5.3-black)](https://nextjs.org/)

**Live demo:** https://noda-iota.vercel.app/

**Links:** [Contracts](#deployed-contracts) · [Demo video](https://youtu.be/dGVBlUIz_PI) · [Demo poster](#demo-video) · [Encryption matrix](#what-is-encrypted-and-who-can-decrypt-it) · [Live demo guide](#live-demo-guide) · [Security model](SECURITY.md) · [Contracts README](contracts/README.md) · [Web README](web/README.md) · [MIT License](LICENSE)

---

## Problem and solution

Confidential tokens hide balances and transfer amounts. That protects honest users, but it also helps thieves: an exchange that receives confidential funds cannot tell whether a deposit is clean or linked to stolen money without asking the sender to reveal private balances.

**Noda Ikut** adds a second encrypted number to every wallet: an encrypted **dirty balance**. When the council reports a theft, taint attaches to the stolen amount and moves with every later transfer using a deterministic dirty-first rule. Exchanges can screen a deposit and receive only a yes/no lamp: clean or tainted. Nobody, including the council, can decrypt another user's balance or dirty amount.

The project is a hackathon prototype for the BNB Privacy Hackathon (Zama track). It runs on BNB Smart Chain testnet (chain ID 97) with real Zama FHEVM operations and the real testnet relayer. It is not audited and not intended for mainnet production use yet.

## How it works

1. **Wrap:** A user wraps `USDCMock` into `NodaToken` (`nUSDC`) at a 1:1 rate. The wrapped balance starts encrypted and clean.
2. **Dirty-first transfer:** On every confidential transfer, `moved = min(amount, dirty[sender])` of taint moves first. Storing clean funds cannot dilute the taint, and receiving a small tainted transfer does not taint the recipient's entire balance.
3. **Open a case:** Two of five council members approve `OPEN_CASE` on a logged theft transfer. The contract taints the recipient's current balance up to the transfer amount and records any amount that already left as encrypted per-case debt.
4. **Trace the trail:** Anyone can act as a keeper and call `trace(caseId, txId)` on outgoing transfers from addresses already on the case trace. Tracing is strictly ordered by the public `prevOut` chain and only covers pre-open transfers. The trace map shows public addresses and links; whether taint landed on an address stays encrypted.
5. **Screen deposits:** The recipient of a transfer can call `screenTransfer(txId)` and decrypt only one encrypted boolean: whether the transfer's taint is at or below the dust threshold (`DUST = 1 nUSDC`). The exchange sees a red or green lamp, never an amount.
6. **Clean-only unwrap:** Unwrap burns only the sender's clean balance. A request above the clean balance moves zero. Valid requests wait `unwrapDelay` (600 seconds in the deployed demo) and can be placed on hold by a 2-of-5 council proposal before `finalizeUnwrap`.
7. **Return dirty to quarantine:** A wallet that received tainted funds can call `returnDirty()` to move its entire tainted portion to the quarantine address while keeping clean funds. The quarantine address has no dirty ACL, so quarantined taint cannot be unwrapped.

The table below is the PRD example with **illustrative plaintext numbers**. On chain these values are encrypted, and only authorized parties can decrypt their own values.

| Step                                 | Thief H             | Intermediary P  | Exchange          |
| ------------------------------------ | ------------------- | --------------- | ----------------- |
| H steals 1,000 and a case opens      | 1,000 (dirty 1,000) | 500 (dirty 0)   | 0                 |
| H sends 400 to P                     | 600 (dirty 600)     | 900 (dirty 400) | 0                 |
| P sends 100 to Exchange              | 600 (dirty 600)     | 800 (dirty 300) | 100 (**tainted**) |
| H tries to unwrap 600 to public USDC | rejected (0 moved)  |                 |                   |

## What is encrypted and who can decrypt it

The contract grants ACL access only where required. Public views expose ciphertext handles, not plaintexts. `FHE.allowThis` lets the contract operate on stored encrypted state; `FHE.allow` on a fresh result is used only for the explicit recipient or verifier of that result.

| Data                                                         | On-chain form                                       | Owner wallet                                                                  | Counterparty                                                                  | Exchange or verifier                              | Council                  | Keeper                   | Public or explorer                                                                               |
| ------------------------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------ |
| Addresses, timestamps, transfer ids, case and trace metadata | Public                                              | Yes                                                                           | Yes                                                                           | Yes                                               | Yes                      | Yes                      | Yes                                                                                              |
| Confidential balance                                         | `euint64`                                           | Yes, explicit `Reveal balance` with a wallet permit                           | No                                                                            | No                                                | No                       | No                       | No, public handle only                                                                           |
| Transfer amount                                              | `euint64`                                           | Sender can decrypt; UI never renders it                                       | Recipient can decrypt; UI never renders it                                    | No                                                | No                       | No                       | No, public handle only                                                                           |
| Dirty balance (exact)                                        | `euint64`                                           | Only a clean/tainted boolean through `proveClean`; never the exact amount     | No                                                                            | Only the proof boolean if chosen as verifier      | No                       | No                       | No, raw handle only                                                                              |
| Dirty amount on a transfer                                   | `euint64`                                           | No                                                                            | No exact amount; recipient gets a clean/tainted boolean from `screenTransfer` | Same as recipient; boolean only                   | No                       | No                       | No, public handle only                                                                           |
| Screening result                                             | `ebool`                                             | Recipient only after explicit `Screen deposit`                                | Not applicable                                                                | Recipient can decrypt; UI never decrypts on load  | No                       | No                       | No, `Screened` emits a ciphertext handle                                                         |
| Clean proof                                                  | `ebool`                                             | Only when the verifier is the owner; otherwise the owner does not receive ACL | No                                                                            | Chosen verifier only after explicit `Check proof` | No                       | No                       | No, `CleanProof` emits a ciphertext handle                                                       |
| Trace debt and per-case dirty attribution                    | `euint64`                                           | No                                                                            | No                                                                            | No                                                | No                       | No                       | No, raw handle only                                                                              |
| Wrap amount                                                  | Public ERC-20 transfer plus encrypted nUSDC balance | Yes                                                                           | Public underlying amount                                                      | Public underlying amount                          | Public underlying amount | Public underlying amount | Public underlying amount; resulting nUSDC balance stays encrypted                                |
| Unwrap amount                                                | Encrypted request; public final amount              | Own request; finalized amount public                                          | Finalized amount public                                                       | Finalized amount public                           | Finalized amount public  | Finalized amount public  | Pending and held requests hidden; `UnwrapFinalized.cleartextAmount` is public after finalization |
| Case and traced addresses                                    | Public events and views                             | Yes                                                                           | Yes                                                                           | Yes                                               | Yes                      | Yes                      | Yes                                                                                              |

**Nobody, including the council, can decrypt someone else's balance or dirty balance.** The only taint information an external party can obtain is a thresholded boolean from `screenTransfer`, `proveClean`, or a self-check. The full role-by-role UI audit is summarized in [SECURITY.md](SECURITY.md).

## Architecture

```mermaid
flowchart LR
    Browser["Browser: Next.js 16, wagmi, viem, Zama SDK"] -->|"encrypt input, sign user decrypt"| Relayer["Zama testnet relayer"]
    Browser -->|"public reads and transactions"| BSC["BNB Smart Chain testnet (97)"]
    Relayer --> KMS["Zama FHEVM coprocessor, ACL, threshold KMS"]
    BSC -->|"FHE operations and ACL"| KMS
    subgraph Contracts["Chain 97 contracts"]
        Noda["NodaToken (ERC-7984 wrapper + taint logic + transfer log)"]
        Council["Council (fixed 5 members, 2/5 open, 3/5 clear, 2/5 hold and release)"]
        USDC["USDCMock (6-decimal test USDC)"]
        Quarantine["Quarantine 0x000000000000000000000000000000000000dEaD"]
    end
    Noda --> USDC
    Noda --> Quarantine
    Council --> Noda
    BSC --> Contracts
```

<p align="center">
  <img src="web/public/logos/bnb-chain.svg" alt="BNB Chain" height="36" />&nbsp;&nbsp;
  <img src="web/public/logos/zama.svg" alt="Zama" height="36" />&nbsp;&nbsp;
  <img src="web/public/logos/openzeppelin.svg" alt="OpenZeppelin" height="36" />&nbsp;&nbsp;
  <img src="web/public/logos/usdc.svg" alt="USDC" height="36" />&nbsp;&nbsp;
  <img src="web/public/logos/metamask.svg" alt="MetaMask" height="36" />
</p>

**Contract responsibilities**

- `NodaToken` extends `ERC7984ERC20Wrapper` and `ZamaBscConfig`. It holds encrypted balances, encrypted dirty balances, per-case encrypted debts, the public transfer log, case metadata, cursors, screening, clean proofs, unwrap delay and council hold controls, and quarantine return.
- `Council` is a fixed five-member approval contract with no owner, admin, or mutable membership. Proposal kinds execute automatically when their fixed threshold is reached: `OPEN_CASE` 2/5, `CLEAR_CASE` 3/5, `HOLD_UNWRAP` 2/5, `RELEASE_UNWRAP` 2/5. The token is bound once by a member.
- `USDCMock` is a public 6-decimal ERC-20 used as the demo underlying token. It exposes a public faucet for testing.
- The quarantine address is an immutable public `0x...dEaD` address used as a burn-like taint sink, not a deployed contract.

**Repository layout**

```text
.
├── assets/                 # original Noda brand artwork
├── contracts/              # Hardhat 3 + FHEVM 0.14.9 Solidity workspace, tests, Ignition, scripts
│   ├── contracts/          # NodaToken.sol, Council.sol, mocks, test-only harnesses
│   ├── ignition/           # NodaModule and public parameter files
│   ├── scripts/            # deploy/export/seed helpers
│   └── test/               # invariants, scenarios, attack tests, benchmarks, deployment tests
├── web/                    # Next.js 16 app: wallet, council, trace, exchange, explorer
│   ├── public/demo/        # published demo poster
│   ├── public/logos/       # original ecosystem marks
│   ├── scripts/            # live capture and Synpress wallet setup/spec
│   └── src/                # App Router routes, features, UI components, providers, contract config
├── LICENSE                 # MIT
├── SECURITY.md             # threat model, invariants, trust assumptions, limitations
└── README.md
```

## Deployed contracts

All three contracts are deployed, wired, and verified on BNB Smart Chain testnet (chain ID 97) on BscScan and Sourcify. Deployment block is `151947286`. The compiled optimizer is enabled with `runs = 200`.

| Contract    | Address                                      | BscScan                                                                                                | Deployment transaction                                               |
| ----------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `Council`   | `0xB57E2C9E70cb3680Bd474A17f2142113C24BB0B1` | [Verified source](https://testnet.bscscan.com/address/0xB57E2C9E70cb3680Bd474A17f2142113C24BB0B1#code) | `0xa2aed0cc91fce01aecfcd96a06e4cfe57657abbad80c9aa98b21e4b8290de48d` |
| `USDCMock`  | `0x019Ec32743620792e277377df8eDD4C1e29c7d5c` | [Verified source](https://testnet.bscscan.com/address/0x019Ec32743620792e277377df8eDD4C1e29c7d5c#code) | `0xa3dd61dcc82238fa41ad46294c1ece924bafac0e9d8fe3f4c1ce524de2adcbf9` |
| `NodaToken` | `0x8AF13b345769b7BBeb642bF418c60B8FE1f23353` | [Verified source](https://testnet.bscscan.com/address/0x8AF13b345769b7BBeb642bF418c60B8FE1f23353#code) | `0x34add3bfcc730baeebcbd0c41e724eba3dadf39c9bb13d7bde00ccad10ef9935` |

Wiring: `Council.setNodaToken(NodaToken)` at block `151947313`, transaction `0x3d4ecaee40b48c50eff1026828e03e677d2ffecf153778f7d253f057f9bd2ade`.

Token parameters: name `Noda USDC`, symbol `nUSDC`, decimals `6`, rate `1`, underlying `USDCMock`, quarantine `0x000000000000000000000000000000000000dEaD`, `unwrapDelay = 600` seconds, `DUST = 1e6` (1 nUSDC). Council members are five immutable public chain 97 testnet accounts; the first member is the deployer.

## Cost and performance

HCU values are analytical v0.14 budgets checked against the local Hardhat FHEVM mock receipt walker in `contracts/test/NodaToken.benchmarks.test.ts`. Local mock gas is not BSC gas. Chain 97 gas was measured in the live U1 to U10 run with the real Zama testnet relayer. BSC testnet caps are `20,000,000` HCU per transaction and `5,000,000` HCU depth per transaction.

| Path                             | Assumption                       |             HCU budget |       Max depth | Local mock gas |                              Measured chain 97 gas |
| -------------------------------- | -------------------------------- | ---------------------: | --------------: | -------------: | -------------------------------------------------: |
| Plain ERC-7984 transfer baseline | Warm recipient                   |                586,032 |         369,000 |        979,246 |                            Not measured separately |
| Plain ERC-7984 transfer baseline | Cold recipient                   |                586,064 |         369,000 |      1,004,854 |                            Not measured separately |
| Noda wrap (mint)                 | Cold first mint                  |                217,128 |         217,032 |        619,873 |                                            370,922 |
| Noda transfer (dirty-first)      | Cold recipient and dirty handles |              1,129,128 |         588,000 |      1,493,571 | 945,886 first send; 852,644 to 920,924 later sends |
| Noda transfer (dirty-first)      | Warm handles                     |              1,129,032 |         588,000 |      1,377,657 |                                     Included above |
| `returnDirty`                    | Tainted wallet, cold quarantine  |              1,129,096 |         588,000 |      1,214,803 |                                            742,030 |
| Unwrap request                   | Clean wallet, cold dirty handle  |                952,096 |         735,032 |      1,312,146 |                                 660,359 to 677,471 |
| `finalizeUnwrap`                 | Matured and not held             |                      0 |               0 |        293,733 |           382,422 (0 payout); 400,382 (200 payout) |
| `openCase` execution             | Cold dirty and debt              |   867,064 (analytical) |         705,032 |   Not measured |              520,618 (inside approval transaction) |
| `trace`                          | Cold recipient                   | 1,410,064 (analytical) |         762,032 |   Not measured |                                 789,838 to 792,638 |
| `screenTransfer`                 | Recipient screening              |        Not benchmarked | Not benchmarked |   Not measured |                                            141,429 |
| `proveClean`                     | Self or verifier proof           |        Not benchmarked | Not benchmarked |   Not measured |                                            144,108 |
| Council propose or approve       | Plain governance                 |                      0 |               0 |   Not measured |                                  93,885 to 122,410 |

Observations from the chain 97 run:

- The heaviest implemented FHE path is the cold Noda transfer at about `1.13M` HCU, which is about `5.65%` of the `20M` per-transaction cap. The deepest path is the unwrap request at about `735k` depth, about `14.70%` of the `5M` depth cap.
- No transaction reverted because of HCU caps.
- The successful U1 to U10 verification run confirmed `27` transactions, `11,335,205` gas, `0.0011335205` tBNB in fees at a fixed `0.1 gwei` gas price, and `11` typed-data signatures. All `54` relayer API calls completed successfully. An additional intentional hold-enforcement revert used `27,126` gas.
- Encryption input proofs and relayer decryptions add wall-clock latency (roughly seconds to tens of seconds per transaction in the observed run), not only gas cost.

## Live demo guide

Hosted app: https://noda-iota.vercel.app/

The app is designed to load without requesting a wallet connection or signature. Open `/wallet` or `/exchange` only when you want to encrypt or decrypt. On public routes (`/`, `/explorer`, `/council`, `/trace`), no Zama SDK bundle is loaded and no wallet is required.

### Demo accounts

These are public chain 97 testnet addresses used by the seeded demo. Private keys, seed phrases, and wallet passwords are never stored in this repository.

| Role         | Public address                               |
| ------------ | -------------------------------------------- |
| Victim       | `0xD2c7818f0343598A80522cfD7ffe55b5ad237FC8` |
| Thief        | `0xB1aE180b292955998B8b5c72583aA837a09d4316` |
| Intermediary | `0x47019A167FC9706Cf2d45614FCB9D994C43B40B4` |
| Exchange     | `0x2872238f17979d72A0E86aA028C69D7925cD1559` |
| Council 1    | `0x6a312A03a5EAe986aA137Ec7A7434242dC4C5BC0` |
| Council 2    | `0x601280ef1e2bbe56744BBa9d327FFab3D8c88967` |

To follow the live flow with your own testnet accounts instead of the presenter accounts:

1. Create four throwaway accounts in a browser wallet and label them Victim, Thief, Intermediary, and Exchange. Never use personal accounts.
2. Switch the wallet to BNB Smart Chain testnet (chain ID 97) and fund each account with testnet BNB from a BSC testnet faucet for gas.
3. Open https://noda-iota.vercel.app/wallet, connect the wallet, and open **Demo personas** in the sidebar. Assign each connected address to its persona. Persona mappings are stored only in `localStorage` under `noda:demo-personas:v1:97`.
4. On `/wallet`, use **Get USDC** to mint test USDCMock, then approve and wrap into `nUSDC`. Reveal balances only through the explicit **Reveal balance** action.
5. If a connected wallet is not assigned to a persona, the app shows `Connected wallet is not a demo persona` and never silently assigns or signs.

### Current chain 97 state and three-minute judge path

At block `152111982`: `21` transfers logged, `4` cases, `pendingUnwrapCount = 0`. Case `#4` is the prepared judge path: origin transfer `#18` (Victim to Thief, 12 nUSDC), traced hop `#19`, untraced hop `#20` marked `isTraceable(4, 20) = true`, and clean deposit `#21` (Victim to Exchange, 3 nUSDC). Case `#1` still has transfer `#5` traceable, and transfer `#7` has no case yet.

| Step | Route                   | Persona              | Action                                                                                                             | Expected result                                                                                     |
| ---- | ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| 1    | `/trace?case=4`         | Any connected wallet | Select case `#4`, choose transfer `#20`, click **Trace next**                                                      | `Traced(4, 20) confirmed on-chain` and graph updates                                                |
| 2    | `/exchange`             | Exchange             | Open deposit `#20`, click **Screen deposit**                                                                       | Red lamp `Tainted: do not credit`                                                                   |
| 3    | `/exchange`             | Exchange             | Open deposit `#21`, click **Screen deposit**                                                                       | Green lamp `Clean: within dust limit`                                                               |
| 4    | `/wallet`               | Thief                | Click **Reveal balance**, enter the full revealed amount in **Amount to unwrap (nUSDC)**, click **Request unwrap** | Pending row with the 10 minute delay                                                                |
| 5    | `/wallet`               | Thief                | Scroll to **Clean my wallet**                                                                                      | Copy explains tainted funds can move to quarantine while clean funds stay; no dirty amount is shown |
| 6    | `/explorer?tab=unwraps` | None                 | Open without connecting a wallet                                                                                   | Finalized unwrap with `0 USDC` released, public addresses, encrypted handles only                   |

During a live judging session the presenter drives the Exchange and Thief steps with the demo accounts; the permissionless trace and public explorer steps work from any wallet or without a wallet. The full public runbook, eight-step historical script, reset guidance, troubleshooting, capture commands, and BscScan evidence are in [web/README.md](web/README.md#live-demo-runbook-and-judge-instructions). Taint is permanent and traced cases cannot be undone, so judges should use prepared transfer `#20` and deposits `#20` and `#21`, or create fresh transfers for a new run. A full reset requires redeploying and reseeding.

The first `/explorer` load scans logs from the deployment block in 5,000-block chunks and can take about 90 seconds on the public RPC. A dedicated chain 97 RPC is recommended for a sub-three-minute walkthrough.

## Demo video

<p align="center">
  <img src="web/public/demo/noda-demo-poster.png" alt="Noda Ikut demo poster: private balances, public accountability" width="720" />
</p>

**Watch the demo video:** https://youtu.be/dGVBlUIz_PI

The produced walkthrough is a **2 minute 38 second** Remotion explainer built from real chain 97 capture footage, English Fish Audio narration, synced captions, step callouts, zoom and pan, trace-map motion, and red and green screening highlights. The poster above is served by the hosted app at `/demo/noda-demo-poster.png`.

**Publication status:** the public video is published at https://youtu.be/dGVBlUIz_PI. The video master and caption sidecars are intentionally not committed to this repository. The X thread exists as an owner-reviewed draft and its public link is added here after the owner posts it.

## Run locally

Prerequisites: Node.js `>=22.23.4` with npm. Some package scripts use Node 22 features and Hardhat 3 projects are ESM-only.

### Contracts

```sh
cd contracts
npm install
npm run build
npm test
npm run typecheck
npm run lint
```

Run the local benchmark report with `npm run bench`. Start a local Hardhat FHEVM node with `npm run node`, then deploy locally in another terminal:

```sh
cd contracts
npm run deploy:noda:local
npm run smoke:local
```

See [contracts/README.md](contracts/README.md) for local accounts, parameter files, seed behavior, and test helpers.

### Web app

The web app targets the committed chain 97 deployment config by default.

```sh
cd web
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. Public routes do not require a wallet. To test a production build locally:

```sh
cd web
npm run build
npm run start
```

Set `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` in `.env.local` or in the Vercel dashboard for a reliable RPC. `NEXT_PUBLIC_EXCHANGE_ADDRESS` sets the default exchange deposit address on `/exchange`, and `NEXT_PUBLIC_CLEAN_PROOF_FRESHNESS_SECONDS` sets the display-only proof freshness window (default `600`). Every `NEXT_PUBLIC_` value is embedded in the browser bundle; never put private keys, seed phrases, or backend provider secrets there.

Run web checks with `npx prettier --check .`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. See [web/README.md](web/README.md) for route details, privacy guardrails, and live capture commands.

## Deploy to BSC testnet

Use Hardhat keystore or environment variables for deployment credentials. Never commit RPC URLs, private keys, or explorer API keys.

```sh
cd contracts
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npx hardhat keystore set ETHERSCAN_API_KEY

npm run deploy:bscTestnet
npm run export:frontend
```

Deployment parameters live in `contracts/ignition/parameters/bscTestnet.json` and contain only public addresses and numbers. The Ignition journal stays in ignored `ignition/deployments/`. Export writes the typed ABIs and `web/src/config/deployments/bscTestnet.json` with the real addresses and deployment block.

Verify source after deployment with placeholders for your addresses and constructor argument modules:

```sh
cd contracts
npx hardhat verify --network bscTestnet <USDCMock-address>
npx hardhat verify --network bscTestnet --contract contracts/Council.sol:Council \
  --constructor-args-path <council-args-module> <Council-address>
npx hardhat verify --network bscTestnet --contract contracts/NodaToken.sol:NodaToken \
  --constructor-args-path <noda-args-module> <NodaToken-address>
```

The seed script `npm run seed:bscTestnet` requires a fresh deployment (`transferCount` and `caseCount` both zero) and demo signer keys only from the environment. It is for creating a new demo deployment, never for mutating the existing seeded state. Full details are in [contracts/README.md](contracts/README.md#chain-97-deployment-verification-and-demo-seed).

## Testing

- **Contracts:** Hardhat 3 with the local FHEVM mock. The suite covers dirty-first transfer and taint conservation invariants, `dirty <= balance`, clean-only unwrap clamp and zero-burn edge cases, delayed finalize and council hold and release, unwrap attacks, `returnDirty`, quarantine, council governance and thresholds, case opening, encrypted debt ledger, trace ordering and propagation, screening, clean proofs, ACL/privacy tests, and gas and HCU benchmarks. Test-only harness contracts live under `contracts/contracts/test/` and are never production code.
- **Web:** Vitest with Testing Library covers all six routes, wallet reveal and write flows, council proposals, trace graph and keeper, exchange screening and clean proofs, public explorer, demo personas, privacy guards, route-scoped Zama providers, decryption cache reset, contract configuration guards, and security headers. Production build and browser route smoke confirm no wallet prompt on load and no Zama SDK chunk on public routes.
- **Live chain 97:** The full U1 to U10 flow was executed with four fresh accounts, real transactions, and the real Zama testnet relayer. It verified trapped unwrap payout `0`, clean unwrap payout `200 USDC` after `returnDirty`, council hold blocking finalize until release, out-of-order trace reverts, red and green screening lamps, and no HCU-cap reverts. See the evidence links in [web/README.md](web/README.md#demo-poster-video-and-evidence).
- **Known gaps:** Contract and browser tests use mocks for chain reads and some wallet flows; MetaMask Synpress fixture execution was blocked in the build sandbox by an HTTP 502 extension download, so the runnable capture uses Synpress-installed Playwright with an injected EIP-1193 bridge. Hosted end-to-end verification with a real browser wallet remains a manual owner check after deployment. There has been no external security audit.

## Security, limitations, and roadmap

See [SECURITY.md](SECURITY.md) for the full threat model, invariants, governance, trust assumptions, attack analysis, and reporting instructions. Key points:

- Not audited. Hackathon prototype on BNB Smart Chain testnet only. No real value is involved in the demo.
- Public metadata is not hidden: addresses, transfer links, timestamps, block numbers, case ids, trace cursors, proposal votes, and encrypted handle references are public. Noda hides amounts, not the existence of transactions.
- Taint is permanent in the MVP. Clearing a case is only allowed before tracing starts and does not undo already-applied taint or debt. Dirty balance is aggregated across cases on one wallet.
- Dust screening uses a fixed inclusive threshold of `1 nUSDC` (`1e6` base units). Sending many sub-threshold chunks can evade per-transfer screening; tracing still follows taint, but an exchange can be fooled by a single small transfer. Threshold policy and splitting resistance need further design.
- Council membership is immutable in the MVP. A 2/5 majority can open a case on any logged transfer, and a 3/5 majority can clear an untraced case. All proposals and votes are public on chain, and the council cannot decrypt balances or dirty amounts.
- Unwrap finalization publicly reveals the finalized amount, by design of the ERC-7984 wrapper. Pending requests are encrypted, wait 600 seconds, and can be held by a 2/5 council proposal.
- The system trusts Zama FHEVM threshold KMS and coprocessor availability, the public testnet relayer, BNB Smart Chain testnet liveness, and the public RPC. Mock contracts under `contracts/contracts/test/` are test-only.
- Transfer-and-call entry points are disabled because the inherited refund path can pull a recipient's pre-existing taint back to the sender under dirty-first rules.

Planned hardening: production council selection and rotation, taint expiry or per-case taint accounting, adjustable and stronger dust policy, case clearing semantics review, independent audit, dedicated archive RPC, and mainnet readiness work. The current milestone is a working testnet proof of the core privacy and accountability model.

## License and acknowledgments

MIT licensed. See [LICENSE](LICENSE).

Built with [Zama FHEVM](https://docs.zama.org/protocol), [OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts), [BNB Chain](https://www.bnbchain.org/), [Next.js](https://nextjs.org/), [wagmi](https://wagmi.sh/), [viem](https://viem.sh/), and [MetaMask](https://metamask.io/). Brand and ecosystem marks are used only for identification and attribution. Noda brand artwork in `assets/nodanoda.png` is unchanged.
