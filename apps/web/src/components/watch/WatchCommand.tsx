"use client";
// The Watch Command view: the design system's standard grid, every panel fed from the WsEvent projection.
import { Button, Callout, HTMLTable, Tag } from "@blueprintjs/core";
import { BUDGET, PROJECT, QUANTUM, WOTS, X402_ROUTES, deployments } from "@ghostdesk/shared";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { PhotonGenesisModal } from "@/components/modals/PhotonGenesisModal";
import { ReinitializeFirmModal } from "@/components/modals/ReinitializeFirmModal";
import { SpawnAgentModal } from "@/components/modals/SpawnAgentModal";
import { AgentList, CaseFile, CommandHeader, DirectiveFeed, GradeTag, Panel, PolicyChecklist, PropertyList, ReasoningFeed, StatusTag, Workspace } from "@/components/gd";
import type { PolicyCheck } from "@/components/gd/PolicyChecklist";
import { hederaDeployment } from "@/lib/env";
import { startGhostDesk } from "@/lib/ghostDeskClient";
import { splitLinks } from "@/lib/linkify";
import { ensAppUrl, ensFleetResolverUrl, evmAddressUrl, hashscanTopicUrl, evmExplorerName, evmTxUrl, hashscanAccountUrl, hashscanTxUrl } from "@/lib/explorers";
import { clock, short, usd } from "@/lib/format";
import type { AgentView, TapeRow } from "@/lib/projection";
import { verifyMpsAdherence } from "@/lib/wasmBridge";
import {
  agentKey, agentLog, behaviour, cloneIncident, describe, directives, graph, latestCase, nameOf, policyChecks, radarFactors, records, roleName, standing, summaries, timeline, TIMELINE_MIN, type CloneIncident,
} from "@/lib/watch";
import { useGhostDeskStore, type ResetTarget } from "@/store/useGhostDeskStore";
import { CloneAttackDemo } from "./CloneAttackDemo";

// Canvas libraries need `window`: load them in the browser only, at a fixed height so nothing jumps.
const LinkChart = dynamic(() => import("@/components/gd/LinkChart").then((m) => m.LinkChart), { ssr: false });
const ActivityTimeline = dynamic(() => import("@/components/gd/ActivityTimeline").then((m) => m.ActivityTimeline), { ssr: false });
const BehaviourMatrix = dynamic(() => import("@/components/gd/BehaviourMatrix").then((m) => m.BehaviourMatrix), { ssr: false });
const CreditRadar = dynamic(() => import("@/components/gd/CreditRadar").then((m) => m.CreditRadar), { ssr: false });
const AgentTable = dynamic(() => import("@/components/gd/AgentTable").then((m) => m.AgentTable), { ssr: false });

const GRID = {
  columns: "320px minmax(0,1fr) 380px",
  rows: "auto 500px 340px 300px 260px 320px",
  areas: ["head head head", "agents graph dossier", "case timeline feed", "directives matrix props", "table table table", "ledger ledger ledger"],
};
const TRANSPORT = { CONNECTING: "Connecting", DAEMON: "Live daemon", SANDBOX: "WASM sandbox · SIM" } as const;
const area = (name: string) => ({ gridArea: name, minHeight: 0 });
const Empty = ({ children }: { children: string }) => <p className="gd-empty">{children}</p>;

export function WatchCommand() {
  const p = useGhostDeskStore();
  const [modal, setModal] = useState<"photon" | "spawn" | "reinitialize" | undefined>();
  const [playback, setPlayback] = useState<{ incident: CloneIncident | undefined; topicId: string | null | undefined; run: number }>();
  const graphPanel = useRef<HTMLDivElement>(null);
  const [resettingTopic, setResettingTopic] = useState<string>();
  useEffect(startGhostDesk, []);

  const live = p.transport === "DAEMON";
  const topicId = p.ledgerTopicId ?? hederaDeployment.hcsTopicId;
  const agents = Object.values(p.agents);
  const selected = p.selectedAgentId === undefined ? undefined : p.agents[p.selectedAgentId];
  const selectKey = (key: string) => key.startsWith("a") && p.select(Number(key.slice(1)));
  const counts = { ACTIVE: 0, REVIEW: 0, SUSPENDED: 0, TERMINATED: 0 };
  for (const a of agents) counts[standing(a)] += 1;
  const active = agents.filter((a) => a.status === "ACTIVE").length;
  const resetting = resettingTopic !== undefined && (p.ledgerTopicId === undefined || p.ledgerTopicId === resettingTopic);
  const armed = p.commands !== undefined && p.genesis !== undefined && !resetting;
  const run = (task: (() => Promise<unknown>) | undefined) => () => void task?.().catch((e: unknown) => p.fail(e instanceof Error ? e.message : String(e)));
  const playClone = (incident?: CloneIncident) => {
    setPlayback((prev) => ({ incident, topicId, run: (prev?.run ?? 0) + 1 }));
    graphPanel.current?.scrollIntoView({ block: "nearest" });
  };
  const reinitialize = async (target: ResetTarget) => {
    const restart = p.commands?.reinitialize;
    if (!restart || p.ledgerTopicId !== target.topicId) throw new Error("The firm changed. Reopen this modal to review the current run.");
    setResettingTopic(target.topicId);
    p.fail(undefined);
    try {
      await restart(target);
      setModal(undefined);
    } catch (error) {
      setResettingTopic(undefined);
      throw error;
    }
  };

  const view = useMemo(() => ({
    summaries: summaries(p), records: records(p), graph: graph(p, topicId), timeline: timeline(p),
    directives: directives(p), behaviour: behaviour(p), kase: latestCase(p), clone: live ? cloneIncident(p) : undefined,
  }), [p.agents, p.tape, p.loans, p.tethers, p.tick, topicId, live]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Workspace {...GRID}>
        <div style={area("head")}>
          <CommandHeader
            title="Watch command"
            subtitle={<>{live ? <Link href={ensAppUrl(`ceo.${PROJECT.ENS_PARENT}`)}>{`ceo.${PROJECT.ENS_PARENT}`}</Link> : `ceo.${PROJECT.ENS_PARENT}`} · <span className={live ? "gd-live" : undefined}>{TRANSPORT[p.transport]}</span>{p.budget.mode === "ECO_DEMO" ? " · Eco/Demo mode" : ""}</>}
            entropy={p.tick?.report.entropy}
            ln4={QUANTUM.MAX_ENTROPY}
            kpis={[
              { label: "On duty", value: String(counts.ACTIVE), token: "status-duty" },
              { label: "Under review", value: String(counts.REVIEW), token: "status-review" },
              { label: "Suspended", value: String(counts.SUSPENDED), token: "status-suspended" },
              { label: "Terminated", value: String(counts.TERMINATED), token: "status-terminated" },
              { label: "Fleet burn", value: `$${p.budget.spentUsd.toFixed(2)}`, suffix: ` /${BUDGET.EXTERNAL_SPEND_CAP_USD.toFixed(2)}` },
              { label: "Blocked", value: String(p.hallucinationsBlocked) },
              ...(p.ilReserve6 === undefined ? [] : [{ label: "IL reserve", value: usd(p.ilReserve6, { digits: 2 }) }]),
            ]}
            actions={<>
              <Button intent="primary" text="Photon Genesis" onClick={() => setModal("photon")} disabled={!p.commands || resetting} />
              <Button text="Spawn agent" onClick={() => setModal("spawn")} disabled={!armed || active >= BUDGET.MAX_CONCURRENT_WORKERS} />
              <Button intent="warning" text="Whale shock" onClick={run(p.commands?.injectWhale)} disabled={!armed} />
              <Button intent="warning" text="Clone attack" onClick={() => playClone()} disabled={!armed} />
              {p.canReinitialize && <Button intent="danger" outlined text={resetting ? "Restarting firm…" : "Reinitialize firm"} loading={resetting} onClick={() => setModal("reinitialize")} />}
            </>}
          />
          {p.error && (
            <Callout intent="danger" compact className="gd-alert" role="alert">
              {splitLinks(p.error).map((part, i) => (part.href ? <a key={i} href={part.href} target="_blank" rel="noreferrer">{part.text} ↗</a> : part.text))} <Button minimal small text="Dismiss" onClick={() => p.fail(undefined)} />
            </Callout>
          )}
        </div>

        <div style={area("agents")}>
          <Panel title="Agents" subtitle={`${agents.length} objects`} padded={false} fill>
            {agents.length ? <AgentList agents={view.summaries} selectedId={selected && agentKey(selected.agentId)} onSelect={selectKey} />
              : <Empty>No agents yet. Run Photon Genesis, then spawn the fleet.</Empty>}
          </Panel>
        </div>

        <div style={area("graph")} ref={graphPanel}>
          <Panel title="Link analysis" subtitle="supervision, payments, loans" padded={false} fill
            actions={view.clone && <Button small minimal text="Replay Testnet case" disabled={!armed} onClick={() => playClone(view.clone)} />}>
            {armed && playback && playback.topicId === topicId ? (
              <CloneAttackDemo key={playback.run} incident={playback.incident} topicId={topicId} onClose={() => setPlayback(undefined)} />
            ) : (
              <LinkChart objects={view.graph.objects} links={view.graph.links} selectedId={selected && agentKey(selected.agentId)} onSelect={selectKey} height="100%" layout="concentric" />
            )}
          </Panel>
        </div>

        <div style={area("dossier")}>
          <Panel title="Dossier" subtitle={selected ? `${selected.genome.label} · GD-${selected.agentId}` : "no agent selected"} fill>
            {selected ? <Dossier agent={selected} /> : <Empty>Select an agent.</Empty>}
          </Panel>
        </div>

        <div style={area("case")}>
          <Panel title={view.kase ? `Case ${view.kase.id}` : "Cases"} subtitle={view.kase ? "opened by the firm" : "none open"} fill>
            {view.kase ? <CaseFile id={view.kase.id} title={view.kase.title} where={view.kase.where} evidence={view.kase.evidence} />
              : <Empty>No incidents. Clone replays, defaults and guillotines open a case here.</Empty>}
          </Panel>
        </div>

        <div style={area("timeline")}>
          <Panel title="Timeline" subtitle={`last ${TIMELINE_MIN} min`} fill>
            {view.timeline.lanes.length ? <ActivityTimeline {...view.timeline} from={-TIMELINE_MIN} to={0} height="100%" /> : <Empty>Nothing on the ledger in the last ten minutes.</Empty>}
          </Panel>
        </div>

        <div style={area("feed")}>
          <Panel title="Agent log" subtitle={selected ? `${selected.genome.label} · from HCS` : "—"} fill>
            {selected ? <ReasoningFeed thoughts={agentLog(p, selected.agentId)} label="Ledger trace" height="fill" /> : <Empty>Select an agent.</Empty>}
          </Panel>
        </div>

        <div style={area("directives")}>
          <Panel title="Directives" subtitle="CEO and agents" fill>
            {view.directives.length ? <DirectiveFeed items={view.directives} /> : <Empty>The CEO has not spoken yet.</Empty>}
          </Panel>
        </div>

        <div style={area("matrix")}>
          <Panel title="Behaviour" subtitle="agents × epochs" fill>
            {agents.length ? <BehaviourMatrix {...view.behaviour} height="100%" /> : <Empty>No epochs yet.</Empty>}
          </Panel>
        </div>

        <div style={area("props")}>
          <Panel title="Properties" subtitle={selected?.ensName ?? "—"} fill>
            {selected ? <Properties agent={selected} live={live} /> : <Empty>Select an agent.</Empty>}
          </Panel>
        </div>

        <div style={area("table")}>
          <Panel title="Fleet" subtitle="sort by any column" padded={false} fill>
            {agents.length ? <AgentTable agents={view.records} selectedId={selected && agentKey(selected.agentId)} onSelect={selectKey} height={228} /> : <Empty>The fleet is empty.</Empty>}
          </Panel>
        </div>

        <div style={area("ledger")}>
          <Panel title="HCS ledger" subtitle={`${topicId ? `topic ${topicId}` : "topic pending"} · ${p.tape.length} rows${live ? "" : " · SIM"}`} actions={live && topicId ? <Link href={hashscanTopicUrl(topicId)}>HashScan</Link> : undefined} padded={false} fill>
            {p.tape.length ? <Ledger rows={p.tape} live={live} /> : <Empty>No ledger messages yet.</Empty>}
          </Panel>
        </div>
      </Workspace>
      <PhotonGenesisModal open={modal === "photon"} onClose={() => setModal(undefined)} />
      <SpawnAgentModal open={modal === "spawn"} onClose={() => setModal(undefined)} />
      {modal === "reinitialize" && <ReinitializeFirmModal onClose={() => setModal(undefined)} onConfirm={reinitialize} />}
    </>
  );
}

function Dossier({ agent }: { agent: AgentView }) {
  const toxicity = useGhostDeskStore((s) => s.tick?.toxicityScore);
  const [adherent, setAdherent] = useState<boolean>();
  const bid = agent.genome.params.riskAppetite;
  useEffect(() => {
    if (toxicity === undefined) return;
    let current = true;
    void verifyMpsAdherence(toxicity, bid).then((ok) => current && setAdherent(ok), () => current && setAdherent(undefined));
    return () => { current = false; };
  }, [toxicity, bid]);
  const factors = radarFactors(agent);
  const mps: PolicyCheck = { name: "MPS band", result: adherent === undefined ? "warn" : adherent ? "ok" : "fail", value: `bid ${bid.toFixed(2)} @ toxicity ${toxicity ?? "—"}` };
  return (
    <>
      {factors ? <CreditRadar factors={factors} grade={agent.credit!.tier} height={190} /> : <Empty>First credit report at the end of this epoch.</Empty>}
      <PolicyChecklist checks={[...policyChecks(agent), mps]} />
    </>
  );
}

function Link({ href, children }: { href: string | undefined; children: string }) {
  return href ? <a href={href} target="_blank" rel="noreferrer">{children} ↗</a> : <>{children}</>;
}

function Properties({ agent, live }: { agent: AgentView; live: boolean }) {
  const records = useGhostDeskStore((s) => s.ensRecords[agent.agentId]);
  const registry = deployments.evm.contracts.ERC8004Registries;
  const vaultContract = deployments.evm.contracts.QAgentMerkleVault;
  const c = agent.credit;
  return (
    <PropertyList groups={[
      { title: "Identity", rows: [
        ["Standing", <StatusTag key="s" status={standing(agent)} />],
        ["ENS", live ? <Link href={ensAppUrl(agent.ensName)}>{agent.ensName}</Link> : `${agent.ensName} (SIM)`],
        ["ERC-8004", registry ? <Link href={evmAddressUrl(registry)}>{`agent #${agent.agentId}`}</Link> : `agent #${agent.agentId}`],
        ["Role", `${roleName(agent.genome.role)} · gen ${agent.genome.generation}`],
        ["Hedera", agent.hederaAccount ? (live ? <Link href={hashscanAccountUrl(agent.hederaAccount)}>{agent.hederaAccount}</Link> : `${agent.hederaAccount} (SIM)`) : "—"],
        ["x402", X402_ROUTES.SIGNAL.replace(":label", agent.genome.label)],
      ] },
      { title: "Credit", rows: [
        ["Grade", c ? <GradeTag key="g" grade={c.tier} score={c.score} /> : "not scored yet"],
        ["Credit line", c ? `${usd(BigInt(c.outstandingUsdc), { digits: 2 })} / ${usd(BigInt(c.creditLimitUsdc), { digits: 2 })}` : "—"],
        ["Survival", c?.survivalMode.toLowerCase().replace("_", " ") ?? "—"],
      ] },
      { title: "Vault", rows: [
        ["Balance", live && vaultContract ? <Link href={evmAddressUrl(vaultContract)}>{usd(agent.balance6)}</Link> : usd(agent.balance6)],
        ["WOTS+ leaves", `${WOTS.LEAVES - agent.leavesBurned} of ${WOTS.LEAVES} unburned`],
        ["pq-wots-root", records ? (live ? <Link href={ensFleetResolverUrl}>{short(records["pq-wots-root"], 8)}</Link> : short(records["pq-wots-root"], 8)) : "—"],
        ...(agent.sweptUsdc6 === undefined ? [] : [["Swept to CEO", usd(agent.sweptUsdc6)] as [string, string]]),
      ] },
    ]} />
  );
}

function Ledger({ rows, live }: { rows: TapeRow[]; live: boolean }) {
  const name = nameOf(useGhostDeskStore.getState());
  const sim = (label: string) => <Tag minimal title="sandbox id: simulated, not on chain">{label} SIM</Tag>;
  return (
    <HTMLTable compact className="gd-ledger">
      <thead><tr><th>Time</th><th>Event</th><th>What happened</th><th className="is-num">Net</th><th className="is-num">S(ρ)</th><th>Evidence</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="gd-mono gd-muted">{clock(r.ts)}</td>
            <td className="gd-mono">{r.kind.replaceAll("_", " ").toLowerCase()}</td>
            <td><b>{name(r.agentId)}</b> {describe(r, name)}</td>
            <td className={`gd-mono is-num${r.pnl6 === undefined || r.pnl6 === 0n ? "" : r.pnl6 > 0n ? " is-up" : " is-down"}`}>{r.pnl6 === undefined ? "" : usd(r.pnl6, { signed: true })}</td>
            <td className="gd-mono is-num gd-muted">{r.entropy?.toFixed(3) ?? ""}</td>
            <td className="gd-evidence-links">
              {r.hederaTx && (live ? <Link href={hashscanTxUrl(r.hederaTx)}>HashScan</Link> : sim("HashScan"))}
              {r.evmTx && (live ? <Link href={evmTxUrl(r.evmTx)}>{evmExplorerName}</Link> : sim(evmExplorerName))}
            </td>
          </tr>
        ))}
      </tbody>
    </HTMLTable>
  );
}
