// Genesis and the spawn pipeline (M4.6). Genesis turns photon shot noise into the firm's master seed. Spawning walks
// ERC-8004 identity → WOTS+ root → Hedera account → vault → ENS name → persist → HCS + WS, each step checking what is
// already done, so a crashed spawn is finished by calling spawnAgent again with the same genome.
// The identity comes first (not after the root): WOTS+ leaves are bound to the agentId the registry assigns.
import { agentRecords, provisionSubname, registrationUri, type EnsPort } from "@ghostdesk/ens-fleet";
import { provisionWorkerAccount, type LedgerContext } from "@ghostdesk/hedera-economy";
import { CREDIT, deployments, FAUCET, requireContract, SPAWN, WOTS, type AgentGenome, type IQuantumCore, type LeafPolicy, type TxRef } from "@ghostdesk/shared";
import type { Address, Hex } from "viem";
import type { WsBus } from "./bus";
import type { EvmPort } from "./evm";
import { FleetFullError } from "./fleet";
import { logOnce } from "./ledger";
import type { AgentRow, Store } from "./store";

const SEED_KEY = "genesis/seed";
const EXPIRY_KEY = "genesis/leafExpiry";

export interface SpawnDeps {
  quantum: IQuantumCore;
  evm: EvmPort;
  ens: EnsPort;
  ledger: LedgerContext;
  store: Store;
  bus: WsBus;
  ceo: Address;
  parent: string;
  publicUrl: string;
  nowSec(): number;
  hasRoom(): boolean;
}

/** All 64 leaves may only pay the rebate hook, at most `maxSpendUsdc` each, until `expiry`. */
export function leafPolicies(maxSpendUsdc: string, expiry: number): LeafPolicy[] {
  const allowedTarget = requireContract("EntropyRebateHook");
  return Array.from({ length: WOTS.LEAVES }, () => ({ maxSpendUsdc, allowedTarget, expiry }));
}

export class GenesisError extends Error {
  readonly code = "GENESIS";
}

/** The CEO cannot stake a new worker's vault; the message tells the operator where to send funds. */
export class CeoUnderfundedError extends Error {
  readonly code = "CEO_UNDERFUNDED";
  constructor(ceo: Address, haveUsdc6: bigint, needUsdc6: bigint) {
    const usdc = (v: bigint) => (Number(v) / 1e6).toFixed(2);
    super(`the firm is out of funds: the CEO holds ${usdc(haveUsdc6)} USDC and a new worker needs ${usdc(needUsdc6)}. Send Base Sepolia USDC to ${ceo} (faucet: ${FAUCET.BASE_SEPOLIA_USDC_URL})`);
  }
}

const receiptKey = (label: string) => `spawn/${label}/txs`;

/** Every paid step of this label's spawn so far, in the order it happened (kept in the journal so a retry still has them). */
export async function spawnReceipt(store: Store, label: string): Promise<TxRef[]> {
  return JSON.parse((await store.get(receiptKey(label))) ?? "[]") as TxRef[];
}

/** The sealed master seed and leaf expiry; throws until genesis has run. */
export async function masterSeed(store: Store): Promise<{ seed: Hex; leafExpiry: number }> {
  const seed = await store.getSealed(SEED_KEY);
  const expiry = await store.get(EXPIRY_KEY);
  if (!seed || !expiry) throw new GenesisError("spawn: no genesis yet (POST /api/genesis/register-root first)");
  return { seed: seed as Hex, leafExpiry: Number(expiry) };
}

/**
 * Extracts the master seed from camera samples (the photon extractor refuses low-entropy frames), seals it, and
 * registers the CEO's own vault root. Runs once per firm: a second genesis is refused, never overwrites the seed.
 */
export async function genesis(d: SpawnDeps, samples: Uint8Array): Promise<{ vaultRoot: Hex; fanoFactor: number; minEntropyBits: number }> {
  if (await d.store.getSealed(SEED_KEY)) throw new GenesisError("genesis: this firm already has a master seed");
  const photon = await d.quantum.extractPhotonSeed(samples);
  const leafExpiry = d.nowSec() + SPAWN.LEAF_EXPIRY_SEC;
  const ceoVault = await d.quantum.buildWotsVault(photon.masterSeed, SPAWN.CEO_AGENT_ID, leafPolicies(String(SPAWN.VAULT_SEED_USDC6), leafExpiry));
  await d.store.putSealed(SEED_KEY, photon.masterSeed);
  await d.store.put(EXPIRY_KEY, String(leafExpiry));
  await logOnce(d.ledger, "genesis", { v: 1, ts: d.nowSec(), agentId: SPAWN.CEO_AGENT_ID, type: "GENESIS", vaultRoot: ceoVault.root, minEntropyBits: photon.minEntropyBits });
  d.bus.publish({ type: "PHOTON_GENESIS", fanoFactor: photon.fanoFactor, minEntropyBits: photon.minEntropyBits, vaultRoot: ceoVault.root });
  return { vaultRoot: ceoVault.root, fanoFactor: photon.fanoFactor, minEntropyBits: photon.minEntropyBits };
}

export async function spawnAgent(d: SpawnDeps, genome: AgentGenome): Promise<AgentRow> {
  const label = genome.label;
  const known = d.store.agentByLabel(label);
  if (known?.status === "ACTIVE") return known;
  if (!known && !d.hasRoom()) throw new FleetFullError(`spawn: no room for ${label}`);
  const { seed, leafExpiry } = await masterSeed(d.store);
  // Before the identity and the Hedera account are paid for: a spawn the CEO cannot fund must leave nothing behind.
  if (!(await d.store.get(`spawn/${label}/deposit`))) {
    const have = await d.evm.ceoUsdc6();
    if (have < SPAWN.VAULT_SEED_USDC6) throw new CeoUnderfundedError(d.ceo, have, SPAWN.VAULT_SEED_USDC6);
  }
  const ensName = `${label}.${d.parent}`;
  const a2a = `${d.publicUrl}/.well-known/agent.json`;

  const txs = await spawnReceipt(d.store, label);
  const note = async (step: string, chain: TxRef["chain"], kind: TxRef["kind"], ref: string) => {
    if (txs.some((t) => t.step === step && t.ref === ref)) return;
    txs.push({ step, chain, kind, ref });
    await d.store.put(receiptKey(label), JSON.stringify(txs));
  };

  const idKey = `spawn/${label}/agentId`;
  // shortcut: a crash between the identity being mined and this put mints a second identity on retry; the orphan
  // carries no vault, name or funds.
  const storedId = await d.store.get(idKey);
  const minted = storedId ? undefined : await d.evm.registerIdentity(registrationUri(ensName, a2a));
  const agentId = Number(storedId ?? minted?.agentId);
  await d.store.put(idKey, String(agentId));
  if (minted) await note("ERC-8004 identity", "EVM", "tx", minted.tx);

  const vault = await d.quantum.buildWotsVault(seed, agentId, leafPolicies(genome.params.maxSpendUsdcPerLeaf, leafExpiry));
  const worker = await provisionWorkerAccount(d.ledger.port, d.store.workerAccounts(), d.store, agentId, SPAWN.HEDERA_SEED_USDC6);

  await note("Hedera account", "HEDERA", "account", worker.accountId);
  await note("Hedera USDC seed", "HEDERA", "tx", worker.seedTxId);

  const onChainRoot = await d.evm.vaultRoot(agentId);
  if (!onChainRoot) await note("WOTS+ vault", "EVM", "tx", await d.evm.createVault(agentId, vault.root));
  else if (onChainRoot !== vault.root) throw new Error(`spawn: agent ${agentId}'s vault root differs from the seed's`);
  const depositKey = `spawn/${label}/deposit`;
  if (!(await d.store.get(depositKey))) await d.store.put(depositKey, await d.evm.deposit(agentId, SPAWN.VAULT_SEED_USDC6));
  await note("USDC deposit", "EVM", "tx", (await d.store.get(depositKey)) as string);

  const ens = await provisionSubname(d.ens, d.ceo, label, d.parent, agentRecords({
    label,
    role: genome.role,
    agentId,
    identityRegistry: { chainId: deployments.evm.chainId, address: requireContract("ERC8004Registries") },
    paymentToken: { chainId: deployments.evm.chainId, address: deployments.evm.external.USDC },
    hederaAccountId: worker.accountId,
    wotsRoot: vault.root,
    creditScore: CREDIT.INITIAL_SCORE,
    status: "ACTIVE",
    publicUrl: d.publicUrl,
    hcsTopicId: d.ledger.topicId,
  }, d.parent));
  const ensSteps = [...(ens.registered ? ["ENS subname"] : []), ...(ens.written.length > 0 ? ["ENS records"] : [])];
  for (const [i, hash] of ens.txHashes.entries()) await note(ensSteps[i] ?? "ENS", "ENS", "tx", hash);

  d.store.insertAgent({ agentId, label, genome, status: "ACTIVE", vaultRoot: vault.root, nextLeafIndex: 0, creditScore: CREDIT.INITIAL_SCORE, spawnedAt: d.nowSec() });
  await logOnce(d.ledger, `spawn/${agentId}`, { v: 1, ts: d.nowSec(), agentId, type: "SPAWN", ensName, hederaAccount: worker.accountId, genome });
  d.bus.publish({ type: "AGENT_SPAWNED", agentId, ensName, genome, vaultRoot: vault.root });
  const row = d.store.agent(agentId);
  if (!row) throw new Error(`spawn: agent ${agentId} was not persisted`);
  return row;
}
