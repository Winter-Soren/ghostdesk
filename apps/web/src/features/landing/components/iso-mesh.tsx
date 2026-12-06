"use client";

import { WOTS } from "@ghostdesk/shared";
import { useEffect, useRef, useState } from "react";

import styles from "../landing.module.css";
import { CEO_HEIGHT, CeoVault, Guillotine, WORKER_HEIGHT, WorkerVault } from "./agents";
import { add, clamp, COS, ease, iso, lerp3, pick, plane, pts, SIN, type V3 } from "./iso";
import { hash } from "./pixel-canvas";

/** A circle of radius r lying on the plate, as an ellipse's radii. */
const flat = (r: number) => ({ rx: r * Math.SQRT2 * COS, ry: r * Math.SQRT2 * SIN });

// ── The firm's plate ──
const COLS = 96;
const ROWS = 44;
const CELL = 5.4; // world units per plate cell
const PLATE_W = COLS * CELL;
const PLATE_D = ROWS * CELL;
const PLATE_T = 10;
const ORIGIN: V3 = [-PLATE_W / 2, -PLATE_D / 2, 0];
/** A cell on the plate's surface. */
const onPlate = (c: number, r: number): V3 => add(ORIGIN, [c * CELL, r * CELL, PLATE_T]);

// ── The firm: the CEO and five workers, ordered so the ring of links travels around the plate ──
interface Agent {
  label: string;
  role: string;
  at: V3;
}
const SLOTS: [string, string, number, number][] = [
  ["ceo", "CEO", 45, 3],
  ["lender", "LENDER", 66, 4],
  ["signal", "SIGNAL_SELLER", 95, 15],
  ["mm", "CALM_MM", 73, 35],
  ["degen", "HIGH_BETA", 47, 38],
  ["arb", "BACKRUN", 19, 14],
];
const AGENTS: Agent[] = SLOTS.map(([label, role, c, r]) => ({ label, role, at: onPlate(c, r) }));
const N = AGENTS.length;
const HOME = 0; // the CEO pays every worker and receives every decision
const DOOMED = 4; // the HIGH_BETA worker: blocked every round, then fired and replaced
const SCALE = 0.62;
const ORDER = AGENTS.map((_, i) => i).sort((a, b) => iso(pick(AGENTS, a).at)[1] - iso(pick(AGENTS, b).at)[1]);
const heightOf = (i: number) => (i === HOME ? CEO_HEIGHT : WORKER_HEIGHT) * SCALE;
/** Each worker hovers at its own height and bobs gently; the CEO stands on the plate. */
const floatOf = (i: number, now: number) => (i === HOME ? 0 : 26 + (i % 3) * 8 + Math.sin(now * 1.1 + i * 1.7) * 3);

/** The slab and its dotted grid. Built once: it never changes. */
const SLAB = (() => {
  const c = (x: number, y: number, z: number) => add(ORIGIN, [x, y, z]);
  const dots = [];
  for (let r = 1; r < ROWS; r += 3) {
    for (let k = 1; k < COLS; k += 3) {
      dots.push(<circle key={`${r}-${k}`} className={styles.mapDot} cx={k + 0.5} cy={r + 0.5} r={0.26} />);
    }
  }
  return (
    <g aria-hidden="true">
      <polygon className={styles.mapSide} points={pts([c(PLATE_W, 0, 0), c(PLATE_W, PLATE_D, 0), c(PLATE_W, PLATE_D, PLATE_T), c(PLATE_W, 0, PLATE_T)])} />
      <polygon className={styles.mapSide} points={pts([c(0, PLATE_D, 0), c(PLATE_W, PLATE_D, 0), c(PLATE_W, PLATE_D, PLATE_T), c(0, PLATE_D, PLATE_T)])} />
      <polygon className={styles.mapTop} points={pts([c(0, 0, PLATE_T), c(PLATE_W, 0, PLATE_T), c(PLATE_W, PLATE_D, PLATE_T), c(0, PLATE_D, PLATE_T)])} />
      <g transform={plane(c(0, 0, PLATE_T), [PLATE_W, 0, 0], [0, PLATE_D, 0], COLS, ROWS)}>
        {[11, 22, 33].map((y) => (
          <line key={`r${y}`} className={styles.mapGrid} x1={0} x2={COLS} y1={y} y2={y} vectorEffect="non-scaling-stroke" />
        ))}
        {[24, 48, 72].map((x) => (
          <line key={`c${x}`} className={styles.mapGrid} x1={x} x2={x} y1={0} y2={ROWS} vectorEffect="non-scaling-stroke" />
        ))}
        {dots}
      </g>
    </g>
  );
})();

// ── Timeline: the fleet is hired once, then each round loops ──
const JOIN = 2.6;
const joinAt = (i: number) => 0.2 + i * 0.32;
const LOOP = 12;
const st = (i: number) => i * 0.12;
const PAID = (i: number) => 1.2 + st(i); // the x402 payment lands
const DECIDED = (i: number) => 4.2 + st(i) * 0.6; // System-1 settles: approved or blocked
const LOGGED = (i: number) => DECIDED(i) + 1.1; // the decision reaches the CEO's ledger
const FIRE = 6.6; // the guillotine drops on the blocked HIGH_BETA worker
const BURN = FIRE + 0.5; // its remaining leaves burn
const SWEEP = BURN + 0.6; // its USDC returns to the CEO
const HIRE = SWEEP + 1.0; // a mutated successor rises
const VERIFY = HIRE + 1.2; // the HCS row is written

interface Clock {
  t: number; // time within the round
  join: number; // time since load, for the one-off hire
  round: number;
}

/** Approved (1) or blocked (0) for each worker this round; the doomed worker is always blocked. */
const decisionsOf = (round: number) => AGENTS.map((_, i) => (i === DOOMED ? 0 : hash(round * 17 + i, 3) > 0.3 ? 1 : 0));

export function IsoMesh({ label, caption }: { label: string; caption: string }) {
  const [clock, setClock] = useState<Clock>({ t: VERIFY + 0.4, join: 99, round: 0 });
  const start = useRef(0);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let previous = 0;
    let visible = true;
    start.current = performance.now();
    const observer = new IntersectionObserver((entries) => {
      visible = entries.some((it) => it.isIntersecting);
    });
    if (ref.current) observer.observe(ref.current);
    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || ms - previous < 1000 / 30) return;
      previous = ms;
      const elapsed = (ms - start.current) / 1000;
      const run = Math.max(0, elapsed - JOIN);
      setClock({ t: elapsed < JOIN ? 0 : run % LOOP, join: elapsed, round: Math.floor(run / LOOP) });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  const restart = () => {
    start.current = performance.now() - JOIN * 1000;
  };

  const { t, join, round } = clock;
  const joining = join < JOIN;
  const decisions = decisionsOf(round);

  return (
    <figure ref={ref} className={styles.isoStage}>
      <svg className={styles.isoSvg} viewBox="-372 -225 744 440" role="img" aria-label={label} onClick={restart}>
        {SLAB}
        <Pins now={join} joining={joining} />
        <Links t={t} joining={joining} />
        {ORDER.map((i) => (
          <AgentView key={pick(AGENTS, i).label} index={i} t={t} join={join} joining={joining} round={round} decision={pick(decisions, i)} />
        ))}
        <Packets t={t} joining={joining} />
        <Ledger t={t} joining={joining} round={round} decisions={decisions} />
      </svg>
      <figcaption className={styles.isoCaption}>{caption}</figcaption>
    </figure>
  );
}

// ── Links and packets ──

/** A link between two agents: a raised arc over the plate. */
const linkMid = (i: number, j: number): V3 => {
  const a = pick(AGENTS, i).at;
  const b = pick(AGENTS, j).at;
  const span = Math.hypot(a[0] - b[0], a[1] - b[1]);
  return add(lerp3(a, b, 0.5), [0, 0, 40 + span * 0.22]);
};
const onLink = (i: number, j: number, f: number): V3 =>
  lerp3(lerp3(pick(AGENTS, i).at, linkMid(i, j), f), lerp3(linkMid(i, j), pick(AGENTS, j).at, f), f);
const linkPath = (i: number, j: number) => {
  const [ax, ay] = iso(pick(AGENTS, i).at);
  const [mx, my] = iso(linkMid(i, j));
  const [bx, by] = iso(pick(AGENTS, j).at);
  return `M ${ax} ${ay} Q ${mx} ${my} ${bx} ${by}`;
};

/** Where each agent stands: a ring on the plate and a dashed tether up to its vault. */
function Pins({ now, joining }: { now: number; joining: boolean }) {
  return (
    <g aria-hidden="true">
      {AGENTS.map((a, i) => {
        const [gx, gy] = iso(a.at);
        const [, ty] = iso(add(a.at, [0, 0, floatOf(i, now)]));
        const shown = clamp((now - joinAt(i)) / 0.7);
        return (
          <g key={a.label} style={{ opacity: joining ? shown : 1 }}>
            <ellipse className={styles.mapPin} cx={gx} cy={gy} {...flat(i === HOME ? 30 : 13)} />
            <circle className={styles.mapPinDot} cx={gx} cy={gy} r={2} />
            {i === HOME ? null : <line className={styles.isoTether} x1={gx} y1={gy} x2={gx} y2={ty} />}
          </g>
        );
      })}
    </g>
  );
}

function Links({ t, joining }: { t: number; joining: boolean }) {
  return (
    <g aria-hidden="true">
      {AGENTS.map((a, i) => (
        <path key={`ring-${a.label}`} className={styles.isoRing} style={{ opacity: 0.4 }} d={linkPath(i, (i + 1) % N)} />
      ))}
      {AGENTS.map((a, i) =>
        i === HOME ? null : (
          <path
            key={`pay-${a.label}`}
            className={styles.isoArc}
            style={{ opacity: joining ? 0.12 : i === DOOMED && t > FIRE && t < HIRE ? 0.1 : 0.45 }}
            d={linkPath(HOME, i)}
          />
        ),
      )}
    </g>
  );
}

/** A USDC coin in flight, drawn as a small flat disc with a rim. */
function Coin({ at }: { at: V3 }) {
  const [x, y] = iso(at);
  return (
    <g>
      <circle className={styles.isoPacketGlow} cx={x} cy={y} r={10} />
      <ellipse className={styles.coinEdge} cx={x} cy={y + 1.6} rx={6} ry={3.4} />
      <ellipse className={styles.coinFace} cx={x} cy={y} rx={6} ry={3.4} />
    </g>
  );
}

/** Payments out to each worker, decisions back to the CEO, and the guillotine's sweep. */
function Packets({ t, joining }: { t: number; joining: boolean }) {
  if (joining) return null;
  return (
    <g aria-hidden="true">
      {AGENTS.map((a, i) => {
        if (i === HOME) return null;
        const out = t - (PAID(i) - 0.9);
        const back = t - DECIDED(i) - 0.2;
        if (out > 0 && out < 0.9) return <Coin key={`pay-${a.label}`} at={onLink(HOME, i, ease(out / 0.9))} />;
        if (back > 0 && back < 0.9) {
          const [x, y] = iso(onLink(HOME, i, 1 - ease(back / 0.9)));
          return (
            <g key={`log-${a.label}`}>
              <circle className={styles.isoPacketGlowBack} cx={x} cy={y} r={9} />
              <rect className={styles.isoPacketBack} x={x - 4} y={y - 4} width={8} height={8} transform={`rotate(45 ${x} ${y})`} />
            </g>
          );
        }
        return null;
      })}
      {t > SWEEP && t < SWEEP + 0.9 ? <Coin at={onLink(HOME, DOOMED, 1 - ease((t - SWEEP) / 0.9))} /> : null}
    </g>
  );
}

function AgentView({
  index,
  t,
  join,
  joining,
  round,
  decision,
}: {
  index: number;
  t: number;
  join: number;
  joining: boolean;
  round: number;
  decision: number;
}) {
  const agent = pick(AGENTS, index);
  const arrive = clamp((join - joinAt(index)) / 0.7);
  const doomed = index === DOOMED && !joining;
  // The doomed worker sinks out after the sweep and its successor rises at HIRE.
  const gone = doomed ? clamp((t - SWEEP) / 0.5) * (1 - clamp((t - HIRE) / 0.8)) : 0;
  const drop = 80 * (1 - ease(arrive)) - 40 * ease(gone);
  const hover = floatOf(index, join);
  const [x, y] = iso(agent.at);
  const deciding = !joining && t >= PAID(index) && t < DECIDED(index);
  const successor = doomed && t >= HIRE;
  // One leaf burns per approved execution; a fresh successor starts with all its leaves.
  const base = index === HOME ? 0 : Math.min(WOTS.LEAVES - 8, 4 + ((round * 3 + index) % 24));
  const approvedNow = decision === 1 && !joining && t >= DECIDED(index) ? 1 : 0;
  const used = doomed && t >= BURN && !successor ? Math.round(base + (WOTS.LEAVES - base) * clamp((t - BURN) / 0.5)) : successor ? 0 : base + approvedNow;
  const frozen = doomed && t >= FIRE && t < HIRE;
  const blade = doomed && t >= FIRE - 0.6 && t < SWEEP + 0.4 ? ease(clamp((t - FIRE) / 0.35)) : null;
  const name = index === DOOMED && (successor || round > 0) ? `${agent.label}-g${round + (successor ? 2 : 1)}` : agent.label;
  return (
    <g aria-hidden="true">
      <ellipse className={styles.isoShadow} cx={x} cy={y} {...flat(index === HOME ? 44 : 30)} style={{ opacity: clamp(arrive * 1.6) * 0.6 * (1 - gone) }} />
      {arrive > 0 && arrive < 1 ? (
        <ellipse className={styles.isoLand} cx={x} cy={y} {...flat(48 * arrive)} style={{ opacity: 1 - arrive }} />
      ) : null}
      <g
        className={styles.isoDevice}
        transform={`translate(${x} ${y - hover - drop}) scale(${SCALE})`}
        style={{ opacity: clamp(arrive * 1.6) * (1 - gone) }}
      >
        {index === HOME ? <CeoVault t={t} /> : <WorkerVault t={t} deciding={deciding} used={used} seed={index * 7} frozen={frozen} />}
        {blade !== null ? <Guillotine drop={blade} /> : null}
      </g>
      {arrive >= 1 && index !== HOME && gone < 0.5 ? (
        <Verdict index={index} t={t} joining={joining} decision={decision} lift={hover} />
      ) : null}
      {arrive >= 1 ? (
        <text className={styles.agentName} x={x} y={y + (index === HOME ? 34 : 24)} style={{ opacity: 1 - gone }}>
          {name}.ghostdesk.eth
        </text>
      ) : null}
    </g>
  );
}

/** A dial over each worker: swinging while System-1 decides, then a drawn check (approved) or cross (blocked). */
function Verdict({ index, t, joining, decision, lift }: { index: number; t: number; joining: boolean; decision: number; lift: number }) {
  const agent = pick(AGENTS, index);
  const [x, y] = iso(add(agent.at, [0, 0, heightOf(index) + 24]));
  const paid = !joining && t >= PAID(index);
  const decided = !joining && t >= DECIDED(index);
  const r = 12;
  const angle = paid && !decided ? Math.sin((t - PAID(index)) * 5 + index) * 1.2 : 0;
  const flash = decided ? clamp(1 - (t - DECIDED(index)) / 0.6) : 0;
  return (
    <g transform={`translate(${x} ${y - lift})`}>
      <line className={styles.isoTether} x1={0} y1={r} x2={0} y2={20} />
      {flash > 0 ? <circle className={styles.isoBadgeFlash} r={r + 8 * (1 - flash)} style={{ opacity: flash }} /> : null}
      <circle className={decided && decision === 0 ? styles.verdictRingBlocked : styles.isoBadgeRing} r={r} />
      {decided ? (
        decision === 1 ? (
          <path className={styles.verdictMark} d="M -5 0.5 L -1.5 4 L 5.5 -4" />
        ) : (
          <path className={styles.verdictMarkBlocked} d="M -4.5 -4.5 L 4.5 4.5 M 4.5 -4.5 L -4.5 4.5" />
        )
      ) : (
        <line className={styles.isoVector} x1={0} y1={0} x2={Math.sin(angle) * (r - 3)} y2={-Math.cos(angle) * (r - 3)} />
      )}
    </g>
  );
}

// The ledger is printed on the slab itself, in the clear front-left corner, so it lies flat in the plate's orientation.
const ON_SLAB = plane(add(ORIGIN, [0, 0, PLATE_T]), [PLATE_W, 0, 0], [0, PLATE_D, 0], COLS, ROWS);

/** The CEO's ledger: a mark arrives from each worker, then the firing, then the HCS row. */
function Ledger({ t, joining, round, decisions }: { t: number; joining: boolean; round: number; decisions: number[] }) {
  const live = !joining && t < LOOP - 0.3;
  return (
    <g transform={ON_SLAB} aria-hidden="true">
      <g transform="translate(3 35)">
        <text className={styles.slabLabel}>CEO LEDGER · ROUND {round + 1}</text>
        {AGENTS.map((_, i) => {
          if (i === HOME) return null;
          const x = (i - 1) * 3.6;
          if (!live || t < LOGGED(i)) return <circle key={i} className={styles.slabPending} cx={x + 1} cy={3} r={0.35} />;
          return pick(decisions, i) === 1 ? (
            <path key={i} className={styles.slabCheck} d={`M ${x} 3 l 0.8 0.8 l 1.6 -1.8`} vectorEffect="non-scaling-stroke" />
          ) : (
            <path key={i} className={styles.slabCross} d={`M ${x + 0.2} 2.2 l 1.6 1.6 M ${x + 1.8} 2.2 l -1.6 1.6`} vectorEffect="non-scaling-stroke" />
          );
        })}
        {live && t >= SWEEP ? (
          <text className={styles.slabLabel} y={6.4}>
            GUILLOTINE · LEAVES BURNED · USDC SWEPT
            {t >= HIRE ? ` · degen-g${round + 2} HIRED` : ""}
          </text>
        ) : null}
        {live && t >= VERIFY ? (
          <text className={styles.slabLabelAccent} y={8.6}>
            HCS ROW WRITTEN
          </text>
        ) : null}
      </g>
    </g>
  );
}
