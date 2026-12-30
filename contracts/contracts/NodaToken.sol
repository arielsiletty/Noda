// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";

/// @title NodaToken
/// @notice Confidential wrapper token for USDCMock that carries an encrypted taint ("dirty") balance per wallet.
/// @dev Each wallet has two encrypted values: its confidential `balance` (inherited from {ERC7984}) and an
///      internal `dirty` balance representing the portion of that balance linked to reported stolen funds.
///      The taint follows transfers automatically without revealing any amount, and can never be unwrapped
///      to the public underlying token. This contract skeleton wires the wrapper, metadata, chain configuration,
///      and operational addresses; taint accounting is added in later Task 02 features.
contract NodaToken is ERC7984ERC20Wrapper, ZamaBscConfig {
    /// @notice Thrown when a required constructor address is the zero address.
    error ZeroAddress();

    /// @notice Address of the council contract authorized to open and clear cases.
    address public immutable council;

    /// @notice Address that receives taint returned by wallets clearing themselves.
    address public immutable quarantine;

    /// @notice Minimum delay in seconds before an unwrap request can be finalized.
    uint64 public immutable unwrapDelay;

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
}
