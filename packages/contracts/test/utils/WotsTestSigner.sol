// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {WotsVerifier} from "../../src/WotsVerifier.sol";

/// @notice Test-only WOTS+ signer and 64-leaf policy tree mirroring `crates/quantum-core/src/wots.rs`, so tests can
/// sign fresh intents and build vaults whose leaves allow any target. Pinned to Rust by
/// `test_TestSigner_ReproducesRustSignature` and `test_TestTree_ReproducesRustRoot`.
library WotsTestSigner {
    /// leafSeed = keccak256(masterSeed ‖ uint32 agentId ‖ uint16 leafIndex); sk_c = keccak256(leafSeed ‖ uint8 c);
    /// sig_c = chain(sk_c) for `digit` steps.
    function sign(bytes32 masterSeed, uint32 agentId, uint16 leafIndex, bytes32 message)
        internal
        pure
        returns (bytes memory sig)
    {
        bytes32 leafSeed = keccak256(abi.encodePacked(masterSeed, agentId, leafIndex));
        sig = new bytes(WotsVerifier.SIG_BYTES);
        uint256 checksum;
        for (uint256 c; c < WotsVerifier.L; ++c) {
            uint256 digit;
            if (c < WotsVerifier.L1) {
                digit = (uint256(message) >> (252 - 4 * c)) & 0xf;
                checksum += WotsVerifier.W - 1 - digit;
            } else {
                digit = (checksum >> (4 * (WotsVerifier.L - 1 - c))) & 0xf;
            }
            bytes32 x = keccak256(abi.encodePacked(leafSeed, uint8(c)));
            for (uint256 s; s < digit; ++s) {
                x = WotsVerifier.chainHash(x, agentId, leafIndex, uint8(c), uint8(s));
            }
            assembly ("memory-safe") {
                mstore(add(add(sig, 0x20), mul(c, 0x20)), x)
            }
        }
    }

    /// keccak256(pk_0 ‖ … ‖ pk_66), each pk_c the end of chain c (15 steps from sk_c).
    function pkHash(bytes32 masterSeed, uint32 agentId, uint16 leafIndex) internal pure returns (bytes32) {
        bytes32 leafSeed = keccak256(abi.encodePacked(masterSeed, agentId, leafIndex));
        bytes32[] memory pk = new bytes32[](WotsVerifier.L);
        for (uint256 c; c < WotsVerifier.L; ++c) {
            bytes32 x = keccak256(abi.encodePacked(leafSeed, uint8(c)));
            for (uint256 s; s < WotsVerifier.W - 1; ++s) {
                x = WotsVerifier.chainHash(x, agentId, leafIndex, uint8(c), uint8(s));
            }
            pk[c] = x;
        }
        return keccak256(abi.encodePacked(pk));
    }

    /// The vault's 64 policy leaves, every leaf under the same `policy`.
    function leaves(bytes32 masterSeed, uint32 agentId, WotsVerifier.LeafPolicy memory policy)
        internal
        pure
        returns (bytes32[] memory out)
    {
        out = new bytes32[](WotsVerifier.LEAVES);
        for (uint256 i; i < out.length; ++i) {
            out[i] = keccak256(
                abi.encode(
                    pkHash(masterSeed, agentId, uint16(i)),
                    uint256(agentId),
                    i,
                    policy.maxSpendUsdc,
                    policy.allowedTarget,
                    policy.expiry
                )
            );
        }
    }

    /// OpenZeppelin sorted-pair Merkle root.
    function root(bytes32[] memory level) internal pure returns (bytes32) {
        for (uint256 n = level.length; n > 1; n /= 2) {
            for (uint256 i; i < n / 2; ++i) {
                level[i] = _node(level[2 * i], level[2 * i + 1]);
            }
        }
        return level[0];
    }

    /// Siblings from the leaf level up, for `MerkleProof.verify`. Leaves `leafSet` intact.
    function proof(bytes32[] memory leafSet, uint256 index) internal pure returns (bytes32[] memory siblings) {
        siblings = new bytes32[](WotsVerifier.TREE_HEIGHT);
        bytes32[] memory level = new bytes32[](leafSet.length);
        for (uint256 i; i < level.length; ++i) {
            level[i] = leafSet[i];
        }
        for (uint256 h; h < siblings.length; ++h) {
            siblings[h] = level[index ^ 1];
            for (uint256 i; i < level.length >> (h + 1); ++i) {
                level[i] = _node(level[2 * i], level[2 * i + 1]);
            }
            index /= 2;
        }
    }

    function _node(bytes32 a, bytes32 b) private pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }
}
