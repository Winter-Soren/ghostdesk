"use client";
import { PHOTON, type Hex, type PhotonSeed } from "@ghostdesk/shared";
import { Camera, Rocket } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { keccak256 } from "viem";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Pending, TxReceipt } from "@/components/ui/TxReceipt";
import { Pill } from "@/components/ui/Pill";
import { waitForLight } from "@/lib/cameraWarmup";
import { short } from "@/lib/format";
import { SANDBOX } from "@/lib/params";
import { LEAF_EXPIRY_SEC } from "@/lib/sandbox/engine";
import { deriveWorkerVault, extractPhotonSeed, generateLabCmosFallbackFrames } from "@/lib/wasmBridge";
import { useGhostDeskStore, type FleetProgress, type SpawnResult } from "@/store/useGhostDeskStore";

const SIDE = Math.sqrt(PHOTON.FRAME_PIXELS); // 32×32 centre crop, unscaled so shot noise survives
const FRAME_INTERVAL_MS = (PHOTON.GENESIS_SECONDS * 1000) / PHOTON.LAB_FRAMES;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Extracted {
  frames: Uint8Array;
  seed: PhotonSeed;
  vaultRoot: Hex;
  leafExpiry: number;
  extractMs: number;
  vaultMs: number;
  source: "camera" | "lab";
}
type Stage = { kind: "idle" } | { kind: "capturing"; frames: number } | { kind: "extracting" } | { kind: "ready"; result: Extracted } | { kind: "error"; message: string };

/** PHOTON.LAB_FRAMES frames of the green channel at the centre of the camera image. */
async function captureFrames(video: HTMLVideoElement, onFrame: (n: number, soFar: Uint8Array) => void): Promise<Uint8Array> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  try {
    video.srcObject = stream;
    await video.play();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("canvas 2D context unavailable");
    const sx = Math.max(0, (video.videoWidth - SIDE) / 2);
    const sy = Math.max(0, (video.videoHeight - SIDE) / 2);
    const grab = (): Uint8Array => {
      ctx.drawImage(video, sx, sy, SIDE, SIDE, 0, 0, SIDE, SIDE);
      const rgba = ctx.getImageData(0, 0, SIDE, SIDE).data;
      return Uint8Array.from({ length: PHOTON.FRAME_PIXELS }, (_, i) => rgba[4 * i + 1] ?? 0);
    };
    await waitForLight(grab, { now: Date.now, sleep });
    const out = new Uint8Array(PHOTON.LAB_FRAMES * PHOTON.FRAME_PIXELS);
    // A dim scene drops the camera below our sampling rate; reading the same frame twice would fake a stuck pixel.
    const nextFrame = () => new Promise<void>((resolve) => video.requestVideoFrameCallback(() => resolve()));
    for (let f = 0; f < PHOTON.LAB_FRAMES; f++) {
      await nextFrame();
      out.set(grab(), f * PHOTON.FRAME_PIXELS);
      onFrame(f + 1, out.slice(0, (f + 1) * PHOTON.FRAME_PIXELS));
      await sleep(FRAME_INTERVAL_MS);
    }
    return out;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }
}

async function extract(frames: Uint8Array, source: Extracted["source"]): Promise<Extracted> {
  const t0 = performance.now();
  const seed = await extractPhotonSeed(frames);
  const t1 = performance.now();
  const leafExpiry = Math.floor(Date.now() / 1000) + LEAF_EXPIRY_SEC;
  const { root } = await deriveWorkerVault(seed.masterSeed, SANDBOX.CEO_AGENT_ID, SANDBOX.PAYOUT_CAP_USDC6.toString(), leafExpiry);
  return { frames, seed, vaultRoot: root, leafExpiry, extractMs: t1 - t0, vaultMs: performance.now() - t1, source };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "bad" }) {
  return (
    <div className="rounded-sm border border-zinc-800 px-2 py-1.5">
      <div className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={`text-sm font-semibold tabular-nums ${tone === "bad" ? "text-danger" : tone === "ok" ? "text-profit" : "text-zinc-100"}`}>{value}</div>
    </div>
  );
}

function Histogram({ bins }: { bins: number[] }) {
  const max = Math.max(1, ...bins);
  return (
    <div className="flex h-20 items-end gap-0.5" role="img" aria-label="16-bin green-channel histogram">
      {bins.map((count, i) => (
        <div key={i} className="flex-1 rounded-t-[1px] bg-quantum/70" style={{ height: `${(count / max) * 100}%` }} title={`bin ${i}: ${count}`} />
      ))}
    </div>
  );
}

export function PhotonGenesisModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const commands = useGhostDeskStore((s) => s.commands);
  const booted = useGhostDeskStore((s) => s.genesis !== undefined);
  const fail = useGhostDeskStore((s) => s.fail);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [booting, setBooting] = useState(false);
  const [progress, setProgress] = useState<FleetProgress>();
  const [hired, setHired] = useState<SpawnResult[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  // Real wasm readings of the lab sample fill the stat boxes until a capture replaces them; they never enable Initialize.
  const liveBusy = useRef(false);
  const [preview, setPreview] = useState<Extracted>();
  useEffect(() => {
    if (!open) return setStage({ kind: "idle" });
    if (preview) return;
    void generateLabCmosFallbackFrames().then((f) => extract(f, "lab")).then(setPreview, () => undefined);
  }, [open, preview]);

  const run = async (frames: () => Promise<Uint8Array>, source: Extracted["source"]) => {
    try {
      const raw = await frames();
      setStage({ kind: "extracting" });
      setStage({ kind: "ready", result: await extract(raw, source) });
    } catch (e) {
      // A camera that is denied, missing or fails the entropy health tests (macOS denoising repeats pixels) falls back to the lab sample.
      if (source === "camera") return run(generateLabCmosFallbackFrames, "lab");
      setStage({ kind: "error", message: message(e) });
    }
  };
  const startCamera = () => {
    const el = video.current;
    if (!el) return;
    setStage({ kind: "capturing", frames: 0 });
    const onFrame = (frames: number, soFar: Uint8Array) => {
      setStage({ kind: "capturing", frames });
      // Re-measure the frames so far so the stat boxes move with the camera; early windows may fail the health tests, so skip those.
      if (liveBusy.current) return;
      liveBusy.current = true;
      extract(soFar, "camera").then(setPreview, () => undefined).finally(() => (liveBusy.current = false));
    };
    void run(() => captureFrames(el, onFrame), "camera");
  };
  const boot = async (result: Extracted) => {
    if (!commands) return;
    setBooting(true);
    try {
      const fleet = await commands.genesis(result.frames, result.seed, result.leafExpiry, setProgress);
      // The sandbox is not on chain, so it has no receipt to show.
      if (fleet.length === 0) onClose();
      else setHired(fleet);
    } catch (e) {
      fail(message(e));
    } finally {
      setBooting(false);
      setProgress(undefined);
    }
  };
  const skipToDemo = async () => {
    try {
      await boot(await extract(await generateLabCmosFallbackFrames(), "lab"));
    } catch (e) {
      setStage({ kind: "error", message: message(e) });
    }
  };

  const busy = stage.kind === "capturing" || stage.kind === "extracting" || booting;
  const r = stage.kind === "ready" ? stage.result : undefined;
  const shown = r ?? preview;
  const saturated = shown && (shown.seed.meanBrightness < PHOTON.MIN_MEAN_BRIGHTNESS || shown.seed.meanBrightness > PHOTON.MAX_MEAN_BRIGHTNESS);

  if (hired.length > 0) {
    const close = () => {
      setHired([]);
      onClose();
    };
    return (
      <Modal open={open} onClose={close} title="Firm initialised · opening fleet on chain">
        <div className="space-y-3">
          <TxReceipt hired={hired} />
          <div className="flex justify-end border-t border-zinc-800 pt-3">
            <Button tone="profit" onClick={close}>Done</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title="Photon Genesis · CMOS shot noise → Toeplitz → WOTS+">
      <div className="grid gap-4 md:grid-cols-[200px_1fr]">
        <div className="space-y-2">
          <div className="relative aspect-square overflow-hidden rounded-sm border border-zinc-800 bg-black">
            <video ref={video} muted playsInline className="size-full object-cover opacity-80" aria-label="Camera preview" />
            <div className="pointer-events-none absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 border border-quantum" aria-hidden />
            {stage.kind === "capturing" && (
              <span className="absolute bottom-1 left-1 text-[10px] text-quantum tabular-nums">
                frame {stage.frames}/{PHOTON.LAB_FRAMES}
              </span>
            )}
          </div>
          <Button tone="quantum" onClick={startCamera} disabled={busy} className="w-full justify-center">
            <Camera aria-hidden className="size-3.5" /> Capture {PHOTON.GENESIS_SECONDS}s
          </Button>
        </div>

        <div className="min-w-0 space-y-3">
          {stage.kind === "idle" && (
            <p className="text-xs leading-relaxed text-zinc-400">
              Point the camera at a dim, evenly lit surface. {PHOTON.LAB_FRAMES} frames of the centre {SIDE}×{SIDE} green channel feed the Rust Toeplitz extractor
              ({PHOTON.TOEPLITZ_ROWS}×{PHOTON.TOEPLITZ_COLS} over GF(2)), which refuses input below {PHOTON.MIN_ENTROPY_BITS} bits of min-entropy.
            </p>
          )}
          {stage.kind === "extracting" && <p className="text-xs text-quantum">Extracting in wasm…</p>}
          {stage.kind === "error" && (
            <p role="alert" className="rounded-sm border border-danger/40 bg-danger/10 p-2 text-xs text-danger">
              {stage.message}
            </p>
          )}
          {shown && (
            <>
              <Histogram bins={shown.seed.histogram} />
              <div className="grid grid-cols-3 gap-1.5">
                <Stat label="Fano σ²/μ" value={shown.seed.fanoFactor.toFixed(3)} />
                <Stat label="H∞ min-entropy" value={`${shown.seed.minEntropyBits.toFixed(0)} bits`} tone={shown.seed.minEntropyBits >= PHOTON.MIN_ENTROPY_BITS ? "ok" : "bad"} />
                <Stat label="Saturation" value={saturated ? "clipped" : `μ ${shown.seed.meanBrightness.toFixed(1)} ok`} tone={saturated ? "bad" : "ok"} />
                <Stat label="Frames" value={`${shown.seed.frameCount}`} />
                <Stat label="Extract" value={`${shown.extractMs.toFixed(1)} ms`} />
                <Stat label="64-leaf vault" value={`${shown.vaultMs.toFixed(1)} ms`} />
              </div>
              <dl className="space-y-1 text-[11px]">
                <div className="flex gap-2">
                  <dt className="w-28 shrink-0 text-zinc-500">masterSeed</dt>
                  {/* AGENTS.md §3.3: key material never reaches the screen; show a one-way fingerprint. */}
                  <dd className="truncate tabular-nums text-zinc-400">
                    redacted · keccak {short(keccak256(shown.seed.masterSeed), 6)}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-28 shrink-0 text-zinc-500">CEO WOTS+ root</dt>
                  <dd className="truncate tabular-nums text-quantum" title={shown.vaultRoot}>
                    {short(shown.vaultRoot, 10)}
                  </dd>
                </div>
              </dl>
              <Pill tone="quantum">{shown.source === "camera" ? "Camera capture" : "Lab sample"} · {shown.seed.frameCount} frames</Pill>
            </>
          )}
        </div>
      </div>

      {booting && (
        <div className="mt-4">
          <Pending text={progress ? `Hiring ${progress.label} (${progress.done + 1} of ${progress.total}): identity, vault, deposit, ENS name and Hedera account. About a minute each on testnet.` : "Registering the CEO's WOTS+ root…"} />
        </div>
      )}
      <footer className="mt-4 flex items-center gap-3 border-t border-zinc-800 pt-3">
        {booted ? (
          <span className="text-xs text-zinc-500">The firm is already running.</span>
        ) : (
          <button type="button" onClick={() => void skipToDemo()} disabled={busy || !commands} className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-300 hover:underline disabled:opacity-40">
            Skip to active demo
          </button>
        )}
        <Button tone="profit" onClick={() => r && void boot(r)} disabled={!r || booted || busy || !commands || saturated === true} className="ml-auto">
          <Rocket aria-hidden className="size-3.5" /> Initialize firm & spawn initial fleet
        </Button>
      </footer>
    </Modal>
  );
}
