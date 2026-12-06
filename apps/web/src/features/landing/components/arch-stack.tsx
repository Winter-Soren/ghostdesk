"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import { useRef, useState } from "react";

import type { Layer } from "../landing-content";
import styles from "../landing.module.css";
import { add, clamp, COS, iso, pick, plane, pts, SIN, type V3 } from "./iso";

// ── Choreography: the intro holds the heading, then each layer takes the centre ──
// The intro holds the heading with the plates evenly spread; then each layer
// takes the centre while passed plates stack tightly above and upcoming ones
// compress below.
// Griffin's offsets, opened up so the raised objects on each plate have room.
const INTRO_GAP = 128; // px between plates while the intro heading shows
// Wide gaps either side of the active plate leave room for its labels.
const SLOTS: ReadonlyArray<[number, number]> = [
  [-4, -660],
  [-3, -590],
  [-2, -515],
  [-1, -440],
  [0, 0],
  [1, 440],
  [2, 590],
  [3, 630],
  [4, 655],
];
const CENTER_Y = 420; // active step and plate centre in the 900-tall stage
const STEP_PITCH = 30; // px between collapsed step labels
const EASE = [0.16, 1, 0.3, 1] as const;
const STAGE = 900; // Griffin's stage height; positions scale with the real viewport
const at = (px: number) => `calc(${(px / STAGE).toFixed(4)} * var(--stage))`;

const slotY = (s: number) => {
  const [first, firstY] = pick(SLOTS, 0);
  if (s <= first) return firstY;
  for (let k = 1; k < SLOTS.length; k += 1) {
    const [s1, y1] = pick(SLOTS, k);
    const [s0, y0] = pick(SLOTS, k - 1);
    if (s <= s1) return y0 + ((y1 - y0) * (s - s0)) / (s1 - s0);
  }
  return pick(SLOTS, SLOTS.length - 1)[1];
};
const smooth = (n: number) => {
  const c = clamp(n);
  return c * c * (3 - 2 * c);
};

// Plate geometry (world units → about 470px wide on screen).
const S = 270;
const T = 16;
const ORIGIN: V3 = [-S / 2, -S / 2, 0];

const ACCENTS = ["var(--accent-1)", "var(--accent-2)", "var(--accent-3)", "var(--accent-4)", "var(--accent-5)"];

export function ArchStack({
  title,
  body,
  layers,
}: {
  title: readonly [string, string];
  body: string;
  layers: ReadonlyArray<Layer>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [f, setF] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (value) => setF(Math.round(value * 1000) / 1000));

  const n = layers.length;
  // Intro until 12%, then each layer gets an equal share of the scroll.
  const p = clamp((f - 0.2) / 0.72) * (n - 1);
  const blend = smooth((f - 0.04) / 0.16);
  const intro = f < 0.12;
  const active = intro ? -1 : Math.round(p);
  const current = active >= 0 ? pick(layers, active) : null;
  const settled = !intro && Math.abs(p - active) < 0.22 && blend > 0.98;
  const passedTop = active > 0 ? 80 + (active - 1) * STEP_PITCH + 7 : 0;

  const plateY = (i: number) => {
    const spread = (i - (n - 1) / 2) * INTRO_GAP;
    return spread + (slotY(i - p) - spread) * blend;
  };

  return (
    <div ref={ref} className={styles.archTrack} style={{ height: `${n * 150 + 60}vh` }}>
      <div className={styles.archPin}>
        <div className={styles.archLeft}>
          <span className={styles.archRail} aria-hidden="true" />
          {active >= 0 ? (
            <span
              className={styles.archRailLit}
              aria-hidden="true"
              style={{
                top: at(passedTop),
                height: at(CENTER_Y + 7 - passedTop),
                ["--step-accent" as string]: ACCENTS[active],
              }}
            />
          ) : null}

          <ol className={styles.archSteps} aria-label="Layers">
            {layers.map((layer, i) => {
              const state = i === active ? "active" : i < active ? "passed" : "next";
              const y =
                state === "active"
                  ? CENTER_Y
                  : state === "passed"
                    ? 80 + i * STEP_PITCH
                    : 846 - (n - 1 - i) * STEP_PITCH;
              return (
                <li
                  key={layer.key}
                  className={styles.archStep}
                  data-state={state}
                  style={{ transform: `translateY(${at(y)})`, ["--step-accent" as string]: ACCENTS[i] }}
                  aria-current={state === "active" ? "step" : undefined}
                >
                  <span className={styles.archMarker} aria-hidden="true" />
                  <span className={styles.archStepLabel}>
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    {layer.name.toUpperCase()}
                  </span>
                </li>
              );
            })}
          </ol>

          <AnimatePresence initial={false}>
            {intro ? (
              <motion.div
                key="intro"
                className={styles.archIntro}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.5, delay: 0.42, ease: EASE } }}
                exit={{ opacity: 0, y: -10, transition: { duration: 0.18 } }}
              >
                <h2 id="architecture-title" className={styles.h2}>
                  {title[0]} <em>{title[1]}</em>
                </h2>
                <p>{body}</p>
              </motion.div>
            ) : current ? (
              <motion.div
                key={current.key}
                className={styles.archPanel}
                style={{ ["--panel-top" as string]: at(CENTER_Y + 30) }}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.5, delay: 0.42, ease: EASE } }}
                exit={{ opacity: 0, y: -10, transition: { duration: 0.18 } }}
              >
                <h3 className={styles.archTitle}>{current.title}</h3>
                <p>{current.body}</p>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <div className={styles.archVisual}>
          <svg
            className={styles.archSvg}
            viewBox="-350 -480 700 940"
            preserveAspectRatio="xMidYMin meet"
            role="img"
            aria-label={
              current
                ? `Architecture stack, ${n} layers. ${current.name}: ${current.body}`
                : `Architecture stack, ${n} layers.`
            }
          >
            {/* Bottom layer first so the upper plates paint over it. */}
            {layers
              .map((layer, i) => ({ layer, i }))
              .reverse()
              .map(({ layer, i }) => (
                <g key={layer.key} transform={`translate(0 ${plateY(i)})`}>
                  <Plate kind={layer.key} lit={i === active} />
                </g>
              ))}
            {settled && current ? (
              <g transform={`translate(0 ${plateY(active)})`}>
                <Callouts
                  key={current.key}
                  kind={current.key}
                  labels={current.callouts}
                  accent={pick(ACCENTS, active)}
                />
              </g>
            ) : null}
          </svg>
        </div>
      </div>
    </div>
  );
}

const top = (x: number, y: number): V3 => add(ORIGIN, [x, y, T]);
/** A point standing z above the plate surface. */
const raised = (x: number, y: number, z: number): V3 => add(top(x, y), [0, 0, z]);

function Plate({ kind, lit }: { kind: Layer["key"]; lit: boolean }) {
  const c = (x: number, y: number, z: number): V3 => add(ORIGIN, [x, y, z]);
  return (
    <g className={styles.plate} data-lit={lit}>
      <polygon className={styles.plateSide} points={pts([c(S, 0, 0), c(S, S, 0), c(S, S, T), c(S, 0, T)])} />
      <polygon className={styles.plateSide} points={pts([c(0, S, 0), c(S, S, 0), c(S, S, T), c(0, S, T)])} />
      <polygon className={styles.plateTop} points={pts([c(0, 0, T), c(S, 0, T), c(S, S, T), c(0, S, T)])} />
      <g transform={plane(top(0, 0), [S, 0, 0], [0, S, 0], 100, 100)}>
        <Drawing kind={kind} />
      </g>
      <Objects kind={kind} />
    </g>
  );
}

// ── Raised objects on each plate (plate-local world units, origin at the plate's top corner) ──

/** An extruded block with a soft contact shadow, a bevelled top and optional front detail. */
function Block({
  x,
  y,
  w,
  d,
  h,
  z = 0,
  tone = "dark",
  front,
  ghost,
}: {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  z?: number;
  tone?: "dark" | "light";
  front?: "bays" | "ports" | "keys";
  /** Dashed outline, for parts that are still in review. */
  ghost?: boolean;
}) {
  const c = (dx: number, dy: number, dz: number) => raised(x + dx, y + dy, z + dz);
  const reach = Math.min(18, h * 0.45 + 4);
  const inset = Math.min(4, w * 0.12, d * 0.12);
  return (
    <g className={styles.block} data-tone={tone} data-ghost={ghost}>
      {z === 0 ? (
        <polygon
          className={styles.blockShadow}
          points={pts([c(0, d, 0), c(w, d, 0), c(w + reach, d, 0), c(w + reach, reach * 0.4, 0), c(w, 0, 0)])}
        />
      ) : null}
      <polygon className={styles.blockSide} points={pts([c(w, 0, 0), c(w, d, 0), c(w, d, h), c(w, 0, h)])} />
      <polygon className={styles.blockFront} points={pts([c(0, d, 0), c(w, d, 0), c(w, d, h), c(0, d, h)])} />
      <polygon className={styles.blockTop} points={pts([c(0, 0, h), c(w, 0, h), c(w, d, h), c(0, d, h)])} />
      <polygon
        className={styles.blockBevel}
        points={pts([c(inset, inset, h), c(w - inset, inset, h), c(w - inset, d - inset, h), c(inset, d - inset, h)])}
      />
      {front === "bays"
        ? Array.from({ length: Math.max(2, Math.floor(h / 9)) }, (_, k) => {
            const zz = h - 6 - k * 9;
            return (
              <g key={k}>
                <polyline className={styles.blockDetail} points={pts([c(5, d, zz), c(w - 12, d, zz)])} />
                <polyline className={styles.blockLed} points={pts([c(w - 7, d, zz), c(w - 5, d, zz)])} />
              </g>
            );
          })
        : null}
      {front === "ports"
        ? Array.from({ length: 4 }, (_, k) => (
            <polyline key={k} className={styles.blockDetail} points={pts([c(6 + k * 12, d, h * 0.5), c(12 + k * 12, d, h * 0.5)])} />
          ))
        : null}
      {front === "keys"
        ? Array.from({ length: 3 }, (_, r) => (
            <polyline
              key={r}
              className={styles.blockDetail}
              points={pts([c(inset + 4, inset + 8 + r * 10, h), c(w - inset - 4, inset + 8 + r * 10, h)])}
            />
          ))
        : null}
    </g>
  );
}

/** A stack of coins: short isometric cylinders with a ridge on each rim. */
function Coins({ x, y, count, r = 17 }: { x: number; y: number; count: number; r?: number }) {
  const rx = r * Math.SQRT2 * COS;
  const ry = r * Math.SQRT2 * SIN;
  const thick = 5;
  const [bx, by] = iso(raised(x, y, 0));
  return (
    <g className={styles.coins}>
      <ellipse className={styles.blockShadow} cx={bx + 10} cy={by + 4} rx={rx * 1.1} ry={ry * 1.1} />
      {Array.from({ length: count }, (_, k) => {
        const [cx, cy] = iso(raised(x, y, k * thick));
        return (
          <g key={k}>
            <ellipse className={styles.coinSide} cx={cx} cy={cy} rx={rx} ry={ry} />
            <rect className={styles.coinBand} x={cx - rx} y={cy - thick} width={rx * 2} height={thick} />
            <ellipse className={styles.coinTop} cx={cx} cy={cy - thick} rx={rx} ry={ry} />
            {k === count - 1 ? (
              <ellipse className={styles.coinRidge} cx={cx} cy={cy - thick} rx={rx * 0.7} ry={ry * 0.7} />
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

/** A line between two raised points on the plate. */
function Wire({ a, b, live }: { a: V3; b: V3; live?: boolean }) {
  return <polyline className={live ? styles.wireLive : styles.wire} points={pts([raised(...a), raised(...b)])} />;
}

/** A trace printed flat on the plate, through plate-local points. */
function Trace({ points, live }: { points: ReadonlyArray<[number, number]>; live?: boolean }) {
  return <polyline className={live ? styles.traceLive : styles.trace} points={pts(points.map(([x, y]) => raised(x, y, 0)))} />;
}

/** Where each callout points, in the same order as the layer's labels (plate-local world points). */
const ANCHORS: Record<Layer["key"], V3[]> = {
  vault: [raised(54, 55, 30), raised(54, 165, 18), raised(171, 53, 48), raised(165, 205, 10)],
  radar: [raised(41, 41, 44), raised(150, 129, 22), raised(239, 211, 40), raised(239, 70, 12)],
  reflex: [raised(58, 60, 76), raised(116, 200, 28), raised(168, 224, 36), raised(200, 60, 22)],
  credit: [raised(100, 110, 52), raised(196, 62, 20), raised(205, 150, 12)],
  guardrail: [raised(218, 158, 60), raised(70, 59, 40), raised(150, 105, 34), raised(70, 175, 20), raised(222, 52, 45)],
};

/** Order flow in four books: coherent (herding) mass sits on the diagonal and in one row. */
const RHO: number[][] = [
  [44, 8, 6, 10],
  [8, 34, 10, 6],
  [24, 28, 40, 26],
  [10, 6, 8, 30],
];

function Objects({ kind }: { kind: Layer["key"] }) {
  switch (kind) {
    case "vault": {
      // Camera noise → Toeplitz extractor → WOTS+ Merkle root over one-time leaves.
      const leaves = [120, 150, 180, 210];
      return (
        <>
          <Trace points={[[54, 80], [54, 140]]} live />
          <Trace points={[[84, 165], [110, 165], [110, 53], [154, 53]]} live />
          <Trace points={[[131, 194], [131, 141], [135, 141]]} />
          <Trace points={[[161, 194], [161, 152]]} />
          <Trace points={[[191, 194], [191, 152]]} />
          <Trace points={[[221, 194], [221, 141], [217, 141]]} />
          <Trace points={[[146, 119], [146, 92], [165, 92], [165, 79]]} />
          <Trace points={[[206, 119], [206, 92], [176, 92], [176, 79]]} />
          <Block x={24} y={30} w={60} d={50} h={30} tone="light" />
          <Block x={24} y={140} w={60} d={50} h={18} front="bays" />
          <Block x={154} y={36} w={34} d={34} h={48} tone="light" />
          <Block x={135} y={119} w={22} d={22} h={26} />
          <Block x={195} y={119} w={22} d={22} h={26} />
          {leaves.map((x) => (
            <Block key={x} x={x - 11} y={194} w={22} d={22} h={10} />
          ))}
          {leaves.map((x) => (
            <Block key={`g${x}`} x={x - 11} y={234} w={22} d={22} h={6} ghost />
          ))}
        </>
      );
    }
    case "radar":
      // The 4×4 density matrix as a field of columns, plus the MPS commitment and the alert beacon.
      return (
        <>
          {RHO.map((row, r) =>
            row.map((h, c) => (
              <Block key={`${r}-${c}`} x={24 + c * 44} y={24 + r * 44} w={34} d={34} h={h} tone={r === 2 || r === c ? "light" : "dark"} />
            )),
          )}
          <Block x={226} y={40} w={26} d={60} h={12} front="bays" />
          <Block x={228} y={200} w={22} d={22} h={40} tone="light" />
        </>
      );
    case "reflex":
      // System-1 tower, a firewall, approved intents beyond it, and System-2 dashed: off unless LLM_PROVIDER is set.
      return (
        <>
          <Block x={24} y={30} w={70} d={58} h={76} front="bays" />
          <Block x={150} y={36} w={100} d={48} h={22} ghost />
          <Wire a={[94, 60, 46]} b={[156, 148, 34]} live />
          <Wire a={[94, 60, 46]} b={[214, 148, 28]} live />
          <Wire a={[94, 60, 46]} b={[168, 224, 36]} live />
          <Block x={112} y={110} w={8} d={150} h={28} tone="light" />
          <Block x={138} y={130} w={36} d={36} h={34} tone="light" />
          <Block x={196} y={130} w={36} d={36} h={28} tone="light" />
          <Block x={150} y={206} w={36} d={36} h={36} tone="light" />
        </>
      );
    case "credit":
      // Coin stacks beside a raised credit file and a repayment drawer.
      return (
        <>
          <Coins x={60} y={70} count={8} />
          <Block x={150} y={36} w={96} d={60} h={10} />
          <Block x={160} y={44} w={74} d={26} h={6} z={10} tone="light" />
          <Block x={150} y={120} w={96} d={64} h={14} front="bays" />
          <Coins x={100} y={110} count={11} />
          <Coins x={60} y={152} count={5} />
          <Coins x={110} y={198} count={7} />
        </>
      );
    case "guardrail":
      // The whale's block, the hook backrunning its gap, LP positions on the pool and the IL reserve.
      return (
        <>
          <Block x={24} y={120} w={150} d={130} h={6} />
          <Wire a={[190, 150, 40]} b={[110, 60, 30]} live />
          <Block x={30} y={24} w={80} d={70} h={40} />
          <Block x={190} y={130} w={56} d={56} h={60} front="bays" tone="light" />
          {(
            [
              [50, 150],
              [90, 196],
              [130, 150],
            ] as const
          ).map(([x, y]) => (
            <Block key={`${x}-${y}`} x={x} y={y} w={30} d={30} h={14} z={6} tone="light" />
          ))}
          <Coins x={222} y={52} count={9} />
        </>
      );
  }
}

/** Griffin-style plate art, drawn flat on 100×100 and mapped onto the plate: black panels, hairlines, bars. */
function Drawing({ kind }: { kind: Layer["key"] }) {
  const ink = { className: styles.plateInk, vectorEffect: "non-scaling-stroke" as const };
  const bar = { className: styles.plateBar };
  const hatch = (x: number, y: number, w: number, h: number, step = 2.2) =>
    Array.from({ length: Math.floor(w / step) }, (_, k) => (
      <line key={`h${x}-${k}`} {...ink} x1={x + k * step} y1={y} x2={x + k * step} y2={y + h} />
    ));
  const label = (text: string, x: number, y: number) => (
    <text className={styles.plateText} x={x} y={y}>
      {text}
    </text>
  );
  switch (kind) {
    case "vault":
      return (
        <>
          <rect {...ink} x={4} y={4} width={92} height={92} />
          {hatch(8, 8, 14, 84)}
          {label("WOTS+:ROOT", 64, 94)}
        </>
      );
    case "radar":
      return (
        <>
          {Array.from({ length: 5 }, (_, r) =>
            Array.from({ length: 5 }, (_, k) => (
              <text key={`${r}-${k}`} className={styles.plateCross} x={6 + k * 21} y={8 + r * 21}>
                +
              </text>
            )),
          )}
          {label("S(RHO):4X4", 8, 97)}
        </>
      );
    case "reflex":
      return (
        <>
          {label("SYSTEM-1", 8, 12)}
          {[60, 68, 82, 90].map((y, k) => (
            <rect key={y} {...bar} x={6 + k * 3} y={y} width={[34, 40, 22, 30][k]} height={3.2} rx={1.6} />
          ))}
          {[44, 66].map((x) => (
            <line key={x} {...ink} className={styles.plateCut} x1={x} y1={44} x2={x} y2={96} />
          ))}
        </>
      );
    case "credit":
      return (
        <>
          <rect {...ink} x={4} y={4} width={92} height={92} />
          {Array.from({ length: 34 }, (_, k) => (
            <rect
              key={k}
              {...bar}
              x={52 + k * 1.2}
              y={k % 3 === 0 ? 78 : 81}
              width={k % 4 === 0 ? 0.9 : 0.5}
              height={k % 3 === 0 ? 12 : 9}
            />
          ))}
          {label("CREDIT:300-850", 8, 94)}
        </>
      );
    case "guardrail":
      return (
        <>
          {Array.from({ length: 40 }, (_, k) => (
            <rect
              key={k}
              {...bar}
              x={8 + k * 2}
              y={k % 5 === 0 ? 84 : 86}
              width={k % 3 === 0 ? 1.4 : 0.7}
              height={k % 5 === 0 ? 10 : 8}
            />
          ))}
          {label("V4:HOOK", 8, 80)}
        </>
      );
  }
}

/**
 * One label per component, Griffin style: dot, mono label, a diagonal leader, then a
 * vertical drop to the component. Labels stack in columns either side, ordered so that
 * no two leaders cross.
 */
function Callouts({ kind, labels, accent }: { kind: Layer["key"]; labels: readonly string[]; accent: string }) {
  const anchors = ANCHORS[kind].map((p) => iso(p));
  const items = labels.map((label, k) => ({ label, at: pick(anchors, Math.min(k, anchors.length - 1)) }));
  const left = items.filter((it) => it.at[0] < 0).sort((a, b) => b.at[0] - a.at[0]);
  const right = items.filter((it) => it.at[0] >= 0).sort((a, b) => a.at[0] - b.at[0]);
  const ROW = 44;
  const TOP = -300;
  const lineOf = (label: string) => {
    const words = label.toUpperCase().split(" ");
    if (label.length <= 14 || words.length === 1) return [label.toUpperCase()];
    const cut = Math.ceil(words.length / 2);
    return [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
  };
  const place = (list: typeof items, side: "left" | "right") =>
    list.map((it, row) => {
      const lines = lineOf(it.label);
      const textW = Math.max(...lines.map((l) => l.length)) * 8.6;
      const ly = TOP + row * ROW;
      const lx = side === "left" ? -338 : 338 - textW - 18;
      const startX = side === "left" ? lx + 18 + textW + 8 : lx - 8;
      const kneeY = Math.min(ly + 26, it.at[1] - 10);
      return { ...it, lines, lx, ly, startX, kneeY };
    });
  const placed = [...place(left, "left"), ...place(right, "right")];
  return (
    <motion.g
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4, ease: EASE }}
      style={{ ["--step-accent" as string]: accent }}
    >
      {placed.map(({ label, lines, lx, ly, startX, kneeY, at: [ax, ay] }) => (
        <g key={label}>
          <polyline className={styles.calloutLine} points={`${startX},${ly - 4} ${ax},${kneeY} ${ax},${ay}`} />
          <circle className={styles.calloutAnchor} cx={ax} cy={ay} r={2.5} />
          <circle className={styles.calloutDot} cx={lx + 4} cy={ly - 5} r={3.5} />
          <text className={styles.calloutText} x={lx + 18} y={ly}>
            {lines.map((line, j) => (
              <tspan key={line} x={lx + 18} dy={j === 0 ? 0 : 17}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      ))}
    </motion.g>
  );
}
