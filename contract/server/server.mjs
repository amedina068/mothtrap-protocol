// The reference ingest server for protocol v1.
//
// It implements POST /api/ingest/v1/batch as protocol/PROTOCOL.md describes it:
// the key checks, the CORS answers, the body decode, the batch shape, the
// schema validation, the per-item results, the error codes and the rate-limit
// headers. It keeps everything in memory. A control API under /__control/
// lets the tests read what arrived and inject faults. The control API has no
// CORS. It answers only a request with the header "mothtrap-control: 1" (or
// the old name "rustybar-control: 1") and a loopback Host, so that a web page
// cannot call it.
//
// It is a test tool. It is not the Mothtrap server, and it does not store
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

export const PROTOCOL_VERSION = "1.4";
export const MIB = 1024 * 1024;

/**
 * The keys that each new server knows. Each one is a valid key form. The
 * legacy keys have the prefixes of protocol 1.0 (rbs_ and rbp_). The server
 * accepts them until server v1.0.0 (PROTOCOL.md, "Changes in 1.1").
 */
export const TEST_KEYS = Object.freeze({
  server: "mts_0123456789abcdef0123456789abcdef",
  browser: "mtp_fedcba9876543210fedcba9876543210",
  disabledServer: "mts_dddddddddddddddddddddddddddddddd",
  disabledBrowser: "mtp_dddddddddddddddddddddddddddddddd",
  legacyServer: "rbs_0123456789abcdef0123456789abcdef",
  legacyBrowser: "rbp_fedcba9876543210fedcba9876543210",
  originBrowser: "mtp_a11a11a11a11a11a11a11a11a11a11a1",
});

/**
 * The list of allowed origins of the key originBrowser (PROTOCOL.md, section
 * 4, "Allowed origins"). A real server needs a browser key with this list for
 * the scenario server_allowed_origins.
 */
export const CONTRACT_ALLOWED_ORIGINS = Object.freeze(["https://allowed.example", "https://*.allowed.example"]);

const ORIGIN_FORM = /^(https?):\/\/([a-z0-9.-]+)(?::(\d{1,5}))?$/;
const DEFAULT_PORTS = { https: "443", http: "80" };

/** The parts of an origin in lowercase and with no default port, or null. */
function originParts(value) {
  const match = ORIGIN_FORM.exec(String(value).trim().toLowerCase());
  if (!match) return null;
  const [, scheme, host, port] = match;
  return { scheme, host, port: port === undefined || port === DEFAULT_PORTS[scheme] ? "" : port };
}

/**
 * True when the origin matches an entry of the list. A wildcard entry
 * "https://*.example.com" matches exactly one DNS label in front of the
 * domain.
 */
export function originAllowed(origin, list) {
  const request = originParts(origin);
  if (!request) return false;
  return list.some((entry) => {
    const wildcard = entry.includes("://*.");
    const allowed = originParts(entry.replace("://*.", "://"));
    if (!allowed || allowed.scheme !== request.scheme || allowed.port !== request.port) return false;
    if (!wildcard) return allowed.host === request.host;
    const suffix = `.${allowed.host}`;
    if (!request.host.endsWith(suffix)) return false;
    const label = request.host.slice(0, -suffix.length);
    return label.length > 0 && !label.includes(".");
  });
}

const KEY_FORM = /^(mt|rb)[sp]_[0-9a-f]{32}$/;
const UUID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BATCH_PATH = /^\/api\/ingest\/v1\/batch\/?$/;
const ANY_VERSION_PATH = /^\/api\/ingest\/[^/]+\/batch\/?$/;
const MAX_ITEMS = 100;
const MAX_CONTROL_BODY_BYTES = MIB;

/**
 * The header that each request to the control API must send. The server also
 * accepts the old name "rustybar-control: 1" of protocol 1.0.
 */
export const CONTROL_HEADERS = Object.freeze({ "mothtrap-control": "1" });
const CONTROL_HEADER_NAMES = ["mothtrap-control", "rustybar-control"];
const LOOPBACK_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i;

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
  malformed_key: "The key does not have the form of a Mothtrap key.",
  invalid_key:
    "The key is not valid for this endpoint. Copy the current key from the Keys page of the project.",
  key_disabled: "The key is disabled. Turn it on or use another key.",
  key_in_query: "A server key cannot go in the query string. Send it in the Authorization header.",
  server_key_in_browser:
    "A server key cannot send from a browser page. Use the browser key in the front end.",
  origin_not_allowed:
    "The origin of the page is not in the list of allowed origins of this browser key. Add the origin on the Keys page.",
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
    deploy: ajv.compile({ $ref: `${schema.$id}#/$defs/deploy` }),
  };
}

let sharedValidators;

/** The item types that the schema describes. */
const ITEM_VALIDATORS = ["event", "deploy"];

/**
 * The errors of the exception tree of an event (PROTOCOL.md, section 10,
 * "Linked exceptions and exception groups"). JSON Schema cannot check these
 * rules, so the server checks them in code. The errors have the shape of the
 * schema errors, with the keyword "exceptionTree". With no exception_id and
 * no parent_id, the list is a chain of protocol 1.2, and the rules do not
 * apply.
 */
export function exceptionTreeErrors(event) {
  const exceptions = Array.isArray(event?.exceptions) ? event.exceptions : [];
  const mechanisms = exceptions.map((exception) => (isPlainObject(exception?.mechanism) ? exception.mechanism : {}));
  if (!mechanisms.some((mechanism) => "exception_id" in mechanism || "parent_id" in mechanism)) return [];
  const errors = [];
  const error = (index, field, message) =>
    errors.push({ keyword: "exceptionTree", instancePath: `/exceptions/${index}/mechanism/${field}`, message });
  mechanisms.forEach((mechanism, index) => {
    if (mechanism.exception_id !== index) {
      error(index, "exception_id", `must be ${index}, the position of the exception in the list`);
    }
    if (index === 0) {
      if ("parent_id" in mechanism) error(0, "parent_id", "must not be there on the first exception");
      return;
    }
    if (!Number.isInteger(mechanism.parent_id) || mechanism.parent_id >= index) {
      error(index, "parent_id", "must name an exception before this one");
    }
    if (typeof mechanism.source !== "string") error(index, "source", "must be there on a linked exception");
  });
  return errors;
}

/**
 * The schema errors of one batch: the errors of the batch shape, the errors
 * of each event item and each deploy item, and the errors of the exception
 * tree of each event. An empty list means that the batch is valid.
 * The recording proxy of the real-server backend uses it, so that a check
 * can read the schema errors on both backends.
 */
export function validateBatch(batch) {
  sharedValidators ??= compileValidators();
  const { batch: checkBatch } = sharedValidators;
  checkBatch(batch);
  const errors = (checkBatch.errors ?? []).filter((error) => !error.instancePath.startsWith("/items/"));
  for (const [index, item] of (Array.isArray(batch?.items) ? batch.items : []).entries()) {
    const check = ITEM_VALIDATORS.includes(item?.type) ? sharedValidators[item.type] : null;
    if (check && isPlainObject(item.data) && !check(item.data)) {
      errors.push(
        ...check.errors.map((error) => ({ ...error, instancePath: `/items/${index}/data${error.instancePath}` })),
      );
    }
    if (item?.type === "event" && isPlainObject(item.data)) {
      errors.push(
        ...exceptionTreeErrors(item.data).map((error) => ({
          ...error,
          instancePath: `/items/${index}/data${error.instancePath}`,
        })),
      );
    }
  }
  return errors;
}

function defaultConfig() {
  return {
    strict: true,
    rateLimitPerMinute: 1000,
    supportedTypes: ["event", "deploy"],
    spoolFull: false,
    maxBodyBytes: 20 * MIB,
    maxItemBytes: MIB,
    failureLimit: 20,
    failureWindowSeconds: 60,
    projectId: 1,
    /** The count of request records that the server keeps. Older ones go. */
    maxRequests: 1000,
    docsUrl: "http://localhost/docs/ingest/v1",
    /**
     * The names of the protocol headers in the answers: "mothtrap" sends
     * Mothtrap-Protocol and Mothtrap-Rate-Limits, "rustybar" sends
     * Rustybar-Protocol and Rustybar-Rate-Limits. A server of protocol 1.1
     * sends both. ["rustybar"] acts as a server older than v0.5.0.
     */
    headerNames: ["mothtrap", "rustybar"],
    /** The protocol version in the answers. "1.0" acts as a server older than v0.5.0. */
    protocolVersion: PROTOCOL_VERSION,
    keys: [
      { key: TEST_KEYS.server, scope: "server", active: true },
      { key: TEST_KEYS.browser, scope: "browser", active: true },
      { key: TEST_KEYS.disabledServer, scope: "server", active: false },
      { key: TEST_KEYS.disabledBrowser, scope: "browser", active: false },
      { key: TEST_KEYS.legacyServer, scope: "server", active: true },
      { key: TEST_KEYS.legacyBrowser, scope: "browser", active: true },
      {
        key: TEST_KEYS.originBrowser,
        scope: "browser",
        active: true,
        allowedOrigins: [...CONTRACT_ALLOWED_ORIGINS],
      },
    ],
  };
}

function newState() {
  return {
    config: defaultConfig(),
    requests: [],
    events: new Map(),
    deploys: new Map(),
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

/**
 * The protocol headers under each configured name, for example
 * { "mothtrap-protocol": "1.1", "rustybar-protocol": "1.1" }.
 *
 * @param {string[]} names The prefixes, "mothtrap" and "rustybar".
 * @param {{ protocol?: string, rateLimits?: string }} values
 */
export function protocolHeaders(names, { protocol, rateLimits }) {
  const headers = {};
  for (const name of names) {
    if (protocol !== undefined) headers[`${name}-protocol`] = protocol;
    if (rateLimits !== undefined) headers[`${name}-rate-limits`] = rateLimits;
  }
  return headers;
}

function corsHeaders(names) {
  const exposed = names.flatMap((name) => [`${name}-rate-limits`, `${name}-protocol`]);
  return {
    "access-control-allow-origin": "*",
    "access-control-expose-headers": [
      "retry-after",
      "ratelimit-limit",
      "ratelimit-remaining",
      "ratelimit-reset",
      ...exposed,
      "deprecation",
      "sunset",
    ].join(", "),
  };
}

/**
 * Reads the body. Resolves null when the body is larger than maxBytes. Then
 * the server keeps no more of it, and Node discards the rest.
 */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const onData = (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.off("data", onData);
        req.resume();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    };
    req.on("data", onData);
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Creates a reference server. Call listen() to start it.
 *
 * @param {{ host?: string, port?: number, config?: object, allowRemote?: boolean }} [options]
 *   allowRemote: true lets the control API answer a Host that is not a
 *   loopback name. Use it only on a closed network.
 */
export function createReferenceServer(options = {}) {
  const allowRemote = options.allowRemote === true;
  const validators = compileValidators();
  let state = newState();
  const baseConfig = options.config ?? {};
  Object.assign(state.config, baseConfig);

  function keyRecord(key) {
    return state.config.keys.find((record) => record.key === key);
  }

  /** The record of an active browser key with a list of allowed origins, or null. */
  function limitedBrowserKey(key) {
    const record = key ? keyRecord(key) : undefined;
    if (!record?.active || record.scope !== "browser" || !(record.allowedOrigins?.length > 0)) return null;
    return record;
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

  /**
   * Keeps one deploy for each id (PROTOCOL.md, section 8). A second deploy
   * with the same id counts as a duplicate.
   */
  function storeDeploy(id, data, record) {
    const existing = state.deploys.get(id);
    if (existing) {
      existing.duplicates += 1;
      return;
    }
    state.deploys.set(id, {
      id,
      data,
      scope: record.scope,
      duplicates: 0,
      received_at: new Date().toISOString(),
    });
  }

  /** Reads the body into the record. Returns false when it is over the limit. */
  async function readIngestBody(req, entry) {
    const raw = await readBody(req, state.config.maxBodyBytes);
    if (raw === null) return false;
    entry.raw = raw;
    entry.raw_bytes = raw.length;
    return true;
  }

  function record(entry) {
    state.requests.push(entry);
    const extra = state.requests.length - Math.max(1, state.config.maxRequests);
    if (extra > 0) state.requests.splice(0, extra);
  }

  async function handleIngest(req, res, url, entry) {
    const now = Date.now();
    const names = state.config.headerNames;
    const cors = corsHeaders(names);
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
    // Each answer has the protocol header (PROTOCOL.md, "Changes in 1.1").
    const fail = (status, code, headers = {}, message = MESSAGES[code]) =>
      send(
        status,
        { error: { code, message: message ?? code, docs: `${state.config.docsUrl}#${code}` } },
        { ...protocolHeaders(names, { protocol: state.config.protocolVersion }), ...headers },
      );

    if (!BATCH_PATH.test(url.pathname)) {
      if (ANY_VERSION_PATH.test(url.pathname)) return fail(404, "unknown_version");
      return fail(404, "not_found");
    }

    if (req.method === "OPTIONS") {
      entry.preflight = true;
      // A browser key in the query with a list: only an allowed origin gets
      // the CORS headers (PROTOCOL.md, section 4, "Allowed origins").
      const listed = limitedBrowserKey(url.searchParams.get("key"));
      let allowOrigin = "*";
      if (listed) {
        const origin = req.headers.origin;
        if (!origin || !originAllowed(origin, listed.allowedOrigins)) {
          const body = {
            error: {
              code: "origin_not_allowed",
              message: MESSAGES.origin_not_allowed,
              docs: `${state.config.docsUrl}#origin_not_allowed`,
            },
          };
          entry.status = 403;
          entry.response = body;
          entry.response_headers = { "content-type": "application/json" };
          res.writeHead(403, entry.response_headers);
          res.end(JSON.stringify(body));
          return;
        }
        allowOrigin = origin;
      }
      entry.status = 204;
      entry.response_headers = {
        "access-control-allow-origin": allowOrigin,
        ...(allowOrigin === "*" ? {} : { vary: "Origin" }),
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": [
          "authorization",
          "content-type",
          "content-encoding",
          ...names.map((name) => `${name}-protocol`),
        ].join(", "),
        "access-control-max-age": "3600",
      };
      res.writeHead(204, entry.response_headers);
      res.end();
      return;
    }
    if (req.method !== "POST") return fail(405, "method_not_allowed", { allow: "POST, OPTIONS" });

    const fault = state.faults.shift();
    entry.fault = fault ?? null;
    if (fault) {
      // Keep the batch of a faulted request, so that a check can read its ids.
      if (!(await readIngestBody(req, entry))) return fail(413, "body_too_large");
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
    if (fault?.largeBytes) {
      entry.status = fault.status ?? 202;
      res.writeHead(entry.status, { ...cors, "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: 0, rejected: 0, items: [], padding: "x".repeat(fault.largeBytes) }));
      return;
    }
    if (fault?.html) {
      entry.status = fault.status ?? 200;
      const location = fault.location ? { location: fault.location } : {};
      res.writeHead(entry.status, { ...cors, ...location, "content-type": "text/html" });
      res.end("<!doctype html><title>Proxy</title><p>Not the Mothtrap server.</p>");
      return;
    }
    if (fault?.status) {
      const headers = {};
      if (fault.retryAfter !== undefined) headers["retry-after"] = String(fault.retryAfter);
      if (fault.rateLimits) Object.assign(headers, protocolHeaders(names, { rateLimits: fault.rateLimits }));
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
    if (record.scope === "browser" && record.allowedOrigins?.length > 0) {
      const origin = req.headers.origin;
      // The refusal keeps "*", so that a browser SDK can read the code.
      if (!origin || !originAllowed(origin, record.allowedOrigins)) return fail(403, "origin_not_allowed");
      cors["access-control-allow-origin"] = origin;
      cors.vary = "Origin";
    }

    // Step 6: the spool.
    if (state.config.spoolFull) {
      return fail(429, "spool_full", {
        "retry-after": "30",
        ...protocolHeaders(names, { rateLimits: "30::project:spool_full" }),
      });
    }

    // The body.
    const mediaType = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json" && mediaType !== "text/plain") {
      return fail(415, "unsupported_media_type");
    }
    // The server reads the body only after the key checks.
    if (entry.raw === undefined && !(await readIngestBody(req, entry))) {
      return fail(413, "body_too_large");
    }
    const raw = entry.raw;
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
      const check = ITEM_VALIDATORS.includes(item.type) ? validators[item.type] : null;
      if (state.config.strict && check && !check(item.data)) {
        const error = check.errors[0];
        entry.schema_errors = [...(entry.schema_errors ?? []), ...check.errors];
        return reject(
          "invalid_item",
          `The ${item.type} does not match the schema: ${error.instancePath || "/"} ${error.message}.`,
          `/items/${index}/data${error.instancePath}`,
        );
      }
      const tree = state.config.strict && item.type === "event" ? exceptionTreeErrors(item.data) : [];
      if (tree.length > 0) {
        entry.schema_errors = [...(entry.schema_errors ?? []), ...tree];
        return reject(
          "invalid_item",
          `The exception tree is not valid: ${tree[0].instancePath} ${tree[0].message}.`,
          `/items/${index}/data${tree[0].instancePath}`,
        );
      }
      candidates.push({ item, result });
    });

    // The rate limit: a partial take (PROTOCOL.md, section 7).
    const bucket = bucketFor(record, now);
    const given = bucket.take(candidates.length, now);
    candidates.forEach(({ item, result }, position) => {
      if (position < given && item.type === "deploy") {
        storeDeploy(result.id, item.data, record);
      } else if (position < given) {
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
      ...protocolHeaders(names, { protocol: state.config.protocolVersion }),
    };
    const limits = [];
    if (unsupported.size > 0) limits.push(`86400:${[...unsupported].join(";")}:server:unsupported`);

    if (candidates.length > 0 && given === 0) {
      const wait = Math.max(1, bucket.resetSeconds(now));
      limits.push(`${wait}::key:rate_limited`);
      return fail(429, "rate_limited", {
        ...rateHeaders,
        "retry-after": String(wait),
        ...protocolHeaders(names, { rateLimits: limits.join(",") }),
      });
    }

    const accepted = results.filter((result) => result.status === "accepted").length;
    const body = {
      protocol: state.config.protocolVersion,
      project_id: record.projectId ?? state.config.projectId,
      accepted,
      rejected: results.length - accepted,
      items: results,
    };
    const headers = { ...rateHeaders };
    if (limits.length > 0) Object.assign(headers, protocolHeaders(names, { rateLimits: limits.join(",") }));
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
    // No CORS header: a web page cannot read an answer of the control API.
    const reply = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (!CONTROL_HEADER_NAMES.some((name) => req.headers[name] === "1")) {
      return reply(403, {
        error: {
          code: "control_header_required",
          message: "Send the header mothtrap-control: 1. The control API is for test tools only.",
        },
      });
    }
    if (!allowRemote && !LOOPBACK_HOST.test(req.headers.host ?? "")) {
      return reply(403, {
        error: {
          code: "control_host_not_allowed",
          message: "The control API answers only a loopback Host, for example 127.0.0.1.",
        },
      });
    }
    const route = `${req.method} ${url.pathname.replace(/\/$/, "")}`;
    let input = {};
    if (req.method === "POST") {
      const raw = await readBody(req, MAX_CONTROL_BODY_BYTES);
      if (raw === null) return reply(413, { error: { code: "body_too_large" } });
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
      case "GET /__control/deploys":
        return reply(200, [...state.deploys.values()]);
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
    const control = url.pathname.startsWith("/__control/");
    try {
      if (control) {
        await handleControl(req, res, url);
        return;
      }
      const entry = {
        at: new Date().toISOString(),
        received_ms: Date.now(),
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: { ...req.headers },
        batch: null,
        status: null,
      };
      record(entry);
      try {
        await handleIngest(req, res, url, entry);
      } finally {
        // The record keeps the decoded batch. The raw body is not needed more.
        delete entry.raw;
      }
      if (entry.dropped_response) res.socket?.destroy();
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, {
          "content-type": "application/json",
          ...(control ? {} : corsHeaders(state.config.headerNames)),
        });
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
