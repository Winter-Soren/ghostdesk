"use client";
import { deployments } from "@ghostdesk/shared";
import { ScrollText } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { Pill } from "@/components/ui/Pill";
import { hederaDeployment } from "@/lib/env";
import { evmAddressUrl, evmExplorerName, evmTxUrl, hashscanTxUrl } from "@/lib/explorers";
import { clock, usd } from "@/lib/format";
import { hubName, type TapeKind, type TapeRow } from "@/lib/projection";
import { useGhostDeskStore } from "@/store/useGhostDeskStore";
import { KIND_TONE } from "./tones";

/** The on-chain contract a sandbox row would have touched; real addresses from deployments.json. */
const CONTRACT_OF: Partial<Record<TapeKind, keyof typeof deployments.evm.contracts>> = {
  V4_HOOK_BACKRUN: "EntropyRebateHook",
  CLONE_FROZEN: "QAgentMerkleVault",
  GUILLOTINE_FIRED: "QAgentMerkleVault",
  SPAWN: "ERC8004Registries",
};

function ExplorerLink({ href, label }: { href: string | undefined; label: string }) {
  if (!href) return <Pill tone="muted">{label}</Pill>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="whitespace-nowrap rounded-sm border border-zinc-700 px-1 py-px text-[9px] uppercase tracking-wider text-zinc-400 hover:border-quantum hover:text-quantum">
      {label} ↗
    </a>
  );
}

function Explorers({ row, live }: { row: TapeRow; live: boolean }) {
  const contract = CONTRACT_OF[row.kind];
  const address = contract ? deployments.evm.contracts[contract] : null;
  return (
    <span className="flex justify-end gap-1">
      {row.hederaTx && (live ? <ExplorerLink href={hashscanTxUrl(row.hederaTx)} label="HashScan" /> : <SimBadge label="HashScan" />)}
      {row.evmTx && (live ? <ExplorerLink href={evmTxUrl(row.evmTx)} label={evmExplorerName} /> : <SimBadge label={evmExplorerName} />)}
      {!live && address && <ExplorerLink href={evmAddressUrl(address)} label={contract === "EntropyRebateHook" ? "Hook" : contract === "ERC8004Registries" ? "8004" : "Vault"} />}
    </span>
  );
}

const SimBadge = ({ label }: { label: string }) => (
  <span title="sandbox transaction id: simulated, not on chain" className="whitespace-nowrap rounded-sm border border-dashed border-zinc-700 px-1 py-px text-[9px] uppercase tracking-wider text-zinc-600">
    {label} sim
  </span>
);

export function HcsWallStreetTape({ className = "" }: { className?: string }) {
  const tape = useGhostDeskStore((s) => s.tape);
  const agents = useGhostDeskStore((s) => s.agents);
  const live = useGhostDeskStore((s) => s.transport === "DAEMON");
  const name = (id: number | undefined) => (id === undefined ? "firm" : (agents[id]?.ensName ?? hubName(id) ?? `#${id}`));
  const topic = hederaDeployment.hcsTopicId;

  return (
    <Panel
      title="HCS ledger tape"
      icon={ScrollText}
      className={className}
      actions={<span className="text-[10px] text-zinc-500 tabular-nums">{topic ? `topic ${topic}` : "HCS topic pending (M3.11)"} · {tape.length} rows</span>}
    >
      <div className="absolute inset-0 overflow-y-auto">
        {tape.length === 0 ? (
          <p className="grid h-full place-items-center text-xs text-zinc-600">No ledger messages yet. Run Photon Genesis to boot the firm.</p>
        ) : (
          <table className="w-full table-fixed border-collapse text-[11px] tabular-nums">
            <caption className="sr-only">Hedera Consensus Service ledger messages, newest first</caption>
            <thead className="sticky top-0 bg-panel text-[9px] uppercase tracking-wider text-zinc-600">
              <tr className="border-b border-zinc-800/80">
                <th scope="col" className="w-16 px-2 py-1 text-left font-medium">time</th>
                <th scope="col" className="w-36 px-2 py-1 text-left font-medium">event</th>
                <th scope="col" className="px-2 py-1 text-left font-medium">agent</th>
                <th scope="col" className="w-20 px-2 py-1 text-right font-medium">net</th>
                <th scope="col" className="w-14 px-2 py-1 text-right font-medium">S(ρ)</th>
                <th scope="col" className="w-56 px-2 py-1 text-right font-medium">explorer</th>
              </tr>
            </thead>
            <tbody>
              {tape.map((row) => (
                <tr key={row.id} className="border-b border-zinc-900 hover:bg-zinc-900/60">
                  <td className="px-2 py-0.5 text-zinc-600">{clock(row.ts)}</td>
                  <td className="truncate px-2 py-0.5">
                    <Pill tone={KIND_TONE[row.kind]}>{row.kind.replaceAll("_", " ")}</Pill>
                  </td>
                  <td className="truncate px-2 py-0.5 text-zinc-300" title={row.note}>
                    {name(row.agentId)}
                    {row.toAgentId !== undefined && <span className="text-zinc-600"> → {name(row.toAgentId)}</span>}
                    {row.note && <span className="ml-2 text-zinc-600">{row.note}</span>}
                  </td>
                  <td className={`px-2 py-0.5 text-right ${row.pnl6 === undefined || row.pnl6 === 0n ? "text-zinc-600" : row.pnl6 > 0n ? "text-profit" : "text-danger"}`}>
                    {row.pnl6 === undefined ? "" : usd(row.pnl6, { signed: true })}
                  </td>
                  <td className="px-2 py-0.5 text-right text-quantum/80">{row.entropy?.toFixed(3) ?? ""}</td>
                  <td className="px-2 py-0.5">
                    <Explorers row={row} live={live} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Panel>
  );
}
