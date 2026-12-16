// A client with no SDK. It builds each batch by hand, as an SDK author does
// after a first read of protocol/PROTOCOL.md.
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";

const env = process.env;
const scenario = process.argv[2];

function event(fields) {
  return {
    timestamp: new Date().toISOString(),
    level: "error",
    platform: "other",
    release: env.RUSTYBAR_RELEASE,
    environment: env.RUSTYBAR_ENVIRONMENT,
    ...fields,
  };
}

async function send(events, { gzip = false } = {}) {
  const body = JSON.stringify({
    sent_at: new Date().toISOString(),
    sdk: { name: "rustybar.contract.reference", version: "0.1.0" },
    items: events.map((data) => ({ type: "event", id: randomUUID(), data })),
  });
  const response = await fetch(`${env.RUSTYBAR_URL}/api/ingest/v1/batch`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RUSTYBAR_SERVER_KEY}`,
      "content-type": "application/json",
      "rustybar-protocol": "1.0",
      "user-agent": "rustybar.contract.reference/0.1.0",
      ...(gzip ? { "content-encoding": "gzip" } : {}),
    },
    body: gzip ? gzipSync(body) : body,
  });
  return response.status;
}

const scenarios = {
  message_template: () =>
    send([event({ message: { formatted: "Order 42 failed", template: "Order {order} failed", params: [42] } })]),
  log_levels: () =>
    send(
      ["debug", "info", "warning", "error", "critical", "fatal"].map((level) =>
        event({ level, message: { formatted: `A ${level} message` } }),
      ),
    ),
  release_environment: () => send([event({ message: { formatted: "Release check" } })]),
  batching: () => send([1, 2, 3].map((n) => event({ message: { formatted: `Item ${n}` } }))),
  gzip: () => send([event({ message: { formatted: "Large" }, extra: { text: "x".repeat(1000), more: "y".repeat(1000) } })], { gzip: true }),
  fingerprint_override: () =>
    send([
      event({ message: { formatted: "First" }, fingerprint: ["contract-group"] }),
      event({ message: { formatted: "Second" }, fingerprint: ["contract-group"] }),
    ]),
};

const status = await scenarios[scenario]();
console.log(JSON.stringify({ ok: true, status }));
