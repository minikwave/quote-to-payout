// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/**
 * @notice Points FHE calls at the Zama contracts of the chain the contract is deployed on.
 *
 * OpenZeppelin's confidential contracts are pinned to version 0.11.1 of the FHE library, which knows Ethereum, Sepolia and a
 * local network. BNB Smart Chain and its testnet are in the library's ZamaConfig from 0.14.9 on. Their addresses
 * are copied from there, and test/config.test.ts compares them with that release. The testnet executor address was
 * also read back from the ACL contract on chain 97 (getFHEVMExecutorAddress).
 */
abstract contract ZamaConfigByChain {
    constructor() {
        FHE.setCoprocessor(_zamaConfig());
    }

    /// @notice Identifies the Zama deployment to the client library.
    function confidentialProtocolId() public view returns (uint256) {
        if (block.chainid == 56) return 1;
        if (block.chainid == 97) return 10001;
        return ZamaConfig.getConfidentialProtocolId();
    }

    function _zamaConfig() private view returns (CoprocessorConfig memory) {
        if (block.chainid == 97) {
            return
                CoprocessorConfig({
                    ACLAddress: 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36,
                    CoprocessorAddress: 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08,
                    KMSVerifierAddress: 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB
                });
        }
        if (block.chainid == 56) {
            return
                CoprocessorConfig({
                    ACLAddress: 0xf54F39596A0CADd7b6f3611053e710CC334f5bc9,
                    CoprocessorAddress: 0x2bD8708Aab9DE5D65f52E351893878e4D6a0db25,
                    KMSVerifierAddress: 0x38956e8Cf7Fd93C1EC70740b14Ba81CB75cFa06F
                });
        }
        return ZamaConfig.getEthereumCoprocessorConfig();
    }
}
