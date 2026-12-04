// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {HookMiner} from "v4-periphery/test/shared/HookMiner.sol";
import {ERC8004Registries} from "../src/ERC8004Registries.sol";
import {EntropyRebateHook} from "../src/EntropyRebateHook.sol";
import {QAgentMerkleVault} from "../src/QAgentMerkleVault.sol";

/// @notice Deploys ghost-desk's contracts on the chain `packages/shared/deployments.json` names, then writes their
/// addresses, the qpuSigner and the start block back into it (decision 006).
/// Usage: `forge script script/Deploy.s.sol --rpc-url $EVM_RPC_URL --broadcast` with CEO_EVM_PRIVATE_KEY set.
contract Deploy is Script {
    struct Deployed {
        ERC8004Registries registries;
        QAgentMerkleVault vault;
        EntropyRebateHook hook;
        address qpuSigner;
    }

    string internal constant DEPLOYMENTS = "/../shared/deployments.json";
    /// @dev The same tag as PROJECT.QPU_SIGNER_TAG in packages/shared; pinned through the qpu attestation vector.
    string internal constant QPU_SIGNER_TAG = "GHOSTDESK_QPU_SIGNER";

    error WrongChain(uint256 rpcChainId, uint256 deploymentsChainId);
    error HookDeployFailed(address mined);

    function run() external returns (Deployed memory d) {
        uint256 ceoKey = vm.envUint("CEO_EVM_PRIVATE_KEY");
        string memory path = string.concat(vm.projectRoot(), DEPLOYMENTS);
        string memory json = vm.readFile(path);
        uint256 chainId = vm.parseJsonUint(json, ".evm.chainId");
        if (block.chainid != chainId) revert WrongChain(block.chainid, chainId);

        vm.startBroadcast(ceoKey);
        d = deploy(
            vm.addr(ceoKey),
            deriveQpuSigner(ceoKey),
            IPoolManager(vm.parseJsonAddress(json, ".evm.external.PoolManager")),
            vm.parseJsonAddress(json, ".evm.external.USDC")
        );
        vm.stopBroadcast();

        _write(path, ".evm.contracts.ERC8004Registries", address(d.registries));
        _write(path, ".evm.contracts.QAgentMerkleVault", address(d.vault));
        _write(path, ".evm.contracts.EntropyRebateHook", address(d.hook));
        _write(path, ".evm.qpuSigner", d.qpuSigner);
        // The simulation block: at or before the first deploy tx, so event listeners start early enough.
        vm.writeJson(vm.toString(block.number), path, ".evm.deployedAtBlock");
    }

    /// @notice qpuSigner = address of keccak256(abi.encodePacked(ceoKey, "GHOSTDESK_QPU_SIGNER")), as in
    /// `deriveQpuSignerKey` (packages/quantum-core). The derived key itself never leaves this function.
    function deriveQpuSigner(uint256 ceoKey) public pure returns (address) {
        return vm.addr(uint256(keccak256(abi.encodePacked(ceoKey, QPU_SIGNER_TAG))));
    }

    /// @notice Registries, then the vault (owned by `ceo`), then the hook at a CREATE2 address mined so that its
    /// low 14 bits are exactly BEFORE_SWAP_FLAG.
    function deploy(address ceo, address qpuSigner, IPoolManager poolManager, address usdc)
        public
        returns (Deployed memory d)
    {
        d.qpuSigner = qpuSigner;
        d.registries = new ERC8004Registries();
        d.vault = new QAgentMerkleVault(IERC20(usdc), ceo);

        bytes memory args = abi.encode(poolManager, address(d.vault), Currency.wrap(usdc), qpuSigner);
        bytes memory creationCode = type(EntropyRebateHook).creationCode;
        (address mined, bytes32 salt) =
            HookMiner.find(CREATE2_FACTORY, uint160(Hooks.BEFORE_SWAP_FLAG), creationCode, args);
        // Called directly so the deployer is the factory in tests and broadcasts alike.
        (bool ok, bytes memory deployed) = CREATE2_FACTORY.call(abi.encodePacked(salt, creationCode, args));
        if (!ok || address(bytes20(deployed)) != mined) revert HookDeployFailed(mined);
        d.hook = EntropyRebateHook(mined);
    }

    function _write(string memory path, string memory key, address value) internal {
        vm.writeJson(string.concat('"', vm.toString(value), '"'), path, key);
    }
}
