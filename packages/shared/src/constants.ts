// Single source of truth for every economic and crypto parameter (AGENTS.md §3.6).
// crates/quantum-core and packages/contracts keep their own copies, pinned by tests.

export const PROJECT = {
  NAME: "ghost-desk",
  ENS_PARENT: "ghostdesk.eth",
  QPU_LABEL: "qpu",
  /** qpuSigner = keccak256(CEO_EVM_PRIVATE_KEY ‖ QPU_SIGNER_TAG), same in Deploy.s.sol and ceo-daemon. */
  QPU_SIGNER_TAG: "GHOSTDESK_QPU_SIGNER",
} as const;

/** Keccak-256 WOTS+ over a 64-leaf policy Merkle tree. */
export const WOTS = {
  N_BYTES: 32,
  W: 16,
  LOG_W: 4,
  L1: 64,
  L2: 3,
  L: 67,
  SIG_BYTES: 67 * 32, // 2,144
  TREE_HEIGHT: 6,
  LEAVES: 64,
} as const;

/** CMOS photon shot-noise genesis → Toeplitz extractor → 32-byte masterSeed. */
export const PHOTON = {
  GENESIS_SECONDS: 2,
  TOEPLITZ_ROWS: 256,
  TOEPLITZ_COLS: 2048,
  SEED_BYTES: 32,
  /** Extractor input must carry at least this much min-entropy (256 out + 2·64 security). */
  MIN_ENTROPY_BITS: 384,
  /** One 32×32 green-channel frame. */
  FRAME_PIXELS: 1024,
  /** Mean brightness outside [MIN, MAX] is crushed or blown out: extraction fails closed. */
  MIN_MEAN_BRIGHTNESS: 15,
  MAX_MEAN_BRIGHTNESS: 240,
  HISTOGRAM_BINS: 16,
  /** Frames in the deterministic "Use Lab CMOS Sample" fallback. */
  LAB_FRAMES: 30,
  /** A camera emits blank frames after play() while exposure settles; wait this long for light before sampling. */
  CAMERA_WARMUP_MS: 3000,
  CAMERA_WARMUP_POLL_MS: 50,
} as const;

/** Density-matrix risk engine and 2-site MPS policy. */
export const QUANTUM = {
  DIM: 4,
  /** Max von Neumann entropy for a 4×4 density matrix: ln 4. */
  MAX_ENTROPY: Math.log(4),
  WAD: 10n ** 18n,
  /** ⌊ln 4 · 1e18⌋: entropyWad is clamped here, the hook divides by it. */
  LN_4_WAD: 1_386_294_361_119_890_618n,
  /** Off-diagonal order-flow coupling κ is clamped to 0..this. */
  MAX_ORDER_FLOW_CORR: 2.5,
  /** preCrashAlert = coherenceGap > PRE_CRASH_COHERENCE_GAP || entropy < PRE_CRASH_ENTROPY (nats). */
  PRE_CRASH_COHERENCE_GAP: 0.25,
  PRE_CRASH_ENTROPY: 0.65,
  /** A paid Lüders query with |ΔS| below this revealed nothing: x402 refunds it. */
  STALE_SLA_DELTA_S: 1e-9,
  MPS_BOND_DIM: 4,
  MPS_PARAMS: 24,
  MPS_FEATURES: 4,
  TOXICITY_MAX: 100,
} as const;

/** MPS action bands, highest first: a toxicity at or above `minToxicity` caps bid aggression. */
export const MPS_BANDS = [
  { action: "HALT_AND_REBATE_95", minToxicity: 75, maxBidAggression: 0.15 },
  { action: "HEDGE_ONLY", minToxicity: 45, maxBidAggression: 0.5 },
  { action: "ALLOW_AGGRESSIVE", minToxicity: 0, maxBidAggression: 1 },
] as const;
export const MPS_ACTIONS = ["HALT_AND_REBATE_95", "HEDGE_ONLY", "ALLOW_AGGRESSIVE"] as const;

/** EntropyRebateHook: LP rebate scales from base to max as entropy falls from ln 4 to 0. */
export const REBATE = {
  BASE_BPS: 8000,
  MAX_BPS: 9500,
  BPS_DENOMINATOR: 10_000,
  /** beforeSwap dynamic fee in pips: BASE at max entropy, BASE + SPAN at full collapse. */
  BASE_FEE_PIPS: 500,
  FEE_SPAN_PIPS: 9500,
  /** Verified AAA/AA agents pay dynamicFee / PRIME_FEE_DIVISOR. */
  PRIME_FEE_DIVISOR: 2,
  /** v2 directional fee: a swap that moves the pool back toward balance pays this flat fee. */
  REBALANCING_FEE_PIPS: 200,
  /** An imbalancing swap with no fresh attestation pays this instead of the entropy curve. */
  STALE_FALLBACK_FEE_PIPS: 3000,
  /** The IL insurance reserve takes this share of the surge fee (the part above BASE_FEE_PIPS). */
  IL_RESERVE_BPS: 500,
  /** Older attestations are stale: imbalancing swaps pay STALE_FALLBACK_FEE_PIPS (decision 009). */
  ATTESTATION_MAX_AGE_SEC: 300,
} as const;

export const CREDIT_TIERS = ["AAA", "AA", "B", "C", "D"] as const;

/** 300–850 five-factor process-verified agent credit bureau (decision 007). */
export const CREDIT = {
  MIN_SCORE: 300,
  MAX_SCORE: 850,
  INITIAL_SCORE: 620,
  /** Points lost on a loan default (failed scheduled repayment). */
  DEFAULT_PENALTY: 120,
  /** Points a seller loses per paid signal that revealed nothing (Lüders ΔS ≈ 0, refunded; decision 013). */
  STALE_SIGNAL_PENALTY: 25,
  /** Highest first. A score at or above `min` earns the tier's revolving x402 line and APR. */
  TIERS: [
    { tier: "AAA", min: 800, lineUsdc6: 3_000_000n, aprBps: 150 },
    { tier: "AA", min: 720, lineUsdc6: 1_500_000n, aprBps: 400 },
    { tier: "B", min: 620, lineUsdc6: 500_000n, aprBps: 800 },
    /** Secured line, forced Austerity. */
    { tier: "C", min: 500, lineUsdc6: 100_000n, aprBps: 1_800 },
    /** Line revoked: the CEO guillotines the agent and stamps it DEFAULTED on ENS. */
    { tier: "D", min: 300, lineUsdc6: 0n, aprBps: 0 },
  ],
  /** Prime tiers: half v4 fee, RFQ priority, sibling micro-loans; both need a passed proof of competence. */
  PRIME_TIERS: ["AAA", "AA"],
  /** Only this tier self-funds children (mitosis). */
  MITOSIS_TIER: "AAA",
  /** An agent that broke its committed MPS risk bounds is capped here, however profitable. */
  MPS_VIOLATION_TIER_CAP: "B",
  /** Simple interest: outstanding · aprBps · seconds / (BPS · APR_YEAR_SEC) (decision 010). */
  APR_YEAR_SEC: 31_536_000,
  /** score = clamp(MIN + (MAX − MIN) · Σ weight · factor); every factor is 0..1, 1 best. Weights sum to 1. */
  WEIGHTS: {
    profit: 0.35,
    utilization: 0.3,
    age: 0.15,
    mpsAdherence: 0.1,
    risk: 0.1,
  },
} as const;

/** A borrower default spreading to its lender, scaled by writtenOff / the lender's own line, capped at 1 (decision 010). */
export const CONTAGION = {
  LENDER_SCORE_DIP_MAX: 60,
  SPREAD_TIGHTENING_BPS_MAX: 500,
} as const;

/** An agent's lifecycle state, mirrored in its ENS `agent-status` record. */
export const AGENT_STATUSES = ["ACTIVE", "CLONE_FROZEN", "DEFAULTED", "TERMINATED"] as const;

export const SURVIVAL_MODES = ["APEX_PREDATOR", "HOMEOSTASIS", "AUSTERITY", "HIBERNATION"] as const;

/** Adaptive survival modes by balance / seed, highest first: a ratio at or above `minSeedRatio` enters the mode. */
export const SURVIVAL = {
  BANDS: [
    { mode: "APEX_PREDATOR", minSeedRatio: 1.2 },
    { mode: "HOMEOSTASIS", minSeedRatio: 0.5 },
    /** No LLM spend (pure-Rust decisions only); signal price rises to X402_PRICE_USDC6.SIGNAL_AUSTERITY. */
    { mode: "AUSTERITY", minSeedRatio: 0.15 },
    { mode: "HIBERNATION", minSeedRatio: 0 },
  ],
} as const;

/** ROI gate, Sharpe-drawdown fitness, guillotine triggers, mutation and mitosis (decision 007). */
export const METABOLIC = {
  /** Pay for compute only if p_win · E[ΔΠ] > ROI_GATE_MULTIPLE · (llm + qpu + gas cost). */
  ROI_GATE_MULTIPLE: 1.5,
  /** F = μ / (σ + FITNESS_SIGMA_FLOOR) − FITNESS_DRAWDOWN_WEIGHT · DD over the last FITNESS_WINDOW_EPOCHS epochs. */
  FITNESS_WINDOW_EPOCHS: 10,
  /** Returns are shares of seed; swings under 1% of seed an epoch (one x402 fee) are noise, not risk. */
  FITNESS_SIGMA_FLOOR: 0.01,
  FITNESS_DRAWDOWN_WEIGHT: 0.5,
  /** Guillotine when F < this, when drawdown > GUILLOTINE_DRAWDOWN_SEED_RATIO · seed, or on credit tier D. */
  GUILLOTINE_FITNESS: -0.25,
  GUILLOTINE_DRAWDOWN_SEED_RATIO: 0.15,
  /** θ_child = clip(θ_best + N(0, MUTATION_SIGMA²)) per genome parameter. */
  MUTATION_SIGMA: 0.05,
  /** An AAA agent at or above this balance / seed funds a child. */
  MITOSIS_SEED_RATIO: 2,
  /** The child pays this share of its performance payouts to the parent. */
  MITOSIS_ROYALTY_BPS: 1_000,
} as const;

/** System-1 → System-2 escalation (decision 007 §3, feature 14). */
export const SYSTEM_ONE = {
  /** Below this calibrated confidence a worker may pay x402 to ask the System-2 LLM. */
  ESCALATE_BELOW_CONFIDENCE: 0.65,
  /** Toxicity points from the nearest MPS band edge at which the rule model is fully confident. */
  FULL_CONFIDENCE_BAND_DISTANCE: 10,
} as const;

/** Proof-of-competence micro-challenge, required before AA/AAA upgrades and bailouts. */
export const POCP = {
  /** The worker must answer with the right risk posture and a valid MPS hash within this. */
  DEADLINE_MS: 500,
} as const;

/** Ghost Gas: workers hold no HBAR or ETH; the CEO pays the fee and debits a USDC gas credit. */
export const GHOST_GAS = {
  CREDIT_FEE_MIN_USDC6: 1_000n,
  CREDIT_FEE_MAX_USDC6: 10_000n,
} as const;

/** Hard $20 real-money budget guardrail (AGENTS.md §3.7). */
export const BUDGET = {
  TOTAL_USD: 20,
  /** totalExternalGasUsd + totalLlmApiUsd must stay at or below this; above it ceo-daemon enters Eco/Demo mode. */
  EXTERNAL_SPEND_CAP_USD: 6.5,
  MAX_CONCURRENT_WORKERS: 6,
  /** Cross-chain clearing desk: max HTS USDC payout per MevRebated event. */
  PERFORMANCE_PAYOUT_CAP_USD: 0.05,
} as const;

export const HEDERA = {
  MAX_AUTO_TOKEN_ASSOCIATIONS: 5,
  USDC_DECIMALS: 6,
  /** One HCS message chunk; ledger messages must fit in one so readers never reassemble. */
  HCS_MAX_MESSAGE_BYTES: 1024,
  /** HIP-423 long-term schedules: the furthest a schedule may expire (ledger.schedule.maxExpirationFutureSeconds, 62 days). */
  SCHEDULE_MAX_FUTURE_SEC: 5_356_800,
  /** After its expiry, how long the mirror node gets to show a schedule's execution before we call it unexecuted. */
  SCHEDULE_SETTLE_GRACE_SEC: 120,
} as const;

/** Market regimes from calm to herding pre-crash (the entropy vector's shapes): PoCP jitters one, the daemon's market
 *  moves between CALM and HERDING with whale stress. `corr` and `phase` fill every i < j pair. */
export const MARKET_REGIMES = [
  { imbalance: 0.05, corr: 0.1, phase: 0.4 },
  { imbalance: 0.3, corr: 0.8, phase: 0.2 },
  { imbalance: 0.9, corr: QUANTUM.MAX_ORDER_FLOW_CORR, phase: 0 },
] as const;

/** ceo-daemon timing (M4.4–M4.11). */
export const DAEMON = {
  /** One epoch: score, survival modes, contagion, guillotine. */
  EPOCH_MS: 12_000,
  /** A worker's compute lease per paid heartbeat. */
  HEARTBEAT_LEASE_SEC: 60,
  /** After a whale shock, market stress falls by this share of itself each epoch. */
  STRESS_DECAY: 0.25,
} as const;

/** The red-team chaos routes on the control API (M4.12, M5.9). */
export const CHAOS = {
  /** Route tokens (6 decimals) a whale shock dumps into the entry pool on chain, reopening the backrun gap: the
   * size of Pools.s.sol's VICTIM_DUMP, which a 1 USDC backrun closes at a profit. */
  WHALE_DUMP_ROUTE_TOKEN6: 1_600_000n,
} as const;

/** Sibling micro-loans the epoch loop opens (decision 015 §4). */
export const LOAN = {
  /** Fifteen epochs: longer than a struggling borrower's runway, so one that keeps paying x402 fees defaults, and
   * still short enough to mature during the demo. Five epochs was too short: every testnet borrower repaid. */
  TERM_SEC: 180,
} as const;

/** The A-AMM RFQ bus: Prime (AAA/AA) workers quote a backrun before the deadline, else the plain v4 path runs. */
export const RFQ = {
  WINDOW_MS: 60,
} as const;

/** ENS text-record keys on `<label>.ghostdesk.eth` (decision 014 §3). */
export const ENS_RECORDS = {
  /** ENSIP-25: suffixed `[<ERC-7930 registry>][<agentId>]`, value AGENT_REGISTRATION_VALUE. */
  AGENT_REGISTRATION: "agent-registration",
  AGENT_REGISTRATION_VALUE: "1",
  /** ENSIP-26. */
  AGENT_CONTEXT: "agent-context",
  AGENT_ENDPOINT_A2A: "agent-endpoint[a2a]",
  /** ENSIP-31: ERC-7930 entries, concatenated. */
  PAYMENT_PREFERENCE: "payment-preference",
  HEDERA_ACCOUNT: "hedera-account",
  PQ_WOTS_ROOT: "pq-wots-root",
  CREDIT_SCORE: "credit-score",
  AGENT_STATUS: "agent-status",
} as const;

export const ENS = {
  /** Rent the CEO pays for the parent name on each (re)registration. */
  PARENT_REGISTRATION_SEC: 365 * 24 * 3600,
  /** ENSv2 records carry no TTL: the peer firewall re-reads `agent-status` / `credit-score` after this (decision 014 §5). */
  FIREWALL_TTL_MS: 5_000,
} as const;

/** ERC-8004 agent registration file (the identity's tokenURI). */
export const ERC8004 = {
  REGISTRATION_TYPE: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  SERVICE_VERSION: "v1",
} as const;

export const CEO = {
  DAEMON_PORT: 4000,
  EPOCH_MS: 60_000,
} as const;

export const X402_ROUTES = {
  LLM: "/api/x402/llm",
  ENTROPY_COLLAPSE: "/api/x402/entropy-collapse",
  HEARTBEAT: "/api/x402/heartbeat",
  GAS_SPONSOR: "/api/x402/gas-sponsor",
  POCP_CHALLENGE: "/api/x402/pocp-challenge",
  /** Free: the answer to a paid challenge, graded against POCP.DEADLINE_MS. */
  POCP_ANSWER: "/api/x402/pocp-challenge/:challengeId",
  SIGNAL: "/api/x402/:label/signal",
} as const;

/** x402 route prices in USDC base units (6 decimals). */
export const X402_PRICE_USDC6 = {
  /** Above the upstream's own price per FAST call (decision 012: Telnyx charges $0.002), so /llm never runs at a loss. */
  LLM_FAST: 2_500n,
  LLM_FRONTIER: 8_000n,
  ENTROPY_COLLAPSE: 5_000n,
  HEARTBEAT: 500n,
  GAS_SPONSOR: 2_000n,
  /** One PoCP stress test; its answer is free. */
  POCP_CHALLENGE: 5_000n,
  SIGNAL_MIN: 5_000n,
  SIGNAL_MAX: 15_000n,
  /** A seller in AUSTERITY prices its signal here. */
  SIGNAL_AUSTERITY: 12_000n,
} as const;

/**
 * How each role behaves inside the one parametric WorkerRuntime (AGENTS.md §3.2): data, not classes.
 * `trades`: proposes backruns each epoch. `calmOnly`: never trades into a pre-crash alert.
 * `minCoherenceGap`: trades only when H − S (nats) is at least this, i.e. off-diagonal coherence to snipe.
 */
export const ROLE_TRAITS = {
  BACKRUN: { trades: true, calmOnly: false, minCoherenceGap: 0 },
  LENDER: { trades: false, calmOnly: false, minCoherenceGap: 0 },
  SIGNAL_SELLER: { trades: false, calmOnly: false, minCoherenceGap: 0 },
  CALM_MM: { trades: true, calmOnly: true, minCoherenceGap: 0 },
  COHERENCE_SNIPER: { trades: true, calmOnly: false, minCoherenceGap: 0.1 },
  HIGH_BETA: { trades: true, calmOnly: false, minCoherenceGap: 0 },
} as const;

/** What a new worker starts with (M4.6). Mainnet Hedera USDC is real money: six seeds stay well under BUDGET. */
export const SPAWN = {
  /** The CEO's own id in vaults and ledger messages; ERC-8004 ids start at 1. */
  CEO_AGENT_ID: 0,
  /** Hedera USDC for the worker's x402 calls (heartbeats, System-2, signals). */
  HEDERA_SEED_USDC6: 50_000n,
  /** Base Sepolia USDC staked into the worker's vault for backruns. */
  VAULT_SEED_USDC6: 1_000_000n,
  /** Every WOTS+ leaf policy expires this long after genesis. */
  LEAF_EXPIRY_SEC: 30 * 24 * 3600,
} as const;

/** Where to get testnet funds when the CEO runs dry. */
export const FAUCET = {
  /** Circle's faucet: Base Sepolia USDC. */
  BASE_SEPOLIA_USDC_URL: "https://faucet.circle.com",
} as const;

/** Worker economics for Stage-1 proposals. */
export const WORKER = {
  /** Expected backrun profit as a share of spend, before the LP rebate: the ROI gate's E[ΔΠ]. */
  EXPECTED_EDGE_BPS: 150,
} as const;

export const STRATEGY_ROLES = [
  "BACKRUN",
  "LENDER",
  "SIGNAL_SELLER",
  "CALM_MM",
  "COHERENCE_SNIPER",
  "HIGH_BETA",
] as const;

