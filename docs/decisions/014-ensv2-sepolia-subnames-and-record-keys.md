# 014: ENSv2 on Sepolia: subnames, resolver and record keys

**Date:** 2026-12-06 · **Status:** accepted · **Applies to:** dev4 (`ens-fleet`, `ceo-daemon`), lead (`deployments.json` gains an `ens` section in M4.2) · **Settles:** M4.1

## What we verified (2026-12-06)

Sources: the docs pages below, `ensdomains/contracts-v2` source on GitHub (`PermissionedRegistry.sol`, `RegistryRolesLib.sol`), and `cast` calls against `ethereum-sepolia-rpc.publicnode.com` and `ethereum-rpc.publicnode.com`.

- **ENSv2 is live** on Ethereum mainnet (launched late October 2026) and on Sepolia. The v1 registrar controllers no longer take new registrations ([docs.ens.domains/learn/deployments](https://docs.ens.domains/learn/deployments)).
- **Sepolia ENSv2 addresses** (from the deployments page; each one has code on chain):
  - `ETHRegistrar` `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3`
  - `ETHRegistry` `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`
  - `RootRegistry` `0xb458d6a3a77919449d03e7a6903c26827c1ec43f`
  - `UniversalResolverV2` `0x24e1d8e068620b647ca097f961a61055f4f42d72`
  - `VerifiableFactory` `0xda70306c98e97ece36f997a21368e53298572991`
  - `PermissionedResolverImpl` `0x115eb53f0c60696633855f90b138178fb40b2b2c`
  - `UserRegistryImpl` `0x0822d199699f0a9d378617817a1439663234a126`
  - `MockUSDC` `0x240b0316df57887dbbe58b586508b19e633a14aa`
- **Registering `ghostdesk.eth` on Sepolia.** It is open to anyone. Checks on chain:
  - `ETHRegistrar.isAvailable("ghostdesk")` is `true`.
  - `MIN_COMMITMENT_AGE()` is `60` s.
  - `getRegisterPrice("ghostdesk", 365 days, MockUSDC)` is `8.000021` USDC.
  - MockUSDC has an open `mint(address,uint256)`; `eth_estimateGas` succeeds from any sender.

  The registrar is paid in ERC-20, not ETH. The flow is `isAvailable` → `getRegisterPrice` → `approve` → `makeCommitment` / `commit` → wait ≥ 60 s → `register(label, owner, secret, subregistry, resolver, duration, paymentToken, referrer)` ([ensv2/eth-registrar](https://docs.ens.domains/ensv2/eth-registrar)).
- **Mainnet `ghostdesk.eth` is not registered yet** (block 26566014):
  - `isAvailable("ghostdesk")` is `true` on the mainnet `ETHRegistrar` (`0xd6d8…cc81`), and the v1 BaseRegistrar reports it available too.
  - Tx `0xbec1…f43a9` is a `multiCommit(bytes32[])` from a relayer to `0x7Ff29Bd0…0917`, a contract the ENS docs do not list. It is a commit, the first half of a commit–reveal registration.
- **Registry** (`PermissionedRegistry.sol`):
  - `register(string label, address owner, IRegistry registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)`
  - `unregister(uint256 anyId)`, which needs `ROLE_UNREGISTER = 1 << 12`
  - `setSubregistry(uint256 anyId, IRegistry registry)`
  - `setResolver(uint256 anyId, address resolver)`

  `anyId` may be the labelhash, which is `keccak256(label)`. Roles are per name or root. Each admin role is `role << 128`.
- **Factory and initializers** ([ensv2/verifiable-factory](https://docs.ens.domains/ensv2/verifiable-factory), [registry-template](https://docs.ens.domains/ensv2/registry-template), [permissioned-resolver](https://docs.ens.domains/ensv2/permissioned-resolver)):
  - The factory call is `deployProxy(address implementation, uint256 salt, bytes data) returns (address)`.
  - `UserRegistry.initialize((address account, uint256 roleBitmap)[] grants)`.
  - `PermissionedResolver.initialize(grants, bytes[] calls)`.
  - The resolver setters take the **DNS-encoded name**, not a namehash: `setText(bytes name, string key, string value)`, `setAddress(bytes name, uint256 coinType, bytes value)` and `multicall(bytes[])`.
- **Resolution.** On Sepolia, `0xeEeE…EeEe` was repointed to resolve **v1** names (contracts-v2 README). Reads therefore go through `UniversalResolverV2` directly. `findResolver(dns("eth"))` answers on it.
- **There is no TTL in ENSv2 records.** Neither the registry nor the resolver has a TTL field.
- **ENSIPs**, all at status draft:
  - **ENSIP-25** (agent registry verification): key `agent-registration[<registry>][<agentId>]`, value `"1"`. `<registry>` is the registry contract's **ERC-7930 interoperable address** as `0x` hex, not `eip155:<chain>:<addr>`.
  - **ENSIP-26** (agent text records): `agent-context` (free-form) and `agent-endpoint[<protocol>]` with `mcp`, `a2a` or `web`; each value is a URL.
  - **ENSIP-28** (name-owned accounts): `accounts[<chainId>]` = `abi.encode(address…)`. Each account must also publish an EIP-712 `Consent` signature that the account itself signs.
  - **ENSIP-31** (payment preferences): `payment-preference` = ERC-7930 entries concatenated without delimiters.

## Decisions

1. **Network: Sepolia ENSv2 for the demo.** The CEO EVM key (`CEO_EVM_PRIVATE_KEY`, no new secret) registers `ghostdesk.eth` on Sepolia and pays in MockUSDC it mints itself. `ENS_CHAIN_ID` picks the profile. M4.2 adds `deployments.json` `ens.sepolia` and `ens.mainnet` blocks with the contract addresses above, so moving to mainnet never edits source, as with Hedera (M3.20). The mainnet profile stays empty until the mainnet name is registered and its owner can be checked on chain.
2. **Subnames are owned names, not resolver-only records.**
   - `ens:setup` deploys a `UserRegistry` and one `PermissionedResolver` through `VerifiableFactory`, both granting the CEO full roles, and points `ghostdesk.eth`'s subregistry at the `UserRegistry`.
   - Each worker gets `register(label, ceo, 0, resolver, roles, expiry)`, then one resolver `multicall` for its records.
   - The CEO owns every subname, because a worker's EVM authority is a WOTS+ vault with no ECDSA key.
   - Rejected: resolver-only records on the parent. They give no registration or revocation on chain, and the guillotine needs a revocation judges can see.
3. **Record keys per subname** (`<label>.ghostdesk.eth`):

   | Key | Value | Standard |
   |---|---|---|
   | `agent-registration[<ERC-7930 of ERC8004Registries on Base Sepolia>][<agentId>]` | `"1"` | ENSIP-25 |
   | `agent-context` | JSON: role, `ensName`, the HCS ledger topic, the x402 signal route | ENSIP-26 |
   | `agent-endpoint[a2a]` | `<daemon public URL>/.well-known/agent.json` | ENSIP-26 |
   | `payment-preference` | ERC-7930 of Base Sepolia USDC (`deployments.json` `evm.external.USDC`) | ENSIP-31 |
   | `hedera-account` | the worker's `0.0.x` account | ghost-desk |
   | `pq-wots-root` | the vault's WOTS+ Merkle root, `0x` bytes32 | ghost-desk |
   | `credit-score` | integer 300–850 | ghost-desk |
   | `agent-status` | an `AgentStatus` value | ghost-desk |

   ERC-7930 for chain 84532 is `0x0001` (version) `0000` (eip155) `03` `014a34` (chain id) `14` `<20-byte address>`. One encoder lives in `ens-fleet`, tested against the ENSIP-25 example (`0x000100000101148004a169…a432` for mainnet chain 1).
4. **Dropped from the earlier plan (GUIDE.md):**
   - **ENSIP-28 `accounts[...]`.** It needs an EIP-712 consent signature from each listed account. Worker vaults have no ECDSA key, and Hedera has no EVM chain id, so publishing it would fail verification. The worker's Hedera account goes in `hedera-account` instead.
   - **`agent-endpoint[mcp]`.** We do not run an MCP server, and we publish no endpoint that does not answer.
   - **`account[hedera:mainnet]` and the `hedera:mainnet/hts:…` payment string.** Neither matches ENSIP-28 or ENSIP-31.
5. **The "5 s TTL" firewall is a client cache.** ENSv2 has no record TTL. `ens-fleet`'s reader caches `agent-status` and `credit-score` for `ENS.FIREWALL_TTL_MS = 5_000` (in `constants.ts`, M4.3), then re-reads them through `UniversalResolverV2`. A peer whose name does not resolve, or whose status is not `ACTIVE`, is refused (fail closed).
6. **Guillotine on ENS** takes two transactions, in order:
   1. A resolver `multicall` that sets `agent-status = TERMINATED` and clears `agent-endpoint[a2a]`.
   2. `unregister(labelhash)`.

   Each step first reads the current state, so a retry never repeats a finished step. The graveyard view reads the HCS log, which keeps the history after the name is gone.
7. **The ENSIP-25 link goes both ways.** The ENS record names the `agentId`. `ERC8004Registries`'s identity entry for that `agentId` carries the `ensName`. The verifier (M4.3) checks both directions.

## Consequences

- One browser step before M4.2 runs live: the CEO EVM address needs Sepolia ETH for gas (about 0.05 ETH covers registration, two factory deploys and dozens of subnames). MockUSDC is minted by script.
- `ens-fleet` takes `viem` and no ENS SDK. Every call above is a plain ABI call, so `ens-fleet` pins only the ABI fragments it calls; `ens:setup` exercises each one on Sepolia before any worker is named.
- If ENSIP-31 later defines a binary form for Hedera, `payment-preference` gains the Hedera USDC entry. Until then it lists only what verifies.

## Amendment (2026-12-06, M4.2)

- `0xeEeE…EeEe` on Sepolia now resolves ENSv2: its `ROOT_REGISTRY()` is the v2 `RootRegistry` `0xb458…c43f`. `getEnsText` through it returned the records `ens-fleet` wrote. The v1-repointing note in the contracts-v2 README is out of date, so `deployments.json` names `0xeEeE…EeEe` as the `UniversalResolver`.
- The `main` branch of `ensdomains/contracts-v2` carries a later, unwired Sepolia redeploy: a different `ETHRegistrar` and a resolver whose setters take a `bytes32` node. We use the deployment `RootRegistry` points at, which matches the docs and the ABIs at commit `5026725d`.
- `UserRegistry.initialize` takes `Grant[]`, as `UserRegistryImpl` `0x0822…a126` shows, and `PermissionedResolver.initialize(Grant[], bytes[])`. The CEO gets `ALL_ROLES` on both.
