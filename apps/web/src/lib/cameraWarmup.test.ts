import { PHOTON } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { waitForLight } from "./cameraWarmup";

const frame = (value: number) => new Uint8Array(PHOTON.FRAME_PIXELS).fill(value);

/** A fake clock: each sleep advances time, so the test never waits. */
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

describe("waitForLight", () => {
  it("skips the blank frames a camera emits while it warms up", async () => {
    const frames = [frame(0), frame(0), frame(PHOTON.MIN_MEAN_BRIGHTNESS + 20)];
    let i = 0;
    await expect(waitForLight(() => frames[Math.min(i++, frames.length - 1)]!, clock())).resolves.toBeUndefined();
    expect(i).toBe(3);
  });

  it("returns at once when the first frame already has light", async () => {
    let calls = 0;
    await waitForLight(() => (calls++, frame(100)), clock());
    expect(calls).toBe(1);
  });

  it("fails loudly, naming the cause, when the camera never leaves black", async () => {
    await expect(waitForLight(() => frame(0), clock())).rejects.toThrow(/black/i);
  });
});
