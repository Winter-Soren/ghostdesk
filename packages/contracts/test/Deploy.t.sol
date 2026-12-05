// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {HOOK_FLAGS} from "../src/EntropyRebateHook.sol";

contract DeployTest is Test, Deployers {
    Deploy internal script;
    address internal ceo = makeAddr("ceo");

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies(); // currency0 plays USDC
        script = new Deploy();
    }

    function test_DeriveQpuSigner_MatchesQpuSignerVector() public view {
        string memory j =
            vm.readFile(string.concat(vm.projectRoot(), "/../quantum-core/qpu-attestation-test-vector.json"));
        uint256 ceoKey = uint256(keccak256(bytes(vm.parseJsonString(j, ".testKeyPreimage"))));
        assertEq(script.deriveQpuSigner(ceoKey), vm.parseJsonAddress(j, ".qpuSigner"));
    }

    function test_Deploy_WiresContractsAndMinesHookAddress() public {
        address qpu = makeAddr("qpu");
        Deploy.Deployed memory d = script.deploy(ceo, qpu, manager, Currency.unwrap(currency0));
        assertEq(address(d.hook.registries()), address(d.registries));

        assertEq(uint160(address(d.hook)) & Hooks.ALL_HOOK_MASK, HOOK_FLAGS);
        assertEq(address(d.hook.poolManager()), address(manager));
        assertEq(d.hook.vault(), address(d.vault));
        assertEq(Currency.unwrap(d.hook.usdc()), Currency.unwrap(currency0));
        assertEq(d.hook.qpuSigner(), qpu);
        assertEq(d.vault.owner(), ceo);
        assertEq(address(d.vault.usdc()), Currency.unwrap(currency0));
        assertEq(d.registries.agentCount(), 0);

        // The PoolManager accepts the mined address as a dynamic-fee hook.
        initPool(currency0, currency1, d.hook, LPFeeLibrary.DYNAMIC_FEE_FLAG, SQRT_PRICE_1_1);
    }

    function test_Run_RefusesAChainOtherThanDeploymentsJson() public {
        vm.setEnv("CEO_EVM_PRIVATE_KEY", vm.toString(bytes32(uint256(keccak256("ghostdesk:deploy-test-key")))));
        vm.expectRevert(abi.encodeWithSelector(Deploy.WrongChain.selector, block.chainid, 84532));
        script.run();
    }
}
