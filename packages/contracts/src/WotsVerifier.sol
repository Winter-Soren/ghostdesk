// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title WotsVerifier
/// @notice Keccak-256 WOTS+ (w = 16, 67 chains, 2,144-byte signature) over a 64-leaf policy-bound Merkle tree.
/// @dev Byte-for-byte mirror of `crates/quantum-core/src/wots.rs`, pinned by `packages/shared/wots-test-vector.json`.
/// Each leaf is one-time: the caller (QAgentMerkleVault) must burn it after the first successful verify.
library WotsVerifier {
    uint256 internal constant N = 32;
    uint256 internal constant W = 16;
    uint256 internal constant L1 = 64;
    uint256 internal constant L2 = 3;
    uint256 internal constant L = L1 + L2;
    uint256 internal constant SIG_BYTES = L * N;
    uint256 internal constant TREE_HEIGHT = 6;
    uint256 internal constant LEAVES = 2 ** TREE_HEIGHT;

    /// @notice What one leaf may authorize; it is hashed into the leaf, so it cannot be swapped after vault creation.
    struct LeafPolicy {
        uint128 maxSpendUsdc;
        address allowedTarget;
        uint64 expiry;
    }

    error InvalidSignatureLength(uint256 got);

    /// @notice keccak256(x ‖ uint32 agentId ‖ uint16 leafIndex ‖ uint8 chainIndex ‖ uint8 step).
    function chainHash(bytes32 x, uint32 agentId, uint16 leafIndex, uint8 chainIndex, uint8 step)
        internal
        pure
        returns (bytes32)
    {
        return _hashStep(x, _leafTail(agentId, leafIndex) | (uint256(chainIndex) << 8) | step);
    }

    /// @notice Completes each chain from the signature to the public key: keccak256(pk_0 ‖ … ‖ pk_66).
    /// @dev Digits: 64 message nibbles (high first), then 3 checksum nibbles of Σ(15 − d), high first.
    function pkHashFromSignature(bytes calldata signature, uint32 agentId, uint16 leafIndex, bytes32 message)
        internal
        pure
        returns (bytes32)
    {
        if (signature.length != SIG_BYTES) revert InvalidSignatureLength(signature.length);
        bytes memory pk = new bytes(SIG_BYTES);
        // agentId and leafIndex folded once: keeps the loop inside the stack limit when inlined into the vault.
        uint256 leafTail = _leafTail(agentId, leafIndex);
        uint256 checksum;
        for (uint256 c; c < L; ++c) {
            uint256 digit;
            if (c < L1) {
                digit = (uint256(message) >> (252 - 4 * c)) & 0xf;
                checksum += W - 1 - digit;
            } else {
                digit = (checksum >> (4 * (L - 1 - c))) & 0xf;
            }
            uint256 chainTail = leafTail | (c << 8);
            // Hot loop (~1,000 steps per verify): the running value stays in scratch slot 0x00, so a step is one
            // mstore of the 8-byte tail plus one keccak, with no Solidity loop overhead.
            assembly ("memory-safe") {
                mstore(0x00, calldataload(add(signature.offset, mul(c, 0x20))))
                for { let s := digit } lt(s, sub(W, 1)) { s := add(s, 1) } {
                    mstore(0x20, shl(192, or(chainTail, s)))
                    mstore(0x00, keccak256(0x00, 0x28))
                }
                mstore(add(add(pk, 0x20), mul(c, 0x20)), mload(0x00))
            }
        }
        return keccak256(pk);
    }

    /// @notice keccak256(abi.encode(wotsPkHash, agentId, leafIndex, maxSpendUsdc, allowedTarget, expiry)).
    function leafHash(bytes32 wotsPkHash, uint32 agentId, uint16 leafIndex, LeafPolicy calldata policy)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(
            abi.encode(
                wotsPkHash,
                uint256(agentId),
                uint256(leafIndex),
                policy.maxSpendUsdc,
                policy.allowedTarget,
                policy.expiry
            )
        );
    }

    /// @dev The 64-bit chain-hash suffix with chainIndex and step left zero: agentId ‖ leafIndex ‖ 0 ‖ 0.
    function _leafTail(uint32 agentId, uint16 leafIndex) private pure returns (uint256) {
        return (uint256(agentId) << 32) | (uint256(leafIndex) << 16);
    }

    /// @dev keccak256(x ‖ the low 8 bytes of `tail`), hashed in the 64-byte scratch space: ~1,000 calls per verify
    /// must not grow memory. `tail` is built from widened, already-clean values.
    function _hashStep(bytes32 x, uint256 tail) private pure returns (bytes32 h) {
        assembly ("memory-safe") {
            mstore(0x00, x)
            mstore(0x20, shl(192, tail))
            h := keccak256(0x00, 0x28)
        }
    }

    /// @notice True iff `signature` signs `message` under leaf `leafIndex` of `root` with exactly `policy`.
    /// @dev Reverts `InvalidSignatureLength` on a malformed signature. Sorted-pair proof, OpenZeppelin `MerkleProof`.
    function verify(
        bytes32 root,
        uint32 agentId,
        uint16 leafIndex,
        LeafPolicy calldata policy,
        bytes32 message,
        bytes calldata signature,
        bytes32[] calldata proof
    ) internal pure returns (bool) {
        if (leafIndex >= LEAVES || proof.length != TREE_HEIGHT) return false;
        bytes32 pkHash = pkHashFromSignature(signature, agentId, leafIndex, message);
        return MerkleProof.verifyCalldata(proof, root, leafHash(pkHash, agentId, leafIndex, policy));
    }
}
