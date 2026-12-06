"use client";
import { AgentGenome, STRATEGY_ROLES } from "@ghostdesk/shared";

type StrategyRole = AgentGenome["role"];
import { Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Pending, TxReceipt } from "@/components/ui/TxReceipt";
import { ensName } from "@/lib/format";
import { SANDBOX, usdc6 } from "@/lib/params";
import { useGhostDeskStore, type SpawnResult } from "@/store/useGhostDeskStore";

const ROLE_HINT: Record<StrategyRole, string> = {
  BACKRUN: "v4 hook backruns when flow is clean",
  LENDER: "extends sibling credit lines",
  SIGNAL_SELLER: "sells signals over x402",
  CALM_MM: "makes markets only while ρ is calm",
  COHERENCE_SNIPER: "fires on a wide coherence gap",
  HIGH_BETA: "ignores toxicity, maximum beta",
};

function Slider({ label, hint, value, min, max, step, format, onChange }: { label: string; hint: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <div className="flex justify-between text-[10px] uppercase tracking-wider text-zinc-500">
        <label htmlFor={id}>
          {label} <span className="normal-case tracking-normal text-zinc-600">{hint}</span>
        </label>
        <span className="text-zinc-200 tabular-nums">{format(value)}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-quantum" />
    </div>
  );
}

export function SpawnAgentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const commands = useGhostDeskStore((s) => s.commands);
  const select = useGhostDeskStore((s) => s.select);
  const [label, setLabel] = useState("sniper-1");
  const [role, setRole] = useState<StrategyRole>("COHERENCE_SNIPER");
  const [riskAppetite, setRisk] = useState(0.5);
  const [toxicityThreshold, setToxicity] = useState<number>(SANDBOX.GENOME_DEFAULTS.toxicityThreshold);
  const [maxSlippageBps, setSlippage] = useState<number>(SANDBOX.GENOME_DEFAULTS.maxSlippageBps);
  const [seedUsd, setSeedUsd] = useState(Number(SANDBOX.SEED_USDC6) / 1e6);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [hired, setHired] = useState<SpawnResult>();
  const labelId = useId();
  const labelOk = AgentGenome.shape.label.safeParse(label).success;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!commands || !labelOk) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await commands.spawn({ label, role, riskAppetite, toxicityThreshold, maxSlippageBps, seedUsdc6: usdc6(seedUsd) });
      select(result.agentId);
      // The sandbox is not on chain, so it has no receipt to show.
      if (result.txs.length === 0) onClose();
      else setHired(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setHired(undefined);
    onClose();
  };

  if (hired) {
    return (
      <Modal open={open} onClose={close} title={`Spawned ${ensName(hired.label)}`}>
        <div className="space-y-3">
          <TxReceipt hired={[hired]} />
          <div className="flex justify-end border-t border-zinc-800 pt-3">
            <Button tone="profit" onClick={close}>Done</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title="Spawn agent · parametric genome">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <div>
          <label htmlFor={labelId} className="text-[10px] uppercase tracking-wider text-zinc-500">
            ENS label
          </label>
          <div className="mt-1 flex items-center rounded-sm border border-zinc-800 bg-obsidian focus-within:border-quantum">
            <input
              id={labelId}
              value={label}
              onChange={(e) => setLabel(e.target.value.toLowerCase())}
              aria-invalid={!labelOk}
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-zinc-100 outline-none"
              autoComplete="off"
              spellCheck={false}
            />
            <span className="px-2 text-sm text-zinc-600">{ensName("")}</span>
          </div>
          {!labelOk && <p className="mt-1 text-[11px] text-danger">1–32 characters: a–z, 0–9 and hyphens.</p>}
        </div>

        <fieldset>
          <legend className="text-[10px] uppercase tracking-wider text-zinc-500">Strategy role</legend>
          <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {STRATEGY_ROLES.map((r) => (
              <label key={r} className={`cursor-pointer rounded-sm border px-2 py-1.5 text-[11px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-quantum ${role === r ? "border-quantum bg-quantum/10 text-quantum" : "border-zinc-800 text-zinc-400 hover:border-zinc-600"}`}>
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="sr-only" />
                <span className="block font-semibold">{r.replaceAll("_", " ")}</span>
                <span className="block text-[10px] text-zinc-500">{ROLE_HINT[r]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <Slider label="Bid aggression" hint="riskAppetite" value={riskAppetite} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} onChange={setRisk} />
          <Slider label="Toxicity threshold" hint="MPS 0–100" value={toxicityThreshold} min={0} max={100} step={1} format={String} onChange={setToxicity} />
          <Slider label="Max slippage" hint="bps" value={maxSlippageBps} min={0} max={500} step={5} format={(v) => `${v} bps`} onChange={setSlippage} />
          <Slider label="Seed" hint="USDC from ceo" value={seedUsd} min={0.5} max={5} step={0.5} format={(v) => `$${v.toFixed(2)}`} onChange={setSeedUsd} />
        </div>

        {busy && <Pending text={`Spawning ${ensName(label)}: identity, vault, deposit, ENS name and Hedera account, one transaction at a time. Testnet takes a minute or two; keep this window open.`} />}
        {error && (
          <p role="alert" className="rounded-sm border border-danger/40 bg-danger/10 p-2 text-xs text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between border-t border-zinc-800 pt-3">
          <span className="text-[11px] text-zinc-500">A fresh 64-leaf WOTS+ sub-vault is derived in wasm from the genesis seed.</span>
          <Button type="submit" tone="profit" disabled={!commands || !labelOk || busy}>
            <Plus aria-hidden className="size-3.5" /> Spawn {ensName(labelOk ? label : "…")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
