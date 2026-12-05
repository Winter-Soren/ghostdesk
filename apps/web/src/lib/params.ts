// Parameters of the in-browser sandbox and of the terminal's display bands. The real economic
// parameters live in @ghostdesk/shared constants; these only drive the simulation until
// ceo-daemon (M4.11) and metabolic-core (M3.3–M3.6) stream real events.
import { BUDGET, HEDERA } from "@ghostdesk/shared";

const USDC6 = 10n ** BigInt(HEDERA.USDC_DECIMALS);
/** Dollars → USDC base units (6 decimals); exact for the cent-level values used here. */
export const usdc6 = (usd: number): bigint => BigInt(Math.round(usd * Number(USDC6)));

export const SANDBOX = {
  /** One market tick; an epoch is TICKS_PER_EPOCH ticks (compressed from CEO.EPOCH_MS). */
  TICK_MS: 1_500,
  TICKS_PER_EPOCH: 8,
  DAEMON_PROBE_MS: 1_500,
  /** ERC-8004 ids of the two firm hubs; workers are registered after them. */
  CEO_AGENT_ID: 0,
  QPU_AGENT_ID: 1,
  /** Sandbox-minted Hedera account numbers start here: `0.0.<base + agentId>`. */
  HEDERA_ACCOUNT_BASE: 7_000_000,
  SEED_USDC6: usdc6(3),
  /** x402 prices per call. */
  PRICE_USDC6: { LLM: usdc6(0.004), ENTROPY_COLLAPSE: usdc6(0.005), HEARTBEAT: usdc6(0.001), SIGNAL: usdc6(0.002) },
  PAYOUT_CAP_USDC6: usdc6(BUDGET.PERFORMANCE_PAYOUT_CAP_USD),
  MICRO_LOAN_USDC6: usdc6(0.4),
  /** Lender charges this on repayment, in bps of principal. */
  LOAN_SPREAD_BPS: 150,
  /** Sandbox loans mature after this; repayment is checked every tick. */
  LOAN_TERM_SEC: 60,
  /** Sandbox repayment schedule ids: `0.0.<HEDERA_ACCOUNT_BASE + SCHEDULE_ID_BASE + n>`. */
  SCHEDULE_ID_BASE: 1_000_000,
  /** Real LLM API dollars burned per paid LLM call (the budget breaker's estimate). */
  EXTERNAL_USD_PER_LLM_CALL: 0.0004,
  /** Per-tick probability that a trader looks for a backrun. */
  ACT_PROBABILITY: 0.45,
  /** Chance a trader lazily re-queries its cached post-measurement ρ (a stale Lüders query). */
  STALE_REQUERY_PROBABILITY: 0.2,
  SIGNAL_BUY_PROBABILITY: 0.2,
  /** Balance / seed at which the profit factor saturates. */
  SOLVENT_RATIO: 0.8,
  /** Below this balance / seed a worker asks the lender for a micro-loan. */
  BORROW_BELOW_RATIO: 0.35,
  /** Below this balance / seed with no credit, the CEO fires the worker. */
  BROKE_RATIO: 0.03,
  /** Epochs until the age factor saturates. */
  FULL_HISTORY_EPOCHS: 10,
  /** Whale shock: coupling ramps for RAMP ticks, pools skew until SKEW, then the market recovers. */
  SHOCK: { RAMP_TICKS: 5, SKEW_TICKS: 10, TOTAL_TICKS: 16, BURN_FRACTION: 0.35 },
  /** Calm-market baseline fed to the real marketEntropy. */
  CALM: { CORR: 0.2, CORR_JITTER: 0.15, IMBALANCE: 0.15, TEMP_B: 2, SHOCK_CORR: 1.6, SHOCK_TEMP_B: 1, SKEW: 0.95 },
  GENOME_DEFAULTS: { toxicityThreshold: 60, maxSlippageBps: 50 },
  INITIAL_FLEET: [
    { label: "arb", role: "BACKRUN", riskAppetite: 0.55 },
    { label: "lender", role: "LENDER", riskAppetite: 0.2 },
    { label: "broker", role: "SIGNAL_SELLER", riskAppetite: 0.35 },
    { label: "degen", role: "HIGH_BETA", riskAppetite: 0.95 },
  ],
} as const;

/**
 * Sandbox transfers with no ledger type of their own travel as X402_PAYMENT, told apart by route.
 * Loans have their own types (LOAN_OPENED / LOAN_REPAID / LOAN_DEFAULTED).
 */
export const SANDBOX_ROUTES = {
  SEED: "/ceo/seed",
  ROYALTY: "/mitosis/royalty",
} as const;

/** Live mode against ceo-daemon. */
export const LIVE = {
  /** How often the tape asks the Mirror Node for new HCS messages. */
  MIRROR_POLL_MS: 3_000,
  MIRROR_PAGE: 100,
  MIRROR_TIMEOUT_MS: 10_000,
  /** A spawn waits on several chain transactions; genesis and chaos are quicker. */
  CONTROL_TIMEOUT_MS: 300_000,
} as const;

/** GUILLOTINE reasons starting with this mark a credit default (graveyard + contagion). */
export const DEFAULT_REASON_PREFIX = "DEFAULT";
