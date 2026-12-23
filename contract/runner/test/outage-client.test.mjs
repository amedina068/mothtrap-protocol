// The parts of the reference client that a scenario cannot show in a short
// time: the limits for an answer, and the claim of the probe.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { FileStore, MemoryStore, OutageClient, retryAfterMs } from "../../drivers/reference-client/outage.mjs";

const HOUR = 3_600_000;
const NOW = Date.parse("Wed, 23 Dec 2026 12:00:00 GMT");
const mothtrap = { error: { code: "cannot_store" } };

describe("Retry-After", () => {
  test("it reads a non-negative integer and an HTTP date", () => {
    assert.equal(retryAfterMs("0", mothtrap, NOW), 0);
    assert.equal(retryAfterMs("30", mothtrap, NOW), 30_000);
    assert.equal(retryAfterMs("Wed, 23 Dec 2026 12:01:30 GMT", mothtrap, NOW), 90_000);
    assert.equal(retryAfterMs("Wed, 23 Dec 2026 11:00:00 GMT", mothtrap, NOW), 0);
  });

  test("it ignores each other value", () => {
    for (const value of [null, "", "-5", "1.5", "1e3", "soon", "2026-12-23", "Wed, 99 Foo 2026 12:00:00 GMT"]) {
      assert.equal(retryAfterMs(value, mothtrap, NOW), null, `the value ${value}`);
    }
  });

  test("the wait is 1 hour at most with no Mothtrap error code", () => {
    assert.equal(retryAfterMs("86400", null, NOW), HOUR);
    assert.equal(retryAfterMs("Thu, 24 Dec 2026 12:00:00 GMT", { message: "down" }, NOW), HOUR);
    assert.equal(retryAfterMs("86400", mothtrap, NOW), 24 * HOUR);
  });
});

describe("the state stores", () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), "mothtrap-store-"));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test("a second start never makes the active pause shorter", () => {
    const soon = Date.now() + 2000;
    const later = Date.now() + 5000;
    for (const store of [new MemoryStore(), new FileStore(folder)]) {
      store.startPause(later);
      store.startPause(soon);
      assert.equal(store.until(), later);
    }
  });

  test("one process takes the probe of a dead process after 15 seconds", () => {
    const [dead, second, third] = [1, 2, 3].map(() => new FileStore(folder));
    const age = (seconds) => {
      const time = new Date(Date.now() - seconds * 1000);
      for (const name of readdirSync(folder)) if (name.startsWith("probe-")) utimesSync(join(folder, name), time, time);
    };
    assert.equal(dead.claimProbe(), true);
    age(14);
    assert.equal(second.claimProbe(), false, "the first process can still send the probe");
    age(16);
    assert.equal(second.claimProbe(), true, "the claim of the dead process is over");
    assert.equal(third.claimProbe(), false, "only one process takes the probe");
  });
});

describe("the limits for an answer", () => {
  let server;
  let url;
  let closed;
  let answer;
  before(async () => {
    server = createServer((req, res) => {
      req.resume();
      closed = new Promise((resolve) => res.on("close", resolve));
      answer(res);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
  });

  const sendOne = async () => {
    const client = new OutageClient({ appPath: false, url });
    client.requestLimitMs = 300;
    client.retries = () => 0;
    client.capture("limit");
    const started = Date.now();
    await client.flush();
    return { client, ms: Date.now() - started };
  };

  test("a body that never ends stops at 64 KiB, and the client closes the connection", async () => {
    let sent = 0;
    answer = (res) => {
      res.writeHead(400, { "content-type": "application/json" });
      const chunk = Buffer.alloc(16 * 1024, 120);
      const write = () => {
        while (!res.destroyed && res.write(chunk)) sent += chunk.length;
      };
      res.on("drain", write);
      write();
    };
    const { client } = await sendOne();
    await closed;
    assert.equal(client.store.until(), 0, "a 400 drops the batch and starts no pause");
    assert.ok(sent < 16 * 1024 * 1024, `the server sent ${sent} bytes`);
  });

  test("the time limit of a request includes the body of the answer", async () => {
    answer = (res) => {
      res.writeHead(202, { "content-type": "application/json" });
      res.write('{"items":');
    };
    const { client, ms } = await sendOne();
    assert.ok(ms >= 250 && ms < 2000, `the request took ${ms} ms`);
    assert.ok(client.store.until() > Date.now(), "a timeout is a failed send");
  });

  test("a background sender has a limit of 10 seconds for one request", () => {
    assert.equal(new OutageClient({ appPath: false, url }).requestLimitMs, 10_000);
  });
});
