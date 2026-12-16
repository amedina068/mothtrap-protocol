import assert from "node:assert/strict";

export default {
  name: "sdk_never_throws",
  description:
    "With the server down, a slow server (10 s) and a server that answers HTML, the app works. Each case ends in less than the timeout plus 100 ms.",
  faults: [{ delayMs: 10_000 }, { html: true }],
  timeoutMs: 60_000,
  settleMs: 500,
  check(ctx) {
    const cases = ctx.output.cases ?? [];
    assert.deepEqual(
      cases.map((entry) => entry.name).sort(),
      ["down", "html", "slow"],
    );
    for (const entry of cases) {
      assert.equal(entry.ok, true, `the case ${entry.name} failed in the app`);
      assert.ok(
        entry.ms <= ctx.output.timeout_ms + 100,
        `the case ${entry.name} took ${entry.ms} ms, the limit is ${ctx.output.timeout_ms + 100} ms`,
      );
    }
  },
};
