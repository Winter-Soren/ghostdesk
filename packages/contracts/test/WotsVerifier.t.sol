// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";

/// Exposes the internal library over calldata, the way QAgentMerkleVault calls it.
contract WotsHarness {
    function verify(
        bytes32 root,
        uint32 agentId,
        uint16 leafIndex,
        WotsVerifier.LeafPolicy calldata policy,
        bytes32 message,
        bytes calldata signature,
        bytes32[] calldata proof
    ) external pure returns (bool) {
        return WotsVerifier.verify(root, agentId, leafIndex, policy, message, signature, proof);
    }

    function pkHash(bytes calldata signature, uint32 agentId, uint16 leafIndex, bytes32 message)
        external
        pure
        returns (bytes32)
    {
        return WotsVerifier.pkHashFromSignature(signature, agentId, leafIndex, message);
    }

    function leafHash(bytes32 pk, uint32 agentId, uint16 leafIndex, WotsVerifier.LeafPolicy calldata policy)
        external
        pure
        returns (bytes32)
    {
        return WotsVerifier.leafHash(pk, agentId, leafIndex, policy);
    }
}

contract WotsVerifierTest is Test {
    struct Signed {
        uint16 leafIndex;
        WotsVerifier.LeafPolicy policy;
        bytes32 message;
        bytes signature;
        bytes32[] proof;
        bytes32 wotsPkHash;
        bytes32 leaf;
    }

    WotsHarness internal h;
    string internal json;
    bytes32 internal root;
    uint32 internal agentId;

    function setUp() public {
        h = new WotsHarness();
        json = vm.readFile(string.concat(vm.projectRoot(), "/../shared/wots-test-vector.json"));
        root = vm.parseJsonBytes32(json, ".root");
        agentId = uint32(vm.parseJsonUint(json, ".agentId"));
    }

    function signed(string memory at) internal view returns (Signed memory s) {
        s.leafIndex = uint16(vm.parseJsonUint(json, string.concat(at, ".leafIndex")));
        s.policy = WotsVerifier.LeafPolicy({
            maxSpendUsdc: uint128(vm.parseJsonUint(json, string.concat(at, ".policy.maxSpendUsdc"))),
            allowedTarget: vm.parseJsonAddress(json, string.concat(at, ".policy.allowedTarget")),
            expiry: uint64(vm.parseJsonUint(json, string.concat(at, ".policy.expiry")))
        });
        s.message = vm.parseJsonBytes32(json, string.concat(at, ".message"));
        s.signature = vm.parseJsonBytes(json, string.concat(at, ".signature"));
        s.proof = vm.parseJsonBytes32Array(json, string.concat(at, ".proof"));
        s.wotsPkHash = vm.parseJsonBytes32(json, string.concat(at, ".wotsPkHash"));
        s.leaf = vm.parseJsonBytes32(json, string.concat(at, ".leaf"));
    }

    function verify(Signed memory s) internal view returns (bool) {
        return h.verify(root, agentId, s.leafIndex, s.policy, s.message, s.signature, s.proof);
    }

    function test_WotsVerify_MatchesRustVector() public view {
        // Leaf 5 at the top level, and the second signed leaf the vault's burn and replay tests use.
        string[2] memory at = ["", ".sigLeaf1"];
        for (uint256 i; i < at.length; ++i) {
            Signed memory s = signed(at[i]);
            bytes32 pk = h.pkHash(s.signature, agentId, s.leafIndex, s.message);
            assertEq(pk, s.wotsPkHash, "wotsPkHash");
            assertEq(h.leafHash(pk, agentId, s.leafIndex, s.policy), s.leaf, "leaf");
            assertEq(vm.parseJsonBytes32Array(json, ".leaves")[s.leafIndex], s.leaf, "leaves[]");
            assertTrue(verify(s), "verify");
        }
    }

    function test_ChainHash_MatchesRustVector() public view {
        string memory at = ".chainHashExample";
        bytes32 out = WotsVerifier.chainHash(
            vm.parseJsonBytes32(json, string.concat(at, ".input")),
            uint32(vm.parseJsonUint(json, string.concat(at, ".agentId"))),
            uint16(vm.parseJsonUint(json, string.concat(at, ".leafIndex"))),
            uint8(vm.parseJsonUint(json, string.concat(at, ".chainIndex"))),
            uint8(vm.parseJsonUint(json, string.concat(at, ".step")))
        );
        assertEq(out, vm.parseJsonBytes32(json, string.concat(at, ".output")));
    }

    function test_Params_MatchRust() public view {
        assertEq(WotsVerifier.N, vm.parseJsonUint(json, ".params.n"));
        assertEq(WotsVerifier.W, vm.parseJsonUint(json, ".params.w"));
        assertEq(WotsVerifier.L1, vm.parseJsonUint(json, ".params.l1"));
        assertEq(WotsVerifier.L2, vm.parseJsonUint(json, ".params.l2"));
        assertEq(WotsVerifier.L, vm.parseJsonUint(json, ".params.l"));
        assertEq(WotsVerifier.SIG_BYTES, vm.parseJsonUint(json, ".params.sigBytes"));
        assertEq(WotsVerifier.TREE_HEIGHT, vm.parseJsonUint(json, ".params.treeHeight"));
        assertEq(WotsVerifier.LEAVES, vm.parseJsonUint(json, ".params.leaves"));
    }

    function test_Verify_RejectsEveryBindingChange() public view {
        Signed memory s = signed("");
        Signed memory bad = signed("");
        bad.message = bytes32(uint256(s.message) ^ 1);
        assertFalse(verify(bad), "message");

        bad = signed("");
        bad.policy.maxSpendUsdc += 1;
        assertFalse(verify(bad), "maxSpendUsdc");
        bad = signed("");
        bad.policy.allowedTarget = address(0xBEEF);
        assertFalse(verify(bad), "allowedTarget");
        bad = signed("");
        bad.policy.expiry += 1;
        assertFalse(verify(bad), "expiry");

        bad = signed("");
        bad.leafIndex = s.leafIndex + 1;
        assertFalse(verify(bad), "leafIndex");
        assertFalse(h.verify(root, agentId + 1, s.leafIndex, s.policy, s.message, s.signature, s.proof), "agentId");
        assertFalse(h.verify(~root, agentId, s.leafIndex, s.policy, s.message, s.signature, s.proof), "root");

        bad = signed("");
        bad.proof[WotsVerifier.TREE_HEIGHT - 1] ^= bytes32(uint256(1));
        assertFalse(verify(bad), "proof sibling");
        bad.proof = new bytes32[](WotsVerifier.TREE_HEIGHT - 1);
        assertFalse(verify(bad), "short proof");

        bad = signed("");
        bad.leafIndex = uint16(WotsVerifier.LEAVES);
        assertFalse(verify(bad), "leaf out of range");
    }

    function test_Verify_RevertsOnMalformedSignatureLength() public {
        Signed memory s = signed("");
        bytes memory short = new bytes(WotsVerifier.SIG_BYTES - 1);
        vm.expectRevert(abi.encodeWithSelector(WotsVerifier.InvalidSignatureLength.selector, short.length));
        h.verify(root, agentId, s.leafIndex, s.policy, s.message, short, s.proof);
    }

    function testFuzz_Verify_RejectsAnyFlippedSignatureBit(uint256 byteIndex, uint8 bit) public view {
        Signed memory s = signed("");
        byteIndex = bound(byteIndex, 0, WotsVerifier.SIG_BYTES - 1);
        s.signature[byteIndex] ^= bytes1(uint8(1) << (bit % 8));
        assertFalse(verify(s));
    }
}
