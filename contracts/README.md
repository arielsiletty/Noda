# Noda Ikut Contracts

Hardhat 3 workspace for the Noda Ikut confidential token contracts on BNB Smart Chain testnet (chain ID 97) and local FHEVM mock networks.

## Requirements

- Node.js `>=22.23.4` with npm.
- Hardhat 3 projects are ESM-only (`"type": "module"`).

## Setup

```sh
npm install
```

The project pins `@fhevm/solidity` `0.14.9` and `@openzeppelin/confidential-contracts` `0.5.3`. An npm override maps the OpenZeppelin peer dependency to the root `@fhevm/solidity` version; do not install with `--legacy-peer-deps`.

Solidity compilation enables the optimizer with `runs: 200`. Adding the case and debt logic pushed `NodaToken` past the 24 KiB EIP-170 contract-size limit without optimization (25,007 bytes); the optimized deployed bytecode is 14,074 bytes.

## Scripts

| Script                      | Command                                                                                                                  | Purpose                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `npm run build`             | `hardhat build`                                                                                                          | Compile the Solidity contracts.                                          |
| `npm test`                  | `hardhat test`                                                                                                           | Run the full Hardhat test suite.                                         |
| `npm run test:spike`        | `hardhat test test/spike/SpikeProbe.test.ts`                                                                             | Run only the FHEVM compatibility spike tests.                            |
| `npm run bench`             | `hardhat test test/NodaToken.benchmarks.test.ts`                                                                         | Run the local gas and HCU benchmark report.                              |
| `npm run lint`              | `prettier --check .`                                                                                                     | Check Solidity, TypeScript, JSON, Markdown, and YAML formatting.         |
| `npm run format`            | `prettier --write .`                                                                                                     | Format the workspace with Prettier (with `prettier-plugin-solidity`).    |
| `npm run clean`             | `hardhat clean`                                                                                                          | Remove build artifacts and cache.                                        |
| `npm run node`              | `hardhat node`                                                                                                           | Start the local development node on chain ID 31337.                      |
| `npm run deploy:local`      | `hardhat ignition deploy ignition/modules/Foundation.ts --network localhost`                                             | Deploy `USDCMock` and `SpikeProbe` to the local node.                    |
| `npm run deploy:noda:local` | `hardhat ignition deploy ignition/modules/Noda.ts --network localhost --parameters ignition/parameters/localhost.json`   | Deploy and wire `USDCMock`, `Council`, and `NodaToken` locally.          |
| `npm run deploy:bscTestnet` | `hardhat ignition deploy ignition/modules/Noda.ts --network bscTestnet --parameters ignition/parameters/bscTestnet.json` | Deploy and wire the Noda contracts on chain 97.                          |
| `npm run seed:bscTestnet`   | `hardhat run scripts/seed-demo.ts --network bscTestnet`                                                                  | Seed funded demo accounts, transfers, a council case, and traces.        |
| `npm run smoke:local`       | `hardhat run scripts/smoke.ts`                                                                                           | Read the local deployment addresses and check the deployed contracts.    |
| `npm run export:abis`       | `hardhat run scripts/export-abis.ts`                                                                                     | Export typed `as const` ABIs for the web app from Hardhat artifacts.     |
| `npm run export:frontend`   | `hardhat run scripts/export-frontend.ts`                                                                                 | Export ABIs plus chain 97 deployment addresses and block to the web app. |
| `npm run typecheck`         | `hardhat build && tsc --noEmit`                                                                                          | Typecheck the TypeScript config, scripts, and tests.                     |

## Noda Ignition deployment

`ignition/modules/Noda.ts` (`NodaModule`) deploys a fresh `USDCMock`, deploys `Council` with the five `councilMembers` parameters, deploys `NodaToken(usdcMock, council, quarantine, unwrapDelay)`, binds the token with the one-time member-only `Council.setNodaToken(token)`, and returns `usdcMock`, `council`, and `nodaToken` via `m.contractAt`. `unwrapDelay` defaults to `600` seconds when omitted. Account 0 (the default deployer) must be the first entry in `councilMembers`, because it sends the binding call.

Parameter files contain only public addresses and numbers, never private keys or RPC URLs:

- `ignition/parameters/bscTestnet.json` — chain 97 council member tuple (deployer first), quarantine address, and unwrap delay; replace the addresses when deploying to a new environment.
- `ignition/parameters/localhost.json` — local node defaults from the standard Hardhat accounts.

```sh
cd contracts
npx hardhat ignition deploy ignition/modules/Noda.ts \
  --network localhost \
  --parameters ignition/parameters/localhost.json
```

Rerunning the same command with the same parameters is a no-op through Ignition reconciliation. `test/ignition/Noda.test.ts` runs the module in-process and asserts the deployed council, underlying, quarantine, delay, and member wiring.

`scripts/export-frontend.ts` (`npm run export:frontend`) reads `ignition/deployments/chain-97/deployed_addresses.json`, the `NodaToken`, `Council`, and `USDCMock` artifacts, the quarantine address from `ignition/parameters/bscTestnet.json`, and the earliest successful `NodaModule` transaction block from the deployment journal. It writes `web/src/lib/contracts/abis/*.ts` as typed `as const` ABIs and `web/src/config/deployments/bscTestnet.json` with all four addresses plus `deploymentBlock`, and fails loudly when an address or block is missing. For a dry run against another deployment directory or output tree, override `NODA_DEPLOYMENT_DIR`, `NODA_PARAMETERS_FILE`, `NODA_WEB_ROOT`, `QUARANTINE_ADDRESS`, or `DEPLOYMENT_BLOCK`.

## Chain 97 deployment, verification, and demo seed

Use the Hardhat keystore or environment variables for chain 97 credentials. Never commit the RPC URL, private keys, or API keys:

```sh
cd contracts
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
# Required for BscScan source verification; chain 97 uses Etherscan V2 and needs a paid API plan.
npx hardhat keystore set ETHERSCAN_API_KEY
```

Deploy with the public parameter file and export the committed web config:

```sh
npm run deploy:bscTestnet
npm run export:frontend
```

Ignition prompts for confirmation on a non-local network; set `HARDHAT_IGNITION_CONFIRM_DEPLOYMENT=yes` (and `HARDHAT_IGNITION_CONFIRM_RESET=yes` for `--reset`) for non-interactive runs. The deployment journal and `deployed_addresses.json` stay in the ignored `ignition/deployments/chain-97/` directory; only `web/src/config/deployments/bscTestnet.json` and the generated ABIs are committed.

Verify source after deployment with the main `verify` task, which resolves constructor argument modules and runs every enabled explorer:

```sh
npx hardhat verify --network bscTestnet <USDCMock address>
npx hardhat verify --network bscTestnet --contract contracts/Council.sol:Council \
  --constructor-args-path <council-args-module> <Council address>
npx hardhat verify --network bscTestnet --contract contracts/NodaToken.sol:NodaToken \
  --constructor-args-path <noda-args-module> <NodaToken address>
```

Each constructor arguments module must default-export an array of constructor values, for example the five council addresses for `Council` or `[usdcMock, council, quarantine, unwrapDelay]` for `NodaToken`. Sourcify is enabled by default and verifies without an API key; BscScan (Etherscan V2) requires `ETHERSCAN_API_KEY` on a paid plan for chain 97. The task command exits non-zero if any configured provider fails, so read each provider section separately.

`scripts/seed-demo.ts` (`npm run seed:bscTestnet`) seeds a fresh deployment from `seed/demo-bscTestnet.json`, which contains only public demo addresses, funding amounts, transfer amounts, and the council case origin. The script:

- Requires signer keys only from environment variables (`DEMO_COUNCIL_2_PRIVATE_KEY`, `DEMO_VICTIM_PRIVATE_KEY`, `DEMO_THIEF_PRIVATE_KEY`, `DEMO_INTERMEDIARY_PRIVATE_KEY`, `DEMO_EXCHANGE_PRIVATE_KEY`) in addition to the deployer key configured for Hardhat. No key is read from or written to the repository.
- Refuses to run unless `transferCount` and `caseCount` are both zero, validates the deployed council/token wiring and member addresses, funds underfunded demo accounts from the deployer, mints `USDCMock` through its public faucet, and wraps USDC from Victim.
- Creates transfers #1–#6 before opening case #1 on theft transfer #2 through a 2-of-5 council proposal (the opening snapshot is transfer #6), traces transfers #3 and #4, leaves #5 eligible for a live trace, leaves #4 tainted and unscreened for a live red lamp, leaves #1 and #6 clean for green lamps, and creates fresh unopened theft transfer #7 for a live case demo.
- Writes the full transaction/address/state summary to the ignored `ignition/deployments/chain-97/seed-state.json` and prints the same public JSON. Override paths with `SEED_CONFIG`, `NODA_DEPLOYMENT_DIR`, or `SEED_STATE_FILE`.

## Web ABI export

`scripts/export-abis.ts` shares the artifact exporter and writes `web/src/lib/contracts/abis/nodaToken.ts`, `council.ts`, and `usdcMock.ts` as `as const` ABI constants. Run `npm run build` first if artifacts are missing, then `npm run export:abis` or `npm run export:frontend`. Re-running either script leaves the generated files byte-identical; the web app's `scripts/sync-contracts` wrapper can also write the chain 97 address JSON from an existing deployment.

## Test helpers

Shared fixtures live in `test/helpers/`:

- `fhevmFixture.ts` — creates a fresh `network.create()` connection with named wallets (`deployer`, `alice`, `bob`, `carol`, five `councilMembers`, `exchange`) and a viem public client; it also syncs the next block timestamp to wall-clock time when the isolated chain clock lags so FHEVM mock decryption permits remain valid during long test runs.
- `encryption.ts` — typed wrappers around `fhevm.helpers.encryptUint64`, `decryptUint64`, and `decryptBool`.
- `deploy.ts` — deterministic deployment helpers, starting with `USDCMock` (`deployUSDCMock` / `deployFoundation`).

## Council governance

`Council` (`contracts/contracts/Council.sol`) is a fixed five-member approval contract with no owner, admin, or mutable membership. Its constructor requires exactly five distinct non-zero addresses and stores them in constructor order; `getMembers()` and `isMember(address)` expose the public roster. Proposal ids are monotonic from `1`, and each proposal kind has a fixed threshold: `OPEN_CASE` needs 2 of 5 approvals, `CLEAR_CASE` needs 3 of 5, and `HOLD_UNWRAP` / `RELEASE_UNWRAP` each need 2 of 5.

Any member can `propose(kind, target)`. Creating a proposal records the proposer's approval as approval 1 and emits `ProposalCreated` followed by `ProposalApproved`. Other members call `approve(proposalId)` at most once each; every approval emits `ProposalApproved`, and when the kind's threshold is reached the council marks the proposal executed, emits `ProposalExecuted`, and calls the bound token (`openCase`, `clearCase`, `holdUnwrap`, or `releaseUnwrap`). `OPEN_CASE` targets must fit in `uint64` (origin transfer ids); the other kinds accept the full `uint256` range so a `bytes32` unwrap request id can be passed as `uint256(bytes32)`. Non-members revert `NotMember`; unknown ids revert `ProposalNotFound`; duplicate approvals revert `AlreadyApproved` with the member address; any approval on an executed proposal reverts `ProposalClosed`.

Because `NodaToken`'s constructor needs the council address, `Council` starts unbound. Any member can call `setNodaToken(token)` exactly once; zero addresses revert `ZeroAddress`, repeat calls revert `TokenAlreadyBound(currentToken)`, and success emits `TokenBound`. Proposals can be created before binding, but reaching a threshold before binding reverts `TokenNotBound`. Execution follows checks-effects-interactions: `executed = true` is written before the external token call, and any token revert rolls back the triggering approval and execution mark, so a failed call surfaces its error and can be retried. `proposalStatus(proposalId)` returns `(kind, target, approvals, threshold, executed, cancelled, approvers)`; the `cancelled` flag is always false in this MVP because proposal cancellation is intentionally omitted.

`test/Council.test.ts` (8 tests, using the test-only `CouncilTargetStub` under `contracts/test/`) covers constructor validation, member roster and thresholds, one-time token binding, proposer auto-approval and threshold execution, double/non-member/missing-proposal rejections, 3/5 clear and 2/5 hold/release routing with full-width `bytes32` targets, `TokenNotBound` rollback and retry, `OPEN_CASE` uint64 target bounds, and atomic rollback when the token call reverts. `NodaToken` exposes `openCase`, `clearCase`, `holdUnwrap`, and `releaseUnwrap`; real Council ↔ token integration coverage lives in `test/CaseGovernance.test.ts` (see Task 04.5 notes below).

## NodaToken behavior

`NodaToken` wraps `USDCMock` as a confidential token with a per-wallet encrypted dirty balance and a public transfer log. Transfers follow the dirty-first rule: taint leaves the sender before clean funds, self-transfers leave dirty unchanged, and burns are clamped to the clean balance. Mints add clean balance only. Every non-mint/non-burn transfer is logged through `Logged(transferId, from, to)` and readable with `getTransfer` / `lastOut` / `transferCount`, including zero-amount, over-balance, and self-transfers with initialized zero handles when nothing moves.

`wrap(to, amount)` pulls USDCMock from the caller at a 1:1 rate (`rate() == 1`, `decimals() == 6`), mints the confidential balance to the chosen `to`, and emits `ConfidentialTransfer` from the zero address without writing a transfer log entry. The recipient is the only party with persistent decrypt access to the minted balance handle. Missing or insufficient approvals and over-balance wraps revert with USDCMock's own ERC20 errors (bubbled by `SafeERC20`). Wrapped balances start clean; verifying that through the internal dirty state uses the test-only `NodaTokenDirtyHarness`.

`unwrap(from, to, amount)` burns only clean balance: when a request is at most `balance - dirty`, exactly that amount is burned, and any request above the clean balance (including any positive request from a fully tainted wallet) burns zero. Burning never changes the sender's dirty amount, never writes a transfer log entry, and keeps `dirty <= balance`. Every request records its block timestamp and increments `pendingUnwrapCount`. `finalizeUnwrap` reverts `UnwrapNotFound(id)` for unknown or already finalized requests, `UnwrapNotYetFinalizable(availableAt)` before `requestedAt + unwrapDelay`, and `UnwrapHeld(id)` while the council has placed a hold. On success it clears the request delay/hold metadata and decrements `pendingUnwrapCount` before verifying the public decryption proof and paying `cleartextAmount * rate()` underlying tokens to the request receiver; the inherited request metadata is deleted as part of finalization.

`holdUnwrap(id)` and `releaseUnwrap(id)` are callable only by the immutable `council` address (non-council reverts `OnlyCouncil(caller)`), require a pending request (`UnwrapNotFound` for unknown or already finalized ids), and emit `UnwrapHeldByCouncil` / `UnwrapReleasedByCouncil`. Both `unwrap` overloads route through the same internal `_unwrap` override, so both are subject to the delay and council hold. `isUnwrapHeld(id)` is a public view returning whether a pending request is currently held (false for unknown, released, or finalized ids).

`returnDirty()` sends the caller's entire encrypted dirty balance to the immutable `quarantine` address through the standard transfer path and returns the logged transfer id. A never-tainted clean wallet whose dirty handle is uninitialized is a silent no-op returning `0` (no transfer, no log entry, no event). Once the dirty handle exists, the transfer runs even if its encrypted value is zero, so a repeated call (or an initialized-zero wallet) appends a zero-amount log entry rather than branching on ciphertext. On a tainted wallet, the dirty-first rule and the `dirty <= balance` invariant move exactly the dirty amount: the caller's dirty becomes zero, quarantine receives that taint, `DirtyReturned(from, quarantine, transferId)` and OZ `ConfidentialTransfer` are emitted, and the `Transfer` log entry advances the caller's `prevOut`/`lastOut` chain. The contract grants quarantine no ACL on dirty state, so quarantined taint can never be unwrapped (even an operator-initiated unwrap from quarantine burns at most its clean balance under the all-or-nothing clamp).

`test/NodaToken.unwrapGuard.test.ts` covers the clean, partially tainted, and fully tainted matrix plus finalize underlying payouts through the mock public-decryption helper. `test/NodaToken.unwrapDelay.test.ts` covers the exact `requestedAt + unwrapDelay` boundary, payout and metadata deletion after finalization, council-only hold/release and unknown-id errors, both `unwrap` overloads, and two consecutive rejected (zero-burn) unwraps staying collision-free: the mock assigns a fresh nonzero ciphertext handle to each zero burn, so both requests remain pending and finalizable without bricking the wrapper. `test/NodaToken.returnDirty.test.ts` covers dirty balance transfer and taint conservation, log/prevOut chaining, dirty-handle ACL denial, post-return clean unwrap, never-tainted no-op vs initialized-zero logging, and operator-initiated unwrap attempts against quarantine.

`test/NodaToken.unwrapAttacks.test.ts` covers the four unwrap attack scenarios end-to-end: fully tainted unwrap paying zero, held pre-report unwrap reverting `UnwrapHeld` until council release, over-clean partial-taint rejection followed by exact-clean burn leaving only taint, and repeated zero-burn requests staying collision-free before a later clean unwrap after `returnDirty`. It also covers return-dirty-then-unwrap and dirty conservation across wallets and quarantine. Under the all-or-nothing clamp (PRD U5 / T3.1), a partially tainted wallet (800 balance, 300 dirty) requesting 800 burns 0 rather than clamping to 500; requesting exactly 500 burns 500 and leaves 300/300. `test/NodaToken.invariants.test.ts` adds a seeded invariant-3 property loop over randomized wallet states (including clean, fully tainted, and partial-taint edges), checking that burn is at most the clean balance, over-clean requests burn 0, the maximum burnable equals `balance - dirty`, finalize payouts equal burn × rate, and total dirty is conserved across wallets and quarantine.

All four `confidentialTransferAndCall` / `confidentialTransferFromAndCall` overloads are intentionally disabled in the MVP and revert with `TransferAndCallDisabled()`: the inherited refund path can pull a recipient's pre-existing taint back to the sender under the dirty-first rule. Use `confidentialTransfer` or `confidentialTransferFrom` instead.

`test/NodaToken.invariants.test.ts` checks the core invariants (`dirty <= balance` for every wallet and transfer-only taint conservation) across deterministic split, mixing, back-and-forth, zero/self/over-balance scenarios and a seeded 100-step randomized sequence over five wallets. Taint is seeded through the test-only `NodaTokenDirtyHarness`; real open-case direct-dirtying coverage lives in `test/NodaToken.cases.test.ts`.

`openCase(originTx)` and `clearCase(caseId)` are callable only by the immutable `council` address; non-council callers revert `OnlyCouncil(caller)` (the same error used by `holdUnwrap` / `releaseUnwrap`). `openCase` validates `1 <= originTx <= transferCount` (`UnknownTransfer(originTx)`) and rejects duplicate origins (`CaseAlreadyOpen(originTx)`), assigns monotonic case ids from `1`, stores `Case { originTx, openedAtTx: transferCount, active: true, traced: false }`, records `caseOfOriginTx[originTx]`, calls `_apply(caseId, origin.to, origin.amount, originTx)`, and emits `Applied(caseId, to, originTx)` before `CaseOpened(caseId, originTx)`. `clearCase` requires an active case (`CaseNotActive(caseId)`) that has not been traced (`CaseAlreadyTraced(caseId)`), flips `active` to false, and emits `CaseCleared(caseId)`. Clearing does not undo already-applied dirty balances or debts (MVP limitation) and does not free the origin transfer for another case. Zero-amount logged transfers are valid origins and apply zero taint. `cases(caseId)`, `getCase(caseId)`, `isCaseActive(caseId)`, and `caseTraced(caseId)` expose public metadata; unknown cases return zero values / false.

Opening a case applies taint through the shared `_apply` primitive and encrypted per-case debt ledger. `_apply` computes `clean = balance - dirty`, `hit = min(value, clean)`, adds `hit` to the account's dirty balance, adds `value - hit` to `_debt[caseId][account]`, and seeds `cursor[caseId][account] = viaTx` only when the cursor is zero; it emits `Applied(caseId, account, viaTx)`. `_debtOf` lazily initializes missing debt entries to encrypted zero, `_readDebt` reads the handle without mutating state, `_addDebt` / `_subDebt` / `_setDebt` keep `FHE.allowThis` on stored handles, and `debtHandleOf(caseId, account)` exposes only the raw handle (zero if never initialized). No user or council address receives ACL access to debt handles.

`trace(caseId, txId)` is permissionless: any EOA can act as keeper and pays gas, with no council/owner restriction. Validations run in this order: active case (`CaseNotActive(caseId)`), existing transfer id in `1..transferCount` (`UnknownTransfer(txId)`), sender already on trace (`AddressNotOnTrace(caseId, from)`), strictly after the sender's cursor (`TraceOutOfOrder(txId, cursor)`), predecessor not skipped (`prevOut <= cursor`, else `TransferSkipped(txId, cursor)`), and strictly before the opening snapshot (`txId < openedAtTx`, else `TransferAfterCaseOpen(txId, openedAtTx)`). On success it sets `cases[caseId].traced = true` (blocking `clearCase` with `CaseAlreadyTraced`), consumes pending `debt[caseId][from]` first via `min(t.amount, debt)`, and if that debt is exhausted can still carry dirty already attributed to the case by `_apply` (tracked per case in `_caseDirty` and clamped by `min(t.amount, caseDirty, senderDirty)`), which lets late-report traces pass taint through an intermediary that absorbed a traced inbound transfer into pre-existing clean funds. It subtracts the consumed debt or sender dirty/case dirty, advances `cursor[caseId][from] = txId`, adds the moved amount to the transfer's stored dirty annotation, and applies it to the recipient through `_apply` (clean hit plus remainder debt, seeding the recipient cursor on first entry), then emits `Traced(caseId, txId)` after `_apply`'s `Applied`. The propagation body is the T5.2 primitive landed with the entrypoint so a successful trace cannot strand taint. No caller gains ACL access to any encrypted handle.

`test/NodaToken.traceOrdering.test.ts` (3 tests against production `NodaToken`) covers all T5.1 trace validations and ordering: `CaseNotActive` for unknown and cleared cases, `UnknownTransfer` for 0 and out-of-range ids, `AddressNotOnTrace`, `TransferSkipped` (including priority over `TransferAfterCaseOpen` when the predecessor is untraced), `TraceOutOfOrder` for re-trace and backwards traces, `TransferAfterCaseOpen` for both at-`openedAtTx` pre-open and post-open transfers, permissionless keeper calls from non-council EOAs, `Traced` emission, sender cursor advancement, `traced = true`, no cursor/flag mutation on failed traces, and `CaseAlreadyTraced` blocking council clear.

`test/NodaToken.tracePropagation.test.ts` (3 tests against production `NodaToken`) covers T5.2 debt propagation with decrypted assertions: a 2-hop chain where each traced transfer moves `min(t.amount, debt)` and the recipient `_apply` splits into immediate dirty plus new debt (including `Transfer.dirty` initialized to zero before trace, then updated and ACL-denied to every participant/keeper), partial-amount propagation where sender debt survives across outgoing transfers and the recipient's clean balance caps its hit, and two overlapping cases tracing the same transfer independently while accumulating `Transfer.dirty` and keeping `dirty <= balance`. Every step asserts invariant 2 (`wallet dirty + quarantine dirty + active-case debt == active reported total`) is unchanged by trace, and a final `returnDirty` moves taint into quarantine without breaking conservation; `Transfer.dirty` is explicitly documented and excluded as a historical annotation.

Keeper and UI assist views: `isTraceable(caseId, txId)` returns whether `trace` would accept the pair right now, sharing the exact validation order and custom errors through `_validateTrace` so the view and mutating entrypoint cannot drift. `caseTraced(caseId)` exposes the trace-started flag, and `getTransfer(txId)` returns public metadata `(from, to, prevOut)` plus raw `amountHandle` / `dirtyHandle` `bytes32` values (zero for unknown ids). These views never revert for ineligible trace inputs except ABI shape errors and never grant ACL access to any handle.

To find the next eligible transfer for an account off-chain without scanning encrypted data, read `Logged(transferId, from, to)` events, filter by `from == account`, and sort by ascending `transferId`. Start from the public `cursor(caseId, account)` (zero means the account is not on the trace) and `openedAtTx` from `cases(caseId)`. Walk candidates with `txId > cursor`, read `prevOut` from `getTransfer(txId)` (or `lastOut` plus the `prevOut` chain), and select the smallest `txId` with `prevOut <= cursor` and `txId < openedAtTx`; `isTraceable(caseId, txId)` confirms the same result. Storage only keeps `lastOut` as the backwards chain tail, so there is deliberately no on-chain sender-to-outgoing-list array.

`test/NodaToken.traceViews.test.ts` (4 tests against production `NodaToken`) covers T5.3: `isTraceable` mirroring every `trace` validation (`CaseNotActive` for unknown/cleared cases, `UnknownTransfer`, `AddressNotOnTrace`, `TraceOutOfOrder`, `TransferSkipped`, `TransferAfterCaseOpen`) plus the happy path with unchanged state on failures, `caseTraced` transitions across open/clear/unknown cases, `getTransfer` metadata and stable raw handles with decryption still limited to transfer parties for amounts and denied to all external actors for dirty handles, zero results for unknown ids, and a demonstration of the documented `Logged` event-scan algorithm for the next eligible outgoing transfer.

Exchange screening: `DUST` is a public constant equal to `1e6` (1 nUSDC at 6 decimals). `screenTransfer(txId)` is callable only by `transfers[txId].to`; unknown ids revert `UnknownTransfer(txId)` before the recipient check, and other callers revert `NotTransferRecipient(txId, caller)`. It returns a fresh encrypted boolean `clean = dirty <= DUST` (using the scalar `FHE.le(euint64, uint64)` overload), grants ACL access on that result only to the recipient and the token contract via `FHE.allowThis` + `FHE.allow(clean, msg.sender)`, emits `Screened(txId, clean)` with the public ciphertext handle (never the value), and stores nothing. Screening reflects the transfer's current `Transfer.dirty`: because a later `trace` can increase it, recipients/exchanges must screen again before releasing funds. `test/NodaToken.screening.test.ts` (5 tests) covers a clean transfer with recipient-only decryption and event args, the DUST boundary matrix (0, 500k, DUST, DUST+1, fully dirty), ordered `UnknownTransfer`/`NotTransferRecipient` reverts with no events, stale re-screening after a real `openCase` + `trace` grows the deposit taint above DUST, and the exact ACL set (recipient + token contract only) via the test-only harness `isBoolAllowedFor` helper.

Clean proof: `proveClean(verifier)` lets a wallet owner prove to a chosen verifier whether their wallet's dirty balance is at or below `DUST`. A zero verifier reverts `InvalidVerifier()` before any storage change. It lazily initializes the caller's dirty balance via `_dirtyOf(msg.sender)` (an uninitialized clean wallet becomes encrypted zero), computes `clean = dirty <= DUST` with the same scalar `FHE.le` threshold as screening, grants ACL access on the fresh result only via `FHE.allowThis(clean)` and `FHE.allow(clean, verifier)`, emits `CleanProof(owner, verifier, clean)` with only public metadata plus the ciphertext handle, and returns the handle. When `verifier == msg.sender` the owner can decrypt their own result; a proof issued to a third party is not decryptable by the owner, and no balance or dirty handle access is ever granted to the verifier. `test/NodaToken.proveClean.test.ts` (6 tests) covers clean-wallet proof with verifier-only decryption and event args, the DUST boundary matrix (0, 500k, DUST, DUST+1, fully dirty) through real `openCase` clean-capping and dirty-first draining, self-verification for clean and dirty wallets, `InvalidVerifier` with no event or dirty initialization, fresh handles plus true-to-false re-evaluation after a later `openCase`, and the exact proof ACL set (verifier + token contract only) alongside dirty/balance ACL denials via the test-only harness.

`test/NodaToken.privacy.test.ts` (9 tests against production `NodaToken`, plus the test-only harness for exact ACL-view assertions) validates the full PRD §9 confidentiality matrix with a readable `canDecrypt(account, handle, type)` helper that records the plugin ACL rejection (`AclUserDecryptionError`: `User <account> is not authorized to decrypt handle <handle>!`). It covers owner-only balances, sender/recipient-only transfer amounts, contract-only wallet and transfer dirty handles, recipient-only `screenTransfer` results, verifier-only `proveClean` results (including third-party proofs unreadable by the owner and self-proofs readable by the owner), contract-only per-case debt handles, and public metadata/events (`getTransfer`, `cases`, `cursor`, `Logged`, `CaseOpened`, `Traced`, `Screened`, `CaseCleared`, `CleanProof`) with positive and negative checks for each row. It also repeats the stale-screening flip after a later trace with the UI obligation to re-screen, exercises the 0/500k/DUST/DUST+1/fully-dirty boundary matrix through both `screenTransfer` and `proveClean`, and runs a mixed victim→thief→intermediary→exchange flow with tainted and honest deposits, keeper traces, false/true screening, honest `proveClean(exchange) == true`, and authorized-only decrypted assertions for balances, transfer amounts, and yes/no results.

`test/NodaToken.trace.test.ts` (8 tests against production `NodaToken`) covers T5.4 end-to-end trace scenarios with shared encrypted-transfer/decrypt helpers, a dedicated quarantine account, `dirty <= balance` across every actor plus quarantine, and invariant 2 after every state change (with `Transfer.dirty` documented as excluded historical annotation): the PRD §5.3 table case opened at theft time with dirty-first transfers and blocked thief unwrap; the late-report trace walkthrough matching the same final numbers (`600/600`, `800/300`, `100/100`) including case-attributed dirty carried onward from an intermediary with clean funds; a 3-hop chain with chain-minimum taint and cursor progression; a 4-way split of 250 each; clean-fund mixing where taint leaves first and the intermediary ends with 300 clean; all five ordering/inactive errors (`TransferSkipped`, `TraceOutOfOrder`, `AddressNotOnTrace`, `TransferAfterCaseOpen`, `CaseNotActive`); two cases traced through the same intermediary with isolated per-case debt/dirty/cursors; and council clear rejection (`CaseAlreadyTraced`) after a real trace.

`test/NodaToken.cases.test.ts` (3 tests) covers council-only `openCase` / `clearCase`, invalid and duplicate origins, monotonic case ids, `caseOfOriginTx`, public metadata/getters, `Applied` / `CaseOpened` / `CaseCleared` events, `openedAtTx` snapshots across later transfers, clear rules including inactive/unknown/repeated clears and `CaseAlreadyTraced` triggered by a real `trace`, a partial direct-taint open (600 hit + 400 debt + cursor), debt-handle ACL denial, and a zero-amount origin open. It uses the configured council EOA as the council caller; the obsolete harness `markCaseTraced` stand-in was removed.

`test/NodaToken.debtLedger.test.ts` (4 tests) exercises the debt ledger through test-only harness exposures (`debtOf`, `addDebt`, `subDebt`, `applyTaint`, `isDebtAllowedFor`): lazy per-case/per-account zero initialization with stable handle reuse, encrypted `_addDebt` / `_subDebt` accumulation, `_apply` clean-cap hits, remainder debt, cursor seeding once and preserving the original cursor on repeat applies, `Applied` events, dirty/debt `FHE.allowThis`-only ACL assertions with owner/council/deployer decryption rejection, and a seeded 12-state randomized property loop asserting `dirty <= balance`, `hit + remainder == value`, per-case debt/cursor isolation, and no ACL leaks.

`test/NodaToken.openCase.test.ts` (6 tests against production `NodaToken`) covers direct dirtying on `openCase`: direct hit (`1000` dirty, `0` debt), partial (`600` dirty, `400` debt from a `1000` origin after `400` forwarded), nothing left (`0` dirty, `1000` debt), pre-existing dirty clean cap (`200` dirty on `600` balance, `500` case -> `400` hit, `600` dirty, `100` debt), zero-moved origin (zero hit/debt with debt handle initialized and cursor seeded), and superseded debt/cursor queryability after later transfers and a second case. Every scenario decrypts dirty/debt assertions, verifies `dirty <= balance` across all actors plus quarantine, confirms `traced` stays false, checks public `debtHandleOf`/`cursor`/`cases`/`caseOfOriginTx` views, and asserts invariant 2 (`wallet dirty + quarantine dirty + active-case debt == reported total`) including non-decryptability of persisted debt handles by users, council, and deployer.

`test/CaseGovernance.test.ts` (6 tests) covers the real `Council` + `NodaToken` pair deployed in the T4.1 order (`USDCMock → Council(members) → NodaToken → setNodaToken`): 2/5 `OPEN_CASE` execution with taint + `CaseOpened`/`Applied` events and threshold/non-member/duplicate/closed-proposal rejections, 3/5 `CLEAR_CASE` (two approvals do not clear, third distinct approval clears and emits `CaseCleared`; applied dirty/debt stay per the MVP limitation), atomic rollback on duplicate `OPEN_CASE` (`CaseAlreadyOpen` leaves the proposal pending at 1 approval), two active cases on one wallet with clearing only the targeted case, 2/5 `HOLD_UNWRAP`/`RELEASE_UNWRAP` blocking and unblocking matured `finalizeUnwrap`, and clear-after-trace rollback (`CaseAlreadyTraced` after a real `trace` propagates taint to the intermediary).

`test/NodaToken.invariants.test.ts` adds an invariant-2 block (5 tests) on production `NodaToken` for direct hit, partial, nothing-left, two cases with one cleared, and `returnDirty` after a case. Because MVP `clearCase` deactivates a case without undoing applied taint, the exact all-opened-case conservation is `wallet dirty + quarantine dirty + all-case debt == all-opened reported`; equivalently `wallet dirty + quarantine dirty + active-case debt == active-reported + cleared-case hit` where `cleared-case hit = origin amount - frozen case debt`. The helper and tests document this deviation from the literal active-only wording in T4.5 and Task 05 must revisit cleared-case accounting when trace lands.

## Gas and HCU benchmarks

`npm run bench` runs `test/NodaToken.benchmarks.test.ts`. The test measures receipt `gasUsed` and `@fhevm/hardhat-plugin-v3` `fhevm.computeTransactionHCU` (a local receipt walker over `FHEVMExecutor` operator events using the vendored v0.14 price table) for the inherited plain ERC-7984 baseline (`contracts/test/ERC7984Baseline.sol`, test-only), NodaToken wrap cold/warm, dirty-first transfer cold/warm, clean unwrap request/finalize, and `returnDirty`, asserting the analytical HCU totals and depth values. Local mock gas is not a coprocessor latency measurement and does not include BSC testnet overhead; the analytical HCU budgets for `openCase` and `trace` are documented in the Task 03 submission log. Both are now implemented; the `trace` path added case-attributed dirty handling in T5.4, so benchmark measurements should be refreshed before final submission.

## Environment

Copy `.env.example` to `.env` and set `BSC_TESTNET_RPC_URL`. Never commit `.env`, RPC URLs with credentials, private keys, or explorer API keys. Prefer the Hardhat keystore for deployment credentials:

```sh
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npx hardhat keystore set ETHERSCAN_API_KEY
```

The seed script additionally reads the five demo signer keys listed above from environment variables when you run the demo seed; keep them out of git and use dedicated throwaway testnet wallets.

## Networks

- `localhost`: local Hardhat node, chain ID `31337`.
- `bscTestnet`: BNB Smart Chain testnet, chain ID `97`. Provide `BSC_TESTNET_RPC_URL` and `BSC_TESTNET_PRIVATE_KEY` through the Hardhat keystore or environment variables (`npx hardhat keystore set ...`). Secrets must never be committed.

## Local node and Ignition deployment

Use two terminals from `contracts/` to smoke-test the deployment path on chain ID `31337`:

```sh
# Terminal 1: start the local node (leave it running)
npx hardhat node
```

The FHEVM plugin prepares the cleartext mock stack before the node starts accepting requests and prints a line like `fhevm: cleartext FHEVM stack on 'node' (chainId 31337) ... verified`. Add `-vvv` to list the mock contract addresses.

```sh
# Terminal 2: deploy USDCMock and SpikeProbe, then verify the deployment
npx hardhat ignition deploy ignition/modules/Foundation.ts --network localhost
npx hardhat run scripts/smoke.ts
```

`npm run deploy:local` and `npm run smoke:local` are aliases for the two commands above. Ignition writes the deployment output to `ignition/deployments/chain-31337/deployed_addresses.json` (ignored by git). The smoke script reads `FoundationModule#USDCMock` and `FoundationModule#SpikeProbe` from that file, checks chain ID `31337`, calls read functions on both contracts, and verifies the probe's FHEVM coprocessor configuration against the local mock stack.

To redeploy from scratch on the same node, pass `--reset`:

```sh
npx hardhat ignition deploy ignition/modules/Foundation.ts --network localhost --reset
```

## CI

`.github/workflows/ci.yml` runs on Node 22: `npm ci`, `npm run lint`, then `npm run build && npm test` in `contracts/`.
