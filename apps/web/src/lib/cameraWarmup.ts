import { PHOTON } from "@ghostdesk/shared";

interface Timing {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const mean = (frame: Uint8Array) => frame.reduce((sum, v) => sum + v, 0) / frame.length;

/**
 * Resolves once `sample()` returns a frame brighter than the extractor's floor. A webcam's first
 * frames after play() are blank, and one blank frame fails SP 800-90B's repetition test, so
 * genesis must not sample until the sensor delivers light.
 */
export async function waitForLight(sample: () => Uint8Array, { now, sleep }: Timing): Promise<void> {
  const deadline = now() + PHOTON.CAMERA_WARMUP_MS;
  while (mean(sample()) < PHOTON.MIN_MEAN_BRIGHTNESS) {
    if (now() >= deadline) {
      throw new Error(`the camera sent only black frames for ${PHOTON.CAMERA_WARMUP_MS / 1000} s: check that it is on, uncovered and facing a lit surface`);
    }
    await sleep(PHOTON.CAMERA_WARMUP_POLL_MS);
  }
}
