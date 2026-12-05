// One-time ENS setup on the chain ENS_CHAIN_ID names (decision 014 §1–2). Each step checks chain state first, so a
// re-run skips what is done:
//   1. deploy the fleet's UserRegistry and PermissionedResolver (VerifiableFactory proxies), record them in deployments.json
//   2. register the parent name (ENS_PARENT_DOMAIN) to the CEO with that subregistry and resolver, paying rent in the
//      profile's payment token (minted first on Sepolia, where it is an open-mint mock)
//   3. point an already-owned parent at the fleet, and name the UserRegistry's parent
// Run from the repo root: pnpm --filter @ghostdesk/ens-fleet ens:setup (needs .env, see README).
import { readFileSync, writeFileSync } from "node:fs";
import { ENS } from "@ghostdesk/shared";
import { createPublicClient, createWalletClient, encodeFunctionData, http, keccak256, labelhash, parseEventLogs, toHex, zeroAddress, type Address, type Hex } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { ALL_ROLES, ENS_TX_TIMEOUT_MS, ethRegistrarAbi, factoryAbi, loadEnsConfig, paymentTokenAbi, registryAbi, resolverAbi } from "../src/index";

const NO_REFERRER: Hex = `0x${"0".repeat(64)}`;
/** Extra wait past MIN_COMMITMENT_AGE, so the register block's timestamp is surely past it. */
const COMMIT_MARGIN_SEC = 15;
const DEPLOYMENTS = new URL("../../shared/deployments.json", import.meta.url);

const config = loadEnsConfig(process.env);
const chain = config.profile === "sepolia" ? sepolia : mainnet;
const transport = http(config.rpcUrl);
const pub = createPublicClient({ chain, transport });
const wallet = createWalletClient({ account: config.ceo, chain, transport });
const ceo = config.ceo.address;
const x = config.deployment.external;
const explorer = config.profile === "sepolia" ? "https://sepolia.etherscan.io" : "https://etherscan.io";

async function send(to: Address, data: Hex, what: string): Promise<Hex> {
  const hash = await wallet.sendTransaction({ to, data });
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: ENS_TX_TIMEOUT_MS });
  if (receipt.status !== "success") throw new Error(`ens:setup: ${what} reverted (${explorer}/tx/${hash})`);
  console.log(`${what}: ${explorer}/tx/${hash}`);
  return hash;
}

function recordFleet(key: "UserRegistry" | "Resolver", address: Address): void {
  const d = JSON.parse(readFileSync(DEPLOYMENTS, "utf8"));
  d.ens[config.profile].fleet[key] = address;
  writeFileSync(DEPLOYMENTS, `${JSON.stringify(d, null, 2)}\n`);
}

async function deployProxy(key: "UserRegistry" | "Resolver", implementation: Address, init: Hex): Promise<Address> {
  const known = config.deployment.fleet[key];
  if (known) return known;
  // shortcut: a crash between mining and recordFleet orphans one proxy; find it by the ProxyDeployed log if it happens.
  const salt = BigInt(keccak256(toHex(`${config.parent}/${key}`)));
  const hash = await send(x.VerifiableFactory, encodeFunctionData({ abi: factoryAbi, functionName: "deployProxy", args: [implementation, salt, init] }), `deploy ${key}`);
  const logs = parseEventLogs({ abi: factoryAbi, eventName: "ProxyDeployed", logs: (await pub.getTransactionReceipt({ hash })).logs });
  const proxy = logs[0]?.args.proxyAddress;
  if (!proxy) throw new Error(`ens:setup: no ProxyDeployed log in ${hash}`);
  recordFleet(key, proxy);
  return proxy;
}

const grants = [{ account: ceo, roleBitmap: ALL_ROLES }];
const userRegistry = await deployProxy("UserRegistry", x.UserRegistryImpl, encodeFunctionData({ abi: registryAbi, functionName: "initialize", args: [grants] }));
const resolver = await deployProxy("Resolver", x.PermissionedResolverImpl, encodeFunctionData({ abi: resolverAbi, functionName: "initialize", args: [grants, []] }));

const label = config.parentLabel;
const owner = await pub.readContract({ address: x.ETHRegistry, abi: registryAbi, functionName: "findOwner", args: [label] });
if (owner === zeroAddress) {
  if (!(await pub.readContract({ address: x.ETHRegistrar, abi: ethRegistrarAbi, functionName: "isAvailable", args: [label] }))) {
    throw new Error(`ens:setup: ${config.parent} has no owner but is not available (grace period?)`);
  }
  const duration = BigInt(ENS.PARENT_REGISTRATION_SEC);
  const [base, premium] = await pub.readContract({ address: x.ETHRegistrar, abi: ethRegistrarAbi, functionName: "getRegisterPrice", args: [label, duration, x.PaymentToken] });
  const price = base + premium;
  const balance = await pub.readContract({ address: x.PaymentToken, abi: paymentTokenAbi, functionName: "balanceOf", args: [ceo] });
  if (balance < price) {
    if (config.profile !== "sepolia") throw new Error(`ens:setup: CEO holds ${balance} of the payment token, rent is ${price}`);
    await send(x.PaymentToken, encodeFunctionData({ abi: paymentTokenAbi, functionName: "mint", args: [ceo, price - balance] }), "mint test rent");
  }
  const allowance = await pub.readContract({ address: x.PaymentToken, abi: paymentTokenAbi, functionName: "allowance", args: [ceo, x.ETHRegistrar] });
  if (allowance < price) await send(x.PaymentToken, encodeFunctionData({ abi: paymentTokenAbi, functionName: "approve", args: [x.ETHRegistrar, price] }), "approve rent");

  // A fresh secret per run: a crash before register only wastes one commit.
  const secret = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const commitment = await pub.readContract({
    address: x.ETHRegistrar, abi: ethRegistrarAbi, functionName: "makeCommitment", args: [label, ceo, secret, userRegistry, resolver, duration, NO_REFERRER],
  });
  await send(x.ETHRegistrar, encodeFunctionData({ abi: ethRegistrarAbi, functionName: "commit", args: [commitment] }), "commit");
  const minAge = await pub.readContract({ address: x.ETHRegistrar, abi: ethRegistrarAbi, functionName: "MIN_COMMITMENT_AGE" });
  const waitSec = Number(minAge) + COMMIT_MARGIN_SEC;
  console.log(`waiting ${waitSec}s for the commitment to mature`);
  await new Promise((r) => setTimeout(r, waitSec * 1000));
  await send(
    x.ETHRegistrar,
    encodeFunctionData({ abi: ethRegistrarAbi, functionName: "register", args: [label, ceo, secret, userRegistry, resolver, duration, x.PaymentToken, NO_REFERRER] }),
    `register ${config.parent}`,
  );
} else if (owner.toLowerCase() !== ceo.toLowerCase()) {
  throw new Error(`ens:setup: ${config.parent} is owned by ${owner}, not the CEO ${ceo}`);
} else {
  const id = BigInt(labelhash(label));
  const sub = await pub.readContract({ address: x.ETHRegistry, abi: registryAbi, functionName: "getSubregistry", args: [label] });
  if (sub.toLowerCase() !== userRegistry.toLowerCase()) {
    await send(x.ETHRegistry, encodeFunctionData({ abi: registryAbi, functionName: "setSubregistry", args: [id, userRegistry] }), "set subregistry");
  }
  const res = await pub.readContract({ address: x.ETHRegistry, abi: registryAbi, functionName: "getResolver", args: [label] });
  if (res.toLowerCase() !== resolver.toLowerCase()) {
    await send(x.ETHRegistry, encodeFunctionData({ abi: registryAbi, functionName: "setResolver", args: [id, resolver] }), "set resolver");
  }
}

const [parentRegistry, parentLabel] = await pub.readContract({ address: userRegistry, abi: registryAbi, functionName: "getParent" });
if (parentRegistry.toLowerCase() !== x.ETHRegistry.toLowerCase() || parentLabel !== label) {
  await send(userRegistry, encodeFunctionData({ abi: registryAbi, functionName: "setParent", args: [x.ETHRegistry, label] }), "name the subregistry's parent");
}

const expiry = await pub.readContract({ address: x.ETHRegistry, abi: registryAbi, functionName: "findExpiry", args: [label] });
console.log(`${config.parent} → CEO ${ceo}, expires ${new Date(Number(expiry) * 1000).toISOString()}`);
console.log(`fleet: UserRegistry ${userRegistry}, Resolver ${resolver}  ${explorer}/address/${ceo}`);
