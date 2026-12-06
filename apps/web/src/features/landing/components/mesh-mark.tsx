import styles from "../landing.module.css";

// 5x5 pixel mark: a ghost, its eyes cut out of the core.
const CELLS: ReadonlyArray<[number, number, "core" | "peer"]> = [
  [1, 0, "peer"], [2, 0, "peer"], [3, 0, "peer"],
  [0, 1, "peer"], [2, 1, "core"], [4, 1, "peer"],
  [0, 2, "peer"], [1, 2, "peer"], [2, 2, "peer"], [3, 2, "peer"], [4, 2, "peer"],
  [0, 3, "peer"], [1, 3, "peer"], [2, 3, "peer"], [3, 3, "peer"], [4, 3, "peer"],
  [0, 4, "peer"], [2, 4, "peer"], [4, 4, "peer"],
];

/** ghost-desk pixel mark. */
export function MeshMark({ className }: { className?: string | undefined }) {
  return (
    <svg viewBox="0 0 5 5" className={className} aria-hidden="true" shapeRendering="crispEdges">
      {CELLS.map(([x, y, kind]) => (
        <rect
          key={`${x}${y}`}
          x={x + 0.08}
          y={y + 0.08}
          width={0.84}
          height={0.84}
          className={kind === "core" ? styles.markCore : styles.markPeer}
        />
      ))}
    </svg>
  );
}
