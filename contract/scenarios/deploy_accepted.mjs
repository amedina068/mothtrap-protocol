import assert from "node:assert/strict";
import { assertProtocolHeader, probe } from "../runner/probes.mjs";

export default {
  name: "deploy_accepted",
  protocol: "1.2",
  description:
    "A server key sends a deploy item with a release, an environment, the start and end times, a name and a URL. The answer is 202 with the item accepted. The server keeps the deploy (PROTOCOL.md, section 12).",
  check(ctx) {
    const record = probe(ctx, "deploy");
    assert.equal(record.status, 202, `the status is ${record.status}: ${JSON.stringify(record.response)?.slice(0, 300)}`);
    assert.deepEqual(record.response.items, [{ id: record.batch.items[0].id, status: "accepted" }]);
    assertProtocolHeader(record);
    assert.deepEqual(ctx.schemaErrors(), []);
    assert.equal(ctx.deploys.length, 1);
    assert.equal(ctx.deploys[0].data.release, record.batch.items[0].data.release);
    assert.equal(ctx.events.length, 0);
  },
  checkServer(ctx) {
    const [stored] = ctx.storedDeploys[0];
    const sent = ctx.deploys[0].data;
    assert.equal(stored.release, sent.release);
    assert.equal(stored.environment, sent.environment);
    assert.equal(stored.name, sent.name);
    assert.equal(stored.url, sent.url);
    assert.equal(stored.commit, null);
  },
};
