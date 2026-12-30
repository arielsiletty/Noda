// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";

/// @title SpikeProbe
/// @notice Throwaway compatibility probe for Task 01 feature 02.
/// @dev Proves that OpenZeppelin 0.5.3, FHEVM 0.14.9, and the dirty-first `_update`
///      override compile and behave on the mock chain. Not production code.
contract SpikeProbe is ERC7984ERC20Wrapper, ZamaBscConfig {
    mapping(address account => euint64) private _dirty;

    constructor(
        IERC20 underlying_
    ) ERC7984("Spike Noda", "spikeNODA", "") ERC7984ERC20Wrapper(underlying_) {}

    /// @notice Returns the encrypted dirty amount stored for `account`.
    function dirtyOf(address account) external view returns (euint64) {
        return _dirty[account];
    }

    /// @notice Test-only helper to seed taint so the probe can exercise dirty-first transfers.
    function seedDirty(
        address account,
        externalEuint64 encryptedDirty,
        bytes calldata inputProof
    ) external {
        euint64 dirty = FHE.fromExternal(encryptedDirty, inputProof);
        _setDirty(account, dirty);
    }

    function _update(
        address from,
        address to,
        euint64 amount
    ) internal override returns (euint64 moved) {
        moved = super._update(from, to, amount);

        if (from != address(0) && to != address(0)) {
            euint64 fromDirty = _dirtyOf(from);
            euint64 transferredDirty = FHE.min(moved, fromDirty);
            euint64 remainingDirty = FHE.sub(fromDirty, transferredDirty);
            _setDirty(from, remainingDirty);

            // When from == to, the receiver base must be the post-debit sender value so
            // the net taint stays unchanged instead of losing `transferredDirty`.
            euint64 receiverDirty = from == to ? remainingDirty : _dirtyOf(to);
            _setDirty(to, FHE.add(receiverDirty, transferredDirty));
        }
    }

    /// @dev Lazily initializes an uninitialized storage handle before FHE arithmetic.
    function _dirtyOf(address account) private returns (euint64 dirty) {
        dirty = _dirty[account];
        if (!FHE.isInitialized(dirty)) {
            dirty = FHE.asEuint64(0);
            _dirty[account] = dirty;
        }
        FHE.allowThis(dirty);
    }

    function _setDirty(address account, euint64 dirty) private {
        _dirty[account] = dirty;
        FHE.allowThis(dirty);
    }
}
