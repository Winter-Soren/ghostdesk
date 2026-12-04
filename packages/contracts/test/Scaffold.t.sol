// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {PoolManager} from "v4-core/PoolManager.sol";

/// Pins that every M2 dependency resolves through foundry.toml's remappings.
contract ScaffoldTest is Test {
    function test_DependenciesResolve() public {
        bytes32[] memory proof = new bytes32[](0);
        assertTrue(MerkleProof.verify(proof, bytes32(uint256(1)), bytes32(uint256(1))));
        assertEq(Hooks.BEFORE_SWAP_FLAG, 1 << 7);
        assertTrue(address(IHooks(address(0))) == address(0));
        assertTrue(address(new PoolManager(address(this))).code.length > 0);
    }
}
