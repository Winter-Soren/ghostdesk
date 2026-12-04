// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {WotsVerifier} from "../../src/WotsVerifier.sol";

/// @notice Test-only WOTS+ signer mirroring `crates/quantum-core/src/wots.rs`, so tests can sign fresh intents with
/// the vector's public master seed. Pinned to Rust by `test_TestSigner_ReproducesRustSignature`.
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
}
