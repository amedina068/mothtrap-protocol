// A client with no SDK. It builds each batch by hand, as an SDK author does
// after a first read of protocol/PROTOCOL.md.
//
// For the opt-in scenarios of a server SDK (a child process, a scope, a
// queue), it does the smallest work that the scenario needs. Thus CI runs each
// check of these scenarios. It does not prove an SDK.
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname, release, type } from "node:os";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { OutageClient, outageScenarios } from "./outage.mjs";

const env = process.env;
const scenario = process.argv[2];
const self = fileURLToPath(import.meta.url);

function event(fields) {
  return {
    timestamp: new Date().toISOString(),
    level: "error",
    platform: "other",
    release: env.MOTHTRAP_RELEASE,
    environment: env.MOTHTRAP_ENVIRONMENT,
    ...fields,
  };
}

async function post(events, { gzip = false } = {}) {
  const body = JSON.stringify({
    sent_at: new Date().toISOString(),
    sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
    items: events.map((data) => ({ type: "event", id: randomUUID(), data })),
  });
  const response = await fetch(`${env.MOTHTRAP_URL}/api/ingest/v1/batch`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.MOTHTRAP_SERVER_KEY}`,
      "content-type": "application/json",
      "mothtrap-protocol": "1.1",
      "user-agent": "mothtrap.contract.reference/0.1.0",
      ...(gzip ? { "content-encoding": "gzip" } : {}),
    },
    body: gzip ? gzipSync(body) : body,
  });
  return response;
}

async function send(events, options) {
  return (await post(events, options)).status;
}

/**
 * The item types that the answer blocks (PROTOCOL.md, section 7). The client
 * reads Mothtrap-Rate-Limits first, and Rustybar-Rate-Limits of a server
 * older than v0.5.0 as a fallback. An empty type list blocks all types.
 */
function blockedTypes(response) {
  const value =
    response.headers.get("mothtrap-rate-limits") ?? response.headers.get("rustybar-rate-limits") ?? "";
  return value
    .split(",")
    .map((entry) => entry.trim().split(":"))
    .filter((parts) => parts.length >= 3)
    .flatMap(([, types]) => (types === "" ? ["*"] : types.split(";")));
}

/** Sends two events, one batch each. It does not send the second when the first answer blocks events. */
async function sendUntilBlocked() {
  const first = await post([event({ message: { formatted: "First" } })]);
  const blocked = blockedTypes(first);
  if (blocked.includes("event") || blocked.includes("*")) return first.status;
  return send([event({ message: { formatted: "Second" } })]);
}

/**
 * A browser client with the key that has allowed origins, on a page with an
 * origin that is not in the list. It sends three events, one batch each. On
 * 403 origin_not_allowed, it turns itself off and logs one error
 * (PROTOCOL.md, section 6). It prints the count of the logged errors.
 */
async function browserOriginNotAllowed() {
  let off = false;
  let sdkErrors = 0;
  const url = `${env.MOTHTRAP_URL}/api/ingest/v1/batch?key=${env.MOTHTRAP_ORIGIN_BROWSER_KEY}&protocol=1.1`;
  for (const n of [1, 2, 3]) {
    if (off) continue;
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://other.example" },
      body: JSON.stringify({
        sent_at: new Date().toISOString(),
        sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
        items: [
          { type: "event", id: randomUUID(), data: event({ platform: "javascript", message: { formatted: `Origin ${n}` } }) },
        ],
      }),
    });
    const body = await response.json().catch(() => null);
    if (response.status === 403 && body?.error?.code === "origin_not_allowed") {
      off = true;
      sdkErrors += 1;
    }
  }
  return { sdk_errors: sdkErrors };
}

/**
 * The child process of uncaught_exit_flush and unhandled_rejection. With the
 * handler, it sends the error as an event, then ends with code 1, as Node.js
 * does with no handler. With --native, it installs no handler.
 */
async function runChild(name) {
  const native = process.argv.includes("--native");
  const send = (error, type) =>
    post([
      event({
        level: "fatal",
        exceptions: [{ type: error.name, message: error.message, mechanism: { type, handled: false } }],
      }),
    ]).finally(() => process.exit(1));
  if (name === "uncaught_exit_flush") {
    if (!native) process.on("uncaughtException", (error) => send(error, "onuncaughtexception"));
    setTimeout(() => {
      throw new Error("contract uncaught_exit_flush");
    }, 1);
  } else {
    if (!native) process.on("unhandledRejection", (error) => send(error, "onunhandledrejection"));
    Promise.reject(new Error("contract unhandled_rejection"));
  }
  setInterval(() => {}, 1000);
}

/** Runs this file as a child process and resolves its exit code. */
function child(name, native) {
  return new Promise((resolve) => {
    const args = [self, name, "--child", ...(native ? ["--native"] : [])];
    const process_ = spawn(process.execPath, args, { env, stdio: "ignore" });
    process_.on("close", (code) => resolve(code));
  });
}

async function exitCodes(name) {
  return { native_exit_code: await child(name, true), child_exit_code: await child(name, false) };
}

/**
 * Two tasks at the same time, each with its own scope in AsyncLocalStorage,
 * then one message from the global scope (PROTOCOL.md, section 10).
 */
async function scopeIsolation() {
  const storage = new AsyncLocalStorage();
  const global = { tags: {}, breadcrumbs: [] };
  const scope = () => storage.getStore() ?? global;
  const capture = (formatted) => {
    const { user, tags, breadcrumbs } = scope();
    return event({ level: "info", message: { formatted }, ...(user ? { user } : {}), tags, breadcrumbs });
  };
  const task = (name) =>
    storage.run({ tags: {}, breadcrumbs: [] }, async () => {
      scope().user = { id: `task-${name}` };
      scope().tags.task = name;
      scope().breadcrumbs.push({ timestamp: new Date().toISOString(), message: `crumb-${name}` });
      await new Promise((resolve) => setTimeout(resolve, 20));
      return capture(`scope_isolation ${name}`);
    });
  const events = await Promise.all([task("a"), task("b")]);
  return send([...events, capture("scope_isolation main")]);
}

/** The line number of the first line of this file with the marker. */
function lineOf(marker) {
  return readFileSync(self, "utf8").split("\n").findIndex((line) => line.includes(marker) && !line.includes("lineOf(")) + 1;
}

/** The source lines around a line of this file, as PROTOCOL.md, section 10, gives them. */
function contextOf(line) {
  const lines = readFileSync(self, "utf8").split("\n");
  return {
    pre: lines.slice(Math.max(0, line - 6), line - 1),
    line: lines[line - 1],
    post: lines.slice(line, line + 5),
  };
}

function sourceContextThrow() {
  throw new Error("contract source_context");
}

/** The throw frame of sourceContextThrow, with its source lines. */
async function sourceContext() {
  let message = "";
  try {
    sourceContextThrow();
  } catch (error) {
    message = error.message;
  }
  const line = lineOf('throw new Error("contract source_context")');
  const frame = { function: "sourceContextThrow", abs_path: self, line, context: contextOf(line) };
  const status = await send([event({ platform: "node", exceptions: [{ type: "Error", message, frames: [frame] }] })]);
  return { status, expect: { context_line: frame.context.line } };
}

/** An explicit in-app rule: the helper in node_modules is excluded, this file is included. */
async function inAppRule() {
  const frames = [
    { function: "helper", abs_path: "/srv/app/node_modules/helper/index.js", line: 3, in_app: false },
    { function: "inAppRule", abs_path: self, line: 1, in_app: true },
  ];
  await send([event({ platform: "node", exceptions: [{ type: "Error", message: "contract in_app_rule", frames }] })]);
  return { expect: { frames: frames.map(({ function: name, in_app }) => ({ function: name, in_app })) } };
}

async function serverNameOs() {
  await send([
    event({
      level: "info",
      message: { formatted: "Host check" },
      server_name: hostname().slice(0, 256),
      contexts: { os: { name: type(), version: release() }, runtime: { name: "node", version: process.versions.node } },
    }),
  ]);
  return { expect: { server_name: hostname() } };
}

/**
 * A queue with the bound 5. The app captures 20 events while the server holds
 * the first request. The queue drops the items over the bound.
 */
async function queueOverflow() {
  const bound = 5;
  const queue = [];
  let dropped = 0;
  const started = Date.now();
  for (let n = 1; n <= 20; n += 1) {
    if (queue.length < bound) queue.push(event({ level: "info", message: { formatted: `Queued ${n}` } }));
    else dropped += 1;
  }
  const captureMs = Date.now() - started;
  await send(queue);
  return { queue_size: bound, captured: 20, dropped, capture_ms: captureMs };
}

/** The mechanism of a linked exception of protocol 1.3. */
const linked = (source, id, parent) => ({ type: "chained", source, exception_id: id, parent_id: parent });

/** Two chains: one with a cause, one with a cause of a cause. */
async function exceptionChainSource() {
  const caught = { type: "generic", handled: true, exception_id: 0 };
  await send([
    event({
      platform: "javascript",
      exceptions: [
        { type: "Error", message: "outer cause", mechanism: caught },
        { type: "TypeError", message: "inner", mechanism: linked("cause", 1, 0) },
      ],
    }),
    event({
      platform: "python",
      exceptions: [
        { type: "LookupError", message: "outer context", mechanism: caught },
        { type: "KeyError", message: "middle", mechanism: linked("__cause__", 1, 0) },
        { type: "ValueError", message: "inner", mechanism: linked("__context__", 2, 1) },
      ],
    }),
  ]);
  return {
    expect: {
      chains: [
        { message: "outer cause", sources: ["cause"] },
        { message: "outer context", sources: ["__cause__", "__context__"] },
      ],
    },
  };
}

/** The stack goes through the first of two files with a debug id, so the event has only its id. */
async function debugIds() {
  const file = "/build/assets/app-3f9c2a1b.js";
  const debugId = "85314830-023f-4cf1-a267-535f4e37bb17";
  const url = `https://shop.example.com${file}`;
  await send([
    event({
      platform: "javascript",
      exceptions: [{ type: "Error", message: "contract debug_ids", frames: [{ abs_path: url, file: url, line: 1, column: 420 }] }],
      debug_meta: { images: [{ type: "sourcemap", code_file: url, debug_id: debugId }] },
    }),
  ]);
  return { expect: { debug_ids: [{ file, debug_id: debugId }] } };
}

const scenarios = {
  ...outageScenarios(() => new OutageClient({ appPath: false })),
  exception_chain_source: exceptionChainSource,
  debug_ids: debugIds,
  exception_group: () =>
    send([
      event({
        platform: "javascript",
        exceptions: [
          {
            type: "AggregateError",
            message: "group",
            mechanism: { type: "onunhandledrejection", handled: false, exception_id: 0, is_exception_group: true },
          },
          { type: "Error", message: "first", mechanism: linked("errors[0]", 1, 0) },
          { type: "TypeError", message: "second", mechanism: linked("errors[1]", 2, 0) },
        ],
      }),
    ]),
  uncaught_exit_flush: () => exitCodes("uncaught_exit_flush"),
  unhandled_rejection: () => exitCodes("unhandled_rejection"),
  scope_isolation: scopeIsolation,
  source_context: sourceContext,
  in_app_rule: inAppRule,
  server_name_os: serverNameOs,
  queue_overflow: queueOverflow,
  console_command: () =>
    send([
      event({
        exceptions: [{ type: "Error", message: "contract console_command" }],
        transaction: "contract:fail",
        contexts: { command: { name: "contract:fail", exit_code: 1 } },
      }),
    ]),
  browser_origin_not_allowed: browserOriginNotAllowed,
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
  unsupported_type: sendUntilBlocked,
  unsupported_type_legacy_header: sendUntilBlocked,
  protocol_header: () => send([event({ message: { formatted: "Protocol header" } })]),
  fingerprint_override: () =>
    send([
      event({ message: { formatted: "First" }, fingerprint: ["contract-group"] }),
      event({ message: { formatted: "Second" }, fingerprint: ["contract-group"] }),
    ]),
};

// The server scenarios. Each probe is one hand-made request with the header
// x-contract-probe, so that a check can find the record of each probe.
const BATCH_URL = `${env.MOTHTRAP_URL}/api/ingest/v1/batch`;

function probe(
  name,
  { url = BATCH_URL, method = "POST", headers = {}, body, protocolHeader = true, protocolVersion = "1.1" } = {},
) {
  return fetch(url, {
    method,
    headers: { "x-contract-probe": name, ...(protocolHeader ? { "mothtrap-protocol": protocolVersion } : {}), ...headers },
    body,
  }).then((response) => response.status);
}

const json = (value) => JSON.stringify(value);
const bearer = (key) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
const oneEvent = (name, id = randomUUID()) =>
  json({
    sent_at: new Date().toISOString(),
    sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
    items: [{ type: "event", id, data: event({ message: { formatted: `Probe ${name}` } }) }],
  });
const unknownKey = () => `mts_${randomUUID().replaceAll("-", "")}`;
// One release for each run of a deploy scenario.
const deployRelease = `contract-deploy@${randomUUID().slice(0, 8)}`;
const deployItem = (fields = {}) => ({
  type: "deploy",
  id: randomUUID(),
  data: { release: deployRelease, environment: env.MOTHTRAP_ENVIRONMENT, ...fields },
});
const deployBatch = (items) =>
  json({ sent_at: new Date().toISOString(), sdk: { name: "mothtrap.contract.reference", version: "0.1.0" }, items });

Object.assign(scenarios, {
  server_errors: async () => {
    const key = env.MOTHTRAP_SERVER_KEY;
    await probe("missing_key", { headers: { "content-type": "application/json" }, body: oneEvent("missing_key") });
    await probe("malformed_key", { headers: bearer("mts_not-a-key"), body: oneEvent("malformed_key") });
    await probe("invalid_key", { headers: bearer(unknownKey()), body: oneEvent("invalid_key") });
    await probe("key_in_query", {
      url: `${BATCH_URL}?key=${key}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: oneEvent("key_in_query"),
    });
    await probe("server_key_in_browser", {
      headers: { ...bearer(key), origin: "https://app.example" },
      body: oneEvent("server_key_in_browser"),
    });
    await probe("unknown_version", {
      url: `${env.MOTHTRAP_URL}/api/ingest/v2/batch`,
      headers: bearer(key),
      body: oneEvent("unknown_version"),
    });
    await probe("method_not_allowed", { method: "GET", headers: { authorization: `Bearer ${key}` } });
    await probe("unsupported_media_type", {
      headers: { ...bearer(key), "content-type": "application/xml" },
      body: "<batch/>",
    });
    await probe("unsupported_encoding", {
      headers: { ...bearer(key), "content-encoding": "snappy" },
      body: oneEvent("unsupported_encoding"),
    });
    await probe("invalid_json", { headers: bearer(key), body: "{not json" });
    await probe("invalid_batch", { headers: bearer(key), body: json({ sdk: { name: "x" }, items: "none" }) });
    await probe("too_many_items", {
      headers: bearer(key),
      body: json({
        sent_at: new Date().toISOString(),
        sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
        items: Array.from({ length: 101 }, (_, n) => ({
          type: "event",
          id: randomUUID(),
          data: event({ message: { formatted: `Too many ${n}` } }),
        })),
      }),
    });
    return 0;
  },
  server_key_disabled: async () => {
    await probe("disabled_server_key", {
      headers: bearer(env.MOTHTRAP_DISABLED_SERVER_KEY),
      body: oneEvent("disabled_server_key"),
    });
    await probe("disabled_browser_key", {
      url: `${BATCH_URL}?key=${env.MOTHTRAP_DISABLED_BROWSER_KEY}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: oneEvent("disabled_browser_key"),
    });
    return 0;
  },
  server_cors: async () => {
    await probe("preflight", {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization, content-type",
      },
    });
    await probe("browser_post", {
      url: `${BATCH_URL}?key=${env.MOTHTRAP_BROWSER_KEY}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: oneEvent("browser_post"),
    });
    return 0;
  },
  server_item_results: async () => {
    const headers = bearer(env.MOTHTRAP_SERVER_KEY);
    const sdk = { name: "mothtrap.contract.reference", version: "0.1.0" };
    await probe("mixed", {
      headers,
      body: json({
        sent_at: new Date().toISOString(),
        sdk,
        items: [
          { type: "event", id: randomUUID(), data: event({ message: { formatted: "Item results" } }) },
          { type: "event", id: "not-a-uuid", data: event({ message: { formatted: "Bad id" } }) },
          { type: "contract_unknown_type", id: randomUUID(), data: {} },
          { type: "event", id: randomUUID(), data: "not an object" },
        ],
      }),
    });
    await probe("none_accepted", {
      headers,
      body: json({
        sent_at: new Date().toISOString(),
        sdk,
        items: [{ type: "event", id: randomUUID(), data: "not an object" }],
      }),
    });
    return 0;
  },
  server_legacy_key: async () => {
    await probe("legacy_server_key", {
      headers: bearer(env.MOTHTRAP_LEGACY_SERVER_KEY),
      body: oneEvent("legacy_server_key"),
    });
    await probe("legacy_browser_key", {
      url: `${BATCH_URL}?key=${env.MOTHTRAP_LEGACY_BROWSER_KEY}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: oneEvent("legacy_browser_key"),
    });
    await probe("unknown_prefix", {
      headers: bearer(`xxs_${randomUUID().replaceAll("-", "")}`),
      body: oneEvent("unknown_prefix"),
    });
    return 0;
  },
  server_legacy_header: async () => {
    // A client of protocol 1.0: the old header name and the old SDK name.
    await probe("old_header_batch", {
      protocolHeader: false,
      headers: { ...bearer(env.MOTHTRAP_SERVER_KEY), "rustybar-protocol": "1.0" },
      body: json({
        sent_at: new Date().toISOString(),
        sdk: { name: "rustybar.contract.reference", version: "0.1.0" },
        items: [
          { type: "event", id: randomUUID(), data: event({ message: { formatted: "Probe old_header_batch" } }) },
          { type: "contract_unknown_type", id: randomUUID(), data: {} },
        ],
      }),
    });
    await probe("old_header_preflight", {
      method: "OPTIONS",
      protocolHeader: false,
      headers: {
        origin: "https://app.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization, content-type, rustybar-protocol",
      },
    });
    return 0;
  },
  server_allowed_origins: async () => {
    const url = `${BATCH_URL}?key=${env.MOTHTRAP_ORIGIN_BROWSER_KEY}&protocol=1.1`;
    const text = { "content-type": "text/plain;charset=UTF-8" };
    for (const [name, origin] of [
      ["allowed_origin", "https://allowed.example"],
      ["allowed_subdomain", "https://shop.allowed.example"],
      ["other_origin", "https://other.example"],
      ["deep_subdomain", "https://a.b.allowed.example"],
      ["http_scheme", "http://allowed.example"],
    ]) {
      await probe(name, { url, headers: { ...text, origin }, body: oneEvent(name) });
    }
    await probe("no_origin", { url, headers: text, body: oneEvent("no_origin") });
    for (const [name, origin] of [
      ["preflight_allowed", "https://allowed.example"],
      ["preflight_other_origin", "https://other.example"],
    ]) {
      await probe(name, {
        url,
        method: "OPTIONS",
        protocolHeader: false,
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-encoding",
        },
      });
    }
    return 0;
  },
  // The deploy scenarios of protocol 1.2. Each run uses a new release, so that
  // the deploys of older runs on a real server do not mix in.
  deploy_accepted: async () => {
    const started = new Date(Date.now() - 120_000).toISOString();
    await probe("deploy", {
      protocolVersion: "1.2",
      headers: bearer(env.MOTHTRAP_SERVER_KEY),
      body: deployBatch([
        deployItem({
          started_at: started,
          finished_at: new Date().toISOString(),
          name: "contract deploy",
          url: "https://ci.example.com/deploys/1",
        }),
      ]),
    });
    return 0;
  },
  deploy_with_commit: async () => {
    await probe("deploy_commit", {
      protocolVersion: "1.2",
      headers: bearer(env.MOTHTRAP_SERVER_KEY),
      body: deployBatch([
        deployItem({ commit: { sha: randomBytes(20).toString("hex"), repository: "mothtrap-contract/shop" } }),
      ]),
    });
    return 0;
  },
  deploy_browser_key_refused: async () => {
    const item = { type: "event", id: randomUUID(), data: event({ message: { formatted: "Probe browser_deploy" } }) };
    await probe("browser_deploy", {
      protocolVersion: "1.2",
      url: `${BATCH_URL}?key=${env.MOTHTRAP_BROWSER_KEY}&protocol=1.2`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: deployBatch([item, deployItem()]),
      protocolHeader: false,
    });
    return 0;
  },
  deploy_duplicate_is_idempotent: async () => {
    const body = deployBatch([deployItem()]);
    const headers = bearer(env.MOTHTRAP_SERVER_KEY);
    await probe("deploy_first", { protocolVersion: "1.2", headers, body });
    await probe("deploy_second", { protocolVersion: "1.2", headers, body });
    return 0;
  },
  server_idempotency: async () => {
    const body = oneEvent("idempotency");
    const headers = bearer(env.MOTHTRAP_SERVER_KEY);
    await probe("first", { headers, body });
    await probe("second", { headers, body });
    return 0;
  },
});

if (process.argv.includes("--child")) {
  await runChild(scenario);
} else {
  // A scenario returns the last status, or an object with more output fields.
  const result = await scenarios[scenario]();
  console.log(JSON.stringify({ ok: true, ...(typeof result === "object" ? result : { status: result }) }));
}
