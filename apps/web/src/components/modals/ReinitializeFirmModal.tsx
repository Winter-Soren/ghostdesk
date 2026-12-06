"use client";

import { useEffect, useState } from "react";
import { createWalletClient, custom, isAddressEqual, type Address } from "viem";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { readResetChallenge, resetWalletProvider } from "@/lib/daemonCommands";
import type { ResetTarget } from "@/store/useGhostDeskStore";

export function ReinitializeFirmModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (target: ResetTarget) => Promise<void> }) {
  const [wallet] = useState(() => {
    const provider = resetWalletProvider();
    return provider && { provider, client: createWalletClient({ transport: custom(provider) }) };
  });
  const [review, setReview] = useState<Awaited<ReturnType<typeof readResetChallenge>>>();
  const [account, setAccount] = useState<Address>();
  const [pending, setPending] = useState<"connect" | "sign">();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let mounted = true;
    const sync = (addresses: readonly Address[]) => { if (mounted) setAccount(addresses[0]); };
    wallet?.provider.on?.("accountsChanged", sync);
    void wallet?.client.getAddresses().then(sync, () => sync([]));
    void readResetChallenge().then(
      (challenge) => { if (mounted) setReview(challenge); },
      (e: unknown) => { if (mounted) setError(e instanceof Error ? e.message : String(e)); },
    );
    return () => {
      mounted = false;
      wallet?.provider.removeListener?.("accountsChanged", sync);
    };
  }, [wallet]);

  const matches = account !== undefined && review !== undefined && isAddressEqual(account, review.operator);
  const run = async (action: "connect" | "sign") => {
    setPending(action);
    setError(undefined);
    try {
      if (action === "connect") {
        if (!wallet) throw new Error("Open Watch Command in a browser with MetaMask installed.");
        const [selected] = await wallet.client.requestAddresses();
        setAccount(selected);
      } else if (matches) {
        await onConfirm({ account, topicId: review.topicId });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(undefined);
    }
  };

  return (
    <Modal open onClose={() => { if (!pending) onClose(); }} title="Reinitialize shared Testnet firm">
      <p className="mb-4 text-sm text-zinc-400">Start a new database and Hedera ledger topic for the shared firm. The previous run is retained.</p>
      <dl className="space-y-3 rounded-sm border border-zinc-800 p-3 text-sm">
        <div>
          <dt className="text-xs text-zinc-400">Expected CEO wallet</dt>
          <dd className="break-all gd-mono">{review?.operator ?? (error ? "Unavailable" : "Loading…")}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">Connected wallet</dt>
          <dd className="break-all gd-mono">{account ?? "No account connected"}</dd>
        </div>
        {review && <div><dt className="text-xs text-zinc-400">Current HCS topic</dt><dd className="gd-mono">{review.topicId}</dd></div>}
      </dl>
      {account && review && !matches && <p className="mt-3 text-sm text-warn" role="status">Switch to the expected CEO account in MetaMask.</p>}
      {error && <p className="mt-3 break-words text-sm text-danger" role="alert">{error}</p>}
      <footer className="mt-4 flex flex-wrap justify-end gap-2 border-t border-zinc-800 pt-3">
        <Button onClick={onClose} disabled={!!pending}>Cancel</Button>
        <Button tone="quantum" onClick={() => void run("connect")} disabled={!!pending || matches}>{pending === "connect" ? "Connecting…" : "Connect MetaMask"}</Button>
        <Button tone="danger" onClick={() => void run("sign")} disabled={!matches || !!pending}>{pending === "sign" ? "Waiting for reset…" : "Confirm and sign"}</Button>
      </footer>
    </Modal>
  );
}
