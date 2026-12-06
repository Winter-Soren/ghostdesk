// One CEO wallet, one nonce sequence. The epoch loop's relays and the control API's spawns and chaos routes send
// from the same key at the same time; two in-flight sends read the same pending nonce and one is refused ("nonce
// too low", seen in the second live demo run). Every send waits for the one before it to be mined.

/** Wraps `fn` so its calls run one at a time, in call order. A failed call rejects only its own caller. */
export function serialized<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  let tail: Promise<unknown> = Promise.resolve();
  return (...args) => {
    const run = tail.then(() => fn(...args));
    // The queue only orders calls; the caller still receives this call's rejection through `run`.
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}
