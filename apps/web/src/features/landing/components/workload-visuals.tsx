import { CREDIT, WOTS } from "@ghostdesk/shared";

import type { Workload } from "../landing-content";
import styles from "../landing.module.css";

/** Small animated line diagrams, one per step of the firm's loop, drawn in the page's hairline style. */
export function WorkloadVisual({ kind }: { kind: Workload["visual"] }) {
  return (
    <svg className={styles.wlVisual} viewBox="0 0 400 240" role="img" aria-label={LABELS[kind]}>
      {DRAW[kind]}
    </svg>
  );
}

const LABELS: Record<Workload["visual"], string> = {
  spawn: "A genome card becoming an agent in five steps: ERC-8004 identity, WOTS+ root, Hedera account, vault and ENS name",
  handshake: "The x402 handshake: the worker asks, the gateway answers 402, the worker pays in USDC on Hedera, then gets its result",
  leaves: `A vault's ${WOTS.LEAVES} one-time leaves; one leaf signs one execution, which passes the firewall to the v4 hook`,
  ladder: `The ${CREDIT.MIN_SCORE}–${CREDIT.MAX_SCORE} credit ladder with its five tiers, an agent's score moving on it, and a sibling loan`,
  lineage: "A failing agent cut by the guillotine, its funds swept to the CEO, and a mutated successor with its own children",
};

/** Round computed coordinates so the server and browser render identical markup. */
const r1 = (n: number) => Math.round(n * 10) / 10;

/** A straight arrow with a small drawn head. */
function Arrow({ x1, y1, x2, y2, accent }: { x1: number; y1: number; x2: number; y2: number; accent?: boolean }) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const head = (s: number) => `${r1(x2 - 6 * Math.cos(a + s))},${r1(y2 - 6 * Math.sin(a + s))}`;
  return (
    <g className={accent ? styles.wlArrowAccent : styles.wlArrow}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <polyline points={`${head(0.5)} ${x2},${y2} ${head(-0.5)}`} />
    </g>
  );
}

const SPAWN_STEPS = ["ERC-8004", "WOTS+ ROOT", "HEDERA", "VAULT", "ENS"];
const SPAWN_PATH = "M 112 120 H 372";

const HANDSHAKE: [string, "out" | "back", boolean][] = [
  ["POST /api/x402/…", "out", false],
  ["402 PAYMENT REQUIRED", "back", false],
  ["PAY USDC · HEDERA", "out", true],
  ["200 · RESULT", "back", false],
];

const GRID = Math.round(Math.sqrt(WOTS.LEAVES));
const LEAF_BURNT = 21; // illustrative: leaves already spent by earlier executions

const SCORE_SPAN = CREDIT.MAX_SCORE - CREDIT.MIN_SCORE;
const ladderY = (score: number) => r1(212 - ((score - CREDIT.MIN_SCORE) / SCORE_SPAN) * 184);

const DRAW: Record<Workload["visual"], React.ReactNode> = {
  spawn: (
    <g>
      <rect className={styles.wlGate} x={16} y={70} width={84} height={100} rx={3} />
      <text className={styles.wlLabel} x={24} y={88}>
        AGENTGENOME
      </text>
      {["role", "label", "generation", "riskAppetite", "maxSpend…"].map((row, k) => (
        <text key={row} className={styles.wlText} x={24} y={106 + k * 14} style={{ fontSize: 9 }}>
          {row}
        </text>
      ))}
      <path className={styles.wlFlow} d={SPAWN_PATH} />
      <path className={styles.wlDraw} d={SPAWN_PATH} />
      {SPAWN_STEPS.map((step, k) => {
        const x = 136 + k * 56;
        return (
          <g key={step}>
            <rect className={k === SPAWN_STEPS.length - 1 ? styles.wlRoot : styles.wlGate} x={x - 13} y={107} width={26} height={26} />
            <text className={styles.wlLabel} x={x} y={k % 2 === 0 ? 96 : 154} textAnchor="middle">
              {step}
            </text>
          </g>
        );
      })}
      <rect className={styles.wlPacket} x={-4} y={-4} width={8} height={8}>
        <animateMotion dur="3.2s" repeatCount="indefinite" path={SPAWN_PATH} />
      </rect>
      <text className={styles.wlLabel} x={372} y={190} textAnchor="end">
        IDEMPOTENT · RESUMES ON RETRY
      </text>
    </g>
  ),
  handshake: (
    <g>
      {[
        [70, "WORKER"],
        [330, "X402 GATEWAY"],
      ].map(([x, name]) => (
        <g key={name}>
          <rect className={styles.wlGate} x={Number(x) - 50} y={14} width={100} height={24} rx={3} />
          <text className={styles.wlLabel} x={Number(x)} y={30} textAnchor="middle">
            {name}
          </text>
          <line className={styles.wlAxis} x1={Number(x)} y1={38} x2={Number(x)} y2={228} />
        </g>
      ))}
      {HANDSHAKE.map(([label, dir, accent], k) => {
        const y = 70 + k * 44;
        const [x1, x2] = dir === "out" ? [74, 326] : [326, 74];
        return (
          <g key={label} className={styles.wlStep} style={{ animationDelay: `${k * 0.45}s` }}>
            <Arrow x1={x1} y1={y} x2={x2} y2={y} accent={accent} />
            <text className={accent ? styles.wlTextAccent : styles.wlText} x={200} y={y - 8} textAnchor="middle" style={{ fontSize: 9.5 }}>
              {label}
            </text>
          </g>
        );
      })}
    </g>
  ),
  leaves: (
    <g>
      {Array.from({ length: WOTS.LEAVES }, (_, k) => {
        const x = 24 + (k % GRID) * 19;
        const y = 34 + Math.floor(k / GRID) * 19;
        const cls = k < LEAF_BURNT ? styles.wlLeafBurnt : k === LEAF_BURNT ? styles.wlLeafLive : styles.wlGate;
        return <rect key={k} className={cls} x={x} y={y} width={14} height={14} />;
      })}
      <text className={styles.wlLabel} x={24} y={22}>
        {WOTS.LEAVES} ONE-TIME LEAVES
      </text>
      <Arrow x1={140} y1={79} x2={249} y2={92} accent />
      <rect className={styles.wlGate} x={252} y={78} width={120} height={30} rx={3} />
      <text className={styles.wlText} x={312} y={97} textAnchor="middle" style={{ fontSize: 10 }}>
        POLICY FIREWALL
      </text>
      <Arrow x1={312} y1={108} x2={312} y2={146} />
      <rect className={styles.wlRoot} x={252} y={148} width={120} height={30} rx={3} />
      <text className={styles.wlTextInverse} x={312} y={167} textAnchor="middle" style={{ fontSize: 10 }}>
        V4 HOOK · SWAP
      </text>
      <text className={styles.wlLabel} x={252} y={204}>
        ONE LEAF SIGNS ONCE
      </text>
      <text className={styles.wlLabel} x={252} y={218}>
        REPLAY → VAULT FREEZES
      </text>
    </g>
  ),
  ladder: (
    <g>
      <line className={styles.wlAxis} x1={60} y1={ladderY(CREDIT.MIN_SCORE)} x2={60} y2={ladderY(CREDIT.MAX_SCORE)} />
      {CREDIT.TIERS.map((tier, k) => {
        const top = k === 0 ? CREDIT.MAX_SCORE : (CREDIT.TIERS[k - 1]?.min ?? CREDIT.MAX_SCORE);
        const y = ladderY(tier.min);
        return (
          <g key={tier.tier}>
            <rect className={tier.tier === "D" ? styles.wlBandDanger : styles.wlBand} x={64} y={ladderY(top)} width={120} height={r1(y - ladderY(top))} />
            <line className={styles.wlLine} x1={54} y1={y} x2={184} y2={y} />
            <text className={styles.wlLabel} x={48} y={y + 3} textAnchor="end">
              {tier.min}
            </text>
            <text className={styles.wlText} x={76} y={r1((y + ladderY(top)) / 2 + 4)}>
              {tier.tier}
            </text>
          </g>
        );
      })}
      <text className={styles.wlLabel} x={48} y={ladderY(CREDIT.MAX_SCORE) + 3} textAnchor="end">
        {CREDIT.MAX_SCORE}
      </text>
      <circle className={styles.wlScore} cx={160} cy={ladderY(CREDIT.INITIAL_SCORE)} r={6} />
      <text className={styles.wlLabel} x={196} y={ladderY(CREDIT.INITIAL_SCORE) + 3}>
        STARTS AT {CREDIT.INITIAL_SCORE}
      </text>
      <rect className={styles.wlGate} x={236} y={56} width={80} height={28} rx={3} />
      <text className={styles.wlText} x={276} y={74} textAnchor="middle" style={{ fontSize: 10 }}>
        lender
      </text>
      <rect className={styles.wlGate} x={300} y={150} width={80} height={28} rx={3} />
      <text className={styles.wlText} x={340} y={168} textAnchor="middle" style={{ fontSize: 10 }}>
        degen
      </text>
      <path className={styles.wlFlow} d="M 290 84 C 300 120, 320 120, 330 150" />
      <circle className={styles.wlPacket} r={4}>
        <animateMotion dur="2.6s" repeatCount="indefinite" path="M 290 84 C 300 120, 320 120, 330 150" />
      </circle>
      <text className={styles.wlLabel} x={252} y={124}>
        LOAN
      </text>
      <text className={styles.wlLabel} x={392} y={200} textAnchor="end">
        DEFAULT → CONTAGION
      </text>
    </g>
  ),
  lineage: (
    <g>
      <rect className={styles.wlRoot} x={160} y={14} width={80} height={26} rx={3} />
      <text className={styles.wlTextInverse} x={200} y={31} textAnchor="middle" style={{ fontSize: 10 }}>
        ceo
      </text>
      <line className={styles.wlLine} x1={200} y1={40} x2={110} y2={86} />
      <line className={styles.wlLine} x1={200} y1={40} x2={300} y2={86} />
      <rect className={styles.wlLeafBurnt} x={60} y={86} width={80} height={26} rx={3} />
      <text className={styles.wlText} x={100} y={103} textAnchor="middle" style={{ fontSize: 10 }}>
        degen · gen 1
      </text>
      <line className={styles.wlCut} x1={156} y1={76} x2={156} y2={122} />
      <path className={styles.wlDraw} d="M 92 86 C 92 52, 124 27, 158 27" />
      <text className={styles.wlLabelAccent} x={14} y={60}>
        USDC SWEPT
      </text>
      <text className={styles.wlLabel} x={156} y={136} textAnchor="middle">
        GUILLOTINE
      </text>
      <rect className={styles.wlGate} x={260} y={86} width={80} height={26} rx={3} />
      <text className={styles.wlText} x={300} y={103} textAnchor="middle" style={{ fontSize: 10 }}>
        degen-g2
      </text>
      <Arrow x1={162} y1={99} x2={258} y2={99} accent />
      <text className={styles.wlLabel} x={210} y={92} textAnchor="middle">
        MUTATE
      </text>
      {[240, 300, 360].map((x, k) => (
        <g key={x}>
          <line className={styles.wlLine} x1={300} y1={112} x2={x} y2={170} />
          <circle className={styles.wlAtom} cx={x} cy={178} r={8} style={{ animationDelay: `${k * 0.3}s` }} />
        </g>
      ))}
      <text className={styles.wlLabel} x={300} y={210} textAnchor="middle">
        SUB-AGENTS · GEN 3
      </text>
      <text className={styles.wlLabel} x={100} y={160} textAnchor="middle">
        LEAVES BURNED · NAME REVOKED
      </text>
    </g>
  ),
};
