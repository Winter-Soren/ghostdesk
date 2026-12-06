import { expect, it } from "vitest";
import { useGhostDeskStore } from "./useGhostDeskStore";

it("clears optional projections from the previous firm and can receive new events", () => {
  const { dispatch, setLedgerTopic, reset } = useGhostDeskStore.getState();
  const genesis = { type: "PHOTON_GENESIS", fanoFactor: 1, minEntropyBits: 500, vaultRoot: "0x12" } as const;
  setLedgerTopic("0.0.500", true);
  dispatch(genesis);
  dispatch({ type: "IL_RESERVE", ts: 1, reserveUsdc: "10" });
  expect(useGhostDeskStore.getState().genesis).toBeDefined();

  reset();

  const fresh = useGhostDeskStore.getState();
  expect(fresh.genesis).toBeUndefined();
  expect(fresh.ilReserve6).toBeUndefined();
  expect(fresh.ledgerTopicId).toBeUndefined();
  expect(fresh.tape).toEqual([]);
  fresh.dispatch(genesis);
  expect(useGhostDeskStore.getState().genesis).toBeDefined();
});
