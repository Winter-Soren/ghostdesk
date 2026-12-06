import { describe, expect, it } from "vitest";
import { serialized } from "../src/serial";

describe("serialized", () => {
  it("runs concurrent calls one at a time, in call order", async () => {
    const log: string[] = [];
    let release: () => void = () => {};
    const send = serialized(async (name: string) => {
      log.push(`start ${name}`);
      if (name === "a") await new Promise<void>((ok) => (release = ok));
      log.push(`end ${name}`);
      return name;
    });
    const a = send("a");
    const b = send("b");
    await Promise.resolve();
    expect(log).toEqual(["start a"]);
    release();
    expect(await Promise.all([a, b])).toEqual(["a", "b"]);
    expect(log).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("rejects only the failed call; the next one still runs", async () => {
    const send = serialized(async (fail: boolean) => {
      if (fail) throw new Error("evm: relay reverted");
      return "mined";
    });
    const failed = send(true);
    const next = send(false);
    await expect(failed).rejects.toThrow("evm: relay reverted");
    expect(await next).toBe("mined");
  });
});
