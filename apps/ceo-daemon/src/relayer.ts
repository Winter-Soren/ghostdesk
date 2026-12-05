// The EVM gas relayer (M4.8): turns an approved TradeProposal into a WOTS+-signed `executeWithWots` the CEO submits
// and pays for (Ghost Gas), and reads the outcome back from the receipt: executed (with the hook's MevRebated), or a
// clone replay that froze the vault. Pure parts (encoding, intent hash, receipt parsing) are separate from I/O.
import type { EnsPort } from "@ghostdesk/ens-fleet";
import type { LedgerContext } from "@ghostdesk/hedera-economy";
import { deployments, ENS_RECORDS, requireContract, WotsRelayRequest, type EntropyAttestation, type IQuantumCore, type LeafPolicy, type PoolKey, type TradeProposal } from "@ghostdesk/shared";
import { encodeAbiParameters, keccak256, parseAbi, parseAbiParameters, parseEventLogs, type Hex, type Log } from "viem";
import type { WsBus } from "./bus";
import type { EvmPort } from "./evm";
import { logOnce } from "./ledger";
import type { Store } from "./store";

export const relayAbi = parseAbi([
  "function executeWithWots((uint32 agentId, uint16 leafIndex, address target, uint256 spendAmount, uint256 minProfit, uint64 deadline, bytes data) intent, (uint128 maxSpendUsdc, address allowedTarget, uint64 expiry) policy, bytes signature, bytes32[] proof) returns (bool)",
  "event WotsExecuted(uint32 indexed agentId, uint16 indexed leafIndex, bytes32 intentHash, address target, uint256 spendAmountUsdc, uint256 returnedUsdc)",
  "event CloneReplayDetected(uint32 indexed agentId, uint16 indexed leafIndex, bytes32 intentHash)",
  "event MevRebated(uint32 indexed agentId, bytes32 indexed entryPoolId, uint256 profitUsdc, uint256 rebateBps, uint256 lpRebateUsdc, uint256 agentShareUsdc, uint256 entropyWad)",
]);

/** How long an intent stays valid after the daemon signs it. */
export const INTENT_TTL_SEC = 120;

const POOL_KEY = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";

/** `executeEntropyBackrun`'s data: abi.encode(BackrunRoute, EntropyAttestation, signature). */
export function backrunData(route: { entry: PoolKey; exit: PoolKey }, a: EntropyAttestation): Hex {
  return encodeAbiParameters(
    parseAbiParameters(`(${POOL_KEY} entryPool, ${POOL_KEY} exitPool), (uint256 entropyWad, uint256 relativeEntWad, uint8 toxicityScore, bytes32 mpsCommitmentHash, uint64 timestamp), bytes`),
    [
      { entryPool: route.entry, exitPool: route.exit },
      { entropyWad: BigInt(a.entropyWad), relativeEntWad: BigInt(a.relativeEntWad), toxicityScore: a.toxicityScore, mpsCommitmentHash: a.mpsCommitmentHash, timestamp: BigInt(a.timestamp) },
      a.signature,
    ],
  );
}

type Intent = WotsRelayRequest["intent"];

/** QAgentMerkleVault.intentHash: keccak256(abi.encode(chainid, vault, agentId, leafIndex, target, spend, minProfit, deadline, keccak256(data))). */
export function intentHash(chainId: number, vault: Hex, i: Omit<Intent, "intentHash">): Hex {
  return keccak256(
    encodeAbiParameters(parseAbiParameters("uint256, address, uint32, uint16, address, uint256, uint256, uint64, bytes32"), [
      BigInt(chainId), vault, i.agentId, i.leafIndex, i.target, BigInt(i.spendAmount), BigInt(i.minProfit), BigInt(i.deadline), keccak256(i.data),
    ]),
  );
}

/** Signs `proposal` with its WOTS+ leaf. The daemon holds the master seed; the vault checks the Merkle proof. */
export async function signRelay(
  quantum: Pick<IQuantumCore, "wotsSign">,
  seed: Hex,
  policies: LeafPolicy[],
  proposal: Pick<TradeProposal, "agentId" | "leafIndex" | "target" | "spendAmountUsdc">,
  data: Hex,
  deadline: number,
): Promise<WotsRelayRequest> {
  const policy = policies[proposal.leafIndex];
  if (!policy) throw new Error(`relay: no policy for leaf ${proposal.leafIndex}`);
  const base = { agentId: proposal.agentId, leafIndex: proposal.leafIndex, target: proposal.target, spendAmount: proposal.spendAmountUsdc, minProfit: "0", deadline, data };
  const hash = intentHash(deployments.evm.chainId, requireContract("QAgentMerkleVault"), base);
  const sig = await quantum.wotsSign(seed, proposal.agentId, policies, proposal.leafIndex, hash);
  return WotsRelayRequest.parse({
    intent: { ...base, intentHash: hash },
    policy: { maxSpendUsdc: policy.maxSpendUsdc, allowedTarget: policy.allowedTarget, expiry: policy.expiry },
    signature: sig.signature,
    proof: sig.proof,
  });
}

export type RelayOutcome =
  | { kind: "EXECUTED"; tx: Hex; returnedUsdc6: bigint; rebate: { logIndex: number; agentShareUsdc6: bigint; profitUsdc6: bigint } | null }
  | { kind: "CLONE_FROZEN"; tx: Hex; agentId: number; leafIndex: number };

/** What an `executeWithWots` receipt says happened. Throws on a receipt with neither event (not ours). */
export function parseRelayReceipt(tx: Hex, logs: Log[]): RelayOutcome {
  const events = parseEventLogs({ abi: relayAbi, logs });
  const clone = events.find((e) => e.eventName === "CloneReplayDetected");
  if (clone?.eventName === "CloneReplayDetected") return { kind: "CLONE_FROZEN", tx, agentId: clone.args.agentId, leafIndex: clone.args.leafIndex };
  const done = events.find((e) => e.eventName === "WotsExecuted");
  if (done?.eventName !== "WotsExecuted") throw new Error(`relay: ${tx} has no WotsExecuted or CloneReplayDetected event`);
  const rebate = events.find((e) => e.eventName === "MevRebated");
  return {
    kind: "EXECUTED",
    tx,
    returnedUsdc6: done.args.returnedUsdc,
    rebate: rebate?.eventName === "MevRebated" ? { logIndex: rebate.logIndex, agentShareUsdc6: rebate.args.agentShareUsdc, profitUsdc6: rebate.args.profitUsdc } : null,
  };
}

/** Prime `hookData` (decision 011 §4): abi.encode(agentId, requestHash), requestHash salted over the MPS commitment. */
export function primeRequestHash(agentId: number, mpsCommitmentHash: Hex, salt: Hex): Hex {
  return keccak256(encodeAbiParameters(parseAbiParameters("uint256, bytes32, bytes32"), [BigInt(agentId), mpsCommitmentHash, salt]));
}

export function primeHookData(agentId: number, requestHash: Hex): Hex {
  return encodeAbiParameters(parseAbiParameters("uint256, bytes32"), [BigInt(agentId), requestHash]);
}

export interface RelayDeps {
  evm: Pick<EvmPort, "executeWithWots">;
  ens: Pick<EnsPort, "writeTexts">;
  store: Store;
  ledger: LedgerContext;
  bus: WsBus;
  parent: string;
  nowSec: () => number;
}

/**
 * Submits a signed intent with the CEO paying gas, then records what the chain says: a burned leaf advances the
 * agent's `nextLeafIndex`; a clone replay marks it CLONE_FROZEN in SQLite, on HCS, on the WsEvent stream and in ENS.
 */
export async function relay(d: RelayDeps, req: WotsRelayRequest): Promise<RelayOutcome> {
  const { agentId, leafIndex } = req.intent;
  const out = await d.evm.executeWithWots(req);
  const agent = d.store.agent(agentId);
  if (!agent) return out;
  if (out.kind === "EXECUTED") {
    d.store.updateAgent(agentId, { nextLeafIndex: Math.max(agent.nextLeafIndex, leafIndex + 1) });
    return out;
  }
  d.store.updateAgent(agentId, { status: "CLONE_FROZEN" });
  await logOnce(d.ledger, `clone/${agentId}/${leafIndex}`, { v: 1, ts: d.nowSec(), agentId, type: "CLONE_FROZEN", leafIndex, evmTx: out.tx });
  d.bus.publish({ type: "CLONE_FROZEN", agentId, leafIndex });
  await d.ens.writeTexts(`${agent.label}.${d.parent}`, { [ENS_RECORDS.AGENT_STATUS]: "CLONE_FROZEN" });
  return out;
}
