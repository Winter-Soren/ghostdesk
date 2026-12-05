"use client";
import { BUDGET, PROJECT } from "@ghostdesk/shared";
import { Camera, Copy, Fuel, Plus, ShieldAlert, Umbrella, Waves } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Pill";
import { usd } from "@/lib/format";
import { useGhostDeskStore } from "@/store/useGhostDeskStore";

const TRANSPORT = {
  CONNECTING: { tone: "muted", label: "CONNECTING" },
  DAEMON: { tone: "profit", label: "LIVE DAEMON" },
  SANDBOX: { tone: "quantum", label: "WASM SANDBOX" },
} as const;

function Meter({ label, value, share, tone }: { label: string; value: string; share: number; tone: string }) {
  return (
    <div className="flex min-w-36 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
        <span className="text-xs text-zinc-200 tabular-nums">{value}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-zinc-800" role="meter" aria-label={label} aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full ${tone} transition-[width] duration-500`} style={{ width: `${Math.min(100, share * 100)}%` }} />
      </div>
    </div>
  );
}

export function CommandHeader({ onPhoton, onSpawn }: { onPhoton: () => void; onSpawn: () => void }) {
  const transport = useGhostDeskStore((s) => s.transport);
  const commands = useGhostDeskStore((s) => s.commands);
  const budget = useGhostDeskStore((s) => s.budget);
  const agents = useGhostDeskStore((s) => s.agents);
  const genesis = useGhostDeskStore((s) => s.genesis);
  const blocked = useGhostDeskStore((s) => s.hallucinationsBlocked);
  const ilReserve6 = useGhostDeskStore((s) => s.ilReserve6);
  const fail = useGhostDeskStore((s) => s.fail);

  const active = useMemo(() => Object.values(agents).filter((a) => a.status === "ACTIVE"), [agents]);
  const workingCapital6 = active.reduce((sum, a) => sum + a.balance6, 0n);
  const burnShare = budget.spentUsd / BUDGET.EXTERNAL_SPEND_CAP_USD;
  const armed = commands !== undefined && genesis !== undefined;
  const run = (task: (() => Promise<unknown>) | undefined) => () => void task?.().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));

  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-sm border border-zinc-800/80 bg-panel px-3 py-2">
      <div className="flex items-center gap-2.5">
        <span className="text-sm font-bold tracking-tight text-zinc-100">
          ghost<span className="text-quantum">-</span>desk
        </span>
        <Pill tone="muted">*.{PROJECT.ENS_PARENT}</Pill>
        <Pill tone={TRANSPORT[transport].tone}>
          <span className={`size-1.5 rounded-full bg-current ${transport !== "CONNECTING" ? "animate-pulse" : ""}`} />
          {TRANSPORT[transport].label}
        </Pill>
        <Pill tone="profit" className="hidden xl:inline-flex">
          <Fuel aria-hidden className="size-3" />
          Ghost Gas 0 ETH / 0 HBAR
        </Pill>
        <Pill tone={blocked > 0 ? "warn" : "muted"} className="hidden xl:inline-flex">
          <ShieldAlert aria-hidden className="size-3" />
          {blocked} hallucinations blocked
        </Pill>
        {ilReserve6 !== undefined && (
          <Pill tone="quantum" className="hidden xl:inline-flex">
            <Umbrella aria-hidden className="size-3" />
            IL reserve {usd(ilReserve6)}
          </Pill>
        )}
        {budget.mode === "ECO_DEMO" && <Pill tone="warn">ECO / DEMO</Pill>}
      </div>

      <div className="flex flex-1 flex-wrap items-center justify-center gap-6" aria-label={`Hard $${BUDGET.TOTAL_USD.toFixed(2)} budget guardrail`}>
        <span className="hidden text-[10px] uppercase tracking-wider text-zinc-600 2xl:inline">Hard cap ${BUDGET.TOTAL_USD.toFixed(2)}</span>
        <Meter label="Working capital" value={usd(workingCapital6, { digits: 2 })} share={Number(workingCapital6) / 1e6 / BUDGET.TOTAL_USD} tone="bg-profit" />
        <Meter
          label="External burn"
          value={`$${budget.spentUsd.toFixed(2)} / $${BUDGET.EXTERNAL_SPEND_CAP_USD.toFixed(2)}`}
          share={burnShare}
          tone={burnShare >= 1 ? "bg-danger" : burnShare > 0.75 ? "bg-warn" : "bg-quantum"}
        />
        <Meter label="Active fleet" value={`${active.length} / ${BUDGET.MAX_CONCURRENT_WORKERS}`} share={active.length / BUDGET.MAX_CONCURRENT_WORKERS} tone="bg-loan" />
      </div>

      <nav aria-label="Firm controls" className="flex flex-wrap items-center gap-1.5">
        <Button tone="quantum" onClick={onPhoton} disabled={!commands}>
          <Camera aria-hidden className="size-3.5" /> Photon Genesis
        </Button>
        <Button tone="profit" onClick={onSpawn} disabled={!armed || active.length >= BUDGET.MAX_CONCURRENT_WORKERS}>
          <Plus aria-hidden className="size-3.5" /> Spawn Agent
        </Button>
        <Button tone="warn" onClick={run(commands?.injectWhale)} disabled={!armed}>
          <Waves aria-hidden className="size-3.5" /> Inject $50K Toxic Whale
        </Button>
        <Button tone="danger" onClick={run(commands?.cloneAttack)} disabled={!armed || active.length === 0}>
          <Copy aria-hidden className="size-3.5" /> Simulate Clone Attack
        </Button>
      </nav>
    </header>
  );
}
