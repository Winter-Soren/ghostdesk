import { Spinner } from "@blueprintjs/core";
import { ensName, short } from "@/lib/format";
import { txRefUrl } from "@/lib/explorers";
import type { SpawnResult } from "@/store/useGhostDeskStore";

/** A working indicator that screen readers announce; `text` says what is happening and how long it takes. */
export function Pending({ text }: { text: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-sm border border-zinc-800 p-2 text-xs text-zinc-300">
      <Spinner size={16} />
      <span>{text}</span>
    </div>
  );
}

/** Every on-chain step of the hires, each linked to the explorer of the chain it ran on. */
export function TxReceipt({ hired }: { hired: SpawnResult[] }) {
  return (
    <div className="space-y-2" aria-label="On-chain receipt">
      {hired.map((h) => (
        <div key={h.agentId} className="rounded-sm border border-zinc-800 p-2">
          <div className="text-xs font-semibold text-zinc-100">
            {ensName(h.label)} <span className="font-normal text-zinc-500">· agent #{h.agentId}</span>
          </div>
          <ul className="mt-1 space-y-0.5 text-[11px]">
            {h.txs.map((t) => (
              <li key={`${t.step}-${t.ref}`} className="flex gap-2">
                <span className="w-36 shrink-0 text-zinc-500">{t.step}</span>
                <TxLink url={txRefUrl(t)} text={short(t.ref, 8)} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function TxLink({ url, text }: { url: string | undefined; text: string }) {
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="tabular-nums text-quantum underline-offset-2 hover:underline">
      {text} ↗
    </a>
  ) : (
    <span className="tabular-nums text-zinc-400">{text}</span>
  );
}
