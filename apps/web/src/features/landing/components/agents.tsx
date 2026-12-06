import { WOTS } from "@ghostdesk/shared";

import styles from "../landing.module.css";
import { add, Box, Led, plane, type V3 } from "./iso";

// Isometric agent drawings for the hero. Each draws around its own ground centre;
// callers translate and scale it. A vault's top face carries its WOTS+ leaves.

const GRID = Math.round(Math.sqrt(WOTS.LEAVES)); // 64 leaves → an 8×8 grid

/** The vault's one-time leaves, drawn flat on a GRID×GRID face; the first `used` are burned. */
function Leaves({ used }: { used: number }) {
  return (
    <>
      {Array.from({ length: WOTS.LEAVES }, (_, k) => (
        <rect
          key={k}
          className={k < used ? styles.agentLeafBurnt : styles.agentLeaf}
          x={(k % GRID) + 0.18}
          y={Math.floor(k / GRID) + 0.18}
          width={0.64}
          height={0.64}
        />
      ))}
    </>
  );
}

/** A combination dial on a vault door: it spins while the agent decides. */
function Dial({ cx, cy, r, angle }: { cx: number; cy: number; r: number; angle: number }) {
  const tip = (k: number) => [cx + Math.cos(angle + (k * Math.PI) / 2) * r, cy + Math.sin(angle + (k * Math.PI) / 2) * r];
  return (
    <>
      <circle className={styles.agentDial} cx={cx} cy={cy} r={r} />
      <circle className={styles.agentDial} cx={cx} cy={cy} r={r * 0.35} />
      {[0, 1, 2, 3].map((k) => {
        const [x, y] = tip(k);
        return <line key={k} className={k === 0 ? styles.agentNotch : styles.isoDetail} x1={cx} y1={cy} x2={x} y2={y} />;
      })}
    </>
  );
}

export interface WorkerProps {
  t: number;
  /** True while the agent's System-1 policy is deciding. */
  deciding: boolean;
  /** Leaves already burned out of WOTS.LEAVES. */
  used: number;
  seed: number;
  /** Frozen by the guillotine: drawn as a dashed outline. */
  frozen?: boolean | undefined;
}

export const WORKER_HEIGHT = 28;

/** A worker's sub-vault: a safe with a dial door, side vents and its leaves on top. */
export function WorkerVault({ t, deciding, used, seed, frozen }: WorkerProps) {
  const W = 44;
  const H = WORKER_HEIGHT;
  const o: V3 = [-W / 2, -W / 2, 0];
  return (
    <g className={frozen ? styles.agentFrozen : undefined}>
      <Box o={o} w={W} d={W} h={H} />
      <g transform={plane(add(o, [0, 0, H]), [W, 0, 0], [0, W, 0], GRID, GRID)}>
        <Leaves used={used} />
      </g>
      <g transform={plane(add(o, [0, W, H]), [W, 0, 0], [0, 0, -H], W, H)}>
        <rect className={styles.isoPort} x={3} y={3} width={W - 6} height={H - 6} rx={1} />
        <Dial cx={W / 2} cy={H / 2} r={7} angle={deciding ? t * 5 : seed} />
        <rect className={styles.isoMount} x={5} y={6} width={2} height={5} />
        <rect className={styles.isoMount} x={5} y={H - 11} width={2} height={5} />
      </g>
      <g transform={plane(add(o, [W, 0, H]), [0, W, 0], [0, 0, -H], W, H)}>
        {Array.from({ length: 5 }, (_, k) => (
          <path key={k} className={styles.isoDetail} d={`M 8 ${6 + k * 4} H ${W - 8}`} />
        ))}
      </g>
      <Led at={add(o, [W - 6, W, H - 4])} on={deciding && Math.floor(t * 6 + seed) % 2 === 0} />
    </g>
  );
}

export const CEO_HEIGHT = 72;

/** The CEO's vault tower on a plinth: the firm's root key, its dial turning slowly. */
export function CeoVault({ t }: { t: number }) {
  const P = 68;
  const W = 48;
  const H = CEO_HEIGHT - 8;
  const base: V3 = [-P / 2, -P / 2, 0];
  const o: V3 = [-W / 2, -W / 2, 8];
  return (
    <>
      <Box o={base} w={P} d={P} h={8} />
      <Box o={o} w={W} d={W} h={H} />
      <g transform={plane(add(o, [0, 0, H]), [W, 0, 0], [0, W, 0], GRID, GRID)}>
        <Leaves used={0} />
      </g>
      <g transform={plane(add(o, [0, W, H]), [W, 0, 0], [0, 0, -H], W, H)}>
        <rect className={styles.isoPort} x={4} y={4} width={W - 8} height={H - 8} rx={1.5} />
        <Dial cx={W / 2} cy={H / 2 - 4} r={12} angle={t * 0.6} />
        <path className={styles.isoDetail} d={`M 10 ${H - 12} H ${W - 10}`} />
      </g>
      <g transform={plane(add(o, [W, 0, H]), [0, W, 0], [0, 0, -H], W, H)}>
        {Array.from({ length: 9 }, (_, k) => (
          <path key={k} className={styles.isoDetail} d={`M 8 ${8 + k * 5} H ${W - 8}`} />
        ))}
      </g>
      <Led at={add(o, [W - 6, W, H - 5])} on={Math.floor(t * 2) % 2 === 0} />
    </>
  );
}

/** The guillotine's blade between two posts, `drop` 0 (raised) … 1 (down on the vault). */
export function Guillotine({ drop }: { drop: number }) {
  const z = 86 - (86 - WORKER_HEIGHT - 2) * drop;
  return (
    <g className={styles.agentBlade}>
      <Box o={[-30, -2, 0]} w={3} d={4} h={92} />
      <Box o={[27, -2, 0]} w={3} d={4} h={92} />
      <Box o={[-26, -4, z]} w={52} d={8} h={4} topClass={styles.agentBladeEdge} />
    </g>
  );
}
