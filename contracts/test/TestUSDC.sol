// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {ZamaConfigByChain} from "../ZamaConfigByChain.sol";

/// Stand-ins for the USDC mock and its confidential wrapper that Zama runs on BNB Smart Chain testnet.
contract TestUSDC is ERC20("USD Coin (test)", "USDC") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract TestConfidentialUSDC is ZamaConfigByChain, ERC7984ERC20Wrapper {
    constructor(IERC20 underlying_) ERC7984("Confidential USDC (test)", "cUSDC", "") ERC7984ERC20Wrapper(underlying_) {}
}
