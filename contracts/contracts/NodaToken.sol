// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";

/// @title NodaToken
/// @notice Confidential wrapper token for USDCMock that carries an encrypted taint ("dirty") balance per wallet.
/// @dev Each wallet has two encrypted values: its confidential `balance` (inherited from {ERC7984}) and an
///      internal `dirty` balance representing the portion of that balance linked to reported stolen funds.
///      The taint follows transfers automatically without revealing any amount, and can never be unwrapped
///      to the public underlying token. This contract wires the wrapper, metadata, chain configuration,
///      operational addresses, encrypted dirty-balance state, and public transfer log.
contract NodaToken is ERC7984ERC20Wrapper, ZamaBscConfig {
    /// @notice Thrown when a required constructor address is the zero address.
    error ZeroAddress();

    /// @notice Thrown when a caller attempts to use the disabled transfer-and-call entry points.
    /// @dev The refund path of the inherited transfer-and-call flow can pull a recipient's pre-existing
    ///      taint back to the sender under the dirty-first rule, so the MVP disables all transfer-and-call
    ///      entry points. Use {confidentialTransfer} or {confidentialTransferFrom} instead.
    error TransferAndCallDisabled();

    /// @notice Thrown when a non-council address calls a council-only function.
    error OnlyCouncil(address caller);

    /// @notice Thrown when opening a case on a transfer id that does not exist.
    error UnknownTransfer(uint64 originTx);

    /// @notice Thrown when a caller other than the transfer recipient tries to screen it.
    error NotTransferRecipient(uint64 txId, address caller);

    /// @notice Thrown when proveClean is called with the zero address as verifier.
    error InvalidVerifier();

    /// @notice Thrown when opening a second case on the same origin transfer.
    error CaseAlreadyOpen(uint64 originTx);

    /// @notice Thrown when clearing a case that is inactive or does not exist.
    error CaseNotActive(uint256 caseId);

    /// @notice Thrown when clearing a case after tracing has started.
    error CaseAlreadyTraced(uint256 caseId);

    /// @notice Thrown when tracing a transfer whose sender is not on the case's trace yet.
    error AddressNotOnTrace(uint256 caseId, address account);

    /// @notice Thrown when tracing a transfer id that is not after the sender's current cursor.
    error TraceOutOfOrder(uint64 txId, uint64 senderCursor);

    /// @notice Thrown when tracing a transfer while an earlier outgoing transfer from the same sender is unprocessed.
    error TransferSkipped(uint64 txId, uint64 senderCursor);

    /// @notice Thrown when tracing a transfer logged at or after the case was opened.
    error TransferAfterCaseOpen(uint64 txId, uint64 openedAtTx);

    /// @notice Thrown when an unwrap request id has no pending request metadata.
    error UnwrapNotFound(bytes32 unwrapRequestId);

    /// @notice Thrown when finalizing an unwrap before its delay has elapsed.
    error UnwrapNotYetFinalizable(uint256 availableAt);

    /// @notice Thrown when finalizing an unwrap held by the council.
    error UnwrapHeld(bytes32 unwrapRequestId);

    /// @notice Public metadata and encrypted handles for one logged transfer.
    /// @dev `amount` is the actually moved amount and `dirty` is the taint that left on this transfer.
    ///      Both are ciphertext handles; only public metadata is ever emitted in events.
    struct Transfer {
        address from;
        address to;
        euint64 amount;
        euint64 dirty;
        uint64 prevOut;
    }

    /// @notice Public metadata for a reported case.
    /// @dev `openedAtTx` snapshots `transferCount` when the case opens, and `traced` becomes true once
    ///      tracing has started for the case.
    struct Case {
        uint64 originTx;
        uint64 openedAtTx;
        bool active;
        bool traced;
    }

    /// @dev Outcome of the shared trace eligibility check used by both {trace} and {isTraceable}.
    enum TraceStatus {
        Ok,
        CaseNotActive,
        UnknownTransfer,
        AddressNotOnTrace,
        TraceOutOfOrder,
        TransferSkipped,
        TransferAfterCaseOpen
    }

    /// @notice Address of the council contract authorized to open and clear cases.
    address public immutable council;

    /// @notice Address that receives taint returned by wallets clearing themselves.
    address public immutable quarantine;

    /// @notice Minimum delay in seconds before an unwrap request can be finalized.
    uint64 public immutable unwrapDelay;

    /// @notice Maximum transfer taint considered clean when screening (1 nUSDC at 6 decimals).
    uint64 public constant DUST = 1e6;

    /// @notice Last outgoing transfer id logged for each sender (0 if none).
    mapping(address sender => uint64) public lastOut;

    /// @notice Monotonic id of the latest logged transfer (ids start at 1; 0 means none).
    uint64 public transferCount;

    /// @notice Number of pending unwrap requests that have not been finalized yet.
    uint256 public pendingUnwrapCount;

    /// @notice Number of cases opened so far (case ids start at 1).
    uint256 public caseCount;

    /// @notice Public case metadata indexed by monotonic case id.
    mapping(uint256 caseId => Case) public cases;

    /// @notice Case id opened on each origin transfer id (0 means no case).
    mapping(uint64 originTx => uint256 caseId) public caseOfOriginTx;

    /// @notice Last outgoing transfer processed for an account in a case (0 means not on the trace).
    mapping(uint256 caseId => mapping(address account => uint64)) public cursor;

    /// @dev Encrypted portion of each account's balance that is linked to reported stolen funds.
    mapping(address account => euint64) private _dirty;

    /// @dev Unapplied taint per case and account that tracing can propagate later.
    mapping(uint256 caseId => mapping(address account => euint64)) private _debt;

    /// @dev Portion of an account's dirty balance attributable to a case's applied hits.
    ///      Used by late-report tracing when a sender has no remaining debt but still carries case taint.
    mapping(uint256 caseId => mapping(address account => euint64)) private _caseDirty;

    /// @dev Transfers indexed by their monotonic id.
    mapping(uint64 transferId => Transfer) private _transfers;

    /// @dev Block timestamp when an unwrap request was created (zero means not pending).
    mapping(bytes32 unwrapRequestId => uint64 requestedAt) private _unwrapRequestedAt;

    /// @dev Whether the council has put an unwrap request on hold.
    mapping(bytes32 unwrapRequestId => bool held) private _heldUnwraps;

    /// @notice Emitted once for every logged non-mint/non-burn transfer.
    event Logged(uint64 indexed transferId, address indexed from, address indexed to);

    /// @notice Emitted when the council opens a case on an origin transfer.
    event CaseOpened(uint256 indexed caseId, uint64 indexed originTx);

    /// @notice Emitted when the council clears an active, untraced case.
    event CaseCleared(uint256 indexed caseId);

    /// @notice Emitted when taint is applied to an account for a case.
    event Applied(uint256 indexed caseId, address indexed account, uint64 indexed viaTx);

    /// @notice Emitted when a keeper traces a logged transfer for an active case.
    event Traced(uint256 indexed caseId, uint64 indexed txId);

    /// @notice Emitted when the recipient of a transfer obtains its encrypted clean/dirty result.
    event Screened(uint64 indexed txId, ebool clean);

    /// @notice Emitted when a wallet owner proves its clean/dirty status to a chosen verifier.
    event CleanProof(address indexed owner, address indexed verifier, ebool clean);

    /// @notice Emitted when a wallet returns its dirty balance to the quarantine address.
    event DirtyReturned(
        address indexed from,
        address indexed quarantine,
        uint64 indexed transferId
    );

    /// @notice Emitted when the council places a pending unwrap request on hold.
    event UnwrapHeldByCouncil(bytes32 indexed unwrapRequestId);

    /// @notice Emitted when the council releases a held unwrap request.
    event UnwrapReleasedByCouncil(bytes32 indexed unwrapRequestId);

    /// @dev Restricts a function to the council address fixed at deployment.
    modifier onlyCouncil() {
        if (msg.sender != council) {
            revert OnlyCouncil(msg.sender);
        }
        _;
    }

    constructor(
        IERC20 underlying_,
        address council_,
        address quarantine_,
        uint64 unwrapDelay_
    ) ERC7984("Noda USDC", "nUSDC", "") ERC7984ERC20Wrapper(underlying_) ZamaBscConfig() {
        if (
            address(underlying_) == address(0) ||
            council_ == address(0) ||
            quarantine_ == address(0)
        ) {
            revert ZeroAddress();
        }

        council = council_;
        quarantine = quarantine_;
        unwrapDelay = unwrapDelay_;
    }

    /// @notice Returns the public ciphertext handle of `account`'s encrypted dirty balance.
    /// @dev A zero handle means the balance has not been initialized yet. The handle never grants decryption rights.
    function dirtyHandleOf(address account) external view returns (bytes32) {
        return euint64.unwrap(_dirty[account]);
    }

    /// @notice Returns public metadata and ciphertext handles for transfer `transferId`.
    /// @dev Handles are returned as raw `bytes32`; this view never grants ACL access or decrypts values.
    function getTransfer(
        uint64 transferId
    )
        external
        view
        returns (
            address from,
            address to,
            uint64 prevOut,
            bytes32 amountHandle,
            bytes32 dirtyHandle
        )
    {
        Transfer storage transfer = _transfers[transferId];
        return (
            transfer.from,
            transfer.to,
            transfer.prevOut,
            euint64.unwrap(transfer.amount),
            euint64.unwrap(transfer.dirty)
        );
    }

    /// @notice Returns public metadata for `caseId`; an unknown case returns all zero values.
    function getCase(
        uint256 caseId
    ) external view returns (uint64 originTx, uint64 openedAtTx, bool active, bool traced) {
        Case storage kase = cases[caseId];
        return (kase.originTx, kase.openedAtTx, kase.active, kase.traced);
    }

    /// @notice Returns whether the council has placed the pending unwrap request `unwrapRequestId` on hold.
    /// @dev Returns false for unknown, released, or finalized requests.
    function isUnwrapHeld(bytes32 unwrapRequestId) external view returns (bool) {
        return _heldUnwraps[unwrapRequestId];
    }

    /// @notice Returns whether `caseId` is currently active (false for unknown or cleared cases).
    function isCaseActive(uint256 caseId) external view returns (bool) {
        return cases[caseId].active;
    }

    /// @notice Returns whether tracing has started for `caseId` (false for unknown or untraced cases).
    function caseTraced(uint256 caseId) external view returns (bool) {
        return cases[caseId].traced;
    }

    /// @notice Returns whether {trace} would accept `(caseId, txId)` right now.
    /// @dev Mirrors every {trace} validation through the shared {_validateTrace} helper. This view never
    ///      reverts for ineligible inputs and never grants ACL access to any ciphertext.
    function isTraceable(uint256 caseId, uint64 txId) external view returns (bool) {
        (TraceStatus status, , , ) = _validateTrace(caseId, txId);
        return status == TraceStatus.Ok;
    }

    /// @notice Returns the raw ciphertext handle of `account`'s unapplied taint debt for `caseId`.
    /// @dev A zero handle means no debt was ever recorded for that case/account pair. The handle never
    ///      grants decryption rights to any account.
    function debtHandleOf(uint256 caseId, address account) external view returns (bytes32) {
        return euint64.unwrap(_debt[caseId][account]);
    }

    /// @notice Opens a case on a logged transfer and applies its direct taint effect.
    /// @dev Council-only. The origin transfer must exist and must not already have a case. The case
    ///      snapshots the current `transferCount` in `openedAtTx`, applies the origin amount to the
    ///      recipient through {_apply}, and emits {Applied} before {CaseOpened}. A zero-amount origin
    ///      transfer is allowed and applies zero taint.
    /// @return caseId The monotonic id assigned to the new case.
    function openCase(uint64 originTx) external onlyCouncil returns (uint256 caseId) {
        if (originTx == 0 || originTx > transferCount) {
            revert UnknownTransfer(originTx);
        }
        if (caseOfOriginTx[originTx] != 0) {
            revert CaseAlreadyOpen(originTx);
        }

        caseId = ++caseCount;
        cases[caseId] = Case({
            originTx: originTx,
            openedAtTx: transferCount,
            active: true,
            traced: false
        });
        caseOfOriginTx[originTx] = caseId;

        Transfer storage origin = _transfers[originTx];
        _apply(caseId, origin.to, origin.amount, originTx);

        emit CaseOpened(caseId, originTx);
    }

    /// @notice Clears an active case before any tracing has started.
    /// @dev Council-only. MVP limitation: clearing only flips `active` to false. Dirty balances and
    ///      unapplied debts already recorded for the case remain encrypted and mixed with any other
    ///      cases affecting the same accounts, so clearing does not undo applied taint. Cases that
    ///      have already been traced cannot be cleared (`CaseAlreadyTraced`).
    function clearCase(uint256 caseId) external onlyCouncil {
        Case storage kase = cases[caseId];
        if (!kase.active) {
            revert CaseNotActive(caseId);
        }
        if (kase.traced) {
            revert CaseAlreadyTraced(caseId);
        }

        kase.active = false;
        emit CaseCleared(caseId);
    }

    /// @notice Traces one outgoing transfer for an active case, propagating unapplied taint to its recipient.
    /// @dev Permissionless: any caller can act as a keeper and pays gas. Transfers must be traced strictly in
    ///      order along each sender's outgoing chain using the public `cursor` and `prevOut` links, and only
    ///      pre-open transfers (`txId < openedAtTx`) are eligible. The encrypted move amount consumes pending
    ///      `debt[caseId][from]` first; when that debt is exhausted, a late trace may still carry dirty already
    ///      attributed to the case (seen when an intermediary with clean funds forwards traced-in taint). No
    ///      caller receives ACL access to any ciphertext. Marks the case `traced` (blocking MVP clearing) and
    ///      emits {Applied} via {_apply} before {Traced}.
    function trace(uint256 caseId, uint64 txId) external {
        (
            TraceStatus status,
            Transfer storage t,
            uint64 senderCursor,
            uint64 openedAtTx
        ) = _validateTrace(caseId, txId);

        if (status == TraceStatus.CaseNotActive) {
            revert CaseNotActive(caseId);
        }
        if (status == TraceStatus.UnknownTransfer) {
            revert UnknownTransfer(txId);
        }
        if (status == TraceStatus.AddressNotOnTrace) {
            revert AddressNotOnTrace(caseId, t.from);
        }
        if (status == TraceStatus.TraceOutOfOrder) {
            revert TraceOutOfOrder(txId, senderCursor);
        }
        if (status == TraceStatus.TransferSkipped) {
            revert TransferSkipped(txId, senderCursor);
        }
        if (status == TraceStatus.TransferAfterCaseOpen) {
            revert TransferAfterCaseOpen(txId, openedAtTx);
        }

        cases[caseId].traced = true;

        euint64 move = _takeTraceMove(caseId, t.from, t.amount);
        cursor[caseId][t.from] = txId;

        euint64 previous = t.dirty;
        if (!FHE.isInitialized(previous)) {
            previous = FHE.asEuint64(0);
        }
        t.dirty = FHE.add(previous, move);
        FHE.allowThis(t.dirty);

        _apply(caseId, t.to, move, txId);

        emit Traced(caseId, txId);
    }

    /// @dev Consumes up to `amount` of traceable taint from `sender` for `caseId` and returns the
    ///      encrypted amount to propagate. Pending case debt is consumed first. If no debt remains,
    ///      a late trace can carry dirty already applied for this case (for example when an
    ///      intermediary with a clean cushion absorbed a traced inbound transfer before forwarding).
    function _takeTraceMove(
        uint256 caseId,
        address sender,
        euint64 amount
    ) internal returns (euint64 move) {
        euint64 debt = _debtOf(caseId, sender);
        euint64 caseDirty = _caseDirtyOf(caseId, sender);
        euint64 senderDirty = _dirtyOf(sender);
        euint64 zero = FHE.asEuint64(0);

        ebool hasDebt = FHE.gt(debt, uint64(0));
        euint64 debtMove = FHE.min(amount, debt);
        euint64 dirtyMove = FHE.min(amount, FHE.min(caseDirty, senderDirty));
        move = FHE.select(hasDebt, debtMove, dirtyMove);

        euint64 debtReduction = FHE.select(hasDebt, move, zero);
        _subDebt(caseId, sender, debtReduction);

        euint64 dirtyReduction = FHE.select(hasDebt, zero, move);
        _setDirty(sender, FHE.sub(senderDirty, dirtyReduction));
        _setCaseDirty(caseId, sender, FHE.sub(caseDirty, dirtyReduction));
    }

    /// @dev Shared trace eligibility check used by {trace} and {isTraceable}. Validation order matches
    ///      the custom-error order: active case, existing transfer, sender on trace, ordering, skip, open
    ///      snapshot. Returns the eligible transfer storage pointer plus values needed for error arguments.
    function _validateTrace(
        uint256 caseId,
        uint64 txId
    )
        internal
        view
        returns (
            TraceStatus status,
            Transfer storage transfer,
            uint64 senderCursor,
            uint64 openedAtTx
        )
    {
        Case storage kase = cases[caseId];
        openedAtTx = kase.openedAtTx;
        transfer = _transfers[txId];

        if (!kase.active) {
            return (TraceStatus.CaseNotActive, transfer, 0, openedAtTx);
        }
        if (txId == 0 || txId > transferCount) {
            return (TraceStatus.UnknownTransfer, transfer, 0, openedAtTx);
        }

        senderCursor = cursor[caseId][transfer.from];
        if (senderCursor == 0) {
            return (TraceStatus.AddressNotOnTrace, transfer, 0, openedAtTx);
        }
        if (txId <= senderCursor) {
            return (TraceStatus.TraceOutOfOrder, transfer, senderCursor, openedAtTx);
        }
        if (transfer.prevOut > senderCursor) {
            return (TraceStatus.TransferSkipped, transfer, senderCursor, openedAtTx);
        }
        if (txId >= openedAtTx) {
            return (TraceStatus.TransferAfterCaseOpen, transfer, senderCursor, openedAtTx);
        }

        return (TraceStatus.Ok, transfer, senderCursor, openedAtTx);
    }

    /// @notice Screens transfer `txId` for its recipient and returns whether its taint is at or below {DUST}.
    /// @dev Callable only by `transfers[txId].to`. The result reflects the transfer's current dirty
    ///      annotation: a later {trace} can increase it, so callers should screen again before relying on
    ///      an earlier result (for example immediately before releasing deposit funds). The encrypted result
    ///      is readable only by the recipient and this contract; no external actor receives dirty access.
    function screenTransfer(uint64 txId) external returns (ebool clean) {
        if (txId == 0 || txId > transferCount) {
            revert UnknownTransfer(txId);
        }

        Transfer storage t = _transfers[txId];
        if (msg.sender != t.to) {
            revert NotTransferRecipient(txId, msg.sender);
        }

        euint64 dirty = t.dirty;
        if (!FHE.isInitialized(dirty)) {
            dirty = FHE.asEuint64(0);
        }
        clean = FHE.le(dirty, DUST);
        FHE.allowThis(clean);
        FHE.allow(clean, msg.sender);
        emit Screened(txId, clean);
    }

    /// @notice Proves to `verifier` whether the caller's wallet dirty balance is at or below {DUST}.
    /// @dev The result is `true` iff `dirty[msg.sender] <= DUST` (same inclusive threshold as
    ///      {screenTransfer}). Only `verifier` receives ACL access to the fresh result handle; when
    ///      `verifier == msg.sender` the owner can read their own result, while a proof issued to a
    ///      third party is not decryptable by the owner. No balance or dirty handle access is granted.
    ///      A wallet with an uninitialized dirty handle is lazily initialized to encrypted zero.
    /// @param verifier Address allowed to decrypt the returned yes/no result; must not be zero.
    /// @return clean Encrypted boolean that is true iff the caller's dirty balance is at or below {DUST}.
    function proveClean(address verifier) external returns (ebool clean) {
        if (verifier == address(0)) {
            revert InvalidVerifier();
        }

        euint64 dirty = _dirtyOf(msg.sender);
        clean = FHE.le(dirty, DUST);
        FHE.allowThis(clean);
        FHE.allow(clean, verifier);
        emit CleanProof(msg.sender, verifier, clean);
    }

    /// @notice Sends the caller's entire encrypted dirty balance to the quarantine address.
    /// @dev A caller whose dirty handle was never initialized (a never-tainted clean wallet) is a silent
    ///      no-op returning `0`: no transfer, no log entry, and no event. Once the dirty handle exists it is
    ///      transferred even if its encrypted value is zero, since the contract cannot branch on ciphertext.
    ///      Relies on the `dirty <= balance` invariant and the dirty-first rule so the moved amount equals
    ///      the caller's dirty balance; the caller's dirty becomes zero and quarantine receives exactly that
    ///      taint. Uses the standard transfer path, so it emits `ConfidentialTransfer`, appends a transfer
    ///      log entry, and advances the caller's outgoing chain. Grants quarantine no extra ACL on dirty state.
    /// @return transferId The id of the logged transfer, or `0` for an uninitialized clean wallet.
    function returnDirty() external returns (uint64 transferId) {
        euint64 dirty = _readDirty(msg.sender);
        if (!FHE.isInitialized(dirty)) {
            return 0;
        }

        _transfer(msg.sender, quarantine, dirty);
        transferId = lastOut[msg.sender];
        emit DirtyReturned(msg.sender, quarantine, transferId);
    }

    /// @dev Returns `account`'s encrypted dirty balance, lazily initializing it to encrypted zero.
    ///      Only this contract receives ACL access to the stored handle.
    function _dirtyOf(address account) internal returns (euint64 dirty) {
        dirty = _dirty[account];
        if (!FHE.isInitialized(dirty)) {
            dirty = FHE.asEuint64(0);
            _dirty[account] = dirty;
        }
        FHE.allowThis(dirty);
    }

    /// @dev Stores `account`'s encrypted dirty balance and grants this contract ACL access to it.
    function _setDirty(address account, euint64 value) internal {
        _dirty[account] = value;
        FHE.allowThis(value);
    }

    /// @dev Reads `account`'s dirty handle without initializing storage or changing ACL state.
    function _readDirty(address account) internal view returns (euint64) {
        return _dirty[account];
    }

    /// @dev Returns `account`'s encrypted debt for `caseId`, lazily initializing it to encrypted zero.
    ///      Only this contract receives ACL access to the stored handle.
    function _debtOf(uint256 caseId, address account) internal returns (euint64 debt) {
        debt = _debt[caseId][account];
        if (!FHE.isInitialized(debt)) {
            debt = FHE.asEuint64(0);
            _debt[caseId][account] = debt;
        }
        FHE.allowThis(debt);
    }

    /// @dev Reads `account`'s debt handle for `caseId` without initializing storage or changing ACL state.
    function _readDebt(uint256 caseId, address account) internal view returns (euint64) {
        return _debt[caseId][account];
    }

    /// @dev Stores `account`'s encrypted debt for `caseId` and grants this contract ACL access.
    function _setDebt(uint256 caseId, address account, euint64 value) internal {
        _debt[caseId][account] = value;
        FHE.allowThis(value);
    }

    /// @dev Adds `value` to `account`'s encrypted debt for `caseId`.
    function _addDebt(uint256 caseId, address account, euint64 value) internal {
        _setDebt(caseId, account, FHE.add(_debtOf(caseId, account), value));
    }

    /// @dev Subtracts `value` from `account`'s encrypted debt for `caseId`; callers guarantee
    ///      `value <= debt` (for example via `FHE.min`).
    function _subDebt(uint256 caseId, address account, euint64 value) internal {
        _setDebt(caseId, account, FHE.sub(_debtOf(caseId, account), value));
    }

    /// @dev Returns `account`'s case-attributed dirty balance for `caseId`, lazily initializing it
    ///      to encrypted zero. Only this contract receives ACL access to the stored handle.
    function _caseDirtyOf(uint256 caseId, address account) internal returns (euint64 caseDirty) {
        caseDirty = _caseDirty[caseId][account];
        if (!FHE.isInitialized(caseDirty)) {
            caseDirty = FHE.asEuint64(0);
            _caseDirty[caseId][account] = caseDirty;
        }
        FHE.allowThis(caseDirty);
    }

    /// @dev Stores `account`'s case-attributed dirty balance for `caseId` and grants this contract ACL access.
    function _setCaseDirty(uint256 caseId, address account, euint64 value) internal {
        _caseDirty[caseId][account] = value;
        FHE.allowThis(value);
    }

    /// @dev Applies up to `value` of taint to `account` for `caseId`. The portion covered by the
    ///      account's clean balance is added to its dirty balance; the remainder is recorded as debt.
    ///      The account's trace cursor is seeded with `viaTx` only on first entry. Emits {Applied}.
    function _apply(uint256 caseId, address account, euint64 value, uint64 viaTx) internal {
        euint64 currentDirty = _dirtyOf(account);
        euint64 clean = FHE.sub(confidentialBalanceOf(account), currentDirty);
        euint64 hit = FHE.min(value, clean);
        euint64 newDirty = FHE.add(currentDirty, hit);
        euint64 remainder = FHE.sub(value, hit);

        _setDirty(account, newDirty);
        _addDebt(caseId, account, remainder);
        _setCaseDirty(caseId, account, FHE.add(_caseDirtyOf(caseId, account), hit));

        if (cursor[caseId][account] == 0) {
            cursor[caseId][account] = viaTx;
        }

        emit Applied(caseId, account, viaTx);
    }

    /// @dev Appends a non-mint/non-burn transfer to the public log and sender's outgoing chain.
    ///      Stores only encrypted handles and public metadata, and grants ACL access only to this contract.
    function _log(
        address from,
        address to,
        euint64 moved,
        euint64 dirtyMoved
    ) internal returns (uint64 transferId) {
        transferId = ++transferCount;
        uint64 prevOut = lastOut[from];
        lastOut[from] = transferId;

        if (!FHE.isInitialized(moved)) {
            moved = FHE.asEuint64(0);
        }
        if (!FHE.isInitialized(dirtyMoved)) {
            dirtyMoved = FHE.asEuint64(0);
        }

        FHE.allowThis(moved);
        FHE.allowThis(dirtyMoved);

        _transfers[transferId] = Transfer({
            from: from,
            to: to,
            amount: moved,
            dirty: dirtyMoved,
            prevOut: prevOut
        });

        emit Logged(transferId, from, to);
    }

    /// @dev Applies the dirty-first rule on every balance update:
    ///      - mint (`from == 0`): creates clean balance only;
    ///      - burn (`to == 0`): clamps the burn amount to the clean balance (`balance - dirty`);
    ///      - transfer: moves `min(moved, dirty[from])` of taint first, then logs the transfer.
    function _update(
        address from,
        address to,
        euint64 amount
    ) internal override returns (euint64 moved) {
        if (to == address(0)) {
            euint64 fromDirty = _dirtyOf(from);
            euint64 clean = FHE.sub(confidentialBalanceOf(from), fromDirty);
            amount = FHE.select(FHE.le(amount, clean), amount, FHE.asEuint64(0));
        }

        moved = super._update(from, to, amount);

        // Defensive: every downstream FHE operation expects an initialized handle, even for zero moves.
        if (!FHE.isInitialized(moved)) {
            moved = FHE.asEuint64(0);
            FHE.allowThis(moved);
        }

        if (from != address(0) && to != address(0)) {
            euint64 fromDirty = _dirtyOf(from);
            euint64 dirtyMoved = FHE.min(moved, fromDirty);
            euint64 newFromDirty = FHE.sub(fromDirty, dirtyMoved);
            _setDirty(from, newFromDirty);

            euint64 newToDirty =
                from == to ? FHE.add(newFromDirty, dirtyMoved) : FHE.add(_dirtyOf(to), dirtyMoved);
            _setDirty(to, newToDirty);

            _log(from, to, moved, dirtyMoved);
        }
    }

    /// @dev Records the request timestamp and increments the pending counter for every unwrap request.
    function _unwrap(
        address from,
        address to,
        euint64 amount
    ) internal override returns (bytes32 unwrapRequestId) {
        unwrapRequestId = super._unwrap(from, to, amount);
        _unwrapRequestedAt[unwrapRequestId] = uint64(block.timestamp);
        pendingUnwrapCount += 1;
    }

    /// @notice Finalizes a matured, non-held unwrap request and pays underlying tokens to its receiver.
    /// @dev Clears wrapper-side metadata before calling the inherited finalizer so reentrancy sees
    ///      {UnwrapNotFound}. Reverts if the request is unknown, still inside the delay, or held.
    function finalizeUnwrap(
        bytes32 unwrapRequestId,
        uint64 unwrapAmountCleartext,
        bytes calldata decryptionProof
    ) public override {
        uint64 requestedAt = _unwrapRequestedAt[unwrapRequestId];
        if (requestedAt == 0) {
            revert UnwrapNotFound(unwrapRequestId);
        }

        uint256 availableAt = uint256(requestedAt) + unwrapDelay;
        if (block.timestamp < availableAt) {
            revert UnwrapNotYetFinalizable(availableAt);
        }
        if (_heldUnwraps[unwrapRequestId]) {
            revert UnwrapHeld(unwrapRequestId);
        }

        delete _unwrapRequestedAt[unwrapRequestId];
        delete _heldUnwraps[unwrapRequestId];
        pendingUnwrapCount -= 1;

        super.finalizeUnwrap(unwrapRequestId, unwrapAmountCleartext, decryptionProof);
    }

    /// @notice Places a pending unwrap request on hold so it cannot be finalized.
    /// @dev Only callable by the council. Reverts for unknown or already finalized requests.
    function holdUnwrap(bytes32 unwrapRequestId) external onlyCouncil {
        if (_unwrapRequestedAt[unwrapRequestId] == 0) {
            revert UnwrapNotFound(unwrapRequestId);
        }
        _heldUnwraps[unwrapRequestId] = true;
        emit UnwrapHeldByCouncil(unwrapRequestId);
    }

    /// @notice Releases a held unwrap request so it can be finalized once its delay has elapsed.
    /// @dev Only callable by the council. Reverts for unknown or already finalized requests.
    function releaseUnwrap(bytes32 unwrapRequestId) external onlyCouncil {
        if (_unwrapRequestedAt[unwrapRequestId] == 0) {
            revert UnwrapNotFound(unwrapRequestId);
        }
        delete _heldUnwraps[unwrapRequestId];
        emit UnwrapReleasedByCouncil(unwrapRequestId);
    }

    /// @notice Disabled in the MVP: use {confidentialTransfer} instead.
    function confidentialTransferAndCall(
        address,
        externalEuint64,
        bytes calldata,
        bytes calldata
    ) public pure override(ERC7984, IERC7984) returns (euint64) {
        revert TransferAndCallDisabled();
    }

    /// @notice Disabled in the MVP: use {confidentialTransfer} instead.
    function confidentialTransferAndCall(
        address,
        euint64,
        bytes calldata
    ) public pure override(ERC7984, IERC7984) returns (euint64) {
        revert TransferAndCallDisabled();
    }

    /// @notice Disabled in the MVP: use {confidentialTransferFrom} instead.
    function confidentialTransferFromAndCall(
        address,
        address,
        externalEuint64,
        bytes calldata,
        bytes calldata
    ) public pure override(ERC7984, IERC7984) returns (euint64) {
        revert TransferAndCallDisabled();
    }

    /// @notice Disabled in the MVP: use {confidentialTransferFrom} instead.
    function confidentialTransferFromAndCall(
        address,
        address,
        euint64,
        bytes calldata
    ) public pure override(ERC7984, IERC7984) returns (euint64) {
        revert TransferAndCallDisabled();
    }
}
