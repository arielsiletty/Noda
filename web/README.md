# Noda Web

Next.js App Router workspace for the Noda confidential USDC demo on BNB Smart Chain testnet (chain 97).

## Requirements

- Node.js 22 or newer (validated on `22.24.0`).
- npm 10 or newer.

## Versions

Versions are pinned to the combination selected in the Task 01 compatibility spike:

| Package                                   | Version            |
| ----------------------------------------- | ------------------ |
| `next`                                    | `16.5.3`           |
| `react`, `react-dom`                      | `19.3.1`           |
| `typescript`                              | `5.9.3`            |
| `tailwindcss`, `@tailwindcss/postcss`     | `4.3.5`            |
| `wagmi`                                   | `3.7.12`           |
| `viem`                                    | `2.58.16`          |
| `@tanstack/react-query`                   | `5.108.8`          |
| `@zama-fhe/sdk`                           | `3.10.0`           |
| `@zama-fhe/react-sdk`                     | `3.10.0`           |
| `eslint`, `eslint-config-next`            | `9.39.5`, `16.5.3` |
| `prettier`, `prettier-plugin-tailwindcss` | `3.10.3`, `0.8.1`  |
| `vitest`, `jsdom`                         | `5.1.2`, `31.3.0`  |
| `@testing-library/react`, `dom`           | `16.3.3`, `10.4.1` |

TypeScript is pinned to `5.9.3`, the latest stable release accepted by the `eslint-config-next@16.5.3` toolchain (`typescript-eslint@8.56.0` accepts TypeScript below `6.0.0`). TypeScript `7.1.2` remains in use in `contracts/` and is the version in the official Zama example, but it conflicts with the lint stack required for this workspace.

The stable `3.10.0` Zama SDK channel is used because it supports Node 22. The `4.0.0-alpha.29` channel requires Node 26; see `docs/submission/2026-12-30-fhevm-compatibility-spike.md` for the fallback plan.

## Scripts

Run commands from `web/`:

| Script      | Command              | Purpose                                 |
| ----------- | -------------------- | --------------------------------------- |
| `dev`       | `next dev`           | Start the local development server      |
| `build`     | `next build`         | Create the production build             |
| `start`     | `next start`         | Serve the production build              |
| `lint`      | `eslint .`           | Run ESLint with the Next.js flat config |
| `test`      | `vitest run`         | Run unit and component tests            |
| `typecheck` | `tsc --noEmit`       | Check strict TypeScript types           |
| `format`    | `prettier --write .` | Format source and docs                  |

## Environment

Copy `.env.example` to `.env.local` and set the BSC testnet RPC endpoint:

```bash
cp .env.example .env.local
```

`NEXT_PUBLIC_BSC_TESTNET_RPC_URL` is the only public environment variable at this stage. When unset, reads fall back to `https://bsc-testnet.bnbchain.org`, which is rate limited and suitable for a read-only demo only. Never commit `.env.local`.

## Folder structure

```text
web/
  public/logo.png        # unchanged copy of assets/logo.png
  src/
    app/                 # routes and root layout (Server Components by default)
      wallet/            # /wallet
      council/           # /council
      trace/             # /trace
      exchange/          # /exchange
      explorer/          # /explorer
    components/          # shell, navigation, and screen helpers
      ui/                # shared design-system components
    features/            # feature-specific components and hooks per screen
      demo/              # personas, PersonaProvider, switcher, hints, tests
      wallet/            # wallet overview reads, reveal state machine, faucet/wrap/send actions, tests
    config/deployments/  # generated chain 97 address JSON
    lib/                 # contract configuration, formatters, ABIs
      contracts/         # generated ABIs, typed addresses, viem client and helpers
    providers/           # client-only wagmi, React Query, and Zama providers
```

`/wallet` now renders the T8.1 wallet overview and explicit balance reveal plus the T8.2 test USDC faucet and approve-and-wrap flow and the T8.3 confidential transfer flow. The other four route pages remain honest T7.3 scaffolds until Tasks 08 to 10 replace their empty states with live contract data and actions.

## Providers and wallet connection

`src/providers/providers.tsx` is a Client Component that wraps the app in wagmi (chain 97, injected connector, `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` or the `https://bsc-testnet.bnbchain.org` fallback), React Query, and `ZamaProvider` with the `@zama-fhe/sdk/chains` BSC testnet preset and the `web()` relayer. The root layout stays a Server Component and only renders `<Providers>`. All `@zama-fhe/*` imports live inside `"use client"` files: the provider and `src/features/wallet/wallet-zama.ts`.

`src/components/connect-button.tsx` handles connect, disconnect, wrong-network detection, and switching to BNB Smart Chain Testnet (chain 97), using the shared `AddressBadge`, `Button`, `ErrorNotice`, and `StatusPill` components. The root layout mounts the application shell with the network pill, wallet control, five-route navigation, and the `PersonaSwitcher` in the `data-slot="persona-switcher"` slot. The Zama provider initialization does not request an `eth_requestAccounts` prompt on page load.

## Wallet overview and reveal

`src/features/wallet/wallet-overview.tsx` is the `"use client"` feature rendered by the `src/app/wallet/page.tsx` Server Component. It reads public token metadata and handles without a signature (`name`, `symbol`, `decimals`, `rate`, `underlying` and its symbol, USDCMock `balanceOf`, `confidentialBalanceOf`, and `confidentialTotalSupply`). The encrypted nUSDC balance stays masked with `EncryptedValue` until the user clicks `Reveal balance`; only then does the feature check `useHasPermit`, request a permit once with `useGrantPermit` if needed, and decrypt the balance handle with `useDecryptValues`. The decrypted value is formatted at render time, clears on `Hide`, and resets when the wallet address, chain ID, or token address changes.

Empty states cover a disconnected wallet, wrong network with a switch CTA, missing chain 97 deployment addresses, and the chain 31337 `Mock` state (mock contracts are not deployed in this repository yet). The chain badge shows `Live` on chain 97 and `Mock` on chain 31337. The browser must never prompt for a signature on page load.

## Faucet and wrap

`src/features/wallet/wallet-actions.tsx` renders two ruled cards below the confidential balance card:

- **Test USDC faucet** shows the public USDCMock balance and a `Get test USDC` button that calls `mint(user, 1_000 * 10^6)` with pending, success, and error states. The button stays disabled while the transaction is in flight, and the card carries the note `Testnet only. No real value.`
- **Wrap USDC** takes a decimal USDC amount (validated locally for empty, zero, negative, malformed, more-than-6-decimal, and over-balance input), computes the expected nUSDC from the on-chain `rate()`, and shows the two steps with visible status pills. When `allowance(user, token) < amount`, step 1 sends `approve(token, exactAmount)` on USDCMock; step 2 sends `wrap(user, amount)` on NodaToken. If the allowance already covers the amount, approval is skipped. `Wrap max` fills the full public balance.

Both actions go through `wallet-transactions.ts`, which asserts chain 97 before every write, uses wagmi `writeContract` and `waitForTransactionReceipt`, and refreshes the overview after completion. Wrapped balances are not decrypted on the wallet's behalf: after a successful wrap the screen replaces the stale handle, clears any revealed value, and tells the user to select `Reveal balance` for the new total. Allowance is read in `wallet-data.ts` alongside the public balance.

## Confidential transfer and incoming logs

`src/features/wallet/wallet-transfer.tsx` adds three blocks to `/wallet`:

- **Before you send** is a compact clean reminder above the send form. It suggests Prove clean to yourself or a chosen verifier before large transfers and screening incoming deposits, links to the Exchange Desk, and never blocks a transfer.
- **Send confidential transfer** is the sole write form for confidential transfers from the connected wallet only. It validates the recipient (`isAddress`, non-zero, rejects the token contract, allows and explains self-transfer) and the amount (6 decimals, rejects empty, zero, negative, malformed, more than 6 decimals, and above 64-bit values) before encryption. The taint-first rule is explained in plain English. On explicit submit it calls `useEncrypt` with an `euint64` value, then sends `confidentialTransfer(to, encryptedAmount, inputProof)` on NodaToken through direct wagmi writes with chain 97 assertions. `TxStatus` shows Encrypting, Confirming, Pending, and Confirmed or Failed. If the amount exceeds the last revealed balance, a warning explains that the chain moves 0 rather than reverting, and submit remains available. On success the form clears, receipt logs are parsed for the `Logged` transfer id only without decoding encrypted amounts, the transfer links to `/explorer?transfer=<id>` (the explorer transfer parameter lands with T10.4), and the balance card resets to prompt an explicit new reveal.
- **Incoming transfers** lists recent `Logged` events where `to` equals the connected wallet, newest first, capped at 20 entries from a 10,000-block lookback scanned in 5,000-block chunks. Each row shows the transfer id, sender, and block number with links to the explorer transfer parameter and `/exchange` for screening. Rows never show or decode amounts.

The receipt parser maps `ERC7984InvalidReceiver` errors to a friendly recipient message. `useWalletBalanceReveal` exposes the revealed raw value so the send card can pre-check against it without triggering any decryption itself; it clears on hide, account, chain, token, or handle changes.

## Design system

`src/app/globals.css` defines the paper-ledger theme tokens with Tailwind CSS 4: `#fafafa` canvas, `#ffffff` surface, `#dddddd` rule, ink and muted text, brand ink, lime accent, and semantic clean/dirty/wait status colors, plus the 12/14/16/20/28/40 type scale and 8px/4px radii. `src/app/layout.tsx` loads Public Sans for UI and IBM Plex Mono for addresses, handles, and hashes through `next/font/google`.

Shared components live in `src/components/ui/`: `Button`, `Card`, `Input`, `AddressBadge`, `HandleBadge`, `StatusPill`, `TxStatus`, `EmptyState`, `Spinner`, `ErrorNotice`, `ConfirmDialog`, `Tabs`, `TableView`, `QuorumMeter`, `Lamp`, `EncryptedValue`, and `TracePanel`. The design rules and delivery gate live in `docs/design/web-ui.md`.

`src/components/app-shell.tsx` and `src/components/main-nav.tsx` provide the top bar, skip link, active-route navigation for `/wallet`, `/council`, `/trace`, `/exchange`, and `/explorer`, and the testnet footer disclaimer. `public/logo.png` is the unchanged brand asset copied from `assets/logo.png`.

## Demo mode personas

Demo mode uses four testnet roles defined in `src/features/demo/personas.ts`:

| Persona      | Role                                                                 |
| ------------ | -------------------------------------------------------------------- |
| Victim       | Holds the opening funds and sends the first transfer to the Thief.   |
| Thief        | Receives the opening transfer and splits funds to other accounts.    |
| Intermediary | Adds hops between the Thief and the Exchange so the trail is public. |
| Exchange     | Screens incoming deposits and reviews clean proofs.                  |

`PersonaProvider` in `src/features/demo/persona-context.tsx` exposes `persona`, `address`, `setPersona`, `assignAddress`, `assignments`, `sessionKey`, and `clearAssignment`. It maps wallet addresses to personas, saves only the addresses in `localStorage` under `noda:demo-personas:v1:<chainId>`, and rejects assigning one address to two personas. No private keys or mnemonics are stored, bundled, or requested. `sessionKey` combines the connected chain ID and address so Tasks 08 to 10 can reset persona-derived private state when either changes.

The top bar shows the active persona name and address badge, and the strip below the header shows persona guidance for the current screen. `PersonaHint` tailors its guidance for each route, including the Exchange deposit flow on `/exchange`.

Demo guardrails:

- Personas can be assigned and selected only on chain 97 (BNB Smart Chain Testnet) or localhost chain 31337. On any other chain the persona dialog explains how to switch and hides assignment actions.
- The "Testnet demo, no real value" badge is visible in the shell.
- Changing the wallet account or network updates the persona indicator immediately and rotates `sessionKey`.

### Four-account demo setup

The app expects the presenter to provide four testnet accounts from their own wallet. It never creates or imports accounts for you.

1. In your browser wallet (for example MetaMask), create four new accounts used only for this demo and label them Victim, Thief, Intermediary, and Exchange. Do not use personal accounts, and never put private keys or recovery phrases in the repository, `.env` files, or the app.
2. Switch the wallet to BNB Smart Chain Testnet (chain 97) and fund each demo account with testnet BNB from a BSC testnet faucet for gas. Later screens also need test USDC on each account; use the task flows once contracts are configured.
3. Start the app with `npm run dev` or `npm run build && npm run start`, connect the wallet with an injected wallet, and open Demo personas in the top bar.
4. For each account, switch to it in the wallet, then use Assign current address beside the matching persona. If an address is already assigned, the dialog shows an error; remove its existing assignment before moving it to another persona.
5. Switch accounts in the wallet to drive the demo. The persona name, address badge, and screen hint follow the active account. Selecting a persona that is assigned to another account shows a switch prompt, and Ask wallet to switch account calls `wallet_requestPermissions` when the wallet supports it.
6. Mappings persist across reloads per chain in `localStorage`. Clear site data to reset all mappings. Removing an assignment in the dialog clears that persona immediately.

Tests cover address normalization, duplicate prevention, per-chain persistence, chain guardrails, session key rotation on account and chain changes, and the switcher dialog. Run them with `cd web && npm test`.

## Contract configuration and ABIs

All contract addresses and ABIs come from `src/lib/contracts/`; no component hardcodes an address.

- `src/config/deployments/bscTestnet.json` holds `usdcMock`, `nodaToken`, `council`, and `quarantine` for chain 97. The committed placeholder uses zero addresses until deployment.
- `scripts/sync-contracts` (run from the repository root) reads `contracts/ignition/deployments/chain-97/deployed_addresses.json`, resolves the `USDCMock`, `NodaToken`, and `Council` outputs plus the quarantine address (`--quarantine`, `QUARANTINE_ADDRESS`, a `#Quarantine` output, or `contracts/ignition/parameters/bscTestnet.json`), and writes `web/src/config/deployments/bscTestnet.json`. It fails loudly on missing or invalid addresses. `./scripts/sync-contracts --placeholder` writes the zero-address placeholder.
- `contracts/scripts/export-abis.ts` generates `src/lib/contracts/abis/nodaToken.ts`, `council.ts`, and `usdcMock.ts` from the Hardhat artifacts as `as const` ABI objects. Run `cd contracts && npm run build && npm run export:abis`; reruns produce identical files, so ABI drift is visible in git diff.
- `src/lib/contracts/addresses.ts` validates the deployment JSON, exposes `contractAddresses`, `getMissingContractKeys()`, `contractsConfigured`, and `requireContractAddress()`. `src/lib/contracts/client.ts` defines `BSC_TESTNET_ID = 97`, the shared `publicClient`, and typed `getNodaTokenContract()`, `getCouncilContract()`, and `getUsdcMockContract()` helpers. `src/lib/contracts/index.ts` is the barrel export.
- `src/components/contract-config-banner.tsx` is mounted in the application shell. When any required address is zero or invalid it renders a `Contracts not configured` banner naming the missing contracts and the sync command instead of crashing.
- `src/lib/format.ts` provides six-decimal token amount formatting and parsing, address and handle truncation, and UTC date formatting helpers.

## Security headers

`next.config.ts` sets these response headers for every route:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=63072000`

Zama's security model documents COOP and COEP as an optional performance setting: they enable `SharedArrayBuffer` for multi-threaded FHE, while the SDK falls back to single-threaded WASM when they are absent. The chosen BSC testnet relayer allows cross-origin POST requests (`access-control-allow-origin: *` on `/v2/input-proof`), and the injected wallet connector does not rely on cross-origin iframes. If a later wallet flow breaks under cross-origin isolation, remove the two headers to restore single-threaded mode; encryption still works.

No Content-Security-Policy is set in `next.config.ts`; if one is added later it needs a per-request nonce in middleware so Next.js hydration scripts can run.
