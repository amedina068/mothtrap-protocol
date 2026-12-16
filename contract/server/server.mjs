// The reference ingest server for protocol v1.
//
// It implements POST /api/ingest/v1/batch as protocol/PROTOCOL.md describes it:
// the key checks, the CORS answers, the body decode, the batch shape, the
// schema validation, the per-item results, the error codes and the rate-limit
// headers. It keeps everything in memory. A control API under /__control/
// lets the tests read what arrived and inject faults.
//
// It is a test tool. It is not the rustybar server, and it does not store
// events in a database.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { fingerprintOf, titleOf } from "./grouping.mjs";

export const PROTOCOL_VERSION = "1.0";
export const MIB = 1024 * 1024;

/** The keys that each new server knows. Each one is a valid key form. */
export const TEST_KEYS = Object.freeze({
  server: "rbs_0123456789abcdef0123456789abcdef",
  browser: "rbp_fedcba9876543210fedcba9876543210",
  disabledServer: "rbs_dddddddddddddddddddddddddddddddd",
  disabledBrowser: "rbp_dddddddddddddddddddddddddddddddd",
});

const KEY_FORM = /^rb[sp]_[0-9a-f]{32}$/;
const UUID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BATCH_PATH = /^\/api\/ingest\/v1\/batch\/?$/;
const ANY_VERSION_PATH = /^\/api\/ingest\/[^/]+\/batch\/?$/;
const MAX_ITEMS = 100;
const MAX_DRAIN_BYTES = 50 * MIB;

/** Item types and the key scopes that can send them (PROTOCOL.md, section 3). */
const TYPE_SCOPES = {
  event: ["server", "browser"],
  feedback: ["server", "browser"],
  deploy: ["server"],
  check_in: ["server"],
};

const MESSAGES = {
  not_found: "No route has this path.",
  unknown_version: "This server does not know this protocol version.",
  method_not_allowed: "Use POST or OPTIONS on this path.",
  too_many_failures: "This client address sent too many keys that are not valid. Wait and try again.",
  missing_key: "The request has no key. Send the key in the Authorization header.",
  malformed_key: "The key does not have the form of a rustybar key.",
  invalid_key:
    "The key is not valid for this endpoint. Copy the current key from the Keys page of the project.",
  key_disabled: "The key is disabled. Turn it on or use another key.",
  key_in_query: "A server key cannot go in the query string. Send it in the Authorization header.",
  server_key_in_browser:
    "A server key cannot send from a browser page. Use the browser key in the front end.",
  spool_full: "The server cannot accept more items for this project now.",
  unsupported_media_type: "The Content-Type must be application/json or text/plain.",
  unsupported_encoding: "The Content-Encoding is not known, or the body does not decode.",
  body_too_large: "The body is larger than the limit.",
  invalid_json: "The body is not JSON.",
  invalid_batch: "The JSON is not a batch.",
  too_many_items: "The batch has more than 100 items.",
  no_item_accepted: "The server accepted no item of the batch.",
  rate_limited: "The key is over its rate limit.",
  internal_error: "The server has a fault.",
};

const schemaPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../protocol/ingest-v1.schema.json",
);

function compileValidators() {
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  ajv.addSchema(schema);
  return {
    batch: ajv.getSchema(schema.$id),
    event: ajv.compile({ $ref: `${schema.$id}#/$defs/event` }),
  };
}

function defaultConfig() {
  return {
    strict: true,
    rateLimitPerMinute: 1000,
    supportedTypes: ["event"],
    spoolFull: false,
    maxBodyBytes: 20 * MIB,
    maxItemBytes: MIB,
    failureLimit: 20,
    failureWindowSeconds: 60,
    projectId: 1,
    docsUrl: "http://localhost/docs/ingest/v1",
    keys: [
      { key: TEST_KEYS.server, scope: "server", active: true },
      { key: TEST_KEYS.browser, scope: "browser", active: true },
      { key: TEST_KEYS.disabledServer, scope: "server", active: false },
      { key: TEST_KEYS.disabledBrowser, scope: "browser", active: false },
    ],
  };
}

function newState() {
  return {
    config: defaultConfig(),
    requests: [],
    events: new Map(),
    issues: new Map(),
    faults: [],
    buckets: new Map(),
    failures: new Map(),
  };
}

/** A token bucket that can give fewer tokens than the caller asks for. */
class Bucket {
  constructor(perMinute, now) {
    this.limit = perMinute;
    this.tokens = perMinute;
    this.updated = now;
  }

  refill(now) {
    const perSecond = this.limit / 60;
    this.tokens = Math.min(this.limit, this.tokens + ((now - this.updated) / 1000) * perSecond);
    this.updated = now;
  }

  take(count, now) {
    this.refill(now);
    const given = Math.min(count, Math.floor(this.tokens));
    this.tokens -= given;
    return given;
  }

  remaining(now) {
    this.refill(now);
    return Math.floor(this.tokens);
  }

  resetSeconds(now) {
    this.refill(now);
    if (this.tokens >= 1) return 0;
    return Math.max(1, Math.ceil((1 - this.tokens) / (this.limit / 60)));
  }
}

class UnknownEncoding extends Error {}

function decodeBody(raw, encodingHeader, maxBytes) {
  const encodings = (encodingHeader ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value !== "" && value !== "identity");
  let body = raw;
  const options = { maxOutputLength: maxBytes + 1 };
  for (const encoding of encodings.reverse()) {
    if (encoding === "gzip" || encoding === "x-gzip") body = zlib.gunzipSync(body, options);
    else if (encoding === "deflate") body = zlib.inflateSync(body, options);
    else if (encoding === "br") body = zlib.brotliDecompressSync(body, options);
    else if (encoding === "zstd" && typeof zlib.zstdDecompressSync === "function")
      body = zlib.zstdDecompressSync(body, options);
    else throw new UnknownEncoding(encoding);
  }
  return body;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function corsHeaders() {
  return {
    "access-control-allow-origin": "*",
    "access-control-expose-headers":
      "retry-after, ratelimit-limit, ratelimit-remaining, ratelimit-reset, rustybar-rate-limits, rustybar-protocol, deprecation, sunset",
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_DRAIN_BYTES) {
        req.destroy();
        reject(new Error("The body is larger than the drain limit."));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Creates a reference server. Call listen() to start it.
 *
 * @param {{ host?: string, port?: number, config?: object }} [options]
 */
export function createReferenceServer(options = {}) {
  const validators = compileValidators();
  let state = newState();
  const baseConfig = options.config ?? {};
  Object.assign(state.config, baseConfig);

  function keyRecord(key) {
    return state.config.keys.find((record) => record.key === key);
  }

  function bucketFor(record, now) {
    const limit = record.rateLimitPerMinute ?? state.config.rateLimitPerMinute;
    let bucket = state.buckets.get(record.key);
    if (!bucket || bucket.limit !== limit) {
      bucket = new Bucket(limit, now);
      state.buckets.set(record.key, bucket);
    }
    return bucket;
  }

  function addFailure(address, now) {
    const windowMs = state.config.failureWindowSeconds * 1000;
    const entry = state.failures.get(address);
    if (!entry || now - entry.start > windowMs) {
      state.failures.set(address, { start: now, count: 1 });
    } else {
      entry.count += 1;
    }
  }

  function overFailureLimit(address, now) {
    const entry = state.failures.get(address);
    if (!entry) return false;
    if (now - entry.start > state.config.failureWindowSeconds * 1000) return false;
    return entry.count >= state.config.failureLimit;
  }

  function storeEvent(id, data, sdk, record) {
    const existing = state.events.get(id);
    if (existing) {
      existing.duplicates += 1;
      return;
    }
    const fingerprint = fingerprintOf(data);
    state.events.set(id, {
      id,
      data,
      sdk,
      scope: record.scope,
      fingerprint,
      duplicates: 0,
      received_at: new Date().toISOString(),
    });
    const issue = state.issues.get(fingerprint);
    if (issue) {
      issue.times_seen += 1;
      issue.event_ids.push(id);
    } else {
      state.issues.set(fingerprint, {
        fingerprint,
        title: titleOf(data),
        level: data.level ?? "error",
        times_seen: 1,
        event_ids: [id],
      });
    }
  }

  async function handleIngest(req, res, url, entry) {
    const now = Date.now();
    const cors = corsHeaders();
    const send = (status, body, headers = {}) => {
      entry.status = status;
      entry.response = body;
      entry.response_headers = { ...cors, ...headers };
      if (entry.fault?.dropResponse) {
        // The fault "dropResponse": the server keeps the items, but the
        // client gets no answer. A correct SDK sends the same ids again.
        entry.dropped_response = true;
        return;
      }
      const text = body === undefined ? "" : JSON.stringify(body);
      res.writeHead(status, {
        ...cors,
        ...(text ? { "content-type": "application/json" } : {}),
        ...headers,
      });
      res.end(text);
    };
    const fail = (status, code, headers = {}, message = MESSAGES[code]) =>
      send(
        status,
        { error: { code, message: message ?? code, docs: `${state.config.docsUrl}#${code}` } },
        headers,
      );

    if (!BATCH_PATH.test(url.pathname)) {
      if (ANY_VERSION_PATH.test(url.pathname)) return fail(404, "unknown_version");
      return fail(404, "not_found");
    }

    if (req.method === "OPTIONS") {
      entry.preflight = true;
      entry.status = 204;
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers":
          "authorization, content-type, content-encoding, rustybar-protocol",
        "access-control-max-age": "3600",
      });
      res.end();
      return;
    }
    if (req.method !== "POST") return fail(405, "method_not_allowed", { allow: "POST, OPTIONS" });

    const fault = state.faults.shift();
    entry.fault = fault ?? null;
    if (fault) {
      // Keep the batch of a faulted request, so that a check can read its ids.
      try {
        entry.batch = JSON.parse(
          decodeBody(entry.raw, req.headers["content-encoding"], state.config.maxBodyBytes).toString("utf8"),
        );
      } catch {
        entry.batch = null;
      }
    }
    if (fault?.delayMs) {
      const before = state;
      await sleep(fault.delayMs);
      // A reset or a client that went away ends the request here. Else the
      // event of an old scenario lands in the state of the next one.
      if (state !== before || req.socket.destroyed) {
        res.destroy();
        return;
      }
    }
    if (fault?.html) {
      entry.status = fault.status ?? 200;
      res.writeHead(entry.status, { ...cors, "content-type": "text/html" });
      res.end("<!doctype html><title>Proxy</title><p>Not the rustybar server.</p>");
      return;
    }
    if (fault?.status) {
      const headers = {};
      if (fault.retryAfter !== undefined) headers["retry-after"] = String(fault.retryAfter);
      if (fault.rateLimits) headers["rustybar-rate-limits"] = fault.rateLimits;
      return fail(fault.status, fault.code ?? "internal_error", headers, fault.message);
    }

    // Step 2: the failure limit of the client address.
    const address = req.socket.remoteAddress ?? "unknown";
    if (overFailureLimit(address, now)) {
      return fail(429, "too_many_failures", {
        "retry-after": String(state.config.failureWindowSeconds),
      });
    }

    // Steps 3 to 5: the key.
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? "")?.[1];
    const queryKey = url.searchParams.get("key");
    const key = bearer ?? queryKey;
    entry.key_source = bearer ? "header" : queryKey ? "query" : null;
    if (!key) {
      addFailure(address, now);
      return fail(401, "missing_key");
    }
    if (!KEY_FORM.test(key)) {
      addFailure(address, now);
      return fail(401, "malformed_key");
    }
    const record = keyRecord(key);
    if (!record) {
      addFailure(address, now);
      return fail(403, "invalid_key");
    }
    if (!record.active) {
      addFailure(address, now);
      return fail(403, "key_disabled");
    }
    if (record.scope === "server" && req.headers.origin) return fail(403, "server_key_in_browser");
    if (record.scope === "server" && !bearer) return fail(403, "key_in_query");

    // Step 6: the spool.
    if (state.config.spoolFull) {
      return fail(429, "spool_full", {
        "retry-after": "30",
        "rustybar-rate-limits": "30::project:spool_full",
      });
    }

    // The body.
    const mediaType = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json" && mediaType !== "text/plain") {
      return fail(415, "unsupported_media_type");
    }
    const raw = entry.raw;
    if (raw.length > state.config.maxBodyBytes) return fail(413, "body_too_large");
    let decoded;
    try {
      decoded = decodeBody(raw, req.headers["content-encoding"], state.config.maxBodyBytes);
    } catch (error) {
      if (error instanceof RangeError || error?.code === "ERR_BUFFER_TOO_LARGE") {
        return fail(413, "body_too_large");
      }
      return fail(415, "unsupported_encoding");
    }
    if (decoded.length > state.config.maxBodyBytes) return fail(413, "body_too_large");
    entry.decoded_bytes = decoded.length;

    let batch;
    try {
      batch = JSON.parse(decoded.toString("utf8"));
    } catch {
      return fail(400, "invalid_json");
    }
    entry.batch = batch;

    if (!isPlainObject(batch) || !Array.isArray(batch.items) || batch.items.length === 0) {
      return fail(400, "invalid_batch");
    }
    if (batch.items.length > MAX_ITEMS) return fail(400, "too_many_items");
    for (const item of batch.items) {
      if (!isPlainObject(item) || typeof item.type !== "string" || !("data" in item)) {
        return fail(400, "invalid_batch");
      }
    }

    if (state.config.strict) {
      validators.batch(batch);
      const batchErrors = (validators.batch.errors ?? []).filter(
        (error) => !error.instancePath.startsWith("/items/"),
      );
      if (batchErrors.length > 0) {
        entry.schema_errors = batchErrors;
        const first = batchErrors[0];
        return fail(
          400,
          "invalid_batch",
          {},
          `The batch does not match the schema: ${first.instancePath || "/"} ${first.message}.`,
        );
      }
    }

    // The items.
    const results = [];
    const candidates = [];
    const unsupported = new Set();
    batch.items.forEach((item, index) => {
      const result = { id: item.id ?? randomUUID(), status: "accepted" };
      results.push(result);
      const reject = (code, message, path) => {
        result.status = "rejected";
        result.error = { code, message, path };
      };
      if (item.id !== undefined && (typeof item.id !== "string" || !UUID_FORM.test(item.id))) {
        return reject("invalid_item", "The item id is not a lowercase UUID.", `/items/${index}/id`);
      }
      if (state.config.strict && item.id === undefined) {
        return reject("invalid_item", "The item has no id. An SDK must send one.", `/items/${index}/id`);
      }
      if (!isPlainObject(item.data)) {
        return reject("invalid_item", "The item data is not an object.", `/items/${index}/data`);
      }
      if (!state.config.supportedTypes.includes(item.type)) {
        unsupported.add(item.type);
        return reject(
          "unsupported_item_type",
          `This server does not accept the item type ${item.type}.`,
          `/items/${index}/type`,
        );
      }
      if (!(TYPE_SCOPES[item.type] ?? ["server"]).includes(record.scope)) {
        return reject(
          "item_type_not_allowed",
          `A ${record.scope} key cannot send the item type ${item.type}.`,
          `/items/${index}/type`,
        );
      }
      if (Buffer.byteLength(JSON.stringify(item.data)) > state.config.maxItemBytes) {
        return reject(
          "item_too_large",
          "The item data is larger than 1 MiB.",
          `/items/${index}/data`,
        );
      }
      if (state.config.strict && item.type === "event" && !validators.event(item.data)) {
        const error = validators.event.errors[0];
        entry.schema_errors = [...(entry.schema_errors ?? []), ...validators.event.errors];
        return reject(
          "invalid_item",
          `The event does not match the schema: ${error.instancePath || "/"} ${error.message}.`,
          `/items/${index}/data${error.instancePath}`,
        );
      }
      candidates.push({ item, result });
    });

    // The rate limit: a partial take (PROTOCOL.md, section 7).
    const bucket = bucketFor(record, now);
    const given = bucket.take(candidates.length, now);
    candidates.forEach(({ item, result }, position) => {
      if (position < given) {
        storeEvent(result.id, item.data, batch.sdk ?? { name: "unknown" }, record);
      } else {
        result.status = "rejected";
        result.error = {
          code: "rate_limited",
          message: "The bucket of the key had no more tokens for this item.",
        };
      }
    });

    const rateHeaders = {
      "ratelimit-limit": String(bucket.limit),
      "ratelimit-remaining": String(bucket.remaining(now)),
      "ratelimit-reset": String(bucket.resetSeconds(now)),
      "rustybar-protocol": PROTOCOL_VERSION,
    };
    const limits = [];
    if (unsupported.size > 0) limits.push(`86400:${[...unsupported].join(";")}:server:unsupported`);

    if (candidates.length > 0 && given === 0) {
      const wait = Math.max(1, bucket.resetSeconds(now));
      limits.push(`${wait}::key:rate_limited`);
      return fail(429, "rate_limited", {
        ...rateHeaders,
        "retry-after": String(wait),
        "rustybar-rate-limits": limits.join(","),
      });
    }

    const accepted = results.filter((result) => result.status === "accepted").length;
    const body = {
      protocol: PROTOCOL_VERSION,
      project_id: record.projectId ?? state.config.projectId,
      accepted,
      rejected: results.length - accepted,
      items: results,
    };
    const headers = { ...rateHeaders };
    if (limits.length > 0) headers["rustybar-rate-limits"] = limits.join(",");
    if (accepted === 0) {
      body.error = {
        code: "no_item_accepted",
        message: MESSAGES.no_item_accepted,
        docs: `${state.config.docsUrl}#no_item_accepted`,
      };
      return send(422, body, headers);
    }
    return send(202, body, headers);
  }

  async function handleControl(req, res, url) {
    const reply = (status, body) => {
      res.writeHead(status, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
      });
      res.end(JSON.stringify(body));
    };
    const route = `${req.method} ${url.pathname.replace(/\/$/, "")}`;
    let input = {};
    if (req.method === "POST") {
      const raw = await readBody(req);
      input = raw.length ? JSON.parse(raw.toString("utf8")) : {};
    }
    switch (route) {
      case "GET /__control/requests":
        return reply(
          200,
          state.requests.map(({ raw, ...rest }) => rest),
        );
      case "GET /__control/events":
        return reply(200, [...state.events.values()]);
      case "GET /__control/issues":
        return reply(200, [...state.issues.values()]);
      case "GET /__control/config":
        return reply(200, state.config);
      case "POST /__control/reset":
        state = newState();
        Object.assign(state.config, baseConfig);
        return reply(200, { ok: true });
      case "POST /__control/config":
        Object.assign(state.config, input);
        state.buckets.clear();
        return reply(200, state.config);
      case "POST /__control/faults":
        state.faults.push(...(Array.isArray(input) ? input : [input]));
        return reply(200, { queued: state.faults.length });
      default:
        return reply(404, { error: { code: "not_found", message: MESSAGES.not_found } });
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://reference.local");
    try {
      if (url.pathname.startsWith("/__control/")) {
        if (req.method === "OPTIONS") {
          res.writeHead(204, {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "content-type",
          });
          res.end();
          return;
        }
        await handleControl(req, res, url);
        return;
      }
      const raw = await readBody(req);
      const entry = {
        at: new Date().toISOString(),
        received_ms: Date.now(),
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: { ...req.headers },
        raw_bytes: raw.length,
        raw,
        batch: null,
        status: null,
      };
      // Keep a readable copy of the batch for the tests, also for a request
      // that a fault or an early refusal answers.
      try {
        entry.batch = JSON.parse(
          decodeBody(raw, req.headers["content-encoding"], MAX_DRAIN_BYTES).toString("utf8"),
        );
      } catch {
        entry.batch = null;
      }
      state.requests.push(entry);
      await handleIngest(req, res, url, entry);
      if (entry.dropped_response) res.socket?.destroy();
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json", ...corsHeaders() });
        res.end(
          JSON.stringify({ error: { code: "internal_error", message: String(error?.message) } }),
        );
      }
    }
  });

  return {
    server,
    get state() {
      return state;
    },
    /** @returns {Promise<string>} the base URL */
    listen(port = options.port ?? 0, host = options.host ?? "127.0.0.1") {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          resolve(`http://${host}:${server.address().port}`);
        });
      });
    },
    close() {
      return new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    },
  };
}
