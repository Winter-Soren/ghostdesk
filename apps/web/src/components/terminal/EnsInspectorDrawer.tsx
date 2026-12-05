"use client";
import { CREDIT, WOTS, X402_ROUTES, deployments } from "@ghostdesk/shared";
import { BadgeCheck, Fingerprint, Skull } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Panel } from "@/components/ui/Panel";
import { Pill } from "@/components/ui/Pill";
import { CEO_API_URL } from "@/lib/env";
import { evmAddressUrl, hashscanAccountUrl } from "@/lib/explorers";
import { gradeOf, short, usd } from "@/lib/format";
import type { AgentView } from "@/lib/projection";
import { verifyMpsAdherence } from "@/lib/wasmBridge";
import { useGhostDeskStore } from "@/store/useGhostDeskStore";
import { GRADE_TONE, MODE_TONE, STATUS_TONE } from "./tones";

const FACTOR_LABEL: Record<keyof typeof CREDIT.WEIGHTS, string> = {
  paymentHistory: "payment history",
  utilization: "utilization",
  historyLength: "history length",
  strategyMix: "counterparty mix",
  recentInquiries: "recent inquiries",
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] items-center gap-2 border-b border-zinc-900 py-1 text-[11px]">
      <dt className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</dt>
      <dd className="min-w-0 truncate text-zinc-300 tabular-nums">{children}</dd>
    </div>
  );
}

function Inspector({ agent }: { agent: AgentView }) {
  const records = useGhostDeskStore((s) => s.ensRecords[agent.agentId]);
  const toxicity = useGhostDeskStore((s) => s.tick?.toxicityScore);
  const live = useGhostDeskStore((s) => s.transport === "DAEMON");
  const [adherent, setAdherent] = useState<boolean>();
  const bid = agent.genome.params.riskAppetite;
  useEffect(() => {
    if (toxicity === undefined) return;
    let current = true;
    void verifyMpsAdherence(toxicity, bid).then((ok) => current && setAdherent(ok), () => current && setAdherent(undefined));
    return () => {
      current = false;
    };
  }, [toxicity, bid]);

  const credit = agent.credit;
  const active = agent.status === "ACTIVE";
  const registry = deployments.evm.contracts.ERC8004Registries;
  const grade = credit ? gradeOf(credit.score) : undefined;

  return (
    <div className="grid gap-x-6 gap-y-3 p-3 xl:grid-cols-2">
      <dl>
        <div className="mb-2 flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-zinc-100">{agent.ensName}</span>
          <Pill tone={STATUS_TONE[agent.status]}>{agent.status.replace("_", " ")}</Pill>
        </div>
        <Row label="ENSIP-25 · 8004">
          <span className="inline-flex items-center gap-1 text-profit">
            <BadgeCheck aria-hidden className="size-3.5" /> agent #{agent.agentId} ↔ name
          </span>
          {registry && (
            <a href={evmAddressUrl(registry)} target="_blank" rel="noreferrer" className="ml-2 text-zinc-500 hover:text-quantum">
              registry ↗
            </a>
          )}
        </Row>
        <Row label="ENSIP-26 x402">{`${CEO_API_URL}${X402_ROUTES.SIGNAL.replace(":label", agent.genome.label)}`}</Row>
        <Row label="ENSIP-26 A2A">{`${CEO_API_URL}/.well-known/agent.json`}</Row>
        <Row label="ENSIP-28/31 rail">
          {agent.hederaAccount ? (live ? <a href={hashscanAccountUrl(agent.hederaAccount)} target="_blank" rel="noreferrer" className="hover:text-quantum">{agent.hederaAccount} ↗</a> : `${agent.hederaAccount} (sim)`) : "—"}
          <span className="ml-2 text-zinc-500">USDC (HTS)</span>
        </Row>
        <Row label="pq-wots-root">
          <span className="text-quantum" title={records?.["pq-wots-root"]}>
            {records ? short(records["pq-wots-root"], 8) : "—"}
          </span>
        </Row>
        <Row label="WOTS+ leaves">
          {WOTS.LEAVES - agent.leavesBurned}/{WOTS.LEAVES} unburned
        </Row>
        <Row label="5s ENSv2 firewall">
          <Pill tone={active ? "profit" : "danger"}>{active ? "ALLOW" : "REVOKED"}</Pill>
        </Row>
        <Row label="balance">{usd(agent.balance6)}</Row>
      </dl>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <span className="text-2xl font-bold text-zinc-100 tabular-nums">{credit?.score ?? "—"}</span>
          {grade && <Pill tone={GRADE_TONE[grade] ?? "muted"}>{grade}</Pill>}
          {credit && <Pill tone="muted">{credit.tier.replace("_", " ")}</Pill>}
          {credit && <Pill tone={MODE_TONE[credit.survivalMode]}>{credit.survivalMode}</Pill>}
        </div>
        {credit ? (
          <ul className="space-y-1.5" aria-label="Credit score factors">
            {(Object.keys(CREDIT.WEIGHTS) as (keyof typeof CREDIT.WEIGHTS)[]).map((k) => (
              <li key={k} className="text-[10px]">
                <div className="flex justify-between text-zinc-500">
                  <span className="uppercase tracking-wider">
                    {FACTOR_LABEL[k]} <span className="text-zinc-700">×{CREDIT.WEIGHTS[k]}</span>
                  </span>
                  <span className="tabular-nums text-zinc-300">{(credit.factors[k] * 100).toFixed(0)}%</span>
                </div>
                <div className="mt-0.5 h-1 rounded-full bg-zinc-800">
                  <div className="h-full rounded-full bg-profit/80" style={{ width: `${credit.factors[k] * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-zinc-600">First credit report at the end of the current epoch.</p>
        )}
        <div className="mt-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-500">
          MPS process adherence
          {adherent === undefined ? <Pill tone="muted">—</Pill> : <Pill tone={adherent ? "profit" : "danger"}>{adherent ? "in band" : "out of band"}</Pill>}
          <span className="normal-case tracking-normal text-zinc-600">bid {bid.toFixed(2)} @ toxicity {toxicity ?? "—"}</span>
        </div>
        {credit && (
          <p className="mt-2 text-[10px] text-zinc-500 tabular-nums">
            credit line {usd(BigInt(credit.outstandingUsdc), { digits: 2 })} / {usd(BigInt(credit.creditLimitUsdc), { digits: 2 })}
          </p>
        )}
      </div>
    </div>
  );
}

function Graveyard({ dead }: { dead: AgentView[] }) {
  const agents = useGhostDeskStore((s) => s.agents);
  const select = useGhostDeskStore((s) => s.select);
  if (dead.length === 0) return <p className="grid h-full place-items-center text-xs text-zinc-600">No worker has been fired yet.</p>;
  return (
    <ul className="divide-y divide-zinc-900">
      {dead.map((a) => {
        const heir = a.replacedBy === undefined ? undefined : agents[a.replacedBy];
        return (
          <li key={a.agentId} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 px-3 py-2 text-[11px]">
            <span className="flex items-center gap-2 truncate text-zinc-300">
              <Skull aria-hidden className="size-3.5 text-danger" />
              {a.ensName}
              <Pill tone="danger">{a.status.replace("_", " ")}</Pill>
            </span>
            <span className="text-right text-zinc-500 tabular-nums">
              swept {usd(a.sweptUsdc6 ?? 0n)} · {a.leavesBurned}/{WOTS.LEAVES} burned
            </span>
            <span className="truncate text-zinc-500">{a.reason}</span>
            {heir && (
              <button type="button" onClick={() => select(heir.agentId)} className="text-right text-profit hover:underline">
                → {heir.genome.label}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function EnsInspectorDrawer({ className = "" }: { className?: string }) {
  const agents = useGhostDeskStore((s) => s.agents);
  const selectedId = useGhostDeskStore((s) => s.selectedAgentId);
  const select = useGhostDeskStore((s) => s.select);
  const [tab, setTab] = useState<"inspector" | "graveyard">("inspector");
  const all = useMemo(() => Object.values(agents), [agents]);
  const active = all.filter((a) => a.status === "ACTIVE");
  const dead = all.filter((a) => a.status !== "ACTIVE").reverse();
  const selected = selectedId === undefined ? undefined : agents[selectedId];

  const tabs = [
    { id: "inspector", label: "Active inspector" },
    { id: "graveyard", label: `Graveyard (${dead.length})` },
  ] as const;

  return (
    <Panel
      title="ENSv2 + ERC-8004"
      icon={Fingerprint}
      className={className}
      actions={
        <div role="tablist" aria-label="Inspector views" className="flex gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`rounded-sm px-2 py-0.5 text-[10px] uppercase tracking-wider ${tab === t.id ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
    >
      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="absolute inset-0 overflow-y-auto">
        {tab === "graveyard" ? (
          <Graveyard dead={dead} />
        ) : (
          <>
            {active.length > 0 && (
              <div className="flex flex-wrap gap-1 border-b border-zinc-800/80 px-3 py-1.5" aria-label="Select a worker">
                {active.map((a) => (
                  <button
                    key={a.agentId}
                    type="button"
                    aria-pressed={a.agentId === selectedId}
                    onClick={() => select(a.agentId)}
                    className={`rounded-sm border px-1.5 py-px text-[10px] ${a.agentId === selectedId ? "border-quantum text-quantum" : "border-zinc-800 text-zinc-500 hover:text-zinc-300"}`}
                  >
                    {a.genome.label}
                  </button>
                ))}
              </div>
            )}
            {selected ? <Inspector agent={selected} /> : <p className="grid h-full place-items-center text-xs text-zinc-600">Select a worker on the graph to inspect its records.</p>}
          </>
        )}
      </div>
    </Panel>
  );
}
