// Frozen cross-module contracts (M0). Every package validates at its trust boundary
// with these schemas and uses the inferred types; never hand-copy an interface.
import { z } from "zod";
import { AGENT_STATUSES, CREDIT, CREDIT_TIERS, MPS_ACTIONS, REBATE, STRATEGY_ROLES, SURVIVAL_MODES, WOTS } from "./constants";

// ── Primitives ─────────────────────────────────────────────────
export const Hex = z.string().regex(/^0x[0-9a-fA-F]*$/, "expected 0x-prefixed hex").transform((s) => s as `0x${string}`);
export type Hex = `0x${string}`;
export const Bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "expected bytes32").transform((s) => s as `0x${string}`);
export const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "expected address").transform((s) => s as `0x${string}`);
/** uint256 as a decimal string (JSON cannot carry bigint). */
export const Uint = z.string().regex(/^\d+$/, "expected decimal uint string");
/** Hedera entity ID (account or topic): shard.realm.num */
export const HederaEntityId = z.string().regex(/^\d+\.\d+\.\d+$/, "expected shard.realm.num");
export const HederaTxId = z.string().min(1);
export const UnixSeconds = z.number().int().nonnegative();
export const AgentId = z.number().int().nonnegative();
export const LeafIndex = z.number().int().min(0).max(WOTS.LEAVES - 1);
export const StrategyRole = z.enum(STRATEGY_ROLES);
export const SurvivalMode = z.enum(SURVIVAL_MODES);
export const CreditTier = z.enum(CREDIT_TIERS);
export const AgentStatus = z.enum(AGENT_STATUSES);
export type AgentStatus = z.infer<typeof AgentStatus>;
const Unit = z.number().min(0).max(1);
const CreditScore = z.number().int().min(CREDIT.MIN_SCORE).max(CREDIT.MAX_SCORE);
const Bps = z.number().int().min(0).max(REBATE.BPS_DENOMINATOR);

// ── AgentGenome: the only thing that differs between workers ──
export const AgentGenome = z.object({
  version: z.literal(1),
  role: StrategyRole,
  /** ENS label under the parent domain, e.g. "backrun-g2" → backrun-g2.ghostdesk.eth */
  label: z.string().regex(/^[a-z0-9-]{1,32}$/),
  generation: z.number().int().nonnegative(),
  parentAgentId: AgentId.nullable(),
  params: z.object({
    riskAppetite: Unit,
    toxicityThreshold: z.number().int().min(0).max(100),
    maxSlippageBps: z.number().int().min(0).max(10_000),
    maxSpendUsdcPerLeaf: Uint,
    heartbeatMs: z.number().int().positive(),
  }),
});
export type AgentGenome = z.infer<typeof AgentGenome>;

// ── ExecutionIntent: what a worker asks the vault to do with one WOTS leaf ──
export const ExecutionIntent = z.object({
  agentId: AgentId,
  leafIndex: LeafIndex,
  target: Address,
  spendAmount: Uint,
  minProfit: Uint,
  deadline: UnixSeconds,
  data: Hex,
  /** The WOTS+ message: `QAgentMerkleVault.intentHash`, abi.encode(chainid, vault, fields…, keccak256(data)). */
  intentHash: Bytes32,
});
export type ExecutionIntent = z.infer<typeof ExecutionIntent>;

/** Everything the CEO relayer needs to submit `QAgentMerkleVault.executeWithWots` for a worker (Ghost Gas on EVM). */
export const WotsRelayRequest = z.object({
  intent: ExecutionIntent,
  /** `WotsVerifier.LeafPolicy` (the `LeafPolicy` the quantum core signs under). */
  policy: z.object({ maxSpendUsdc: Uint, allowedTarget: Address, expiry: UnixSeconds }),
  signature: z.string().regex(new RegExp(`^0x[0-9a-fA-F]{${WOTS.SIG_BYTES * 2}}$`), `expected ${WOTS.SIG_BYTES}-byte WOTS+ signature`).transform((s) => s as Hex),
  proof: z.array(Bytes32).length(WOTS.TREE_HEIGHT),
});
export type WotsRelayRequest = z.infer<typeof WotsRelayRequest>;

// ── EntropyAttestation: signed by qpuSigner, checked by EntropyRebateHook ──
export const EntropyAttestation = z.object({
  entropyWad: Uint,
  relativeEntWad: Uint,
  toxicityScore: z.number().int().min(0).max(100),
  mpsCommitmentHash: Bytes32,
  timestamp: UnixSeconds,
  signer: Address,
  signature: Hex,
});
export type EntropyAttestation = z.infer<typeof EntropyAttestation>;

// ── Stage 1 → Stage 2: a brain proposes, the deterministic policy firewall decides ──
export const TradeAction = z.enum(["BACKRUN", "HEDGE", "PASS"]);
export const DecisionBrain = z.enum(["SYSTEM_ONE", "SYSTEM_TWO"]);
/** The checks a TradeProposal must pass before a WOTS+ leaf signs it. */
export const PolicyCheck = z.enum(["ROI_GATE", "MPS_BOUND", "ENS_STATUS", "LEAF_CAP"]);

/** A System-1 model's typed answer; below its escalation rule the worker pays for System-2 (decision 007 §3). */
export const SystemOneDecision = z.object({
  action: TradeAction,
  /** Calibrated probability that the action wins. */
  confidence: Unit,
  sizeBps: Bps,
});
export type SystemOneDecision = z.infer<typeof SystemOneDecision>;

/** Stage-1 output: what a worker wants to do, with every number the firewall checks. */
export const TradeProposal = z.object({
  agentId: AgentId,
  brain: DecisionBrain,
  action: TradeAction,
  sizeBps: Bps,
  /** p_win for the ROI gate: p_win · expectedProfit > ROI_GATE_MULTIPLE · cost. */
  pWin: Unit,
  spendAmountUsdc: Uint,
  expectedProfitUsdc: Uint,
  /** LLM + qpu + gas spent to reach this proposal. */
  costUsdc: Uint,
  toxicityScore: z.number().int().min(0).max(100),
  mpsCommitmentHash: Bytes32,
  target: Address,
  leafIndex: LeafIndex,
});
export type TradeProposal = z.infer<typeof TradeProposal>;

/** A borrower default spreading to its lender: bad debt, score dip, tighter spreads. */
export const ContagionEvent = z.object({
  borrowerAgentId: AgentId,
  lenderAgentId: AgentId,
  writtenOffUsdc: Uint,
  lenderScoreBefore: CreditScore,
  lenderScoreAfter: CreditScore,
  spreadTighteningBps: Bps,
});
export type ContagionEvent = z.infer<typeof ContagionEvent>;

// ── CreditProfile: 300–850 five-factor bureau record ──
export const CreditProfile = z.object({
  agentId: AgentId,
  score: CreditScore,
  tier: CreditTier,
  /** Each factor 0..1, 1 best; weighted by CREDIT.WEIGHTS. */
  factors: z.object({
    profit: Unit,
    utilization: Unit,
    age: Unit,
    mpsAdherence: Unit,
    risk: Unit,
  }),
  creditLimitUsdc: Uint,
  outstandingUsdc: Uint,
  survivalMode: SurvivalMode,
  updatedAt: UnixSeconds,
});
export type CreditProfile = z.infer<typeof CreditProfile>;

// ── HcsLedgerMessage: every economic event, published to the HCS topic ──
const hcsBase = { v: z.literal(1), ts: UnixSeconds, agentId: AgentId };
export const HcsLedgerMessage = z.discriminatedUnion("type", [
  z.object({ ...hcsBase, type: z.literal("SPAWN"), ensName: z.string(), hederaAccount: HederaEntityId, genome: AgentGenome }),
  z.object({ ...hcsBase, type: z.literal("X402_PAYMENT"), route: z.string(), amountUsdc: Uint, payTo: HederaEntityId, hederaTx: HederaTxId }),
  z.object({ ...hcsBase, type: z.literal("PERFORMANCE_PAYOUT"), amountUsdc: Uint, evmTx: Bytes32, hederaTx: HederaTxId }),
  z.object({ ...hcsBase, type: z.literal("CREDIT_UPDATE"), score: z.number().int(), tier: CreditTier, survivalMode: SurvivalMode }),
  z.object({ ...hcsBase, type: z.literal("GUILLOTINE"), reason: z.string(), sweptUsdc: Uint, hederaTx: HederaTxId }),
  z.object({ ...hcsBase, type: z.literal("MITOSIS"), childAgentId: AgentId, childGenome: AgentGenome }),
  z.object({ ...hcsBase, type: z.literal("CLONE_FROZEN"), leafIndex: LeafIndex, evmTx: Bytes32 }),
  z.object({ ...hcsBase, type: z.literal("BUDGET_MODE"), mode: z.enum(["NORMAL", "ECO_DEMO"]), spentUsd: z.number().nonnegative() }),
  // spec v2 (decision 007)
  /** agentId is the CEO; the photon-seeded master vault root it registered. */
  z.object({ ...hcsBase, type: z.literal("GENESIS"), vaultRoot: Bytes32, minEntropyBits: z.number().nonnegative() }),
  /** agentId is the borrower; repayment is a Hedera scheduled transaction maturing at `maturity`. */
  z.object({ ...hcsBase, type: z.literal("LOAN_OPENED"), lenderAgentId: AgentId, principalUsdc: Uint, aprBps: Bps, maturity: UnixSeconds, scheduleId: HederaEntityId, hederaTx: HederaTxId }),
  z.object({ ...hcsBase, type: z.literal("LOAN_REPAID"), lenderAgentId: AgentId, scheduleId: HederaEntityId, repaidUsdc: Uint, hederaTx: HederaTxId }),
  /** The schedule failed at maturity: the borrower loses CREDIT.DEFAULT_PENALTY points. */
  z.object({ ...hcsBase, type: z.literal("LOAN_DEFAULTED"), lenderAgentId: AgentId, scheduleId: HederaEntityId, outstandingUsdc: Uint }),
  /** agentId is the seller; ΔS ≈ 0 means the query revealed nothing, so the buyer pays zero or is refunded. */
  z.object({ ...hcsBase, type: z.literal("LUDERS_REFUND"), route: z.string(), payer: HederaEntityId, refundedUsdc: Uint, deltaS: z.number().nonnegative(), hederaTx: HederaTxId.nullable() }),
  z.object({ ...hcsBase, type: z.literal("HALLUCINATION_BLOCKED"), brain: DecisionBrain, failedChecks: z.array(PolicyCheck).min(1) }),
  z.object({ ...hcsBase, type: z.literal("POCP_RESULT"), targetTier: CreditTier, passed: z.boolean(), latencyMs: z.number().int().nonnegative() }),
  /** Ghost Gas: the CEO paid `sponsoredTx`'s native fee and debited this USDC credit from the worker. */
  z.object({ ...hcsBase, type: z.literal("GAS_CREDIT"), chain: z.enum(["HEDERA", "EVM"]), feeUsdc: Uint, sponsoredTx: z.string().min(1) }),
  /** agentId is the defaulted borrower. */
  z.object({ ...hcsBase, type: z.literal("CONTAGION"), ...ContagionEvent.omit({ borrowerAgentId: true }).shape }),
]);
export type HcsLedgerMessage = z.infer<typeof HcsLedgerMessage>;

// ── WsEvent: ceo-daemon → apps/web bus ──
const Real4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
/** 4×4 row-major complex matrix, entries `[re, im]`. */
export const ComplexMatrix4 = z.array(z.array(z.tuple([z.number(), z.number()])).length(4)).length(4);
const Matrix4Of = <T extends z.ZodType>(entry: T) => z.tuple([entry, entry, entry, entry]);

/** Observed flow on `[ETH/USDC v4, WBTC/USDC, HBAR/USDC (HTS), toxic-flow regime]`. Only i < j of the matrices is read. */
export const MarketState = z.object({
  poolImbalances: Real4,
  /** κ_ij, clamped to 0..QUANTUM.MAX_ORDER_FLOW_CORR */
  orderFlowCorr: Matrix4Of(Real4),
  /** θ_ij lead-lag phase, radians */
  orderFlowPhase: Matrix4Of(Real4),
  liquidityTempB: z.number().positive(),
});
export type MarketState = z.infer<typeof MarketState>;

export const EntropyReport = z.object({
  rho: ComplexMatrix4,
  eigenvalues: Real4,
  entropy: z.number(),
  shannon: z.number(),
  coherenceGap: z.number(),
  /** S in wad, ≤ QUANTUM.LN_4_WAD */
  entropyWad: Uint,
  relativeEntWad: Uint,
  preCrashAlert: z.boolean(),
  /** EntropyRebateHook values, integer math on entropyWad (entropy-test-vector.json). */
  collapseRatioWad: Uint,
  dynamicFeePips: z.number().int().min(REBATE.BASE_FEE_PIPS).max(REBATE.BASE_FEE_PIPS + REBATE.FEE_SPAN_PIPS),
  primeFeePips: z.number().int().nonnegative(),
  rebateBps: z.number().int().min(REBATE.BASE_BPS).max(REBATE.MAX_BPS),
});
export type EntropyReport = z.infer<typeof EntropyReport>;

/** One paid Lüders query: the post-measurement report plus what the query revealed. */
export const LudersReport = EntropyReport.extend({
  /** Born probability Tr(PρP) */
  probability: z.number().min(0).max(1),
  entropyBefore: z.number(),
  /** |S(ρ) − S(ρ')| */
  deltaS: z.number().nonnegative(),
  /** ΔS < QUANTUM.STALE_SLA_DELTA_S: a repeated or resold query; x402 charges zero. */
  isStaleSlaViolation: z.boolean(),
});
export type LudersReport = z.infer<typeof LudersReport>;

export const MpsAction = z.enum(MPS_ACTIONS);
export type MpsAction = z.infer<typeof MpsAction>;


export const WsEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("AGENT_SPAWNED"), agentId: AgentId, ensName: z.string(), genome: AgentGenome, vaultRoot: Bytes32 }),
  z.object({ type: z.literal("CREDIT_UPDATED"), profile: CreditProfile }),
  z.object({ type: z.literal("ENTROPY_TICK"), ts: UnixSeconds, report: EntropyReport, toxicityScore: z.number().int().min(0).max(100) }),
  z.object({ type: z.literal("HCS_MESSAGE"), sequence: z.number().int().nonnegative(), message: HcsLedgerMessage }),
  z.object({ type: z.literal("PHOTON_GENESIS"), fanoFactor: z.number(), minEntropyBits: z.number(), vaultRoot: Bytes32 }),
  z.object({ type: z.literal("GUILLOTINE"), agentId: AgentId, reason: z.string() }),
  z.object({ type: z.literal("CLONE_FROZEN"), agentId: AgentId, leafIndex: LeafIndex }),
  z.object({ type: z.literal("BUDGET_MODE"), mode: z.enum(["NORMAL", "ECO_DEMO"]), spentUsd: z.number().nonnegative() }),
  /** Authoritative balances: the worker's Hedera USDC and its share of the EVM vault. */
  z.object({ type: z.literal("AGENT_BALANCE"), agentId: AgentId, hederaUsdc: Uint, vaultUsdc: Uint }),
  /** One paid Lüders query and what it revealed; agentId is the buyer. */
  z.object({ type: z.literal("LUDERS_QUERY"), agentId: AgentId, deltaS: z.number().nonnegative(), isStaleSlaViolation: z.boolean() }),
  z.object({ type: z.literal("IL_RESERVE"), ts: UnixSeconds, reserveUsdc: Uint }),
  /** One A-AMM RFQ: AWARDED names the best Prime quote; FALLBACK means none arrived in time and plain v4 runs. */
  z.object({ type: z.literal("RFQ"), rfqId: z.string().min(1), outcome: z.enum(["AWARDED", "FALLBACK"]), quotes: z.number().int().nonnegative(), agentId: AgentId.nullable(), edgeBps: Bps.nullable() }),
  /** What a worker decided this epoch and why, holding included: the console's answer to "why is it quiet?". */
  z.object({ type: z.literal("WORKER_DECISION"), agentId: AgentId, ts: UnixSeconds, outcome: z.enum(["IDLE", "PASS", "BLOCKED", "EXECUTED"]), detail: z.string().min(1) })
]);
export type WsEvent = z.infer<typeof WsEvent>;

// ── DeploymentsConfig: shape of packages/shared/deployments.json ──
/** Uniswap v4 PoolKey; currency0 < currency1 by address. */
export const PoolKey = z.object({
  currency0: Address,
  currency1: Address,
  fee: z.number().int().min(0).max(0xffffff),
  tickSpacing: z.number().int(),
  hooks: Address,
});
export type PoolKey = z.infer<typeof PoolKey>;
const MaybeAddress = Address.nullable();
export const HederaNetwork = z.enum(["mainnet", "testnet"]);
export type HederaNetwork = z.infer<typeof HederaNetwork>;
const HederaDeployment = z.object({
  /** Circle USDC on that network (decision 012): mainnet 0.0.456858, testnet 0.0.429274. */
  usdcTokenId: HederaEntityId,
  hcsTopicId: HederaEntityId.nullable(),
});

/** ENSv2 on one L1 (decision 014): `external` from docs.ens.domains/learn/deployments, `fleet` written by `ens:setup`. */
const EnsDeployment = z.object({
  chainId: z.number().int().positive(),
  external: z.object({
    ETHRegistrar: Address,
    ETHRegistry: Address,
    UniversalResolver: Address,
    VerifiableFactory: Address,
    UserRegistryImpl: Address,
    PermissionedResolverImpl: Address,
    /** The ERC-20 the ETHRegistrar takes for rent (MockUSDC on Sepolia, open mint). */
    PaymentToken: Address,
  }),
  /** The CEO's own proxies: the subregistry under the parent name and the resolver holding every agent record. */
  fleet: z.object({ UserRegistry: MaybeAddress, Resolver: MaybeAddress }),
});
export type EnsDeployment = z.infer<typeof EnsDeployment>;

export const DeploymentsConfig = z.object({
  version: z.literal(1),
  evm: z.object({
    chainId: z.number().int().positive(),
    deployedAtBlock: z.number().int().nonnegative().nullable(),
    qpuSigner: MaybeAddress,
    /** Third-party contracts Deploy.s.sol builds on, from the sponsors' docs (decision 006). */
    external: z.object({
      PoolManager: Address,
      USDC: Address,
    }),
    /** Written by Deploy.s.sol. WotsVerifier is an internal library compiled into the vault, so it has no address. */
    contracts: z.object({
      ERC8004Registries: MaybeAddress,
      QAgentMerkleVault: MaybeAddress,
      EntropyRebateHook: MaybeAddress,
    }),
    /** The backrun route (written by script/Pools.s.sol): USDC and one token in a shallow pool on our hook (entry) and a deep hookless pool (exit). */
    pools: z.object({
      entry: PoolKey,
      exit: PoolKey,
      /** v4-core's PoolSwapTest router the whale-shock chaos route dumps route tokens through. */
      swapRouter: Address,
    }).nullable(),
  }),
  /** One entry per Hedera network; HEDERA_NETWORK picks which one runs, so switching never edits this file. */
  hedera: z.object({ mainnet: HederaDeployment, testnet: HederaDeployment }),
  /** One entry per ENS network; ENS_CHAIN_ID picks it. Mainnet stays null until ghostdesk.eth is registered there. */
  ens: z.object({ sepolia: EnsDeployment, mainnet: EnsDeployment.nullable() }),
});
export type DeploymentsConfig = z.infer<typeof DeploymentsConfig>;

/** One on-chain step of a spawn, for the console to link: an EVM tx, an ENS (Sepolia) tx, or a Hedera tx id or account. */
export const TxRef = z.object({
  step: z.string().min(1),
  chain: z.enum(["EVM", "ENS", "HEDERA"]),
  kind: z.enum(["tx", "account"]),
  ref: z.string().min(1),
});
export type TxRef = z.infer<typeof TxRef>;
