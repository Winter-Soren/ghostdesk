// The ENSv2 ABI fragments ens-fleet calls, checked against the Sepolia deployment manifests of
// ensdomains/contracts-v2 @ 5026725d (decision 014). Role bits from RegistryRolesLib / PermissionedResolverLib there.
import { parseAbi } from "viem";

export const ethRegistrarAbi = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function commitmentAt(bytes32 commitment) view returns (uint64)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
]);

/** PermissionedRegistry: the .eth registry and our UserRegistry proxy share it. */
export const registryAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function unregister(uint256 anyId)",
  "function findOwner(string label) view returns (address)",
  "function findExpiry(string label) view returns (uint64)",
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function setResolver(uint256 anyId, address resolver)",
  "function getParent() view returns (address parent, string label)",
  "function setParent(address parent, string label)",
]);

export const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setText(bytes name, string key, string value)",
  "function multicall(bytes[] calls) returns (bytes[])",
  "function resolve(bytes name, bytes data) view returns (bytes)",
]);

/** The ENSIP-10 inner call `resolve` answers. */
export const textAbi = parseAbi(["function text(bytes32 node, string key) view returns (string)"]);

export const factoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)",
]);

export const paymentTokenAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

/** EACBaseRolesLib.ALL_ROLES: every regular and admin role (one bit per nybble). */
export const ALL_ROLES = BigInt(`0x${"1".repeat(64)}`);
const ROLE_UNREGISTER = 1n << 12n;
const ROLE_SET_RESOLVER = 1n << 24n;
/** What the CEO holds on each agent name: enough to repoint and to guillotine it. */
export const SUBNAME_ROLES = ROLE_UNREGISTER | ROLE_SET_RESOLVER;
