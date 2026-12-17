import assert from "node:assert/strict";

const SECRETS = ["hunter2-secret", "session-secret-cookie", "secret-auth-token"];

export default {
  name: "pii_server_scrub",
  description:
    "A request with a password field, a session cookie and an Authorization token. With request_body 'always', no secret leaves the app. The real server must also scrub them when the SDK scrub is off. Only the rustybar image can prove that part.",
  check(ctx) {
    ctx.onlyEvent();
    const wire = JSON.stringify(ctx.posts.map((request) => request.batch));
    for (const secret of SECRETS) {
      assert.ok(!wire.includes(secret), `the secret ${secret} left the app`);
    }
    const event = ctx.eventData[0];
    assert.ok(event.request?.body !== undefined, "the body policy 'always' sends the body");
  },
  checkServer(ctx) {
    const stored = JSON.stringify(ctx.stored);
    for (const secret of SECRETS) {
      assert.ok(!stored.includes(secret), `the server stored the secret ${secret}`);
    }
  },
};
