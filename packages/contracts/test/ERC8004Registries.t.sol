// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {ERC8004Registries} from "../src/ERC8004Registries.sol";

contract ERC8004RegistriesTest is Test {
    ERC8004Registries internal reg;
    address internal ceo = makeAddr("ceo");
    address internal client = makeAddr("client");
    address internal qpu = makeAddr("qpu");
    bytes32 internal constant MPS_COMMITMENT = keccak256("mps-commitment");

    function setUp() public {
        reg = new ERC8004Registries();
    }

    function _register() internal returns (uint256 agentId) {
        vm.prank(ceo);
        agentId = reg.register("ens://worker.ghostdesk.eth");
    }

    function test_Register_MintsSequentialIdsToCaller() public {
        uint256 a = _register();
        uint256 b = _register();
        assertEq(a, 1);
        assertEq(b, 2);
        assertEq(reg.ownerOf(b), ceo);
        assertEq(reg.tokenURI(a), "ens://worker.ghostdesk.eth");
    }

    function test_GetAllAgents_SkipsRetiredAgents() public {
        _register();
        _register();
        _register();
        vm.prank(ceo);
        reg.retire(2);
        uint256[] memory live = reg.getAllAgents();
        assertEq(live.length, 2);
        assertEq(live[0], 1);
        assertEq(live[1], 3);
        assertEq(new ERC8004Registries().getAllAgents().length, 0);
    }

    function test_Identity_OnlyOwnerUpdatesOrRetires() public {
        uint256 id = _register();
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InsufficientApproval.selector, client, id));
        vm.prank(client);
        reg.setAgentURI(id, "x");
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InsufficientApproval.selector, client, id));
        vm.prank(client);
        reg.retire(id);

        vm.prank(ceo);
        reg.setAgentURI(id, "ens://renamed.ghostdesk.eth");
        assertEq(reg.tokenURI(id), "ens://renamed.ghostdesk.eth");
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 99));
        vm.prank(ceo);
        reg.setAgentURI(99, "x");
    }

    function test_Feedback_RecordsReadsAndRevokes() public {
        uint256 id = _register();
        vm.prank(client);
        reg.giveFeedback(id, 742, 0, "credit", "backrun", "", "", bytes32(0));
        vm.prank(client);
        reg.giveFeedback(id, -5, 2, "pnl", "", "", "", bytes32(0));
        assertEq(reg.getLastIndex(id, client), 2);

        (int128 value, uint8 decimals, string memory tag1,, bool revoked) = reg.readFeedback(id, client, 2);
        assertEq(value, -5);
        assertEq(decimals, 2);
        assertEq(tag1, "pnl");
        assertFalse(revoked);

        vm.prank(client);
        reg.revokeFeedback(id, 1);
        (value,,,, revoked) = reg.readFeedback(id, client, 1);
        assertEq(value, 742);
        assertTrue(revoked);
    }

    function test_Feedback_RejectsSelfBadDecimalsAndUnknownIndex() public {
        uint256 id = _register();
        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.SelfFeedback.selector, id));
        vm.prank(ceo);
        reg.giveFeedback(id, 1, 0, "", "", "", "", bytes32(0));

        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.InvalidValueDecimals.selector, 19));
        vm.prank(client);
        reg.giveFeedback(id, 1, 19, "", "", "", "", bytes32(0));

        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 99));
        vm.prank(client);
        reg.giveFeedback(99, 1, 0, "", "", "", "", bytes32(0));

        // Nobody can revoke or read an entry that does not exist, including index 0.
        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.UnknownFeedback.selector, id, client, 0));
        reg.readFeedback(id, client, 0);
        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.UnknownFeedback.selector, id, client, 1));
        vm.prank(client);
        reg.revokeFeedback(id, 1);
    }

    function test_Validation_RecordsMpsCommitmentAnsweredByQpu() public {
        uint256 id = _register();
        vm.prank(ceo);
        reg.validationRequest(qpu, id, "ipfs://mps-pass", MPS_COMMITMENT);
        (address validator, uint256 agentId, uint8 response,,, uint256 lastUpdate) =
            reg.getValidationStatus(MPS_COMMITMENT);
        assertEq(validator, qpu);
        assertEq(agentId, id);
        assertEq(response, 0);
        assertEq(lastUpdate, 0);

        vm.warp(1_900_000_000);
        vm.prank(qpu);
        reg.validationResponse(MPS_COMMITMENT, 34, "", keccak256("r1"), "toxicity");
        vm.prank(qpu);
        reg.validationResponse(MPS_COMMITMENT, 100, "", keccak256("r2"), "toxicity");
        bytes32 responseHash;
        string memory tag;
        (,, response, responseHash, tag, lastUpdate) = reg.getValidationStatus(MPS_COMMITMENT);
        assertEq(response, 100);
        assertEq(responseHash, keccak256("r2"));
        assertEq(tag, "toxicity");
        assertEq(lastUpdate, 1_900_000_000);

        bytes32[] memory hashes = reg.getAgentValidations(id);
        assertEq(hashes.length, 1);
        assertEq(hashes[0], MPS_COMMITMENT);
    }

    function test_Validation_RejectsStrangersDuplicatesAndOutOfRange() public {
        uint256 id = _register();
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InsufficientApproval.selector, client, id));
        vm.prank(client);
        reg.validationRequest(qpu, id, "", MPS_COMMITMENT);

        vm.prank(ceo);
        reg.validationRequest(qpu, id, "", MPS_COMMITMENT);
        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.ValidationRequestExists.selector, MPS_COMMITMENT));
        vm.prank(ceo);
        reg.validationRequest(qpu, id, "", MPS_COMMITMENT);

        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.NotValidator.selector, MPS_COMMITMENT, ceo));
        vm.prank(ceo);
        reg.validationResponse(MPS_COMMITMENT, 50, "", bytes32(0), "");

        bytes32 unknown = keccak256("unknown");
        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.UnknownValidationRequest.selector, unknown));
        vm.prank(qpu);
        reg.validationResponse(unknown, 50, "", bytes32(0), "");
        vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.UnknownValidationRequest.selector, unknown));
        reg.getValidationStatus(unknown);
    }

    function testFuzz_ValidationResponse_AcceptsOnlyZeroToHundred(uint8 response) public {
        uint256 id = _register();
        vm.prank(ceo);
        reg.validationRequest(qpu, id, "", MPS_COMMITMENT);
        if (response > reg.MAX_RESPONSE()) {
            vm.expectRevert(abi.encodeWithSelector(ERC8004Registries.InvalidResponse.selector, response));
        }
        vm.prank(qpu);
        reg.validationResponse(MPS_COMMITMENT, response, "", bytes32(0), "");
    }
}
