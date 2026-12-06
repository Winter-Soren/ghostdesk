"use client";

import { useEffect, useState } from "react";
import { CaseFile, StatusTag } from "@/components/gd";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

const evidence = [
  { at: "Spawn", text: "The firm hired clone-demo and gave it a fresh vault." },
  { at: "Freeze", text: "The vault detected a replay and froze clone-demo.", hit: true },
  { at: "Recovery", text: "The firm hired clone-demo-g1 with a fresh vault." },
];
const STEP_MS = 1400;

export function CloneAttackDemo({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const complete = step === evidence.length - 1;

  useEffect(() => {
    if (complete) return;
    const timer = window.setTimeout(() => setStep(step + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [step, complete]);

  return (
    <Modal open onClose={onClose} title="Clone attack demo · Simulation">
      <p className="mb-4 text-sm text-zinc-400">A local simulation with its own workers and incident log.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <section aria-label="Demo workers" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-zinc-800 px-3 py-2">
            <span className="gd-mono">clone-demo</span>
            <StatusTag status={step === 0 ? "ACTIVE" : "SUSPENDED"} />
          </div>
          {complete && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-zinc-800 px-3 py-2">
              <span className="gd-mono">clone-demo-g1</span>
              <StatusTag status="ACTIVE" />
            </div>
          )}
        </section>
        <div role="status">
          <CaseFile id="SIM" severity="Simulation" title="Clone replay defense" where="Local demo" evidence={evidence.slice(0, step + 1)} />
        </div>
      </div>
      <footer className="mt-4 flex justify-end gap-2 border-t border-zinc-800 pt-3">
        <Button onClick={() => setStep(0)} disabled={!complete}>Run again</Button>
        <Button tone="quantum" onClick={onClose}>Done</Button>
      </footer>
    </Modal>
  );
}
