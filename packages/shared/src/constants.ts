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
  ATTESTATION_MAX_AGE_SEC: 120,
} as const;

/** 300–850 five-factor agent credit bureau. */
export const CREDIT = {
  MIN_SCORE: 300,
  MAX_SCORE: 850,
  INITIAL_SCORE: 600,
  TIERS: [
    { tier: "PRIME", min: 750 },
    { tier: "NEAR_PRIME", min: 670 },
    { tier: "SUBPRIME", min: 580 },
    { tier: "DEEP_SUBPRIME", min: 300 },
  ],
  /** Factor weights; sum to 1. */
  WEIGHTS: {
    paymentHistory: 0.35,
    utilization: 0.3,
    historyLength: 0.15,
    strategyMix: 0.1,
    recentInquiries: 0.1,
  },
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
} as const;

export const CEO = {
  DAEMON_PORT: 4000,
  EPOCH_MS: 60_000,
} as const;

export const X402_ROUTES = {
  LLM: "/api/x402/llm",
  ENTROPY_COLLAPSE: "/api/x402/entropy-collapse",
  HEARTBEAT: "/api/x402/heartbeat",
  SIGNAL: "/api/x402/:label/signal",
} as const;

export const STRATEGY_ROLES = [
  "BACKRUN",
  "LENDER",
  "SIGNAL_SELLER",
  "CALM_MM",
  "COHERENCE_SNIPER",
  "HIGH_BETA",
] as const;

export const SURVIVAL_MODES = ["THRIVING", "AUSTERITY", "HIBERNATE", "TERMINATED"] as const;
