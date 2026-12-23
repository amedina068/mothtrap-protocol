// The recording proxy of the real-server backend.
//
// It stands between the drivers and a real Mothtrap server. It forwards each
// request and keeps a record of it in the shape of the reference server
// records: method, headers, query, the decoded batch, the status, the answer
// and its headers. A scenario check reads these records, as it reads the
// records of the reference server.
//
// The proxy also applies the faults of a scenario (dropResponse, delayMs,
// html, status) before or after the real server, so that the retry scenarios
// of an SDK run against a real server too.
//
// The records never hold a key. The proxy replaces each key value in the
// Authorization header and in the query with a placeholder.

import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import zlib from "node:zlib";
import { protocolHeaders, validateBatch } from "../server/server.mjs";

/** The headers that a proxy must not forward (RFC 9110, section 7.6.1). */
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "host",
  "content-length",
]);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers":
    "retry-after, ratelimit-limit, ratelimit-remaining, ratelimit-reset, mothtrap-rate-limits, mothtrap-protocol, rustybar-rate-limits, rustybar-protocol, deprecation, sunset",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The prefix of a key and a mark, so that a record shows the scope but not the secret. */
export function redactKey(value) {
  const match = /^((?:mt|rb)[sp]_)[0-9a-f]{32}$/.exec(value ?? "");
  if (match) return `${match[1]}[redacted]`;
  return value ? "[redacted]" : value;
}

function redactHeaders(headers) {
  const copy = { ...headers };
  if (copy.authorization !== undefined) {
    const bearer = /^(Bearer\s+)(\S+)\s*$/i.exec(copy.authorization);
    copy.authorization = bearer ? `${bearer[1]}${redactKey(bearer[2])}` : "[redacted]";
  }
  return copy;
}

function decode(raw, encodingHeader) {
  const encodings = (encodingHeader ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value !== "" && value !== "identity");
  let body = raw;
  for (const encoding of encodings.reverse()) {
    if (encoding === "gzip" || encoding === "x-gzip") body = zlib.gunzipSync(body);
    else if (encoding === "deflate") body = zlib.inflateSync(body);
    else if (encoding === "br") body = zlib.brotliDecompressSync(body);
    else if (encoding === "zstd" && typeof zlib.zstdDecompressSync === "function")
      body = zlib.zstdDecompressSync(body);
    else throw new Error(`unknown encoding ${encoding}`);
  }
  return body;
}

function readAll(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

/**
 * Sends the request to the real server and resolves the answer with its raw
 * body. The body of the answer stays as the server sent it.
 */
function forward(upstream, req, raw) {
  const target = new URL(req.url ?? "/", upstream);
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (!HOP_BY_HOP.has(name)) headers[name] = value;
  }
  headers.host = target.host;
  if (raw.length > 0 || req.method === "POST") headers["content-length"] = String(raw.length);
  const send = target.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const outgoing = send(target, { method: req.method, headers, timeout: 60_000 }, (answer) => {
      readAll(answer).then(
        (body) => resolve({ status: answer.statusCode, headers: answer.headers, body }),
        reject,
      );
    });
    outgoing.on("timeout", () => outgoing.destroy(new Error("The real server did not answer in 60 s.")));
    outgoing.on("error", reject);
    outgoing.end(raw);
  });
}

function parseJson(buffer) {
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Creates the recording proxy in front of the real server at `upstream`.
 * Call listen() to start it.
 */
export function createRecordingProxy({ upstream, maxRequests = 1000 }) {
  let requests = [];
  let faults = [];
  let generation = 0;

  function record(entry) {
    requests.push(entry);
    const extra = requests.length - maxRequests;
    if (extra > 0) requests.splice(0, extra);
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://proxy.local");
    const query = Object.fromEntries(url.searchParams);
    const queryKey = query.key;
    if (queryKey !== undefined) query.key = redactKey(queryKey);
    const bearer = /^Bearer\s+\S+\s*$/i.test(req.headers.authorization ?? "");
    const entry = {
      at: new Date().toISOString(),
      received_ms: Date.now(),
      method: req.method,
      path: url.pathname,
      query,
      headers: redactHeaders(req.headers),
      key_source: bearer ? "header" : queryKey ? "query" : null,
      batch: null,
      status: null,
    };
    const ingest = url.pathname.startsWith("/api/ingest/");
    if (ingest) record(entry);

    const raw = await readAll(req);
    entry.raw_bytes = raw.length;
    if (req.method === "POST") {
      try {
        const decoded = decode(raw, req.headers["content-encoding"]);
        entry.decoded_bytes = decoded.length;
        entry.batch = parseJson(decoded);
      } catch {
        entry.batch = null;
      }
      if (entry.batch !== null) {
        const errors = validateBatch(entry.batch);
        if (errors.length > 0) entry.schema_errors = errors;
      }
    }

    const fault = ingest && req.method === "POST" ? faults.shift() : undefined;
    entry.fault = fault ?? null;
    if (fault?.delayMs) {
      const before = generation;
      await sleep(fault.delayMs);
      if (generation !== before || req.socket.destroyed) {
        res.destroy();
        return;
      }
    }
    if (fault?.largeBytes) {
      entry.status = fault.status ?? 202;
      res.writeHead(entry.status, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: 0, rejected: 0, items: [], padding: "x".repeat(fault.largeBytes) }));
      return;
    }
    if (fault?.html) {
      entry.status = fault.status ?? 200;
      const location = fault.location ? { location: fault.location } : {};
      res.writeHead(entry.status, { ...CORS, ...location, "content-type": "text/html" });
      res.end("<!doctype html><title>Proxy</title><p>Not the Mothtrap server.</p>");
      return;
    }
    if (fault?.status) {
      const headers = { ...CORS, "content-type": "application/json" };
      if (fault.retryAfter !== undefined) headers["retry-after"] = String(fault.retryAfter);
      if (fault.rateLimits) Object.assign(headers, protocolHeaders(["mothtrap", "rustybar"], { rateLimits: fault.rateLimits }));
      const code = fault.code ?? "internal_error";
      const body = { error: { code, message: fault.message ?? code } };
      entry.status = fault.status;
      entry.response = body;
      entry.response_headers = headers;
      res.writeHead(fault.status, headers);
      res.end(JSON.stringify(body));
      return;
    }

    let answer;
    try {
      answer = await forward(upstream, req, raw);
    } catch (error) {
      entry.status = 502;
      entry.proxy_error = String(error?.message ?? error);
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "proxy_error", message: entry.proxy_error } }));
      return;
    }

    entry.status = answer.status;
    entry.response_headers = { ...answer.headers };
    let text = answer.body;
    try {
      text = decode(answer.body, answer.headers["content-encoding"]);
    } catch {
      // Keep the raw body. The record then has no parsed answer.
    }
    entry.response = parseJson(text);

    if (fault?.dropResponse) {
      // The real server kept the items. The client gets no answer.
      entry.dropped_response = true;
      res.socket?.destroy();
      return;
    }

    const headers = {};
    for (const [name, value] of Object.entries(answer.headers)) {
      if (!HOP_BY_HOP.has(name)) headers[name] = value;
    }
    res.writeHead(answer.status, headers);
    res.end(answer.body);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: "proxy_error", message: String(error?.message) } }));
      } else {
        res.destroy();
      }
    });
  });

  return {
    /** The records of the ingest requests, oldest first. */
    get requests() {
      return requests;
    },
    reset() {
      requests = [];
      faults = [];
      generation += 1;
    },
    addFaults(list) {
      faults.push(...list);
    },
    /** @returns {Promise<string>} the base URL */
    listen(port = 0, host = "127.0.0.1") {
      return new Promise((resolve) => {
        server.listen(port, host, () => resolve(`http://${host}:${server.address().port}`));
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
