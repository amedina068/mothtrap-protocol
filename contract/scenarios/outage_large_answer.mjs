import { assertPauseThenRecovery, PAUSE_MS } from "../runner/outage.mjs";

export default {
  name: "outage_large_answer",
  capability: "outage_pause",
  description:
    "The first answer is 202 with a JSON body of 256 KiB that has the list items. An SDK reads 64 KiB at most of an answer, so a larger body is not a valid Mothtrap body (PROTOCOL.md, section 7, \"The limits for an answer\"). The SDK starts an outage pause with no retry. Then the server is back. The driver does the same steps as for outage_recovery.",
  pauseMs: PAUSE_MS,
  faults: [{ status: 202, largeBytes: 256 * 1024 }],
  check(ctx) {
    assertPauseThenRecovery(ctx, 202);
  },
};
