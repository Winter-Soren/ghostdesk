"use client";
import { WOTS } from "@ghostdesk/shared";
import { Camera, Network } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { tierOf, usd } from "@/lib/format";
import { SANDBOX } from "@/lib/params";
import { hubName, type AgentView, type TapeRow } from "@/lib/projection";
import { useGhostDeskStore } from "@/store/useGhostDeskStore";
import { GRADE_TONE, MODE_TONE, STROKE } from "./tones";
import type { Tone } from "@/components/ui/Pill";

const VIEW = { W: 1000, H: 560 };
const CENTER = { x: VIEW.W / 2, y: VIEW.H / 2 };
const ORBIT = { rx: 370, ry: 200 };
const CARD = { W: 172, H: 78 };
const HUB_R = 34;
const HUBS = [
  { id: SANDBOX.CEO_AGENT_ID, x: CENTER.x - 72, y: CENTER.y, label: "ceo", sub: "treasury · guillotine", tone: "profit" as Tone },
  { id: SANDBOX.QPU_AGENT_ID, x: CENTER.x + 72, y: CENTER.y, label: "qpu", sub: "ρ co-processor", tone: "quantum" as Tone },
];
/** A guillotined node stays on the graph this long so its contagion edge has an endpoint. */
const AFTERLIFE_SEC = 20;
const PACKET_MS = 900;
const MAX_PACKETS = 48;

interface Packet {
  id: number;
  from: number;
  to: number;
  tone: Tone;
}

/** Where a ledger row's money moves on the graph, and in which colour. */
function route(row: TapeRow): Omit<Packet, "id"> | undefined {
  const { agentId, toAgentId } = row;
  if (agentId === undefined) return undefined;
  switch (row.kind) {
    case "X402_QUANTUM_HIRE":
      return { from: agentId, to: SANDBOX.QPU_AGENT_ID, tone: "quantum" };
    case "LUDERS_REFUND":
      return { from: SANDBOX.QPU_AGENT_ID, to: agentId, tone: "warn" };
    case "X402_LLM":
    case "X402_HEARTBEAT":
    case "X402_PAYMENT":
      return { from: agentId, to: SANDBOX.CEO_AGENT_ID, tone: "quantum" };
    case "X402_EXTERNAL_SALE":
      return toAgentId === undefined ? undefined : { from: agentId, to: toAgentId, tone: "quantum" };
    case "V4_HOOK_BACKRUN":
      return { from: SANDBOX.CEO_AGENT_ID, to: agentId, tone: "profit" };
    case "SEED_FUNDING":
    case "MITOSIS_ROYALTY":
      return toAgentId === undefined ? undefined : { from: agentId, to: toAgentId, tone: "profit" };
    case "MICRO_LOAN":
    case "LOAN_REPAY":
      return toAgentId === undefined ? undefined : { from: agentId, to: toAgentId, tone: "loan" };
    case "CONTAGION":
      return toAgentId === undefined ? undefined : { from: toAgentId, to: agentId, tone: "danger" };
    case "GUILLOTINE_FIRED":
      return { from: agentId, to: SANDBOX.CEO_AGENT_ID, tone: "danger" };
    default:
      return undefined;
  }
}

function orbit(index: number, count: number) {
  const angle = (index / Math.max(1, count)) * 2 * Math.PI - Math.PI / 2;
  return { x: CENTER.x + ORBIT.rx * Math.cos(angle), y: CENTER.y + ORBIT.ry * Math.sin(angle) };
}

function WorkerCard({ agent, x, y, selected, onSelect }: { agent: AgentView; x: number; y: number; selected: boolean; onSelect: () => void }) {
  const dead = agent.status !== "ACTIVE";
  const score = agent.credit?.score;
  const grade = score === undefined ? "NR" : tierOf(score);
  const gradeTone = GRADE_TONE[grade] ?? "muted";
  const mode = agent.credit?.survivalMode ?? "HOMEOSTASIS";
  const left = WOTS.LEAVES - agent.leavesBurned;
  const barW = CARD.W - 68;
  const onKey = (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect());
  return (
    <g
      transform={`translate(${x - CARD.W / 2},${y - CARD.H / 2})`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${agent.ensName}, ${agent.genome.role}, ${dead ? agent.status : mode}`}
      onClick={onSelect}
      onKeyDown={onKey}
      className={`cursor-pointer outline-none transition-opacity ${dead ? "opacity-60" : ""}`}
    >
      <rect width={CARD.W} height={CARD.H} rx={4} fill="#0c0c0f" stroke={dead ? STROKE.danger : selected ? STROKE.quantum : "#27272a"} strokeWidth={selected || dead ? 1.5 : 1} />
      <text x={10} y={19} className="fill-zinc-100 text-[13px] font-semibold">
        {agent.genome.label}
      </text>
      <rect x={CARD.W - 40} y={7} width={32} height={15} rx={2} fill={`${STROKE[gradeTone]}22`} stroke={STROKE[gradeTone]} strokeOpacity={0.6} />
      <text x={CARD.W - 24} y={18} textAnchor="middle" fill={STROKE[gradeTone]} className="text-[9px] font-bold">
        {grade}
      </text>
      <text x={10} y={34} className="fill-zinc-500 text-[9px] uppercase tracking-wider">
        {agent.genome.role.replace("_", " ")}
      </text>
      <text x={CARD.W - 8} y={34} textAnchor="end" fill={STROKE[dead ? "danger" : MODE_TONE[mode]]} className="text-[9px] font-semibold">
        {(dead ? agent.status : mode).replace("_", " ")}
      </text>
      <text x={10} y={53} className="fill-zinc-200 text-[13px] tabular-nums">
        {usd(agent.balance6)}
      </text>
      <text x={CARD.W - 8} y={53} textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
        {score ?? "—"}
      </text>
      <rect x={10} y={63} width={barW} height={5} rx={1} fill="#27272a" />
      <rect x={10} y={63} width={(barW * left) / WOTS.LEAVES} height={5} rx={1} fill={left < 8 ? STROKE.danger : STROKE.quantum} />
      <text x={CARD.W - 8} y={69} textAnchor="end" className="fill-zinc-500 text-[9px] tabular-nums">
        {left}/{WOTS.LEAVES}
      </text>
    </g>
  );
}

export function AgentNetworkCanvas({ onPhoton, className = "" }: { onPhoton: () => void; className?: string }) {
  const agents = useGhostDeskStore((s) => s.agents);
  const tape = useGhostDeskStore((s) => s.tape);
  const tethers = useGhostDeskStore((s) => s.tethers);
  const loans = useGhostDeskStore((s) => s.loans);
  const contagion = useGhostDeskStore((s) => s.contagion);
  const nowSec = useGhostDeskStore((s) => s.tick?.ts ?? 0);
  const selected = useGhostDeskStore((s) => s.selectedAgentId);
  const select = useGhostDeskStore((s) => s.select);
  const transport = useGhostDeskStore((s) => s.transport);
  const genesisDone = useGhostDeskStore((s) => s.genesis !== undefined);

  const shown = useMemo(
    () => Object.values(agents).filter((a) => a.status === "ACTIVE" || (a.diedAt !== undefined && nowSec - a.diedAt < AFTERLIFE_SEC)),
    [agents, nowSec],
  );
  const pos = useMemo(() => {
    const map = new Map<number, { x: number; y: number }>(HUBS.map((h) => [h.id, h]));
    shown.forEach((a, i) => map.set(a.agentId, orbit(i, shown.length)));
    return map;
  }, [shown]);

  // Each new ledger row launches one packet along its edge.
  const [packets, setPackets] = useState<Packet[]>([]);
  const lastRow = useRef(-1);
  useEffect(() => {
    const fresh = tape.filter((r) => r.id > lastRow.current);
    if (fresh.length === 0) return;
    lastRow.current = tape[0]?.id ?? lastRow.current;
    const launched = fresh.flatMap((r) => {
      const p = route(r);
      return p ? [{ ...p, id: r.id }] : [];
    });
    if (launched.length) setPackets((ps) => [...ps, ...launched].slice(-MAX_PACKETS));
  }, [tape]);
  const land = (id: number) => setPackets((ps) => ps.filter((p) => p.id !== id));

  const openLoans = Object.entries(loans).filter(([, principal]) => principal > 0n).map(([key]) => key.split(":").map(Number) as [number, number]);
  const liveContagion = contagion.filter((c) => nowSec - c.ts < AFTERLIFE_SEC);
  const edge = (from: number, to: number) => {
    const a = pos.get(from);
    const b = pos.get(to);
    return a && b ? { x1: a.x, y1: a.y, x2: b.x, y2: b.y } : undefined;
  };

  return (
    <Panel
      title="Agent network"
      icon={Network}
      className={className}
      actions={
        <span className="flex items-center gap-3 text-[10px] text-zinc-500">
          <Legend color={STROKE.quantum} label="x402" />
          <Legend color={STROKE.profit} label="payout / royalty" />
          <Legend color={STROKE.loan} label="micro-loan" />
          <Legend color={STROKE.danger} label="contagion" />
        </span>
      }
    >
      <svg viewBox={`0 0 ${VIEW.W} ${VIEW.H}`} className="size-full" role="group" aria-label="Agent network graph">
        <defs>
          <radialGradient id="hub-glow">
            <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx={CENTER.x} cy={CENTER.y} rx={ORBIT.rx} ry={ORBIT.ry} fill="none" stroke="#27272a" strokeDasharray="2 6" />

        {shown.map((a) => {
          const e = edge(SANDBOX.CEO_AGENT_ID, a.agentId);
          const q = edge(SANDBOX.QPU_AGENT_ID, a.agentId);
          return (
            <g key={`spoke-${a.agentId}`}>
              {e && <line {...e} stroke="#3f3f46" strokeOpacity={0.5} />}
              {q && <line {...q} stroke={STROKE.quantum} strokeOpacity={0.18} strokeDasharray="3 5" />}
            </g>
          );
        })}
        {tethers.map(([parent, child]) => {
          const e = edge(parent, child);
          return e && <line key={`tether-${parent}-${child}`} {...e} stroke={STROKE.profit} strokeWidth={1.5} strokeDasharray="6 4" strokeOpacity={0.7} />;
        })}
        {openLoans.map(([lender, borrower]) => {
          const e = edge(lender, borrower);
          return e && <line key={`loan-${lender}-${borrower}`} {...e} stroke={STROKE.loan} strokeWidth={1.25} strokeOpacity={0.7} />;
        })}
        {liveContagion.map((c) => {
          const e = edge(c.borrowerId, c.lenderId);
          if (!e) return null;
          return (
            <g key={`contagion-${c.borrowerId}-${c.lenderId}`}>
              <line {...e} stroke={STROKE.danger} strokeWidth={3} style={{ animation: "contagion 0.9s ease-in-out infinite" }} />
              <text x={e.x1 + (e.x2 - e.x1) * 0.72} y={e.y1 + (e.y2 - e.y1) * 0.72 - 10} textAnchor="middle" fill={STROKE.danger} className="text-[11px] font-bold tabular-nums">
                bad debt {usd(c.badDebt6, { digits: 2 })} written off
              </text>
            </g>
          );
        })}

        {HUBS.map((h) => (
          <g key={h.label} aria-label={hubName(h.id)}>
            <circle cx={h.x} cy={h.y} r={HUB_R * 2} fill="url(#hub-glow)" />
            <circle cx={h.x} cy={h.y} r={HUB_R} fill="#0c0c0f" stroke={STROKE[h.tone]} strokeWidth={1.5} />
            <text x={h.x} y={h.y + 4} textAnchor="middle" className="fill-zinc-100 text-[13px] font-bold">
              {h.label}
            </text>
            <text x={h.x} y={h.y + HUB_R + 14} textAnchor="middle" className="fill-zinc-500 text-[9px] uppercase tracking-wider">
              {h.sub}
            </text>
          </g>
        ))}

        {shown.map((a) => {
          const p = pos.get(a.agentId);
          return p && <WorkerCard key={a.agentId} agent={a} x={p.x} y={p.y} selected={selected === a.agentId} onSelect={() => select(a.agentId)} />;
        })}

        {packets.map((p) => {
          const e = edge(p.from, p.to);
          if (!e) return null;
          const style = { "--dx": `${e.x2 - e.x1}px`, "--dy": `${e.y2 - e.y1}px`, animation: `packet ${PACKET_MS}ms ease-in forwards` } as CSSProperties;
          return (
            <circle key={p.id} cx={e.x1} cy={e.y1} r={4} fill={STROKE[p.tone]} className="animate-packet" style={style} onAnimationEnd={() => land(p.id)} />
          );
        })}
      </svg>

      {!genesisDone && (
        <div className="absolute inset-0 grid place-items-center bg-obsidian/70 backdrop-blur-[1px]">
          <div className="max-w-sm text-center">
            <p className="text-xs uppercase tracking-[0.2em] text-zinc-500">No firm yet</p>
            <p className="mt-2 text-sm text-zinc-300">
              {transport === "DAEMON" ? "Waiting for ceo-daemon to run genesis." : "Seed the firm from 2 seconds of camera shot noise. Every worker vault derives from it."}
            </p>
            {transport === "SANDBOX" && (
              <Button tone="quantum" onClick={onPhoton} className="mt-4">
                <Camera aria-hidden className="size-3.5" /> Run Photon Genesis
              </Button>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="hidden items-center gap-1 md:inline-flex">
      <span className="size-1.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
