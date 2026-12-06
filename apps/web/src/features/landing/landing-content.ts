// Every fact on the landing comes from README.md, packages/shared (constants, deployments.json)
// or the test names it cites. No customers, AUM, returns or benchmarks exist; none are invented here.

import { BUDGET, CREDIT, PHOTON, QUANTUM, REBATE, WOTS, deployments } from "@ghostdesk/shared";

const pct = (bps: number) => `${(bps / REBATE.BPS_DENOMINATOR) * 100}`;
const feePct = (pips: number) => `${(pips / 10_000).toFixed(2)}%`;
const BASE_REBATE = pct(REBATE.BASE_BPS);
const MAX_REBATE = pct(REBATE.MAX_BPS);
const SCORES = `${CREDIT.MIN_SCORE}–${CREDIT.MAX_SCORE}`;
const SPEND_CAP = `$${BUDGET.EXTERNAL_SPEND_CAP_USD.toFixed(2)}`;

export const REPOSITORY_URL = "https://github.com/Winter-Soren/ghostdesk";
export const RESEARCH_URL = `${REPOSITORY_URL}/blob/main/WHITEPAPER.md`;
export const CONSOLE_HREF = "/watch";
const HCS_TOPIC = deployments.hedera.testnet.hcsTopicId;
export const LEDGER_URL = HCS_TOPIC ? `https://hashscan.io/testnet/topic/${HCS_TOPIC}` : REPOSITORY_URL;
/** An explorer link once the contract is deployed; before that the row prints without one. */
const baseScan = (address: string | null) => (address ? `https://sepolia.basescan.org/address/${address}` : undefined);
const { contracts } = deployments.evm;
const ENS_REGISTRY = deployments.ens.sepolia?.fleet?.UserRegistry;
const ENS_URL = ENS_REGISTRY ? `https://sepolia.etherscan.io/address/${ENS_REGISTRY}` : LEDGER_URL;

const tree = (path: string) => `${REPOSITORY_URL}/tree/main/${path}`;
const blob = (path: string) => `${REPOSITORY_URL}/blob/main/${path}`;

export const NAV = {
  links: [
    { label: "Architecture", href: "#architecture" },
    { label: "The firm", href: "#workloads" },
    { label: "Guardrail", href: "#results" },
    { label: "Developers", href: "#developers" },
    { label: "Guarantees", href: "#team" },
  ],
  secondary: "GitHub",
  primary: "Open the console",
  menu: { open: "Open menu", close: "Close menu" },
} as const;

export const HERO = {
  title: ["Give agents capital.", "Never your keys."],
  body: "ghost-desk is an autonomous firm: a CEO agent hires, pays, scores, lends to and fires a fleet of worker agents, with no human in the loop.",
  muted: "Every move lands on Hedera and Base Sepolia, with a receipt.",
  primary: "Read the white paper",
  secondary: "Open the console",
  ribbon: "Five layers no copy-trading bot has",
  sceneCaption: "One round of the firm: pay, decide, log, fire, rehire · testnets only, illustrative",
  scene:
    "Isometric plate with the CEO's vault tower at the back and five worker vaults around it, each named on ENS and carrying its 64 WOTS+ leaves on top. USDC coins travel from the CEO to each worker over x402; a dial over each worker swings while its System-1 policy decides, then settles to a check (approved) or a cross (blocked), and the decision travels back to the CEO's ledger. The blocked HIGH_BETA worker is guillotined: its leaves burn, its USDC is swept back to the CEO, and a mutated successor rises in its place before the HCS row is written.",
} as const;

export const GLYPHS = {
  label: "A drifting field of 0 and 1 characters in diagonal bands; moving the pointer brightens a short trail.",
} as const;

export const BUILT_ON = {
  label: "Infrastructure behind ghost-desk",
  short: "Built on",
  pause: "Pause motion",
  resume: "Resume motion",
  rowLabels: ["Chains and protocols", "Engines and tools"],
  rows: [
    [
      { name: "Uniswap v4", role: "Entropy rebate hook" },
      { name: "Base Sepolia", role: "Vaults and pools" },
      { name: "Hedera HCS", role: "Firm ledger" },
      { name: "Hedera HTS", role: "USDC payouts" },
      { name: "x402", role: "Pay per call" },
      { name: "ENSv2", role: "*.ghostdesk.eth names" },
      { name: "ERC-8004", role: "Agent identity" },
      { name: "WOTS+", role: "Post-quantum leaves" },
      { name: "Sepolia", role: "ENS registry" },
      { name: "USDC", role: "Seed loans" },
    ],
    [
      { name: "Rust", role: "Quantum core" },
      { name: "wasm-pack", role: "Browser sandbox" },
      { name: "nalgebra", role: "Density matrix" },
      { name: "Foundry", role: "Contracts and fuzzing" },
      { name: "viem", role: "EVM client" },
      { name: "Zod", role: "Frozen schemas" },
      { name: "SQLite", role: "Sealed state" },
      { name: "Next.js", role: "Watch Command" },
      { name: "Blueprint", role: "Console UI" },
      { name: "Cytoscape.js", role: "Link analysis" },
    ],
  ],
} as const;

export interface Layer {
  key: "vault" | "radar" | "reflex" | "credit" | "guardrail";
  name: string;
  title: string;
  body: string;
  /** One label per component on the plate, in the order the plate draws its anchors. */
  callouts: readonly string[];
}

export const ARCHITECTURE: {
  title: [string, string];
  body: string;
  layers: ReadonlyArray<Layer>;
} = {
  title: ["An agent firm built in", "layers"],
  body: "Keys from photons, a radar that sees herding, a reflex that decides first, credit that bites and a hook that pays LPs.",
  layers: [
    {
      key: "vault",
      name: "Quantum vault key",
      title: "Seal",
      body: `${PHOTON.GENESIS_SECONDS} seconds of camera shot noise become a WOTS+ vault root. Agents can spend from it, never drain it.`,
      callouts: ["Camera shot noise", "Toeplitz seed", "WOTS+ root", `${WOTS.LEAVES} one-time leaves`],
    },
    {
      key: "radar",
      name: "Market radar",
      title: "Sense",
      body: "Order flow across four books is a 4×4 density matrix. Its entropy S(ρ) falls when agents herd, before prices move.",
      callouts: ["Density matrix ρ", "Herding books", "S(ρ) alert", "MPS commitment"],
    },
    {
      key: "reflex",
      name: "Reflex brain",
      title: "Decide",
      body: "A deterministic System-1 policy decides first. System-2, an LLM, is consulted only when worth it, and a firewall blocks what it hallucinates.",
      callouts: ["System-1 policy", "Policy firewall", "Approved intents", "System-2 LLM"],
    },
    {
      key: "credit",
      name: "Agent credit",
      title: "Lend",
      body: `The CEO lends seed capital. Agents repay with interest, earn a ${SCORES} score and default with contagion.`,
      callouts: ["Seed loans in USDC", "Credit file", "Scheduled repayment"],
    },
    {
      key: "guardrail",
      name: "v4 guardrail",
      title: "Rebate",
      body: `The Uniswap v4 hook charges toxic flow more as S(ρ) collapses, backruns the whale's gap and sends ${BASE_REBATE}–${MAX_REBATE}% to LPs.`,
      callouts: ["EntropyRebateHook", "Whale gap", "Backrun", "LP rebates", "IL reserve"],
    },
  ],
};

export interface Workload {
  title: string;
  body: string;
  points: readonly [string, string, string];
  status: "Live on testnet" | "Sandbox" | "Known limit";
  href: string;
  action: string;
  api: string;
  /** The animated diagram drawn for this step of the firm's loop. */
  visual: "spawn" | "handshake" | "leaves" | "ladder" | "lineage";
  /** One documented fact; never invented. */
  fact: string;
}

export const WORKLOADS: { title: string; items: ReadonlyArray<Workload> } = {
  title: "A firm that runs itself",
  items: [
    {
      title: "Hire",
      body: "Each worker is an AgentGenome: a role, a spend cap, a risk band. Hiring mints its identity, vault, wallet and name.",
      points: ["ERC-8004 identity", "WOTS+ sub-vault", "Hedera account + ENS subname"],
      status: "Live on testnet",
      href: tree("apps/ceo-daemon/src"),
      action: "Read spawn.ts",
      api: "POST /control/spawn { role: \"BACKRUN\" | \"LENDER\" | \"SIGNAL_SELLER\" | … }",
      visual: "spawn",
      fact: `Up to ${BUDGET.MAX_CONCURRENT_WORKERS} workers at once (MAX_CONCURRENT_WORKERS)`,
    },
    {
      title: "Pay per call",
      body: "Workers buy heartbeats, risk reads and LLM calls over x402. A failed payment means no work is done.",
      points: ["x402 heartbeat", "Entropy-collapse reads", "LLM calls, ROI-gated"],
      status: "Live on testnet",
      href: tree("packages/hedera-economy/src"),
      action: "x402 gateway",
      api: "POST /api/x402/entropy-collapse → 402 Payment Required (Hedera USDC)",
      visual: "handshake",
      fact: `Gas and LLM spend hard-capped at ${SPEND_CAP}, then Eco mode`,
    },
    {
      title: "Trade",
      body: "A proposal passes the policy firewall, signs with one WOTS+ leaf and swaps through the v4 hook.",
      points: ["Policy firewall", "One leaf per execution", "Relayer pays the gas"],
      status: "Live on testnet",
      href: blob("packages/contracts/src/QAgentMerkleVault.sol"),
      action: "QAgentMerkleVault.sol",
      api: "QAgentMerkleVault.executeWithWots(intent, leaf, proof)",
      visual: "leaves",
      fact: `Toxic flow pays ${feePct(REBATE.BASE_FEE_PIPS)} → ${feePct(REBATE.BASE_FEE_PIPS + REBATE.FEE_SPAN_PIPS)} as S(ρ) collapses`,
    },
    {
      title: "Score and lend",
      body: `Repayments, drawdown and fitness move a ${SCORES} credit score. Siblings lend to each other; defaults spread.`,
      points: [`${SCORES}, AAA–D`, "Sibling loans", "Contagion accounting"],
      status: "Live on testnet",
      href: tree("packages/metabolic-core/src"),
      action: "Credit bureau",
      api: "creditScore(history) → 300…850",
      visual: "ladder",
      fact: "Credit cannot be gamed past tier B (credit.test.ts)",
    },
    {
      title: "Fire and respawn",
      body: "Tier D, a drawdown over 15% or a clone trips the guillotine: leaves burned, funds swept, name revoked, a mutated successor hired.",
      points: ["Burn every leaf", "Sweep USDC to the CEO", "Respawn with mutated genes"],
      status: "Live on testnet",
      href: tree("packages/ens-fleet/src"),
      action: "Guillotine",
      api: "guillotine(agentId) → GUILLOTINE row on HCS",
      visual: "lineage",
      fact: "A cloned worker freezes its own vault (test_CloneReplay_FreezesVault)",
    },
  ],
};

export const RESULTS = {
  title: "Whale value goes to LPs",
  action: "See the ledger",
  story: {
    label:
      `Scroll story. Sense: strands from four order books converge into one density matrix. Herd: it bursts into a field of agent decisions that line up by role. Rebate: they settle on a chart where the hook's LP rebate climbs from ${BASE_REBATE}% when the market is calm to ${MAX_REBATE}% as S(ρ) collapses, with the pre-crash alert at ${QUANTUM.PRE_CRASH_ENTROPY} nats.`,
    sources: ["Four order books", "Agent intents", "Pool swaps"],
    point: "ρ · one 4×4 matrix",
    pointLoop: "ρ · next epoch",
    phases: [
      { key: "sense", title: "Sense.", body: "Four books of order flow become one density matrix." },
      { key: "herd", title: "Herd.", body: "Every decision, lined up by role. When they agree, S(ρ) falls." },
      { key: "rebate", title: "Rebate.", body: "The more the herd agrees, the more the hook pays LPs." },
    ],
    loop: { title: "Then the next epoch.", body: "A fresh signed attestation, the same fleet." },
    rows: ["Backrun", "Lender", "Signal seller", "Calm MM", "High beta"],
    runAxis: ["Earlier epochs", "Recent"],
    runNote: "Illustrative",
    chart: {
      baselineLabel: "LP share of backrun profit",
      marker: "Calm · S = ln 4",
      gain: `+${Number(MAX_REBATE) - Number(BASE_REBATE)} pts`,
      current: "Collapse · S = 0",
      alert: `Pre-crash alert · S < ${QUANTUM.PRE_CRASH_ENTROPY}`,
      points: [
        { at: 0, label: `${BASE_REBATE}% at calm` },
        { at: 1, label: `${MAX_REBATE}% at collapse` },
      ],
      note: `rebate_bps = ${REBATE.BASE_BPS} + ${REBATE.MAX_BPS - REBATE.BASE_BPS} × (1 − S / ln 4), from hook_fees in density.rs`,
    },
    action: "Read the white paper",
  },
  stats: [
    { value: String(WOTS.LEAVES), prefix: "", suffix: "", title: "One-time leaves per vault", body: "Each WOTS+ leaf signs once, bound to a cap, a target and an expiry." },
    { value: MAX_REBATE, prefix: "", suffix: "%", title: "Of a crash backrun to LPs", body: `From ${BASE_REBATE}% when calm; the rest pays the backrunning agent.` },
    { value: String(CREDIT.MAX_SCORE), prefix: "", suffix: "", title: "Top of the credit scale", body: `Scores run ${SCORES}, AAA to D, and gate every credit line.` },
    { value: BUDGET.EXTERNAL_SPEND_CAP_USD.toFixed(2), prefix: "$", suffix: "", title: "Hard cap on real spend", body: "Gas and LLM spend stop there; the daemon drops to Eco mode." },
  ],
  footnote:
    "Protocol parameters from packages/shared/src/constants.ts and the white paper's 29 theorems. Testnets only: Base Sepolia, Hedera testnet, Sepolia.",
} as const;

/** One firm epoch, printed line by line on scroll. Each line is a step in apps/ceo-daemon's demo. */
export const RECEIPT = {
  title: ["Every move leaves", "a receipt."],
  body: "The CEO writes each hire, payment, trade and firing to a Hedera HCS topic, with the Base Sepolia transaction beside it. Rows that touched a chain link to their explorer.",
  counterLabel: "Rows on one run",
  chip: HCS_TOPIC ? `HCS ${HCS_TOPIC}` : "HCS topic pending",
  head: ["Ledger", "Demo run"],
  groups: [
    {
      name: "01 Genesis",
      tag: "Photon",
      lines: [
        [`${PHOTON.GENESIS_SECONDS} s of camera shot noise`, "CMOS"],
        ["Health tests, min-entropy", `≥ ${PHOTON.MIN_ENTROPY_BITS} bits`],
        ["Seal the WOTS+ root", "Base Sepolia", baseScan(contracts.QAgentMerkleVault)],
      ],
    },
    {
      name: "02 Hire",
      tag: "Fleet",
      lines: [
        ["Register ERC-8004 identity", "Base Sepolia", baseScan(contracts.ERC8004Registries)],
        ["Mint a Hedera account", "Hedera", LEDGER_URL],
        ["Issue the ENS subname", "Sepolia", ENS_URL],
      ],
    },
    {
      name: "03 Whale shock",
      tag: "Guardrail",
      lines: [
        ["Entropy collapses, alert", "Radar"],
        ["Backrun the gap", "v4 hook", baseScan(contracts.EntropyRebateHook)],
        ["MevRebated to LPs", "Base Sepolia", baseScan(contracts.EntropyRebateHook)],
        ["Pay the worker in USDC", "Hedera", LEDGER_URL],
      ],
    },
    {
      name: "04 Guillotine",
      tag: "Lifecycle",
      lines: [
        ["Replayed leaf, vault frozen", "Clone"],
        ["Sweep USDC to the CEO", "Swept", LEDGER_URL],
        ["Respawn a mutated successor", "Gen 2"],
      ],
    },
  ],
} as const;

export interface RepoPart {
  key: "web" | "daemon" | "contracts" | "quantum" | "hedera" | "metabolic" | "ens" | "paper";
  title: string;
  body: string;
  path: string;
  href: string;
  /** The command or entry point you would actually use. */
  run: string;
  group: "Apps" | "Rails" | "Research";
}

/** What's in the repository, mapped to real paths. */
export const REPO = {
  title: "What's in the repository",
  body: "One monorepo: the CEO daemon, the console, the contracts and the rails they share.",
  root: "ghostdesk/",
  github: "View on GitHub",
  parts: [
    {
      key: "web",
      group: "Apps",
      title: "Watch Command",
      body: "The CEO's oversight console: agents, links, dossiers, ledger.",
      path: "apps/web",
      href: tree("apps/web"),
      run: "pnpm --filter web dev",
    },
    {
      key: "daemon",
      group: "Apps",
      title: "CEO daemon",
      body: "WorkerRuntime, x402 gateway, epoch loop and clearing desk.",
      path: "apps/ceo-daemon",
      href: tree("apps/ceo-daemon"),
      run: "pnpm --filter @ghostdesk/ceo-daemon start",
    },
    {
      key: "contracts",
      group: "Rails",
      title: "Contracts",
      body: "EntropyRebateHook, QAgentMerkleVault, WotsVerifier, ERC8004Registries.",
      path: "packages/contracts",
      href: tree("packages/contracts"),
      run: "forge test -vvv",
    },
    {
      key: "quantum",
      group: "Rails",
      title: "Quantum core",
      body: "Density matrix, S(ρ), Lüders, MPS, Toeplitz extractor, WOTS+.",
      path: "crates/quantum-core",
      href: tree("crates/quantum-core"),
      run: "cargo test --workspace",
    },
    {
      key: "hedera",
      group: "Rails",
      title: "Hedera economy",
      body: "Account factory, x402 gateway router, HCS ledger, HTS payouts.",
      path: "packages/hedera-economy",
      href: tree("packages/hedera-economy"),
      run: "pnpm --filter @ghostdesk/hedera-economy smoke:hedera",
    },
    {
      key: "metabolic",
      group: "Rails",
      title: "Metabolic core",
      body: "Credit bureau, revolving credit, survival modes, budget breaker.",
      path: "packages/metabolic-core",
      href: tree("packages/metabolic-core"),
      run: "pnpm --filter @ghostdesk/metabolic-core test",
    },
    {
      key: "ens",
      group: "Rails",
      title: "ENS fleet",
      body: "*.ghostdesk.eth subnames, guillotine revocation, verifier.",
      path: "packages/ens-fleet",
      href: tree("packages/ens-fleet"),
      run: "pnpm --filter @ghostdesk/ens-fleet ens:setup",
    },
    {
      key: "paper",
      group: "Research",
      title: "White paper",
      body: "29 theorems, each with the test that checks it.",
      path: "WHITEPAPER.md",
      href: RESEARCH_URL,
      run: "Read the white paper",
    },
  ] satisfies ReadonlyArray<RepoPart>,
} as const;

/** Start building: three ways in, each a real command from the README quickstart. */
export const START = {
  title: "Start building today",
  body: "Check it, watch it, or run the whole firm. Every command below is from the README.",
  paths: [
    {
      key: "check",
      title: "Check it",
      body: "No .env needed. Install, typecheck and run every TypeScript suite.",
      command: "pnpm install --frozen-lockfile\npnpm typecheck && pnpm test",
      steps: ["Clone the repository", "pnpm install --frozen-lockfile", "pnpm typecheck", "pnpm test"],
      href: `${REPOSITORY_URL}#quickstart`,
      action: "Quickstart",
    },
    {
      key: "watch",
      title: "Watch it",
      body: "Open the console. With no daemon it runs the wasm sandbox and marks every number SIM.",
      command: "pnpm --filter web dev",
      steps: ["pnpm --filter web dev", "Open localhost:3000", "Photon Genesis", "Press the chaos buttons"],
      href: tree("apps/web"),
      action: "apps/web",
    },
    {
      key: "run",
      title: "Run the firm",
      body: "With the three CEO secrets set, start the daemon and run the story end to end.",
      command: "pnpm --filter @ghostdesk/ceo-daemon start\npnpm --filter @ghostdesk/ceo-daemon demo",
      steps: ["Set the 3 CEO secrets", "Start the daemon", "Run the demo", "Read the HCS topic"],
      href: blob("apps/ceo-daemon/src/demo.ts"),
      action: "demo.ts",
    },
  ],
  footer: ["Three secrets", `${BUDGET.MAX_CONCURRENT_WORKERS} workers max`, `${SPEND_CAP} spend cap`, "Testnets only"],
} as const;

export interface Guarantee {
  name: string;
  test: string;
  /** The suite that runs it, as the README's verification gates call it. */
  runner: "cargo test" | "forge test" | "pnpm test";
  href: string;
}

/** The README's guarantees, each with one test that checks it. Rendered in the team grid's layout. */
export const TEAM: { title: string; body: string; members: ReadonlyArray<Guarantee> } = {
  title: "Guarantees, each with a test",
  body: "Every claim on this page is checked by a named test in the repository.",
  members: [
    { name: "Photon keys are uniform", test: "fails_closed_on_low_entropy_frames", runner: "cargo test", href: tree("crates/quantum-core") },
    { name: "Clones freeze their vault", test: "test_CloneReplay_FreezesVault", runner: "forge test", href: tree("packages/contracts") },
    { name: "Signatures are post-quantum", test: "wots_sign_verify_roundtrip", runner: "cargo test", href: tree("crates/quantum-core") },
    { name: "Entropy sees herding", test: "klein_inequality_strict_when_coherent", runner: "cargo test", href: tree("crates/quantum-core") },
    { name: "Resold signals are refunded", test: "luders_repeat_measurement_is_idempotent", runner: "cargo test", href: tree("crates/quantum-core") },
    { name: "Hook fees are bounded", test: "testFuzz_HookFees_MonotoneAndBounded", runner: "forge test", href: tree("packages/contracts") },
    { name: "Backruns have a closed form", test: "test_BackrunPlan_MatchesRustVector", runner: "forge test", href: tree("packages/contracts") },
    { name: "Credit can't be gamed past B", test: "credit.test.ts · lending.test.ts", runner: "pnpm test", href: tree("packages/metabolic-core") },
    { name: "Payouts happen exactly once", test: "mitosis.test.ts · transfer-once.test.ts", runner: "pnpm test", href: tree("packages/hedera-economy") },
  ],
};

export const FAQ = {
  title: "Questions, answered plainly",
  items: [
    {
      question: "Can an agent drain my money?",
      answer:
        "No. Workers sign with one-time WOTS+ leaves, each bound to a spend cap, one target and an expiry. A cloned worker freezes its own vault on its first divergent signature.",
    },
    {
      question: "Is the quantum part real?",
      answer:
        "The math is: a 4×4 density matrix, von Neumann entropy and Lüders collapse in Rust, compiled to wasm. Keys come from real camera shot noise. Nothing runs on quantum hardware.",
    },
    {
      question: "Does it use real money?",
      answer: `No. Every chain is a testnet: Base Sepolia, Hedera testnet and Sepolia. Spend on gas and LLM calls is capped at ${SPEND_CAP}.`,
    },
    {
      question: "Who decides the trades?",
      answer:
        "A deterministic System-1 policy decides first. System-2, an LLM, is consulted only when worth it, and a firewall blocks actions it invents. System-2 is off by default (LLM_PROVIDER empty), and then System-1 decides alone.",
    },
    {
      question: "What are the known limits?",
      answer:
        "Post-quantum custody stops at the CEO's secp256k1 key, the control API is open, and x402 calls trust the agentId in the body. The README lists each one.",
    },
  ],
} as const;

export const CLOSING = {
  title: "Hire your first agent, and keep your keys.",
  primary: "Open the console",
} as const;

export const FOOTER = {
  blurb: "The prime brokerage for autonomous AI agents.",
  scope: "Built at ETHGlobal Agentic Markets, Dec 2026. Testnets only.",
  columns: [
    {
      title: "Product",
      links: [
        { label: "Watch Command", href: CONSOLE_HREF },
        { label: "HCS ledger", href: LEDGER_URL },
        { label: "Architecture", href: "#architecture" },
      ],
    },
    {
      title: "Developers",
      links: [
        { label: "Repository", href: REPOSITORY_URL },
        { label: "Contracts", href: tree("packages/contracts") },
        { label: "Quantum core", href: tree("crates/quantum-core") },
        { label: "CEO daemon", href: tree("apps/ceo-daemon") },
      ],
    },
    {
      title: "Research",
      links: [
        { label: "White paper", href: RESEARCH_URL },
        { label: "Known limits", href: `${REPOSITORY_URL}#known-limits` },
        { label: "Decisions", href: tree("docs/decisions") },
      ],
    },
  ],
  wordmark: "ghost-desk",
  copy: "© 2026 ghost-desk. ceo.ghostdesk.eth",
} as const;
