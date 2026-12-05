// Proof-of-competence (PoCP): a 500 ms risk micro-challenge a worker must pass before an AA/AAA upgrade
// (decision 007). The worker reproduces, through its own quantum core, the MPS posture and commitment hash of a
// freshly jittered market, so a cached or replayed answer fails.
import { CREDIT, POCP, QUANTUM, type IQuantumCore, type MarketState, type MpsRisk } from "@ghostdesk/shared";
import { creditTerms, isPrime } from "./credit";
import type { Rng } from "./mutation";

export interface PocpChallenge {
  issuedAtMs: number;
  market: MarketState;
  swapSizeNorm: number;
}
export type PocpAnswer = Pick<MpsRisk, "recommendedAction" | "mpsCommitmentHash">;
type PocpCore = Pick<IQuantumCore, "marketEntropy" | "mpsRisk">;

/** Fixture regimes from calm to herding pre-crash (the entropy vector's shapes); each challenge jitters one. */
const REGIMES = [
  { imbalance: 0.05, corr: 0.1, phase: 0.4 },
  { imbalance: 0.3, corr: 0.8, phase: 0.2 },
  { imbalance: 0.9, corr: QUANTUM.MAX_ORDER_FLOW_CORR, phase: 0 },
] as const;
/** ± uniform jitter on imbalance and coupling, so no two challenges share an answer. */
const JITTER = 0.05;

/** A fresh challenge. Inject a crypto-seeded rng in the daemon and `seededRng` in tests. */
export function pocpChallenge(rng: Rng, nowMs: number): PocpChallenge {
  const r = REGIMES[Math.min(Math.floor(rng() * REGIMES.length), REGIMES.length - 1)]!;
  const jitter = (x: number, max: number) => Math.min(max, Math.max(0, x + (2 * rng() - 1) * JITTER));
  const upper = (v: number) => [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i < j ? v : 0)));
  const market = {
    poolImbalances: [0, 1, 2, 3].map(() => jitter(r.imbalance, 1)),
    orderFlowCorr: upper(jitter(r.corr, QUANTUM.MAX_ORDER_FLOW_CORR)),
    orderFlowPhase: upper(r.phase),
    liquidityTempB: 1,
  } as MarketState;
  return { issuedAtMs: nowMs, market, swapSizeNorm: rng() };
}

/** What a competent worker answers: the market's MPS posture and commitment hash. */
export async function pocpExpected(c: PocpChallenge, quantum: PocpCore): Promise<MpsRisk> {
  const { entropy, coherenceGap } = await quantum.marketEntropy(c.market);
  return quantum.mpsRisk({ swapSizeNorm: c.swapSizeNorm, poolImbalance: c.market.poolImbalances[0], entropy, coherenceGap });
}

/** Pass iff posture and hash match and the grader received the answer within POCP.DEADLINE_MS of issuing. */
export async function gradePocp(
  c: PocpChallenge,
  answer: PocpAnswer,
  receivedAtMs: number,
  quantum: PocpCore,
): Promise<{ passed: boolean; latencyMs: number }> {
  const latencyMs = receivedAtMs - c.issuedAtMs;
  const want = await pocpExpected(c, quantum);
  const correct = answer.recommendedAction === want.recommendedAction && answer.mpsCommitmentHash === want.mpsCommitmentHash;
  return { passed: correct && latencyMs >= 0 && latencyMs <= POCP.DEADLINE_MS, latencyMs };
}

/** The score the bureau may publish: without a passed PoCP it stops one point below any Prime tier not yet held. */
export function gateUpgrade(previousScore: number, newScore: number, pocpPassed: boolean): number {
  creditTerms(newScore); // throws on a non-integer score, even when the gate is open
  if (pocpPassed) return newScore;
  const heldMin = creditTerms(previousScore).min;
  const locked = CREDIT.TIERS.filter((t) => isPrime(t.min) && t.min > heldMin).map((t) => t.min);
  return locked.length === 0 ? newScore : Math.min(newScore, Math.min(...locked) - 1);
}
