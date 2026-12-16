import assert from "node:assert/strict";

export default {
  name: "queue_job",
  description:
    "Two failed queue jobs make two events with contexts.job and the job class as the transaction. The breadcrumbs of the first job are not in the event of the second job.",
  check(ctx) {
    assert.equal(ctx.events.length, 2, `expected 2 events, got ${ctx.events.length}`);
    const [first, second] = [...ctx.eventData].sort((a, b) =>
      (a.transaction ?? "").localeCompare(b.transaction ?? ""),
    );
    for (const event of [first, second]) {
      assert.ok(event.contexts?.job?.name, "the event has contexts.job.name");
      assert.equal(event.transaction, event.contexts.job.name);
    }
    const crumbs = (event) => JSON.stringify(event.breadcrumbs ?? []);
    const a = ctx.eventData.find((event) => /FirstJob/.test(event.transaction));
    const b = ctx.eventData.find((event) => /SecondJob/.test(event.transaction));
    assert.ok(a && b, "the events have the job classes");
    assert.match(crumbs(a), /first-job-crumb/);
    assert.doesNotMatch(crumbs(b), /first-job-crumb/, "a breadcrumb of the first job leaked");
  },
};
