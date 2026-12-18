import assert from "node:assert/strict";
import { probe } from "../runner/probes.mjs";

export default {
  name: "deploy_with_commit",
  protocol: "1.2",
  description:
    "A server key sends a deploy item with a commit: a SHA of 40 characters and the repository owner/name. The answer is 202 with the item accepted. The server keeps the commit of the deploy (PROTOCOL.md, section 12).",
  check(ctx) {
    const record = probe(ctx, "deploy_commit");
    assert.equal(record.status, 202, `the status is ${record.status}: ${JSON.stringify(record.response)?.slice(0, 300)}`);
    assert.equal(record.response.items[0].status, "accepted");
    assert.deepEqual(ctx.schemaErrors(), []);
    assert.equal(ctx.deploys.length, 1);
    const { commit } = ctx.deploys[0].data;
    assert.match(commit.sha, /^[0-9a-f]{40}$/);
    assert.match(commit.repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  },
  checkServer(ctx) {
    const [stored] = ctx.storedDeploys[0];
    const sent = ctx.deploys[0].data.commit;
    assert.equal(stored.commit?.sha, sent.sha);
    assert.equal(stored.commit?.repository, sent.repository);
  },
};
