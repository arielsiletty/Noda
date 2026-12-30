// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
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

    /// @notice Marks a case as traced to test `clearCase`'s MVP guard before Task 05 adds `trace`.
    function markCaseTraced(uint256 caseId) external {
        cases[caseId].traced = true;
    }
}
