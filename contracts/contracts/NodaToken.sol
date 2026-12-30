// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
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

    /// @notice Address of the council contract authorized to open and clear cases.
    address public immutable council;

    /// @notice Address that receives taint returned by wallets clearing themselves.
    address public immutable quarantine;

    /// @notice Minimum delay in seconds before an unwrap request can be finalized.
    uint64 public immutable unwrapDelay;

    /// @notice Last outgoing transfer id logged for each sender (0 if none).
    mapping(address sender => uint64) public lastOut;

    /// @notice Monotonic id of the latest logged transfer (ids start at 1; 0 means none).
    uint64 public transferCount;

    /// @dev Encrypted portion of each account's balance that is linked to reported stolen funds.
    mapping(address account => euint64) private _dirty;

    /// @dev Transfers indexed by their monotonic id.
    mapping(uint64 transferId => Transfer) private _transfers;

    /// @notice Emitted once for every logged non-mint/non-burn transfer.
    event Logged(uint64 indexed transferId, address indexed from, address indexed to);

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
