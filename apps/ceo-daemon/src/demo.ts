// The one-command demo (M5.1): drives a running ceo-daemon through the firm's whole story over its control API and
// proves every step from the HCS ledger (the record anyone can check on HashScan) and, for the backrun, from the
// Base Sepolia receipt. Steps run in order; the first whose evidence does not arrive in time fails the run.
// Order: the whale shock comes before the backrun. Once any backrun has closed the route's price gap, further ones
// revert until the next dump (README §5), so on a reused route the whale is what gives this run a backrun to make.
import { AgentGenome, DAEMON, SPAWN, type HcsLedgerMessage } from "@ghostdesk/shared";
import type { LedgerEntry } from "@ghostdesk/hedera-economy";
import type { Hex } from "viem";
import { z } from "zod";
import type { RelayOutcome } from "./relayer";

export interface ControlReply {
  status: number;
  json: unknown;
}

export interface DemoDeps {
  /** POSTs to the daemon's control API. */
  control(path: string, body: unknown): Promise<ControlReply>;
  /** Every ledger entry on the daemon's HCS topic read so far, in sequence order (the shell polls the mirror node). */
  ledger(): Promise<readonly LedgerEntry[]>;
  labFrames(): Promise<Uint8Array>;
  /** What the `executeWithWots` receipt of `evmTx` says happened on chain. */
  relayReceipt(evmTx: Hex): Promise<RelayOutcome>;
  /** Epochs the daemon has finished so far (its ENTROPY_TICKs). On live chains one takes far longer than
   * DAEMON.EPOCH_MS: the loop skips a tick while the previous epoch is still waiting on chain writes. */
  epochsSeen(): number;
  sleep(ms: number): Promise<void>;
  nowMs(): number;
  log(line: string): void;
}

/** The demo's opening fleet: one arbitrageur to backrun, a lender, a signal seller, and a high-beta worker to go broke. */
export const DEMO_FLEET: readonly { label: string; role: AgentGenome["role"]; riskAppetite: number }[] = [
  { label: "arb", role: "BACKRUN", riskAppetite: 0.55 },
  { label: "lender", role: "LENDER", riskAppetite: 0.2 },
  { label: "broker", role: "SIGNAL_SELLER", riskAppetite: 0.35 },
  { label: "degen", role: "HIGH_BETA", riskAppetite: 0.95 },
];
const GENOME_DEFAULTS = { toxicityThreshold: 60, maxSlippageBps: 50 };

export function demoGenome(member: (typeof DEMO_FLEET)[number]): AgentGenome {
  return AgentGenome.parse({
    version: 1, role: member.role, label: member.label, generation: 0, parentAgentId: null,
    params: { riskAppetite: member.riskAppetite, ...GENOME_DEFAULTS, maxSpendUsdcPerLeaf: SPAWN.VAULT_SEED_USDC6.toString(), heartbeatMs: DAEMON.EPOCH_MS },
  });
}

/** How long each step may wait for its evidence, in daemon epochs. Lending needs a Prime lender and a struggling
 * borrower whose loan matures (LOAN.TERM_SEC), so it gets the longest. */
export const WAIT_EPOCHS = { LEDGER: 5, BACKRUN: 15, DEFAULT: 60, GUILLOTINE: 10 } as const;
export const POLL_MS = 3_000;
/** A wait also gives up after this many nominal epochs of wall time, so a stalled daemon fails the step. */
export const WALL_CAP_EPOCHS_PER_EPOCH = 6;

export class DemoStepError extends Error {
  readonly code = "DEMO_STEP";
  constructor(readonly step: string, message: string) {
    super(`${step}: ${message}`);
  }
}

export interface StepResult {
  step: string;
  detail: string;
  /** Explorer references: Hedera tx ids and EVM tx hashes. */
  hederaTx?: string;
  evmTx?: string;
}

type Of<T extends HcsLedgerMessage["type"]> = Extract<HcsLedgerMessage, { type: T }>;

/** The control API's answers, parsed at the boundary: only the fields the demo reads. */
const GenesisReply = z.object({ vaultRoot: z.string() });
const SpawnReply = z.object({ agentId: z.number().int().positive() });
const WhaleReply = z.object({ stress: z.number(), dumpTx: z.string().nullable() });
const CloneReply = z.object({ kind: z.literal("CLONE_FROZEN"), agentId: z.number().int().positive() });

const errorOf = (json: unknown) => (json && typeof json === "object" && "error" in json ? String(json.error) : JSON.stringify(json));

export async function runDemo(d: DemoDeps, onStep: (r: StepResult) => void = () => {}): Promise<StepResult[]> {
  const results: StepResult[] = [];
  const done = (r: StepResult) => (results.push(r), onStep(r));
  // Evidence from before this run (an earlier rehearsal) never counts, except genesis, which a firm does once.
  const baseline = (await d.ledger()).reduce((max, e) => Math.max(max, e.sequenceNumber), 0);
  // The topic may carry another firm's daemon (a teammate's rehearsal on the same keys): only this firm's agents
  // count, meaning the opening fleet and every child spawned from one of them.
  const firm = new Set<number>();
  const adoptChildren = (entries: readonly LedgerEntry[]) => {
    for (const { message: m } of entries) if (m.type === "SPAWN" && m.genome.parentAgentId !== null && firm.has(m.genome.parentAgentId)) firm.add(m.agentId);
  };
  const ours = (m: { agentId: number }) => firm.has(m.agentId);

  async function waitFor<T extends HcsLedgerMessage["type"]>(
    step: string,
    type: T,
    epochs: number,
    match: (m: Of<T>) => boolean = () => true,
    fresh = true,
  ): Promise<Of<T>> {
    const lastEpoch = d.epochsSeen() + epochs;
    const wallDeadline = d.nowMs() + epochs * WALL_CAP_EPOCHS_PER_EPOCH * DAEMON.EPOCH_MS;
    for (;;) {
      const entries = await d.ledger();
      adoptChildren(entries);
      const hit = entries.find((e) => (!fresh || e.sequenceNumber > baseline) && e.message.type === type && match(e.message as Of<T>));
      if (hit) return hit.message as Of<T>;
      if (d.epochsSeen() >= lastEpoch) throw new DemoStepError(step, `no ${type} on the ledger within ${epochs} epochs`);
      if (d.nowMs() >= wallDeadline) throw new DemoStepError(step, `no ${type} on the ledger, and the daemon finished only ${epochs - (lastEpoch - d.epochsSeen())} of ${epochs} epochs in ${Math.round((epochs * WALL_CAP_EPOCHS_PER_EPOCH * DAEMON.EPOCH_MS) / 60_000)} min`);
      await d.sleep(POLL_MS);
    }
  }

  /** A chaos route cools down for one epoch; a rerun inside that window waits it out once. */
  async function chaos<T>(step: string, path: string, schema: z.ZodType<T>): Promise<T> {
    let reply = await d.control(path, {});
    if (reply.status === 429) {
      d.log(`${step}: ${path} is cooling down, waiting one epoch`);
      await d.sleep(DAEMON.EPOCH_MS);
      reply = await d.control(path, {});
    }
    if (reply.status !== 200) throw new DemoStepError(step, `${path} answered ${reply.status}: ${errorOf(reply.json)}`);
    const parsed = schema.safeParse(reply.json);
    if (!parsed.success) throw new DemoStepError(step, `${path} answered something unexpected: ${JSON.stringify(reply.json)}`);
    return parsed.data;
  }

  // 1. Photon genesis from the lab CMOS sample (a demo-only seed; the terminal also takes a live webcam).
  const samples = Buffer.from(await d.labFrames()).toString("base64");
  const g = await d.control("/api/genesis/register-root", { samples });
  const reused = g.status === 409 && errorOf(g.json).includes("already has a master seed");
  if (g.status !== 200 && !reused) throw new DemoStepError("genesis", `register-root answered ${g.status}: ${errorOf(g.json)}`);
  // A reused firm's genesis cannot be told apart on the ledger; a new one must carry the root this call returned.
  const sealedRoot = reused ? null : GenesisReply.safeParse(g.json).data?.vaultRoot;
  if (sealedRoot === undefined) throw new DemoStepError("genesis", `register-root answered without a vault root: ${JSON.stringify(g.json)}`);
  const genesis = await waitFor("genesis", "GENESIS", WAIT_EPOCHS.LEDGER, (m) => sealedRoot === null || m.vaultRoot === sealedRoot, false);
  done({ step: "genesis", detail: `${reused ? "firm already seeded" : "master seed sealed"}, CEO vault root ${genesis.vaultRoot}, ${genesis.minEntropyBits.toFixed(1)} bits min-entropy` });

  // 2. The opening fleet. Spawning is idempotent by label, so a rerun reuses the live agents.
  const fleet = new Map<string, number>();
  for (const member of DEMO_FLEET) {
    const r = await d.control("/api/agents/spawn", demoGenome(member));
    const parsed = SpawnReply.safeParse(r.json);
    if (r.status !== 200 || !parsed.success) throw new DemoStepError("fleet", `spawning ${member.label} answered ${r.status}: ${errorOf(r.json)}`);
    const { agentId } = parsed.data;
    fleet.set(member.label, agentId);
    firm.add(agentId);
    await waitFor("fleet", "SPAWN", WAIT_EPOCHS.LEDGER, (m) => m.agentId === agentId, false);
  }
  done({ step: "fleet", detail: [...fleet].map(([label, id]) => `${label}=#${id}`).join(" ") });

  // 3. Whale shock: the QPU market collapses and route tokens are dumped into the entry pool on chain.
  const whale = await chaos("whale shock", "/api/chaos/whale-swap", WhaleReply);
  if (!whale.dumpTx) throw new DemoStepError("whale shock", "no on-chain dump (deployments.json evm.pools is null), so no backrun gap opens");
  done({ step: "whale shock", detail: `market stress ${whale.stress}, route tokens dumped into the entry pool`, evmTx: whale.dumpTx });

  // 4–5. A worker closes the gap; the hook's MevRebated is paid out on Hedera by the clearing desk.
  const payout = await waitFor("backrun", "PERFORMANCE_PAYOUT", WAIT_EPOCHS.BACKRUN, ours);
  const receipt = await d.relayReceipt(payout.evmTx as Hex);
  if (receipt.kind !== "EXECUTED" || !receipt.rebate) throw new DemoStepError("backrun", `${payout.evmTx} has no executed backrun with a MevRebated event`);
  done({ step: "backrun", detail: `agent #${payout.agentId} backran through its WOTS+ vault, profit ${receipt.rebate.profitUsdc6} usdc6, agent share ${receipt.rebate.agentShareUsdc6} usdc6`, evmTx: payout.evmTx });
  done({ step: "cross-chain payout", detail: `${payout.amountUsdc} usdc6 HTS payout to agent #${payout.agentId} for the Base Sepolia rebate`, hederaTx: payout.hederaTx });

  // 6. A struggling sibling borrows from a Prime lender, cannot repay at maturity, and the loss spreads to the lender.
  const defaulted = await waitFor("default + contagion", "LOAN_DEFAULTED", WAIT_EPOCHS.DEFAULT, ours);
  const spread = await waitFor("default + contagion", "CONTAGION", WAIT_EPOCHS.LEDGER, (m) => m.agentId === defaulted.agentId);
  done({
    step: "default + contagion",
    detail: `agent #${defaulted.agentId} defaulted on ${defaulted.outstandingUsdc} usdc6 to lender #${defaulted.lenderAgentId}; lender score ${spread.lenderScoreBefore} → ${spread.lenderScoreAfter}`,
  });

  // 7. A clone holding the leaked seed replays a burned leaf: the vault verifies the signature and freezes.
  const victim = (await chaos("clone freeze", "/api/chaos/clone-attack", CloneReply)).agentId;
  const frozen = await waitFor("clone freeze", "CLONE_FROZEN", WAIT_EPOCHS.LEDGER, (m) => m.agentId === victim);
  done({ step: "clone freeze", detail: `agent #${victim}'s vault froze on a replayed leaf ${frozen.leafIndex}`, evmTx: frozen.evmTx });

  // 8–9. The epoch loop guillotines (a defaulter or the frozen clone victim) and respawns a mutated child.
  const cut = await waitFor("guillotine", "GUILLOTINE", WAIT_EPOCHS.GUILLOTINE, ours);
  done({ step: "guillotine", detail: `agent #${cut.agentId} cut (${cut.reason}), ${cut.sweptUsdc} usdc6 swept back to the CEO`, hederaTx: cut.hederaTx });
  const child = await waitFor("respawn", "SPAWN", WAIT_EPOCHS.GUILLOTINE, (m) => ours(m) && m.genome.generation > 0);
  done({ step: "respawn", detail: `${child.ensName} (#${child.agentId}, generation ${child.genome.generation}, parent #${child.genome.parentAgentId})` });
  return results;
}
