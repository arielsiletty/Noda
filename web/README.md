# Noda Web

Next.js App Router workspace for the Noda confidential USDC demo on BNB Smart Chain testnet (chain 97).

Hosted app: https://noda-iota.vercel.app/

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
| `geist`                                   | `1.10.0`           |
| `lucide-react`                            | `0.468.0`          |
| `eslint`, `eslint-config-next`            | `9.39.5`, `16.5.3` |
| `prettier`, `prettier-plugin-tailwindcss` | `3.10.3`, `0.8.1`  |
| `vitest`, `jsdom`                         | `5.1.2`, `31.3.0`  |
| `@testing-library/react`, `dom`           | `16.3.3`, `10.4.1` |
| `@playwright/test`                        | `1.66.1`           |
| `@synthetixio/synpress`                   | `4.1.2`            |

TypeScript is pinned to `5.9.3`, the latest stable release accepted by the `eslint-config-next@16.5.3` toolchain (`typescript-eslint@8.56.0` accepts TypeScript below `6.0.0`). TypeScript `7.1.2` remains in use in `contracts/` and is the version in the official Zama example, but it conflicts with the lint stack required for this workspace.

The stable `3.10.0` Zama SDK channel is used because it supports Node 22. The `4.0.0-alpha.29` prerelease channel requires Node 26.

## Scripts

Run commands from `web/`:

| Script                | Command                                                                   | Purpose                                                          |
| --------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `dev`                 | `next dev`                                                                | Start the local development server                               |
| `build`               | `next build`                                                              | Create the production build                                      |
| `start`               | `next start`                                                              | Serve the production build                                       |
| `lint`                | `eslint .`                                                                | Run ESLint with the Next.js flat config                          |
| `test`                | `vitest run`                                                              | Run unit and component tests                                     |
| `typecheck`           | `tsc --noEmit`                                                            | Check strict TypeScript types                                    |
| `format`              | `prettier --write .`                                                      | Format source and docs                                           |
| `demo:capture`        | `node scripts/demo-capture.mjs`                                           | Run the timed live 8-step capture with screenshots and video     |
| `demo:capture:resume` | `node scripts/demo-capture.mjs --resume`                                  | Resume the live capture after the last completed step            |
| `demo:synpress:cache` | `synpress -f scripts/synpress/wallet-setup`                               | Build the cached MetaMask wallet from ignored `.env` credentials |
| `demo:synpress`       | `playwright test --config scripts/synpress/playwright.synpress.config.ts` | Run the 8-step Synpress MetaMask capture                         |

## Environment

Copy `.env.example` to `.env.local` and set the BSC testnet RPC endpoint:

```bash
cp .env.example .env.local
```

`NEXT_PUBLIC_BSC_TESTNET_RPC_URL` configures reads. When unset, reads fall back to `https://bsc-testnet-rpc.publicnode.com`, which is rate limited and suitable for a read-only demo only. `NEXT_PUBLIC_EXCHANGE_ADDRESS` optionally sets the default `/exchange` deposit address when the connected wallet is not assigned the Exchange persona in demo mode. The example value is the public Exchange demo account from the chain 97 seed. `NEXT_PUBLIC_CLEAN_PROOF_FRESHNESS_SECONDS` sets the display-only clean proof freshness window in seconds and defaults to `600` when unset or invalid. Never commit `.env.local`.

The automated capture and Synpress wallet setup read local demo signer keys and a MetaMask cache password from the ignored root `.env` (`DEMO_VICTIM_PRIVATE_KEY`, `DEMO_THIEF_PRIVATE_KEY`, `DEMO_INTERMEDIARY_PRIVATE_KEY`, `DEMO_EXCHANGE_PRIVATE_KEY`, `PRIVATE_KEY_CAST`, `DEMO_COUNCIL_2_PRIVATE_KEY`, `SYNPRESS_WALLET_PASSWORD`, `SYNPRESS_WALLET_SEED_PHRASE`). Root `.env.example` lists placeholders only. No script logs or writes these values to artifacts, and none are needed to run or judge the web app.

## Hosting

The web app deploys with Vercel Git integration. No Vercel CLI, access token, or `vercel build` step is needed.

1. Import this repository in Vercel and set the project root directory to `web`.
2. Use the Next.js framework preset and Node.js 22.x, with production branch `main`, install command default, and build command `npm run build`.
3. Set production environment variables in Vercel Project Settings, not in the repository:
   - `NEXT_PUBLIC_BSC_TESTNET_RPC_URL`: public chain 97 RPC endpoint. Leaving it unset uses the rate-limited public fallback.
   - `NEXT_PUBLIC_EXCHANGE_ADDRESS`: optional default exchange address. For the chain 97 seed, use `0x2872238f17979d72A0E86aA028C69D7925cD1559`.
   - `NEXT_PUBLIC_CLEAN_PROOF_FRESHNESS_SECONDS`: optional, defaults to `600`.
4. Push to `main`. Vercel builds and deploys automatically, and the default `*.vercel.app` URL serves HTTPS.
5. `web/public/demo/noda-demo-poster.png` ships as a static asset and is served at `/demo/noda-demo-poster.png`. The rendered video master and caption sidecars are intentionally kept outside the repository; the public video is published at https://youtu.be/dGVBlUIz_PI. The poster contains no secrets.

Every `NEXT_PUBLIC_` value is embedded in the browser bundle. Do not place private keys, seed phrases, deployer or council credentials, or backend provider secrets in Vercel environment variables. The Vercel project only needs public configuration. If `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` embeds a provider key, treat that key as public and rate limited.

`next.config.ts` ships COOP and COEP headers for multi-threaded Zama WASM and the other security headers listed below. Verify them on the production URL. If a wallet flow breaks under cross-origin isolation, remove only COOP and COEP and keep the remaining headers.

The footer shows `Network: BNB Smart Chain (97)` and links configured `USDCMock`, `NodaToken`, and `Council` addresses to BscScan. Zero or invalid addresses are omitted from the footer while the contracts-not-configured banner explains what is missing.

## Folder structure

```text
web/
  public/nodanoda.png    # unchanged copy of assets/nodanoda.png
  public/logos/          # original BNB Chain, Zama, USDC, OpenZeppelin, MetaMask marks
  public/demo/           # published demo poster (served at /demo/noda-demo-poster.png)
  scripts/
    demo-capture.mjs     # live 8-step Playwright capture and timed rehearsal
    synpress/            # Synpress wallet setup, spec, config, and env loader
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
      council/           # council proposal reads, event scans, write helpers, room UI, tests
      demo/              # personas, PersonaProvider, switcher, hints, tests
      exchange/          # exchange address resolution, deposit scan, dust threshold, desk UI, tests
      explorer/          # public explorer reads, event scans, ledger UI, tests
      trace/             # public trace graph, case reads, keeper action, tests
      wallet/            # wallet overview reads, reveal state machine, faucet/wrap/send/unwrap/return-dirty/prove-clean actions, tests
    config/deployments/  # generated chain 97 address JSON
    lib/                 # contract configuration, formatters, ABIs
      chain/             # shared chunked event scan and log ordering helpers
      contracts/         # generated ABIs, typed addresses, viem client and helpers
    providers/           # client-only wagmi, React Query, decryption cache reset, and route-scoped Zama providers
```

`/wallet` renders the T8.1 wallet overview and explicit balance reveal plus the T8.2 USDC faucet and approve-and-wrap flow, the T8.3 confidential transfer flow, the T8.4 delayed unwrap flow, the T8.5 return-dirty flow, and the T8.6 prove-clean flow. `/council` renders the T9.1 proposal and approval dashboard plus the T9.2 public transfer feed, one-click open-case action, and case summary. `/trace` renders the T9.3 public trace map graph, the T9.4 keeper action, and the list view. `/exchange` renders the T10.1 incoming deposit list with address resolution, dust threshold, and screening selection, the T10.2 screening lamp with `screenTransfer`, encrypted-result decryption, audit badges, and staleness re-screen, and the T10.3 clean proof inbox with explicit verifier-only boolean decryption and freshness guidance. `/explorer` renders the T10.4 public view with public stats, Transfers/Cases/Unwraps/Tokens ledgers, encrypted handle badges, and no wallet, decryption, or `@zama-fhe/*` dependency.

## Providers and wallet connection

`src/providers/providers.tsx` is a Client Component that wraps the app in wagmi (chain 97, injected connector, `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` or the `https://bsc-testnet-rpc.publicnode.com` fallback), React Query, and `PersonaProvider`. The root layout stays a Server Component and only renders `<Providers>`. `ZamaProvider` lives in `src/providers/zama-provider.tsx` and is mounted only by `src/app/wallet/page.tsx` and `src/app/exchange/page.tsx`, so `/council`, `/trace`, and `/explorer` do not load the Zama SDK bundle. Navigation disables prefetch for `/wallet` and `/exchange` so public routes do not prefetch those Zama route chunks. All `@zama-fhe/*` imports live in `src/providers/zama-provider.tsx` and `src/features/wallet/wallet-zama.ts`.

`src/providers/decryption-state-reset.tsx` sits inside the root query and persona providers. It watches the connected chain, account, and configured token, council, and USDCMock addresses, and removes all cached `["zama.decryption"]` queries whenever that scope changes. Wallet reveal state also resets on hide, account, chain, token, or handle changes, while exchange screening and proof results live in an in-memory workspace keyed by chain, token, active exchange address, and connected address.

`src/components/connect-button.tsx` handles connect, disconnect, wrong-network detection, and switching to BNB Smart Chain (chain 97), using the shared `AddressBadge`, `Button`, `ErrorNotice`, and `StatusPill` components. The root layout mounts the application shell with the network pill, wallet control, five-route navigation, and the `PersonaSwitcher` in the `data-slot="persona-switcher"` slot. The Zama provider initialization does not request an `eth_requestAccounts` prompt on page load.

## Privacy guardrails

`npm test` includes source and component guards in `src/providers/privacy-guards.test.ts`, `src/providers/decryption-state-reset.test.tsx`, `src/components/ui/encrypted-value.test.tsx`, `src/components/ui/tx-status.test.tsx`, and `src/features/trace/trace-graph.test.ts`. They assert that `@zama-fhe/*` imports are limited to the two approved client files, that `/explorer`, `/trace`, `/council`, and the root provider contain no Zama imports or decrypt/permit hooks, that `/wallet` and `/exchange` are the only routes mounting the Zama provider, that public navigation does not prefetch those routes, and that only `NEXT_PUBLIC_*` environment variables appear in app source. Component guards check that `EncryptedValue` never renders supplied plaintext while hidden, pending, or failed, that `TxStatus` covers every state and variant, and that `buildTraceGraph` emits no amount, balance, dirty, debt, screening, or proof fields.

## Wallet overview and reveal

`src/features/wallet/wallet-overview.tsx` is the `"use client"` feature rendered by the `src/app/wallet/page.tsx` Server Component. It reads public token metadata and handles without a signature (`name`, `symbol`, `decimals`, `rate`, `underlying` and its symbol, USDCMock `balanceOf`, `confidentialBalanceOf`, and `confidentialTotalSupply`). The encrypted nUSDC balance stays masked with `EncryptedValue` until the user clicks `Reveal balance`; only then does the feature check `useHasPermit`, request a permit once with `useGrantPermit` if needed, and decrypt the balance handle with `useDecryptValues`. The decrypted value is formatted at render time, clears on `Hide`, and resets when the wallet address, chain ID, or token address changes.

Empty states cover a disconnected wallet, wrong network with a switch CTA, missing chain 97 deployment addresses, and the chain 31337 `Mock` state (mock contracts are not deployed in this repository yet). The chain badge shows `Live` on chain 97 and `Mock` on chain 31337. The browser must never prompt for a signature on page load.

## Faucet and wrap

`src/features/wallet/wallet-actions.tsx` renders two ruled cards below the confidential balance card:

- **USDC faucet** shows the public USDCMock balance and a `Get USDC` button that calls `mint(user, 1_000 * 10^6)` with pending, success, and error states. The button stays disabled while the transaction is in flight, and the card carries the note `Demo only. No real value.`
- **Wrap USDC** takes a decimal USDC amount (validated locally for empty, zero, negative, malformed, more-than-6-decimal, and over-balance input), computes the expected nUSDC from the on-chain `rate()`, and shows the two steps with visible status pills. When `allowance(user, token) < amount`, step 1 sends `approve(token, exactAmount)` on USDCMock; step 2 sends `wrap(user, amount)` on NodaToken. If the allowance already covers the amount, approval is skipped. `Wrap max` fills the full public balance.

Both actions go through `wallet-transactions.ts`, which asserts chain 97 before every write, uses wagmi `writeContract` and `waitForTransactionReceipt`, and refreshes the overview after completion. Wrapped balances are not decrypted on the wallet's behalf: after a successful wrap the screen replaces the stale handle, clears any revealed value, and tells the user to select `Reveal balance` for the new total. Allowance is read in `wallet-data.ts` alongside the public balance.

## Confidential transfer and incoming logs

`src/features/wallet/wallet-transfer.tsx` adds three blocks to `/wallet`:

- **Before you send** is a compact clean reminder above the send form. It suggests Prove clean to yourself or a chosen verifier before large transfers and screening incoming deposits, links to the Exchange Desk, and never blocks a transfer.
- **Send confidential transfer** is the sole write form for confidential transfers from the connected wallet only. It validates the recipient (`isAddress`, non-zero, rejects the token contract, allows and explains self-transfer) and the amount (6 decimals, rejects empty, zero, negative, malformed, more than 6 decimals, and above 64-bit values) before encryption. The taint-first rule is explained in plain English. On explicit submit it calls `useEncrypt` with an `euint64` value, then sends `confidentialTransfer(to, encryptedAmount, inputProof)` on NodaToken through direct wagmi writes with chain 97 assertions. `TxStatus` shows Encrypting, Confirming, Pending, and Confirmed or Failed. If the amount exceeds the last revealed balance, a warning explains that the chain moves 0 rather than reverting, and submit remains available. On success the form clears, receipt logs are parsed for the `Logged` transfer id only without decoding encrypted amounts, the transfer links to `/explorer?transfer=<id>`, and the balance card resets to prompt an explicit new reveal.
- **Incoming transfers** lists recent `Logged` events where `to` equals the connected wallet, newest first, capped at 20 entries from a 10,000-block lookback scanned in 5,000-block chunks. Each row shows the transfer id, sender, and block number with links to the explorer transfer parameter and `/exchange` for screening. Rows never show or decode amounts.

The receipt parser maps `ERC7984InvalidReceiver` errors to a friendly recipient message. `useWalletBalanceReveal` exposes the revealed raw value so the send card can pre-check against it without triggering any decryption itself; it clears on hide, account, chain, token, or handle changes.

## Unwrap with delay

`src/features/wallet/wallet-unwrap.tsx` adds the unwrap card below the wrap and send cards:

- **Request unwrap** validates a 6-decimal amount (`validateUnwrapAmount`, rejecting empty, zero, negative, malformed, over-decimal, and above-64-bit input), encrypts it with `useEncrypt` only after explicit submit, and sends `unwrap(user, user, encryptedAmount, inputProof)` on NodaToken with chain 97 assertions. A 4-step `TxStatus` shows Encrypting, Confirming, Pending, and Confirmed or Failed. The receipt is parsed only for the `UnwrapRequested` request id with `parseEventLogs`; encrypted amounts are never decoded or persisted. The form clears and the overview and pending list refresh after confirmation.
- **Pending unwraps** scans `UnwrapRequested` events filtered by the connected address in 5,000-block chunks over a 10,000-block lookback, filters out finalized requests by checking `unwrapRequester(id) == address(0)`, reads each request's block timestamp and `isUnwrapHeld(id)`, and caps the list at 20 rows. Each row shows the shortened request id, request time, unlock time computed from the on-chain `unwrapDelay()` plus request time, and a status pill: `Waiting, unlocks in mm:ss`, `Ready to finalize`, or `Held by council`. The countdown updates every second from local time without refetching wallet data or prompting a signature; `Refresh list` triggers a manual read.
- **Finalize unwrap** is disabled before the unlock time and while a request is held. When unlocked, it public-decrypts the request id with `useDecryptPublicValues`, then sends `finalizeUnwrap(id, cleartext, proof)` with chain 97 assertions. On success the row is removed, the overview refreshes so the public USDC balance updates, and a status line reports the burned clean amount and released USDC (including the zero-burn case). Held requests show a clear message and `Retry status`.
- Errors map exact contract reverts: `UnwrapHeld`, `UnwrapNotYetFinalizable`, `UnwrapNotFound`, and `InvalidUnwrapRequest` each explain the next step, and relayer decryption failures show a retryable message. No private state is persisted; only the loaded request list lives in component state, and account, chain, or token changes remount the card.

The pending request list uses the same warm rounded card layout as the rest of `/wallet`; the waiting status pill uses a comma instead of an em dash, matching the repository copy rule.

## Return dirty to quarantine

`src/features/wallet/wallet-return-dirty.tsx` adds the `Clean my wallet` card below the unwrap card:

- The card explains: `If you received tainted funds, you can move the tainted portion to the quarantine address. You keep your clean funds.` It states that the contract works out the tainted portion on-chain, that no amount input is needed, and that the app never shows the tainted amount. The primary action label is exactly `Return dirty`.
- Clicking `Return dirty` sends `returnDirty()` on NodaToken with the chain 97 assertion. There is no encryption, permit, or decryption request. The button is disabled while the transaction is pending and a second click cannot submit again. `TxStatus` uses the three-step `action` variant (Confirming, Pending, Confirmed) and reports failures with `Return dirty failed`.
- On confirmation, `parseDirtyReturned` reads only the `DirtyReturned(from, quarantine, transferId)` log. A real return shows `Tainted funds moved to quarantine (transfer #id)`, links to `/explorer?transfer=<id>`, resets the revealed balance, and prompts an explicit re-reveal of the updated confidential balance.
- A clean wallet succeeds with no `DirtyReturned` event and shows `No tainted funds to return` without an explorer link or a balance reset.
- Revert messages surface the contract reason cleanly. A reverted receipt, rejected wallet request, wrong chain, or generic write failure keeps the action available for retry.
- `readPublicTaintHint` in `wallet-data.ts` supports a public hint only: it matches recent incoming `Logged` transfer ids to public `Traced` or `CaseOpened` logs in the same 10,000-block lookback and never reads or infers private dirty state. When a match exists the card shows a public trace or case hint with the transfer id; when none exists there is no hint.

## Prove clean to a verifier

`src/features/wallet/wallet-prove-clean.tsx` adds the `Prove clean` card at the bottom of `/wallet`:

- The verifier address field defaults to the Exchange persona address when demo mode is active and that persona is assigned. `Use my address` fills the connected wallet for a self-proof. Empty, malformed, and zero addresses are rejected locally, and `InvalidVerifier`, wrong-chain, and revert errors map to friendly retryable copy.
- Submitting calls `proveClean(verifier)` on NodaToken with chain 97 assertions and a 3-step `TxStatus` (Confirming, Pending, Confirmed or Failed). The button is disabled while pending and duplicate submits are blocked. The receipt is parsed with `parseCleanProof` for `CleanProof(owner, verifier, clean)`.
- The card shows the required privacy copy: `Your verifier can decrypt only this yes/no answer. Nobody learns your balance or dirty amount. To check your own status, prove clean to your own address first.` It also states `This proof applies to the moment it was created.` It never displays a balance or dirty amount.
- Success shows copyable owner, verifier, result handle, and transaction hash. A third-party proof has no decrypt action and states that only the verifier can decrypt the result. A self-proof offers an explicit `Decrypt result` action that uses the permit and `useDecryptValues` flow, then shows `Clean result` or `Tainted result` with icon, text, and a one-line explanation.
- `Incoming proofs` scans `CleanProof` events where `verifier` equals the connected wallet in 5,000-block chunks over a 10,000-block lookback, newest first and capped at 20 rows. Each row shows the owner, block number, result handle, transaction hash, and an explicit `Decrypt result` action. Loading, error with retry, and empty states are included. Events whose verifier is another address are not listed, and a failed decrypt shows a retryable message instead of private status.
- The proof list refreshes after a proof confirms and when the card remounts for an account, chain, or token change.

## Council proposals and approvals

`src/features/council/council-room.tsx` is the `"use client"` feature rendered by `src/app/council/page.tsx`. It exposes the public `Council` contract state and writes through `council-transactions.ts`.

- Header and membership: the page shows the council contract address, the member badge (`Council member` or `Observer, read only`) for the connected wallet, and the four thresholds read from `OPEN_THRESHOLD`, `CLEAR_THRESHOLD`, `HOLD_THRESHOLD`, and `RELEASE_THRESHOLD` with `MEMBER_COUNT`. Disconnected, non-member, and wrong-chain viewers get a single calm read-only notice and see no write controls.
- Proposals: `readCouncilProposals` scans `ProposalCreated`, `ProposalApproved`, and `ProposalExecuted` logs from `deploymentStartBlock` (or a bounded 10,000-block lookback when the deployment block is zero) in 5,000-block chunks, then reads `proposalStatus` for each id to obtain status, threshold, and ordered approvers. Rows show proposal id, kind, target (transfer id, case id, or shortened unwrap request id), proposer, `approvals/memberCount approved`, `Needs 2/5 to open`-style labels, approver badges, and Pending, Executed, or Cancelled status pills. A member who has already approved sees a disabled `Approved` control; all approval buttons disable while a write is in flight.
- Approval: the member-only `Approve` button calls `approve(proposalId)` on chain 97, waits for the receipt, reports whether the proposal executed when the threshold was reached, and invalidates the proposal, case, and unwrap queries. A confirmed write refreshes the public list; a revert shows a readable error.
- Proposal creation: members can create `Open case` proposals from a uint64 transfer id, `Clear case` proposals from an active untraced case selector, and `Hold unwrap` or `Release unwrap` proposals from pending `UnwrapRequested` requests (filtered through `unwrapRequester` and `isUnwrapHeld` and capped at 50 rows). Unwrap targets are cast from `bytes32` request ids to `uint256`. The form disables creation with a clear reason when there are no eligible cases or requests.
- Errors map `NotMember`, `AlreadyApproved`, `ProposalClosed`, `CaseAlreadyOpen`, `CaseAlreadyTraced`, `CaseNotActive`, `InvalidTarget`, `ProposalNotFound`, `ThresholdNotMet`, token binding errors, `UnknownTransfer`, `UnwrapNotFound`, and `OnlyCouncil` to plain English. Writes assert chain 97 first, and `describeCouncilError` also handles wallet rejection and generic reverts.
- Public transfer feed: `readCouncilTransfers` scans `Logged(transferId, from, to)` events in 5,000-block chunks from `deploymentStartBlock` (bounded 10,000-block lookback when unset), reads `getTransfer(txId)` for `prevOut`, `caseOfOriginTx(id)` for case status, and block timestamps, then sorts newest first and caps at 50. Rows show transfer id, `AddressBadge` plus mapped persona labels for from and to, `prevOut`, time, and status pills: `Case opened` plus `Case #n` when a case exists, `Proposal #n pending` after a proposal is created, or blank otherwise. The table shows 10 rows initially with a `Load more` control, plus refresh, loading, error with retry, and empty states. Opening a case is explained with the exact note about applied taint and forwarded debt.
- Open case from a transfer row: members get an `Open case` action that calls `Council.propose(OPEN_CASE, transferId)` on chain 97 with `TxStatus`, duplicate-submit protection, automatic proposal transfer/case refreshes, and a row status change to `Proposal #n pending`. A transfer with an existing case disables the action and shows `Case already exists`; a transfer with a pending open-case proposal shows `Awaiting approvals`. Non-members, disconnected viewers, and wrong-chain accounts see the same feed read-only with no decision column.
- Case summary: `readCouncilCaseSummary` scans `CaseOpened` events in 5,000-block chunks and reads each case with `getCase`, showing case id, origin transfer, opened-at transfer id, active/cleared and traced/not-traced status pills, and an `Open trace map` link to `/trace?case=<id>`. Loading, error with retry, empty, and refresh states are included.
- The council feature reads public state and events only. It never imports `@zama-fhe/*`, never reads encrypted handles or amounts, and requests only `proposalStatus`, `getMembers`, member checks, thresholds, case metadata, public transfer metadata, and public unwrap state.

## Trace map graph

`src/features/trace/trace-map.tsx` is the `"use client"` feature rendered by the Server Component route in `src/app/trace/page.tsx`. The route reads `?case=<id>` from async `searchParams` and passes it as `initialCaseId`.

- `trace-data.ts`: `readTraceCases` scans `CaseOpened` and `CaseCleared` events in 5,000-block chunks from `deploymentStartBlock` (bounded 10,000-block lookback when unset) and enriches each id with `getCase`. `readTraceCaseGraph` reads `getCase`, public `getTransfer` fields (`from`, `to`, `prevOut` only; handles are discarded immediately), chunked `Logged` events, case-filtered `Traced` events, and `cursor(caseId, addr)` for the origin recipient and traced endpoints. It keeps the origin transfer, traced transfers, and transfers from on-trace addresses. Queries use React Query with `staleTime: 15_000`.
- `trace-graph.ts`: pure `buildTraceGraph(transfers, caseInfo, cursors)` deduplicates and sorts transfers by id, maps public cursors to on-trace nodes, folds the configured quarantine address into a labelled `Quarantine` node, and lays nodes out deterministically left-to-right by layer with fixed coordinates. Edges carry origin/traced/untraced status, `prevOut`, block, transaction hash, and the `Traced out: tx #id` marker. `formatTraceBanner` produces `Case #n on transfer #m - active, N traced transfers, opened at transfer #k` or `Case cleared (before trace)`.
- UI: the case selector lists public cases and updates `?case=` on change. The custom layered SVG canvas has keyboard-focusable nodes and edges, yellow `#fdda25` on-trace nodes with amber `#8e6704` outlines and active edges, faded dashed untraced edges, persona labels when demo mode assigns them, and short addresses. Clicking a node opens a compact side panel on desktop or a bottom sheet on mobile with address, persona, public status, cursor, and outgoing transfer ids. Clicking an edge opens public transfer metadata only. Escape closes the panel.
- The legend states `Amounts are encrypted and never shown here. This map only shows public transfer links and which links have been processed by a keeper.` A keyboard-accessible `Graph` / `List view` tab toggle presents the same edges in a ruled table. Loading, RPC error with retry, no-cases, missing-case, empty-graph, and contracts-not-configured states are included.
- Privacy: `/trace` imports no `@zama-fhe/*` module, reads no balances or dirty values, and never renders amounts or private status.

## Trace keeper action

`trace-candidates.ts`, `trace-transactions.ts`, and `trace-keeper-panel.tsx` add the permissionless `Trace next` flow to the selected case on `/trace`.

- `trace-candidates.ts`: pure `validateTraceTransfer` mirrors the contract `_validateTrace` order (active case, known transfer, sender cursor, ordering, skip, `openedAtTx`). `findTraceCandidates` returns every eligible transfer sorted by id, including parallel branches. `countTraceProgress` reports reachable candidate transfers and traced count, and `describeTraceEmptyState` returns a plain reason plus suggested next action for inactive cases, no pre-open outgoing transfer, all candidates traced, or an exhausted branch.
- `trace-transactions.ts`: `traceTransfer` asserts chain 97, runs `simulateContract` before the wallet prompt, writes `NodaToken.trace(caseId, txId)` through wagmi, waits for the receipt, and parses `Traced(caseId, txId)`. `describeTraceError` maps `CaseNotActive`, `TransferAfterCaseOpen`, `TransferSkipped`, `TraceOutOfOrder`, `AddressNotOnTrace`, `UnknownTransfer`, wallet rejection, insufficient gas funds, and generic revert reasons to English with refresh guidance.
- UI: the panel sits under the case banner and shows the exact keeper explanation, `N traced of M candidate transfers` progress, eligible transfers with id, from, to, and `prevOut` plus demo persona labels, radio selection when multiple alternatives exist, and one yellow `Trace next` primary button. Disconnected and wrong-chain wallets get a calm disabled state with a reason. The action shows four-state `TxStatus`, confirms `Traced(caseId, txId)`, and invalidates the trace case and graph queries on both success and failure so candidates refresh after a race. Any connected account can trace; no council permission or Zama encryption/decryption is used, and no balance, amount, handle, or private status is requested or shown.

## Exchange deposit list

`src/features/exchange/exchange-desk.tsx` is the `"use client"` feature rendered by `src/app/exchange/page.tsx`. The Server Component route passes `NEXT_PUBLIC_EXCHANGE_ADDRESS` as the configured default address.

- Address resolution: when the connected wallet is assigned the Exchange persona in demo mode, its address is the deposit recipient. Otherwise the desk uses a manually viewed address when set, then `NEXT_PUBLIC_EXCHANGE_ADDRESS`, then the Exchange persona assignment. The active address, its source label, and a short explanation are always shown.
- Deposit scan: `readExchangeDeposits` in `exchange-data.ts` scans `Logged(transferId, from, to)` events filtered by `to == exchangeAddress` in 5,000-block chunks from `deploymentStartBlock` (bounded 10,000-block lookback when unset). It deduplicates by transfer id, refuses malformed or zero addresses, sorts newest first by block and log index, caps at 50 rows, and resolves block timestamps with `getBlock`. Only public transfer metadata is read; amounts, handles, and dirty values are never requested or displayed.
- Dust threshold: `readExchangeDust` calls the token contract `DUST()` view. The desk shows the formatted threshold and the exact explanation `Deposits with taint at or below the dust threshold are treated as clean for exchange purposes.`
- Table: ruled rows show the transfer id linking to `/explorer?transfer=<id>`, sender `AddressBadge` with a persona label when assigned, UTC time, screening state (`Unscreened` until a session result exists), and a `Screen` action. A filter toggles between `All transfers to this address` and `Only unscreened`, with an honest note when no deposit has been screened in this session yet.
- Recipient-only screening: `Screen` is enabled only when a connected wallet matches the deposit recipient, and `screenTransfer` asserts chain 97 before writing. Otherwise the action is disabled with an explanation and `aria-describedby` link. Selecting a deposit opens its screening panel, and nothing is signed or decrypted until the recipient presses `Screen deposit` or `Re-screen`.
- Screening transaction: `exchange-transactions.ts` writes `NodaToken.screenTransfer(txId)` through wagmi, waits for the receipt, requires `Screened(uint64,bytes32)` for the same transfer id, and maps `NotTransferRecipient`, `UnknownTransfer`, wrong-chain, wallet rejection, insufficient gas, and revert errors to retryable English copy. The panel shows `Confirming`, `Pending decryption`, and `Done`/`Failed` with `TxStatus`'s `screening` variant.
- Result decryption: `exchange-screening.tsx` checks `useHasPermit`, grants one permit only when needed on the explicit action, and decrypts the receipt handle through `useDecryptValues` with `{ encryptedValue: handle, contractAddress }`. It never decrypts balances or amounts. `Checking deposit...` is shown while pending; failures keep the selected deposit and offer `Try again`.
- Lamp and audit details: clean deposits show a green check lamp with `Clean: within dust limit`; tainted deposits show a red block lamp with `Tainted: do not credit`. Both include a short explanation, screening timestamp, `aria-live="polite"`, copyable truncated handle, copyable truncated screening transaction hash, and the staleness guidance `Result valid at screening time. Re-screen before crediting if a case is active or new traces occurred.` with a `Re-screen` button. The em dash in the task copy is rendered as a colon to follow the no em dash UI rule.
- Staleness detection: after a result, `readLatestExchangeTraceActivity` scans `Traced` and `CaseOpened` events for the transfer from `deploymentStartBlock` in 5,000-block chunks and compares the newest block with the screening receipt block. Newer activity marks the lamp stale and prompts re-screening; the latest trace activity timestamp is shown when available.
- Session persistence and reset: screening results live in memory only, keyed by transfer id inside a workspace keyed by chain, token, active exchange address, and connected address. Results never persist across reloads and reset on account, chain, contract, or exchange address changes. Every result row stays keyed to its deposit, and the table shows the session result pill.
- States and refresh: empty, loading, error with retry, dust threshold error with retry, and manual refresh are covered. Selecting a new address or chain remounts the workspace so stale selections and cached results are cleared, and the deposit query refetches on mount.
- Shared event scanning: `src/lib/chain/events.ts` holds `resolveScanStart`, `scanLogChunks`, `scanEventChunks`, and `compareLogsNewestFirst`, reused by the exchange, explorer, wallet, council, and trace data layers.

## Exchange clean proofs

`src/features/exchange/exchange-clean-proofs.tsx` renders the `Clean proof inbox` on `/exchange`. It reuses the shared `CleanProof(owner, verifier, clean)` decoder in `src/lib/chain/clean-proof.ts` and `readExchangeCleanProofs` in `exchange-data.ts`, which scans only events where `verifier` matches the active exchange address in 5,000-block chunks from `deploymentStartBlock`, drops malformed or duplicate logs, sorts newest first, reads block timestamps, and caps the inbox at 20 rows.

- Public list and explanation: rows show owner, proof time and age, transaction hash, `Unread` or `Decrypted` status, and a `Check proof` button. The exact copy states `A clean proof confirms the wallet's taint is within the dust threshold at the moment the proof was created. It does not reveal balance or dirty amount and does not prove future state.` No amount, balance, or dirty value is read or rendered.
- Explicit verifier action: `Check proof` is enabled only when the connected wallet matches the active verifier address. Other connected wallets and disconnected wallets see a disabled button with an explanation linked through `aria-describedby`. Checking a proof uses `useHasPermit`, grants one permit with `useGrantPermit` only when needed, and decrypts only the boolean `clean` handle through `useDecryptValues`.
- Result and freshness: a decrypted `true` shows the green lamp `Clean: within dust limit`; `false` shows the red lamp `Tainted: rejected`, both with `aria-live="polite"`. Details list copyable owner, verifier, proof time, transaction hash, and result handle. Freshness compares the proof block timestamp with the current client time and suggests a new proof when older than the configurable demo window (`NEXT_PUBLIC_CLEAN_PROOF_FRESHNESS_SECONDS`, default 10 minutes). This is display only and never enforced on-chain.
- States and reset: loading, empty, scan error with retry, refresh, permit failure, decrypt failure with retry, and stale-proof guidance are covered. Decrypted results live in memory inside the exchange workspace keyed by chain, token, active exchange address, and connected address, so results reset when any of them changes.

## Public explorer

`src/app/explorer/page.tsx` is a Server Component route that parses `?transfer=` and `?tab=` and renders `web/src/features/explorer/explorer-view.tsx`. The route works without a wallet connection, asks for no signature, and imports no `@zama-fhe/*` module.

- Data layer: `explorer-data.ts` reads public token metadata, underlying metadata, `rate()`, transfer and case counts, active cases, and `unwrapDelay()` from chain 97 views. It scans `Logged`, `CaseOpened`, `CaseCleared`, `Traced`, `Applied`, `UnwrapRequested`, and `UnwrapFinalized` events in 5,000-block chunks from `deploymentStartBlock` (bounded 10,000-block lookback when unset); reads `getTransfer`, `getCase`, and `isUnwrapHeld`; and caps lists at 100 transfers, 100 cases, and 50 unwraps. Queries use React Query with chunked caching.
- Stats and tabs: the ruled stats strip shows total transfers logged, active cases, total cases, current unwrap delay, token address, underlying address, and chain. Tabs switch between Transfers, Cases, Unwraps, and Tokens, with loading, error with retry, empty, cache-only refresh, and contracts-not-configured states.
- Transfers: rows show id, from, to, `prevOut`, time, amount handle, and dirty handle. Handles use the shared `HandleBadge` (truncated hex, copy, `What is this?`, exact explanation) and are never decrypted or described as clean or tainted. The table pages 25 rows at a time. `/explorer?transfer=<id>` selects a transfer from the loaded list or performs a direct filtered `Logged` lookup, opens detail metadata with a copyable hash and BscScan link, and reports invalid or missing ids.
- Cases: `CaseOpened`/`CaseCleared`/`Traced`/`Applied` are summarized per case with id, origin transfer link, opened-at transfer id, active/cleared and traced status, traced transfer ids, and applied account/via-transfer entries. No amounts are read or shown.
- Unwraps: `UnwrapRequested` and `UnwrapFinalized` are merged by request id with receiver, request/finalize times, and Pending, Held by council, or Finalized status. `UnwrapFinalized` publishes `cleartextAmount` on-chain; only that finalized amount is rendered, labeled `Public after finalization` with the derived underlying payout from `rate()`. The `encryptedAmount` and pre-finalize amount handles are ignored, and pending/held rows show `Hidden until finalized`.
- Tokens: token and underlying metadata rows show name, symbol, decimals, address, and BscScan links, followed by the public wrap rate and links for configured protocol contracts.
- Copy: encrypted handles are labeled `Encrypted handle: value not public` using a colon to follow the no-em-dash UI rule. The shell footer carries the exact disclaimer `Noda Ikut is a demonstration build. No real value is involved.`

## Live demo runbook and judge instructions

The live demo runs at https://noda-iota.vercel.app/ on BNB Smart Chain testnet (chain 97) against the deployed contracts and the real Zama testnet relayer. Every balance, transfer, case, screening, and unwrap below is executed on chain. The app never mocks amounts or outcomes.

| Role         | Public address                               |
| ------------ | -------------------------------------------- |
| Victim       | `0xD2c7818f0343598A80522cfD7ffe55b5ad237FC8` |
| Thief        | `0xB1aE180b292955998B8b5c72583aA837a09d4316` |
| Intermediary | `0x47019A167FC9706Cf2d45614FCB9D994C43B40B4` |
| Exchange     | `0x2872238f17979d72A0E86aA028C69D7925cD1559` |
| Council 1    | `0x6a312A03a5EAe986aA137Ec7A7434242dC4C5BC0` |
| Council 2    | `0x601280ef1e2bbe56744BBa9d327FFab3D8c88967` |

Private keys, seed phrases, and wallet passwords are never in this repository; the presenter imports the demo accounts into their own wallet from a local ignored `.env`.

### Current chain 97 state

At block `152111982`: `21` transfers logged, `4` cases. Case `#1` has transfers `#3` and `#4` traced and transfer `#5` still available for a live `Trace next` click. Case `#3` is the rehearsal case with origin transfer `#14` (Victim to Thief, `40 nUSDC`), traced hops `#15` and `#16`, and clean deposit `#17`. Case `#4` is the fresh judge-path case: origin transfer `#18` (Victim to Thief, `12 nUSDC`), traced hop `#19` (Thief to Intermediary, `4 nUSDC`), untraced hop `#20` (Intermediary to Exchange, `2 nUSDC`) available for a live `Trace next` click, and clean deposit `#21` (Victim to Exchange, `3 nUSDC`). Transfer `#7` still has no case and can back another fresh `OPEN_CASE`. Exchange deposits `#20` (tainted path) and `#21` (clean) can be screened live because screening results are session-only. The rehearsal unwrap request `0xf565974a175eca330bd79cb1bb5bbfb3aa1b0f5d4aff00000000000000610500` finalized with `0 USDC released`.

### Three-minute judge path

| Step | Route                   | Persona              | Action                                                                                                       | Expected result                                                                                      |
| ---- | ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 1    | `/trace?case=4`         | Any connected wallet | Select case `#4`, choose transfer `#20`, click `Trace next`                                                  | `Traced(4, 20) confirmed on-chain` and the graph updates.                                            |
| 2    | `/exchange`             | Exchange             | Open deposit `#20`, click `Screen deposit`                                                                   | Red lamp `Tainted: do not credit`.                                                                   |
| 3    | `/exchange`             | Exchange             | Open deposit `#21`, click `Screen deposit`                                                                   | Green lamp `Clean: within dust limit`.                                                               |
| 4    | `/wallet`               | Thief                | Click `Reveal balance`, enter the full revealed amount in `Amount to unwrap (nUSDC)`, click `Request unwrap` | Pending row `Waiting, unlocks in mm:ss` with the 10 minute delay.                                    |
| 5    | `/wallet`               | Thief                | Scroll to `Clean my wallet`                                                                                  | Copy explains tainted funds can move to quarantine while clean funds stay. No dirty amount is shown. |
| 6    | `/explorer?tab=unwraps` | None                 | Open without connecting a wallet                                                                             | Finalized unwrap with `0 USDC` released, public addresses, encrypted handles only.                   |

The first `/explorer` load scans logs from the deployment block and can take about 90 seconds on the public RPC; preload it or use a faster RPC for a sub-three-minute run.

### Full eight-step live script

This is the historical record of the rehearsal on case `#3`; the fresh judge path above uses case `#4` prepared from the same accounts afterwards.

1. `/wallet` as Victim: `Reveal balance`, wrap `100` USDC with `Wrap USDC` (approve then wrap), reveal again. Expected `140 nUSDC` confidential and `300 USDC` public.
2. `/wallet` as Victim: send `40` to `0xB1aE...4316`. Expected `Transfer #14` recorded.
3. Switch to Thief on `/wallet`, `Reveal balance`. Expected `280 nUSDC`.
4. Thief sends `15` to Intermediary (`#15`); Intermediary reveals and sends `10` to Exchange (`#16`); Victim sends `5` clean to Exchange (`#17`).
5. `/council`: Council 1 creates `OPEN_CASE` on transfer `#14`; Council 2 approves. Expected proposal `#5` executes and case `#3` opens with `originTx = 14`, `openedAtTx = 17`.
6. `/trace?case=3`: click `Trace next` for `#15`, then `#16`. Expected `Traced(3, 15)` and `Traced(3, 16)` confirmed and the map shows 2 of 2 traced.
7. `/exchange` as Exchange: screen `#16`, then `#17`. Expected red `Tainted: do not credit`, then green `Clean: within dust limit`.
8. `/wallet` as Thief: reveal `265 nUSDC`, request unwrap `265`, inspect `Clean my wallet`, wait 10 minutes, click `Finalize unwrap`. Expected `Unwrap finalized` with `0 USDC released`. Then open `/explorer` without a wallet to show only public addresses and encrypted handles.

The live rehearsal on the local production build ran all 14 transactions with status success in `6m05s` of measured active time excluding the 10-minute finalize wait, plus `399.7s` for the delayed finalize. Seven additional preparation transactions created case `#4` for the fresh judge path. Times per step, transaction hashes, and the issues found are recorded in the local submission log. The full flow is longer than three minutes because it waits for real confirmations and relayer proofs; the judge path above is the fast presentation.

### Reset and fresh state

Taint is permanent and traced cases cannot be undone. Do not reuse consumed transfers. The prepared case `#4` already has untraced transfer `#20` and fresh deposits `#20` and `#21` for the judge path. After it is consumed, use untouched transfer `#7` for a new `OPEN_CASE`, or send a fresh Victim to Thief transfer and open a case on the new id with Council 1 and Council 2. Add a fresh hop and a fresh clean deposit to Exchange for screening. Unwrap requests always wait `600` seconds before finalize. A full reset requires redeploying with the Ignition module and reseeding with `contracts/scripts/seed-demo.ts`; the seed script refuses a populated state. Clear site data to reset demo personas stored under `noda:demo-personas:v1:97`.

### Troubleshooting

- Wrong chain: switch the wallet to BNB Smart Chain testnet (chain 97).
- `Connected wallet is not a demo persona`: open Demo personas and assign the address, or switch to a demo account.
- Reveal or screening fails: approve the permit signature and retry; keep the tab open and check the RPC connection. The real relayer may take several seconds.
- Empty exchange list: the public RPC prunes old logs. Send or use a fresh deposit.
- `UnwrapNotYetFinalizable`: wait for the countdown. `UnwrapHeld`: approve a 2 of 5 `RELEASE_UNWRAP` proposal.
- Case or transfer consumed: use a fresh transfer and case.
- Insufficient tBNB: top up from a BSC testnet faucet or the deployer account.

### Automated capture

`npm run demo:capture` drives the eight-step flow against a running production build with real accounts, `slowMo` pacing, Playwright video, screenshots, and a timestamped manifest. `npm run demo:synpress:cache` builds the Synpress MetaMask cache from ignored `.env` credentials and `npm run demo:synpress` runs the MetaMask extension spec. On a network where the MetaMask extension download works, both Synpress commands run end to end. In the sandbox used for this submission, the extension download returns HTTP 502, so the runnable capture uses the Synpress-installed Playwright with an injected EIP-1193 wallet bridge against the same live chain and relayer. `.demo-capture/` and `.cache-synpress/` are ignored and no secrets are written to artifacts.

### Demo poster, video, and evidence

The hosted app publishes the demo poster at `/demo/noda-demo-poster.png` (source `web/public/demo/noda-demo-poster.png`). The rendered 2 minute 38 second explainer is kept outside the repository and is not served by the hosted deployment; the public video is published at https://youtu.be/dGVBlUIz_PI. It was built with Remotion from live chain 97 capture footage and Fish Audio narration, with captions, step callouts, zoom and pan, and trace and screening highlights. BscScan transactions below remain the public on-chain evidence if the hosted app or RPC is unavailable during judging.

BscScan evidence for the rehearsal run:

- Wrap: https://testnet.bscscan.com/tx/0xde59f8ad684002ee46406f08000d0d29ff5561f0d78a8cd8adb9909012837044
- Theft transfer `#14`: https://testnet.bscscan.com/tx/0x1f19e1a8c4e84eb75905a075d82ee8d1bca23787b5fa6cd3942063169aadd837
- Hop `#15`: https://testnet.bscscan.com/tx/0x2750e6fe36f33e7ecfb8258529f08146b46d2043022c55b712d19c7bc7977dc7
- Hop `#16`: https://testnet.bscscan.com/tx/0x3cd321765f3b22638853a5abc170dd8b2734d67bf4e46d5444a2612eb23327a7
- Clean deposit `#17`: https://testnet.bscscan.com/tx/0xf81080683a30c9abefe99ce38153a4cf7e412db62974cc0fa6969e1ae687e9b6
- Proposal `#5`: https://testnet.bscscan.com/tx/0xffc515d268745b695b3685421a544b2932e4386f7041a6352a85d0fce375d893
- Case `#3` opened: https://testnet.bscscan.com/tx/0xa3edc37ec4e889759d4dd9d1b870edad6bfc73d7fb4bfa6bffbfb643c4ca8ef8
- Trace `#15`: https://testnet.bscscan.com/tx/0x2319ae82ba4609d18a7dbb2ea2b205a34bddb41237dfd4728ab140f86556f3b7
- Trace `#16`: https://testnet.bscscan.com/tx/0x3aee125426abc4f614ba82cb0759da8905d3a7a35d35946c7de4d128ea238600
- Screen `#16` tainted: https://testnet.bscscan.com/tx/0x54127c0844746eac25b209bdc89ed25cda09061b1918ac8c091001104b0ca16c
- Screen `#17` clean: https://testnet.bscscan.com/tx/0x47225ebdf7f39dea96643fa45cc7b872381dd7dc9493aaeb5b9738b313068508
- Unwrap request: https://testnet.bscscan.com/tx/0x833bf99234a656d36e3f9f987c1dcb0967206913b55d64c5357c3c514552e7ca
- Unwrap finalized with `0 USDC released`: https://testnet.bscscan.com/tx/0xf9eba69abd4b95d7490dcf1c8b3f4a4c6cd7a5aefb89faa8d217aeaeb2231af4

Fresh judge-path preparation for case `#4`:

- Transfer `#18`: https://testnet.bscscan.com/tx/0x6e2af8dfcf9dbc0ed8dd534ac33239a2140d41861026d7791cabaa8527c192ea
- Transfer `#19`: https://testnet.bscscan.com/tx/0x97d6455f15c8220c450187b315775b3243621b2b54c631b52a787a5d2208e9c9
- Transfer `#20`: https://testnet.bscscan.com/tx/0x593cdc280448e67df67c49cc975c88efd8327125245e2d93ceb16b783c92b32f
- Clean deposit `#21`: https://testnet.bscscan.com/tx/0x9ba8c55ffdaba85b0208b51da0ead807e512b71397b1d2c56bf520f0326fb494
- Proposal `#6`: https://testnet.bscscan.com/tx/0x1ce8e34c7b8154687fa951f10804e1690699d0cfc5fafb6143d855961f402f1c
- Case `#4` opened: https://testnet.bscscan.com/tx/0x802f55e0f0abb9adafc1f377c41a86a9041e31eeeb3d1a29aaf9a8144191cef7
- Trace `#19`: https://testnet.bscscan.com/tx/0xeceb8e7b18ab249de48c70e80d00eec4ef03237357c93630685345050d35c0ea

## Design system

`src/app/globals.css` defines the warm consumer-fintech theme tokens with Tailwind CSS 4: `#faf8f3` warm ivory canvas with a soft wash, `#ffffff` surface, `#dbd6d4` warm rule, ink and muted text, amber brand ink, yellow accent, sky-blue and gold supporting accents, and semantic clean/dirty/wait status colors, plus the 12/14/16/20/28/32/40/52 type scale, 12px control radius, 16px card radius, full pill chips, and shared warm card shadows. `src/app/layout.tsx` loads Geist for UI and Geist Mono for addresses, handles, and hashes through the `geist` package.

Shared components live in `src/components/ui/`: `Button`, `Card`, `Input`, `AddressBadge`, `HandleBadge`, `StatusPill`, `TxStatus`, `EmptyState`, `Spinner`, `ErrorNotice`, `ConfirmDialog`, `Tabs`, `TableView`, `QuorumMeter`, `Lamp`, `EncryptedValue`, and `TracePanel`. Brand, stack, and landing helpers live in `src/components/brand/` (`LogoMark`, `LogoWordmark`, `FloatingDeco`, `StackLogo`) and `src/components/landing-footer.tsx`. Official ecosystem marks for BNB Chain, Zama, USDC, OpenZeppelin, and MetaMask live in `public/logos/` and render on light circular tiles in the landing stack section, landing footer, and app footer. Design rules follow the warm consumer-fintech direction and are documented by the shared tokens and components in `src/app/globals.css` and `src/components/ui/`.

`src/components/app-shell.tsx` and `src/components/main-nav.tsx` provide the hover-reveal desktop sidebar, mobile navigation sheet, skip link, grouped active-route navigation for `/wallet`, `/council`, `/trace`, `/exchange`, and `/explorer`, and the application frame. The landing page at `/` renders standalone outside the app shell with its own header, sections, and footer. `src/components/site-footer.tsx` renders the demo disclaimer `Noda Ikut is a demonstration build. No real value is involved.`, the network indicator `Network: BNB Smart Chain (97)`, and BscScan links for the configured `USDCMock`, `NodaToken`, and `Council` addresses. `public/nodanoda.png` is the unchanged brand asset copied from `assets/nodanoda.png`.

## Demo mode personas

Demo mode uses four testnet roles defined in `src/features/demo/personas.ts`:

| Persona      | Role                                                                 |
| ------------ | -------------------------------------------------------------------- |
| Victim       | Holds the opening funds and sends the first transfer to the Thief.   |
| Thief        | Receives the opening transfer and splits funds to other accounts.    |
| Intermediary | Adds hops between the Thief and the Exchange so the trail is public. |
| Exchange     | Screens incoming deposits and reviews clean proofs.                  |

`PersonaProvider` in `src/features/demo/persona-context.tsx` exposes `persona`, `address`, `setPersona`, `assignAddress`, `assignments`, `sessionKey`, and `clearAssignment`. It maps wallet addresses to personas, saves only the addresses in `localStorage` under `noda:demo-personas:v1:<chainId>`, and rejects assigning one address to two personas. No private keys or mnemonics are stored, bundled, or requested. `sessionKey` combines the connected chain ID and address so Tasks 08 to 10 can reset persona-derived private state when either changes.

The hover-reveal sidebar holds the persona switcher and connect control, and the strip below the screen top shows persona guidance for the current screen. `PersonaHint` tailors its guidance for each route, including the Exchange deposit flow on `/exchange`. When a wallet is connected but its address is not assigned to a demo persona, the strip says `Connected wallet is not a demo persona. Open Demo personas to assign this account, or switch to a demo account in your wallet.` When no wallet is connected it says `No persona selected. Open Demo personas to assign the active account.` Loading any page never requests accounts or a signature on its own.

Demo guardrails:

- Personas can be assigned and selected only on chain 97 (BNB Smart Chain Testnet) or localhost chain 31337. On any other chain the persona dialog explains how to switch and hides assignment actions.
- The "Demo mode, no real value" badge is visible in the shell.
- Changing the wallet account or network updates the persona indicator immediately and rotates `sessionKey`.

### Four-account demo setup

The app expects the presenter to provide four testnet accounts from their own wallet. It never creates or imports accounts for you.

1. In your browser wallet (for example MetaMask), create four new accounts used only for this demo and label them Victim, Thief, Intermediary, and Exchange. Do not use personal accounts, and never put private keys or recovery phrases in the repository, `.env` files, or the app.
2. Switch the wallet to BNB Smart Chain Testnet (chain 97) and fund each demo account with testnet BNB from a BSC testnet faucet for gas. Later screens also need USDC on each account; use the task flows once contracts are configured.
3. Start the app with `npm run dev` or `npm run build && npm run start`, connect the wallet with an injected wallet, and open Demo personas in the hover sidebar.
4. For each account, switch to it in the wallet, then use Assign current address beside the matching persona. If an address is already assigned, the dialog shows an error; remove its existing assignment before moving it to another persona.
5. Switch accounts in the wallet to drive the demo. The persona name, address badge, and screen hint follow the active account. Selecting a persona that is assigned to another account shows a switch prompt, and Ask wallet to switch account calls `wallet_requestPermissions` when the wallet supports it.
6. Mappings persist across reloads per chain in `localStorage`. Clear site data to reset all mappings. Removing an assignment in the dialog clears that persona immediately.

Tests cover address normalization, duplicate prevention, per-chain persistence, chain guardrails, session key rotation on account and chain changes, and the switcher dialog. Run them with `cd web && npm test`.

## Contract configuration and ABIs

All contract addresses and ABIs come from `src/lib/contracts/`; no component hardcodes an address.

- `src/config/deployments/bscTestnet.json` holds the deployed chain 97 addresses for `usdcMock`, `nodaToken`, `council`, and `quarantine`, plus `deploymentBlock` `151947286` for log scans. `./scripts/sync-contracts --placeholder` can restore zero addresses and block `0` for a fresh local layout.
- `scripts/sync-contracts` (run from the repository root) reads `contracts/ignition/deployments/chain-97/deployed_addresses.json`, resolves the `USDCMock`, `NodaToken`, and `Council` outputs plus the quarantine address (`--quarantine`, `QUARANTINE_ADDRESS`, a `#Quarantine` output, or `contracts/ignition/parameters/bscTestnet.json`), accepts the earliest scan block with `--block` or `DEPLOYMENT_BLOCK`, and writes `web/src/config/deployments/bscTestnet.json`. It fails loudly on missing or invalid addresses. `./scripts/sync-contracts --placeholder` writes the zero-address placeholder with block `0`.
- `contracts/scripts/export-frontend.ts` (`npm run export:frontend`) generates `src/lib/contracts/abis/nodaToken.ts`, `council.ts`, and `usdcMock.ts` from the Hardhat artifacts as `as const` ABI objects and writes `src/config/deployments/bscTestnet.json` from the chain 97 Ignition deployment, including the earliest deployment block from the journal. `contracts/scripts/export-abis.ts` exports only the ABIs. Run `cd contracts && npm run build && npm run export:frontend`; reruns produce identical files, so drift is visible in git diff.
- `src/lib/contracts/addresses.ts` validates the deployment JSON, exposes `contractAddresses`, `deploymentStartBlock`, `getMissingContractKeys()`, `contractsConfigured`, and `requireContractAddress()`. `src/lib/contracts/client.ts` defines `BSC_TESTNET_ID = 97`, the shared `publicClient`, and typed `getNodaTokenContract()`, `getCouncilContract()`, and `getUsdcMockContract()` helpers. `src/lib/contracts/index.ts` is the barrel export.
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
