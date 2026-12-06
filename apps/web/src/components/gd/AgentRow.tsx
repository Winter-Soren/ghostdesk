"use client";
import { CREDIT } from "@ghostdesk/shared";
import { StatusTag } from "./StatusTag";
import { GRADE_TOKEN, type Status } from "./useTokens";

export interface AgentSummary { id: string; ens: string; role: string; badge: string; grade: string; score: number; status: Status; doing: string }

/** One agent in the roster: score ring, name, role, standing and what it is doing now. Click selects it everywhere. */
export function AgentRow({ agent, selected, onSelect }: { agent: AgentSummary; selected?: boolean | undefined; onSelect?: ((id: string) => void) | undefined }) {
  const share = (agent.score - CREDIT.MIN_SCORE) / (CREDIT.MAX_SCORE - CREDIT.MIN_SCORE);
  const r = 15, c = 2 * Math.PI * r;
  return (
    <button type="button" className={`gd-agent${selected ? " is-selected" : ""}${agent.status === "TERMINATED" ? " is-dead" : ""}`}
      aria-pressed={selected} onClick={() => onSelect?.(agent.id)}>
      <span className="gd-agent__ring" style={{ ["--gd-c" as string]: `var(--${GRADE_TOKEN[agent.grade]})` }}>
        <svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r={r} className="track" /><circle cx="18" cy="18" r={r} className="arc" strokeDasharray={`${c * share} ${c}`} /></svg>
        <span>{agent.grade}</span>
      </span>
      <span className="gd-agent__id"><span className="gd-agent__ens">{agent.ens}</span><span className="gd-agent__role">{agent.badge} · {agent.role} · {agent.score}</span></span>
      <StatusTag status={agent.status} />
      <span className="gd-agent__doing">▸ {agent.doing}</span>
    </button>
  );
}

export function AgentList({ agents, selectedId, onSelect }: { agents: AgentSummary[]; selectedId?: string | undefined; onSelect?: ((id: string) => void) | undefined }) {
  return <div className="gd-agent-list" role="list">{agents.map((a) => <AgentRow key={a.id} agent={a} selected={a.id === selectedId} onSelect={onSelect} />)}</div>;
}
