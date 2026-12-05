"use client";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { PhotonGenesisModal } from "@/components/modals/PhotonGenesisModal";
import { SpawnAgentModal } from "@/components/modals/SpawnAgentModal";
import { startGhostDesk } from "@/lib/ghostDeskClient";
import { useGhostDeskStore } from "@/store/useGhostDeskStore";
import { AgentNetworkCanvas } from "./AgentNetworkCanvas";
import { CommandHeader } from "./CommandHeader";
import { EnsInspectorDrawer } from "./EnsInspectorDrawer";
import { EntropyChartPanel } from "./EntropyChartPanel";
import { HcsWallStreetTape } from "./HcsWallStreetTape";

export function Terminal() {
  const [modal, setModal] = useState<"photon" | "spawn" | undefined>();
  const error = useGhostDeskStore((s) => s.error);
  const fail = useGhostDeskStore((s) => s.fail);
  useEffect(startGhostDesk, []);
  const close = () => setModal(undefined);

  return (
    <div className="flex min-h-screen flex-col gap-1.5 p-1.5 lg:h-screen lg:overflow-hidden">
      <CommandHeader onPhoton={() => setModal("photon")} onSpawn={() => setModal("spawn")} />
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-sm border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs text-danger">
          <AlertTriangle aria-hidden className="size-3.5" />
          {error}
          <button type="button" onClick={() => fail(undefined)} className="ml-auto underline-offset-2 hover:underline">
            dismiss
          </button>
        </div>
      )}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-1.5 lg:grid-cols-[1.45fr_1fr] lg:grid-rows-[1.35fr_1fr]">
        <AgentNetworkCanvas onPhoton={() => setModal("photon")} className="h-[560px] lg:h-auto" />
        <EntropyChartPanel className="h-[420px] lg:h-auto" />
        <HcsWallStreetTape className="h-[420px] lg:h-auto" />
        <EnsInspectorDrawer className="h-[480px] lg:h-auto" />
      </main>
      <PhotonGenesisModal open={modal === "photon"} onClose={close} />
      <SpawnAgentModal open={modal === "spawn"} onClose={close} />
    </div>
  );
}
