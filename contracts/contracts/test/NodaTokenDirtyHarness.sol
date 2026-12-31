// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {NodaToken} from "../NodaToken.sol";

/// @title NodaTokenDirtyHarness
/// @notice Test-only subclass exposing the internal dirty-balance helpers of {NodaToken}.
/// @dev Never deploy this contract to production.
contract NodaTokenDirtyHarness is NodaToken {
    constructor(
        IERC20 underlying_,
        address council_,
        address quarantine_,
        uint64 unwrapDelay_
    ) NodaToken(underlying_, council_, quarantine_, unwrapDelay_) {}

    /// @notice Calls the internal lazy-initializing dirty-balance helper for `account`.
    function dirtyOf(address account) external returns (euint64) {
        return _dirtyOf(account);
    }

    /// @notice Calls the internal read-only dirty-balance helper for `account`.
    function readDirty(address account) external view returns (euint64) {
        return _readDirty(account);
    }

    /// @notice Imports an encrypted value and stores it through the internal dirty-balance setter.
    function setDirty(
        address account,
        externalEuint64 encryptedValue,
        bytes calldata inputProof
    ) external {
        euint64 value = FHE.fromExternal(encryptedValue, inputProof);
        _setDirty(account, value);
    }

    /// @notice Reports whether `who` holds ACL access to `account`'s dirty handle without mutating state.
    function isDirtyAllowedFor(address account, address who) external view returns (bool) {
        euint64 value = _readDirty(account);
        if (!FHE.isInitialized(value)) {
            return false;
        }
        return FHE.isAllowed(value, who);
    }

    /// @notice Calls the internal lazy-initializing debt helper for `caseId` and `account`.
    function debtOf(uint256 caseId, address account) external returns (euint64) {
        return _debtOf(caseId, account);
    }

    /// @notice Imports an encrypted value and adds it through the internal debt helper.
    function addDebt(
        uint256 caseId,
        address account,
        externalEuint64 encryptedValue,
        bytes calldata inputProof
    ) external {
        euint64 value = FHE.fromExternal(encryptedValue, inputProof);
        _addDebt(caseId, account, value);
    }

    /// @notice Imports an encrypted value and subtracts it through the internal debt helper.
    function subDebt(
        uint256 caseId,
        address account,
        externalEuint64 encryptedValue,
        bytes calldata inputProof
    ) external {
        euint64 value = FHE.fromExternal(encryptedValue, inputProof);
        _subDebt(caseId, account, value);
    }

    /// @notice Imports an encrypted value and calls the shared `_apply` primitive.
    function applyTaint(
        uint256 caseId,
        address account,
        externalEuint64 encryptedValue,
        bytes calldata inputProof,
        uint64 viaTx
    ) external {
        euint64 value = FHE.fromExternal(encryptedValue, inputProof);
        _apply(caseId, account, value, viaTx);
    }

    /// @notice Reports whether `who` holds ACL access to an `ebool` handle.
    function isBoolAllowedFor(ebool value, address who) external view returns (bool) {
        if (!FHE.isInitialized(value)) {
            return false;
        }
        return FHE.isAllowed(value, who);
    }

    /// @notice Reports whether `who` holds ACL access to `account`'s debt handle for `caseId`.
    function isDebtAllowedFor(
        uint256 caseId,
        address account,
        address who
    ) external view returns (bool) {
        euint64 value = _readDebt(caseId, account);
        if (!FHE.isInitialized(value)) {
            return false;
        }
        return FHE.isAllowed(value, who);
    }
}
