import assert from "node:assert/strict";
import { probe } from "../runner/probes.mjs";

export default {
  name: "deploy_browser_key_refused",
  protocol: "1.2",
  description:
    "A browser key sends a batch with an event and a deploy item. The answer is 202: the event is accepted, and the deploy gets item_type_not_allowed. Only a server key can send a deploy (PROTOCOL.md, section 3). The server keeps no deploy.",
  check(ctx) {
    const record = probe(ctx, "browser_deploy");
    assert.equal(record.status, 202, `the status is ${record.status}: ${JSON.stringify(record.response)?.slice(0, 300)}`);
    const [event, deploy] = record.response.items;
    assert.equal(event.status, "accepted");
    assert.equal(deploy.status, "rejected");
    assert.equal(deploy.id, record.batch.items[1].id, "a rejected item keeps its id");
    assert.equal(deploy.error?.code, "item_type_not_allowed");
    assert.equal(deploy.error?.path, "/items/1/type");
    assert.ok(typeof deploy.error.message === "string" && deploy.error.message.length > 0);
    assert.equal(ctx.deploys.length, 0);
    assert.equal(ctx.events.length, 1);
  },
};
