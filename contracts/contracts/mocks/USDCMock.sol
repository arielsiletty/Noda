// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title USDCMock
/// @notice Test-only 6-decimal mock USDC with a public faucet for Noda testnet demos.
/// @dev This token has no value and must never be deployed on mainnet. Anyone can call
///      {mint} up to {MAX_FAUCET_MINT} tokens per transaction.
contract USDCMock is ERC20 {
    /// @notice Maximum amount mintable in a single faucet transaction (1,000 USDC).
    uint256 public constant MAX_FAUCET_MINT = 1_000 * 10 ** 6;

    /// @notice Thrown when a faucet request exceeds {MAX_FAUCET_MINT}.
    /// @param amount Requested mint amount.
    /// @param cap Maximum allowed amount per transaction.
    error FaucetAmountExceedsCap(uint256 amount, uint256 cap);

    constructor() ERC20("USD Coin (Mock)", "USDC") {}

    /// @inheritdoc ERC20
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Mints test tokens to `to` through the public faucet.
    /// @param to Recipient of the minted tokens.
    /// @param amount Amount to mint, at most {MAX_FAUCET_MINT}.
    function mint(address to, uint256 amount) external {
        if (amount > MAX_FAUCET_MINT) {
            revert FaucetAmountExceedsCap(amount, MAX_FAUCET_MINT);
        }
        _mint(to, amount);
    }
}
