import { assertPauseThenRecovery, PAUSE_MS } from "../runner/outage.mjs";

export default {
  name: "outage_html_answer",
  capability: "outage_pause",
  description:
    "A proxy answers 200 with an HTML page, for example a maintenance page. The body is not a Mothtrap body, so the SDK starts an outage pause with no retry (PROTOCOL.md, section 7, \"The outage pause\"). Then the server is back. The driver does the same steps as for outage_recovery.",
  pauseMs: PAUSE_MS,
  faults: [{ html: true }],
  check(ctx) {
    assertPauseThenRecovery(ctx, 200);
  },
};
