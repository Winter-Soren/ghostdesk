"use client";

import { Button } from "@blueprintjs/core";
import { Fingerprint, LockKeyhole, ScanFace, UserRound, UserRoundCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ensAppUrl, evmTxUrl, hashscanTopicUrl, hashscanTxUrl } from "@/lib/explorers";
import type { CloneIncident } from "@/lib/watch";
import styles from "./clone-attack.module.css";

const PHASES = ["Worker on duty", "Clone detected", "Vault frozen", "ENS revoked", "Replacement on duty"];
const STEP_MS = 1600;

function Node({ position, icon, name, status }: { position: string; icon: ReactNode; name: string; status: string }) {
  return <div className={`${styles.node} ${position}`}><span className={styles.glyph}>{icon}</span><b>{name}</b><small>{status}</small></div>;
}

export function CloneAttackDemo({ incident, topicId, onClose }: { incident: CloneIncident | undefined; topicId: string | null | undefined; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [verification, setVerification] = useState<"checking" | "verified" | "unavailable">(incident ? "checking" : "verified");
  const last = !incident || incident.successor ? 4 : incident.retired ? 3 : 2;
  const complete = step === last;

  useEffect(() => {
    if (!incident) return;
    let current = true;
    void import("@/lib/cloneReceipt").then(({ verifyCloneReceipt }) => verifyCloneReceipt(incident)).then(
      (verified) => { if (current) setVerification(verified ? "verified" : "unavailable"); },
      () => { if (current) setVerification("unavailable"); },
    );
    return () => { current = false; };
  }, [incident]);

  useEffect(() => {
    if (paused || complete || verification !== "verified") return;
    const timer = window.setTimeout(() => setStep(step + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [step, paused, complete, verification]);

  const worker = incident?.worker ?? "clone-demo";
  const successor = incident?.successor ?? "clone-demo-g1";
  const freezeUrl = incident && evmTxUrl(incident.freezeTx);
  const detail = [
    `${worker} is linked to its vault and ENS identity.`,
    `A duplicate of ${worker} presents a used authorization.`,
    `The vault detects the replay and freezes ${worker}.`,
    `The firm revokes the old ENS identity and retires ${worker}.`,
    `${successor} takes over with a fresh vault.`,
  ][step];

  if (verification !== "verified") {
    return <section className={styles.player} aria-label="Clone attack animation">
      <div className={styles.topbar}><span>Testnet ledger case</span><Button minimal small text="Back to graph" onClick={onClose} /></div>
      <div className={styles.summary} role="status">
        <p>{verification === "checking" ? "Checking the Base Sepolia vault receipt…" : "The reported freeze could not be verified on Base Sepolia."}</p>
        {freezeUrl && <a href={freezeUrl} target="_blank" rel="noreferrer">Inspect on BaseScan ↗</a>}
      </div>
    </section>;
  }

  return (
    <section className={styles.player} aria-label="Clone attack animation">
      <div className={styles.topbar}>
        <span>{incident ? "Testnet vault receipt verified" : "Simulation"}</span>
        <Button minimal small text="Back to graph" onClick={onClose} />
      </div>
      <div className={`gd-graph ${styles.plot}`} data-phase={step} data-frozen={step >= 2} data-revoked={step >= 3} aria-hidden="true">
        <div className={`${styles.trace} ${styles.workerTrace}`} />
        <div className={`${styles.trace} ${styles.ensTrace}`} />
        {step >= 1 && <div className={`${styles.trace} ${styles.cloneTrace}`} />}
        {step === 1 && <div className={styles.packet} />}
        {step === 2 && <div className={styles.freezeWave} />}
        {step >= 4 && <div className={`${styles.trace} ${styles.successorTrace}`} />}
        <Node position={styles.worker!} icon={<UserRound size={20} />} name={worker} status={step >= 3 ? "Retired" : step >= 2 ? "Suspended" : "On duty"} />
        {step >= 1 && <Node position={styles.clone!} icon={<ScanFace size={20} />} name="Clone" status={step >= 2 ? "Blocked" : "Duplicate identity"} />}
        <Node position={styles.vault!} icon={<LockKeyhole size={24} />} name="WOTS+ vault" status={step >= 2 ? "Frozen" : "Active"} />
        <Node position={styles.ens!} icon={<Fingerprint size={20} />} name="ENS identity" status={step >= 3 ? "Revoked" : "Active"} />
        {step >= 4 && <Node position={styles.successor!} icon={<UserRoundCheck size={20} />} name={successor} status="On duty" />}
      </div>
      <div className={styles.summary}>
        <ol className={styles.progress} aria-label="Incident stages">
          {PHASES.slice(0, last + 1).map((phase, i) => <li key={phase} aria-current={i === step ? "step" : undefined} data-passed={i < step}>{phase}</li>)}
        </ol>
        <div className={styles.verdict}>
          <div role="status"><strong>{PHASES[step]}</strong><p>{detail}</p></div>
          <Button outlined small text={complete ? "Replay" : paused ? "Resume" : "Pause"} onClick={() => {
            if (complete) { setStep(0); setPaused(false); }
            else setPaused(!paused);
          }} />
        </div>
        {incident && <div className={styles.receipts}>
          {freezeUrl && <a href={freezeUrl} target="_blank" rel="noreferrer">BaseScan freeze receipt ↗</a>}
          {incident.sweepTx && <a href={hashscanTxUrl(incident.sweepTx)} target="_blank" rel="noreferrer">HashScan sweep receipt ↗</a>}
          {incident.retired && incident.ensName && <a href={ensAppUrl(incident.ensName)} target="_blank" rel="noreferrer">ENS record ↗</a>}
          {topicId && <a href={hashscanTopicUrl(topicId)} target="_blank" rel="noreferrer">HCS topic ↗</a>}
        </div>}
      </div>
    </section>
  );
}
