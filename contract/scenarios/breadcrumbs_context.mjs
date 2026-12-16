import assert from "node:assert/strict";

export default {
  name: "breadcrumbs_context",
  description: "The event has the breadcrumbs (oldest first), the tag contract=yes, the context order.id=7 and the runtime context.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const crumbs = event.breadcrumbs ?? [];
    assert.ok(crumbs.length >= 2, "the event has 2 or more breadcrumbs");
    const times = crumbs.map((crumb) => Date.parse(crumb.timestamp));
    assert.deepEqual(times, [...times].sort((a, b) => a - b), "the breadcrumbs are oldest first");
    assert.ok(crumbs.some((crumb) => crumb.message === "first step"));
    assert.equal(event.tags?.contract, "yes");
    assert.equal(event.contexts?.order?.id, 7);
    assert.ok(event.contexts?.runtime?.name, "the runtime context is there");
  },
};
