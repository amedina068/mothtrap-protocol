// The two backends of the runner.
//
// - The reference backend starts the reference server of server/ in this
//   process. A scenario can change its config and read its state through the
//   control API.
// - The real-server backend sends to a running Mothtrap server. A recording
//   proxy in this process stands in front of the server, keeps a record of
//   each request and applies the faults. The runner reads what the server
//   stored through the REST API (/api/v1) with an API token. A real server
//   has no control API, so a scenario that changes the server config is
//   skipped.
//
// Both backends give the same Context to a scenario check.

import assert from "node:assert/strict";
import { CONTROL_HEADERS, createReferenceServer, PROTOCOL_VERSION, TEST_KEYS } from "../server/server.mjs";
import { Context } from "./context.mjs";
import { createRecordingProxy } from "./proxy.mjs";
import { faultsFor } from "./selection.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The minor number of a protocol version, for example 2 for "1.2". */
function minor(version) {
  const match = /^1\.(\d+)$/.exec(version ?? "");
  return match ? Number(match[1]) : null;
}

/**
 * The reason to skip a scenario of a newer protocol, or null. A scenario sets
 * `protocol` to the oldest protocol version that it needs, for example
 * "1.2" for a deploy item. A server of an older protocol answers
 * unsupported_item_type for the new item, so the scenario cannot pass.
 */
export function protocolSkip(scenario, version) {
  if (!scenario.protocol) return null;
  if (minor(version) === null) {
    return `The server does not send its protocol version. The scenario needs protocol ${scenario.protocol}.`;
  }
  if (minor(version) < minor(scenario.protocol)) {
    return `The server has protocol ${version}. The scenario needs protocol ${scenario.protocol}.`;
  }
  return null;
}

/**
 * The protocol version of the server at the base URL: the value of
 * Mothtrap-Protocol, or of Rustybar-Protocol of a server older than v0.5.0.
 * Each answer of the ingest path has the header. The probe is a GET, so it
 * gets 405, it needs no key, and it does not count as a key failure.
 */
export async function serverProtocol(base) {
  const response = await fetch(`${base}/api/ingest/v1/batch`, { method: "GET" });
  await response.arrayBuffer();
  return response.headers.get("mothtrap-protocol") ?? response.headers.get("rustybar-protocol");
}

export class ReferenceBackend {
  name = "reference";

  async start() {
    this.reference = createReferenceServer();
    this.base = await this.reference.listen();
    return { url: this.base, controlUrl: this.base };
  }

  /** The reason to skip the scenario on this backend, or null. */
  skipReason(scenario) {
    return scenario.requiresRealServer ?? protocolSkip(scenario, PROTOCOL_VERSION);
  }

  /** Resets the server for the scenario. Resolves the keys of the run. */
  async prepare(scenario, driver) {
    await this.#control("reset", {});
    if (scenario.server) await this.#control("config", scenario.server);
    if (scenario.faults) await this.#control("faults", faultsFor(scenario, driver));
    return {
      server: TEST_KEYS.server,
      browser: TEST_KEYS.browser,
      disabledServer: TEST_KEYS.disabledServer,
      disabledBrowser: TEST_KEYS.disabledBrowser,
      legacyServer: TEST_KEYS.legacyServer,
      legacyBrowser: TEST_KEYS.legacyBrowser,
      originBrowser: TEST_KEYS.originBrowser,
    };
  }

  async requestCount() {
    const response = await fetch(`${this.base}/__control/requests`, { headers: CONTROL_HEADERS });
    return (await response.json()).length;
  }

  load(extra) {
    return Context.load(this.base, { ...extra, backend: this.name });
  }

  /** The reference backend has no secret to hide. */
  redact(text) {
    return String(text ?? "");
  }

  close() {
    return this.reference.close();
  }

  #control(path, body) {
    return fetch(`${this.base}/__control/${path}`, {
      method: "POST",
      headers: CONTROL_HEADERS,
      body: JSON.stringify(body),
    });
  }
}

export class RealServerBackend {
  name = "real";

  /**
   * @param {object} options
   * @param {string} options.url The base URL of the Mothtrap server.
   * @param {string} options.serverKey An active server key (mts_).
   * @param {string} options.browserKey An active browser key (mtp_) of the same project.
   * @param {string} options.apiToken An API token with the ability issues:read.
   * @param {string} [options.disabledServerKey] A disabled server key.
   * @param {string} [options.disabledBrowserKey] A disabled browser key.
   * @param {string} [options.legacyServerKey] An active server key with the old prefix rbs_.
   * @param {string} [options.legacyBrowserKey] An active browser key with the old prefix rbp_.
   * @param {string} [options.originBrowserKey] An active browser key of the same project with the
   *   allowed origins CONTRACT_ALLOWED_ORIGINS of server.mjs.
   * @param {number} [options.storeTimeoutMs] How long to wait for the worker to store the events.
   * @param {boolean} [options.projectPerScenario] Create a new project for each scenario run
   *   through POST /api/v1/projects, and use its keys. The token then needs projects:write.
   */
  constructor(options) {
    this.options = options;
    this.url = options.url.replace(/\/+$/, "");
    this.storeTimeoutMs = options.storeTimeoutMs ?? 30_000;
    this.secrets = [
      options.serverKey,
      options.browserKey,
      options.apiToken,
      options.disabledServerKey,
      options.disabledBrowserKey,
      options.legacyServerKey,
      options.legacyBrowserKey,
      options.originBrowserKey,
    ].filter((value) => typeof value === "string" && value.length > 0);
  }

  async start() {
    this.proxy = createRecordingProxy({ upstream: this.url });
    const base = await this.proxy.listen();
    this.protocol = await serverProtocol(this.url);
    if (this.options.serverKey) await this.#waitForKey(this.options.serverKey);
    // A real server has no control API.
    return { url: base, controlUrl: "" };
  }

  skipReason(scenario) {
    if (scenario.server) {
      const names = Object.keys(scenario.server).join(", ");
      return `The scenario changes the server config (${names}) through the control API. A real server has no control API.`;
    }
    if (
      scenario.needs?.includes("disabled_keys") &&
      !(this.options.disabledServerKey && this.options.disabledBrowserKey)
    ) {
      return "The scenario needs disabled keys. Set MOTHTRAP_CONTRACT_DISABLED_SERVER_KEY and MOTHTRAP_CONTRACT_DISABLED_BROWSER_KEY.";
    }
    if (
      scenario.needs?.includes("legacy_keys") &&
      !(this.options.legacyServerKey && this.options.legacyBrowserKey)
    ) {
      return "The scenario needs active keys with the old prefixes rbs_ and rbp_. Set MOTHTRAP_CONTRACT_LEGACY_SERVER_KEY and MOTHTRAP_CONTRACT_LEGACY_BROWSER_KEY.";
    }
    if (scenario.needs?.includes("origin_key") && !this.options.originBrowserKey) {
      return "The scenario needs a browser key with the allowed origins https://allowed.example and https://*.allowed.example. Set MOTHTRAP_CONTRACT_ORIGIN_BROWSER_KEY. Mothtrap server v0.5.0 has no allowed origins.";
    }
    return protocolSkip(scenario, this.protocol);
  }

  async prepare(scenario, driver) {
    this.proxy.reset();
    if (scenario.faults) this.proxy.addFaults(faultsFor(scenario, driver));
    const keys = {
      server: this.options.serverKey,
      browser: this.options.browserKey,
      disabledServer: this.options.disabledServerKey ?? "",
      disabledBrowser: this.options.disabledBrowserKey ?? "",
      legacyServer: this.options.legacyServerKey ?? "",
      legacyBrowser: this.options.legacyBrowserKey ?? "",
      originBrowser: this.options.originBrowserKey ?? "",
    };
    if (this.options.projectPerScenario) {
      const project = this.projects?.get(`${driver.name}/${scenario.name}`);
      if (!project) throw new Error(`No project was made for ${driver.name} / ${scenario.name}.`);
      keys.server = project.server_key;
      keys.browser = project.browser_key;
    }
    return keys;
  }

  /**
   * With projectPerScenario: makes one project for each run before the first
   * run. The server loads new keys on a timer, so a new key can get
   * invalid_key for some seconds. The method waits until the server knows
   * the newest key.
   *
   * @param {{ driver: string, scenario: string }[]} runs
   */
  async plan(runs) {
    if (!this.options.projectPerScenario) return;
    this.projects = new Map();
    const stamp = Date.now();
    for (const { driver, scenario } of runs) {
      const project = await this.#createProject(`contract ${driver} ${scenario} ${stamp}`);
      this.secrets.push(project.server_key, project.browser_key);
      this.projects.set(`${driver}/${scenario}`, project);
    }
    const newest = [...this.projects.values()].at(-1);
    if (newest) await this.#waitForKey(newest.server_key);
  }

  /**
   * Waits until the server knows the key. The server loads new keys on a
   * timer, so a key of a new project can get invalid_key for some seconds.
   * The probe body is not a batch: a known key gets 400, and no event is
   * stored.
   */
  async #waitForKey(key) {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const response = await fetch(`${this.url}/api/ingest/v1/batch`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: "{}",
      });
      if (response.status !== 403) return;
      if (Date.now() > deadline) throw new Error("The server did not accept the server key in 30 s.");
      await sleep(1000);
    }
  }

  /**
   * A new project through the REST API. Resolves its keys from
   * connection.mothtrap, or from connection.rustybar of a server older than
   * v0.5.0.
   */
  async #createProject(name) {
    const response = await fetch(`${this.url}/api/v1/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.options.apiToken}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name }),
    });
    if (response.status !== 201) {
      throw new Error(`POST /api/v1/projects answered ${response.status}. The token needs projects:write.`);
    }
    const connection = (await response.json()).data?.connection;
    const keys = connection?.mothtrap ?? connection?.rustybar;
    if (!keys?.server_key || !keys?.browser_key) {
      throw new Error("POST /api/v1/projects gave no Mothtrap keys.");
    }
    return keys;
  }

  async requestCount() {
    return this.proxy.requests.length;
  }

  /** Replaces each key and the API token in a text with a placeholder. */
  redact(text) {
    let result = String(text ?? "");
    for (const secret of this.secrets) result = result.split(secret).join("[redacted]");
    return result;
  }

  async load(extra) {
    const requests = structuredClone(this.proxy.requests);
    const events = acceptedEvents(requests);
    const stored = await this.#readStored(events);
    const issues = await this.#issues(events, stored);
    const deploys = acceptedDeploys(requests);
    const storedDeploys = await this.#readStoredDeploys(deploys);
    return new Context({ requests, events, issues, stored, deploys, storedDeploys, backend: this.name, ...extra });
  }

  close() {
    return this.proxy.close();
  }

  async #get(path) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fetch(`${this.url}/api/v1${path}`, {
        headers: { authorization: `Bearer ${this.options.apiToken}`, accept: "application/json" },
      });
      if (response.status === 429) {
        await sleep(Math.min(60, Number(response.headers.get("retry-after")) || 1) * 1000);
        continue;
      }
      if (response.status === 404) return null;
      if (response.status === 403) {
        throw new Error(`GET /api/v1${path} answered 403. The API token needs issues:read and releases:read.`);
      }
      if (!response.ok) {
        const text = (await response.text()).slice(0, 300);
        throw new Error(`GET /api/v1${path} answered ${response.status}: ${text}`);
      }
      return response.json();
    }
    throw new Error(`GET /api/v1${path} was rate limited 5 times.`);
  }

  /**
   * Reads each accepted event through the REST API. The worker stores an
   * event some time after the 202 answer, so the read waits for it. An event
   * that is not there when the time is over gets null.
   */
  async #readStored(events) {
    const deadline = Date.now() + this.storeTimeoutMs;
    const stored = [];
    for (const event of events) {
      let found = null;
      for (;;) {
        found = (await this.#get(`/projects/${event.project_id}/events/${event.id}`))?.data ?? null;
        if (found !== null || Date.now() > deadline) break;
        await sleep(200);
      }
      stored.push(found);
    }
    return stored;
  }

  /**
   * Reads each accepted deploy through the REST API: the release of the
   * deploy in GET /projects/{project}/releases, then the deploys of that
   * release in GET /projects/{project}/releases/{release}/deploys. Each entry
   * is the list of the stored rows with the id of the deploy. The token needs
   * the ability releases:read. The worker stores a deploy some time after the
   * 202 answer, so the read waits for it.
   */
  async #readStoredDeploys(deploys) {
    const deadline = Date.now() + this.storeTimeoutMs;
    const stored = [];
    for (const deploy of deploys) {
      let rows = [];
      for (;;) {
        rows = await this.#deployRows(deploy);
        if (rows.length > 0 || Date.now() > deadline) break;
        await sleep(200);
      }
      stored.push(rows);
    }
    return stored;
  }

  async #deployRows(deploy) {
    const releases = await this.#get(`/projects/${deploy.project_id}/releases?per_page=100`);
    const release = releases?.data?.find((row) => row.version === deploy.data.release);
    if (!release) return [];
    const body = await this.#get(`/projects/${deploy.project_id}/releases/${release.id}/deploys?per_page=100`);
    return (body?.data ?? []).filter((row) => row.client_id === deploy.id);
  }

  /**
   * The issues of the stored events, in the order of the first event of
   * each. times_seen counts only the events of this scenario: it is the
   * counter of the server minus the stored events of the issue from earlier
   * scenarios or runs. Thus a server that was used before gives the same
   * result.
   */
  async #issues(events, stored) {
    const ids = new Set(events.map((event) => event.id));
    const issues = new Map();
    stored.forEach((entry, index) => {
      if (!entry?.issue) return;
      const issue = issues.get(entry.issue.id) ?? {
        id: entry.issue.id,
        title: entry.issue.title,
        culprit: entry.issue.culprit,
        level: entry.issue.level,
        times_seen_total: entry.issue.times_seen,
        event_ids: [],
      };
      issue.event_ids.push(events[index].id);
      issues.set(issue.id, issue);
    });
    for (const issue of issues.values()) {
      // Read the issue again: the counter now has each event of the scenario.
      const fresh = (await this.#get(`/issues/${issue.id}`))?.data?.issue;
      if (fresh) issue.times_seen_total = fresh.times_seen;
      let older = 0;
      let cursor = null;
      for (let page = 0; page < 50; page += 1) {
        const query = `per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const body = await this.#get(`/issues/${issue.id}/events?${query}`);
        if (!body) break;
        older += body.data.filter((row) => !ids.has(row.event_id)).length;
        cursor = body.meta?.next_cursor ?? null;
        if (!cursor) break;
      }
      issue.times_seen = issue.times_seen_total - older;
    }
    return [...issues.values()];
  }
}

/**
 * The accepted events of the records, one for each id, in the order of
 * arrival. The answer of the server says which items it accepted. The event
 * data is the data that the client sent.
 */
export function acceptedEvents(requests) {
  const events = new Map();
  for (const request of requests) {
    if (request.method !== "POST") continue;
    const results = request.response?.items;
    if (!Array.isArray(results)) continue;
    results.forEach((result, index) => {
      if (result?.status !== "accepted") return;
      const item = request.batch?.items?.[index];
      if (item?.type !== "event") return;
      const existing = events.get(result.id);
      if (existing) {
        existing.duplicates += 1;
        return;
      }
      events.set(result.id, {
        id: result.id,
        data: item.data,
        sdk: request.batch.sdk ?? { name: "unknown" },
        project_id: request.response.project_id,
        duplicates: 0,
        received_at: request.at,
      });
    });
  }
  return [...events.values()];
}

/**
 * The accepted deploy items of the records, one for each id, in the order of
 * arrival (PROTOCOL.md, section 12).
 */
export function acceptedDeploys(requests) {
  const deploys = new Map();
  for (const request of requests) {
    if (request.method !== "POST") continue;
    const results = request.response?.items;
    if (!Array.isArray(results)) continue;
    results.forEach((result, index) => {
      if (result?.status !== "accepted") return;
      const item = request.batch?.items?.[index];
      if (item?.type !== "deploy") return;
      const existing = deploys.get(result.id);
      if (existing) {
        existing.duplicates += 1;
        return;
      }
      deploys.set(result.id, {
        id: result.id,
        data: item.data,
        project_id: request.response.project_id,
        duplicates: 0,
        received_at: request.at,
      });
    });
  }
  return [...deploys.values()];
}

/**
 * The check that each scenario gets on the real server: the server stored
 * each event and each deploy that it accepted.
 */
export function assertStored(ctx) {
  ctx.deploys.forEach((deploy, index) => {
    assert.ok(
      ctx.storedDeploys[index]?.length > 0,
      `The server answered "accepted" for the deploy ${deploy.id}, but GET /api/v1 has no such deploy.`,
    );
  });
  ctx.events.forEach((event, index) => {
    const entry = ctx.stored[index];
    assert.ok(
      entry,
      `The server answered "accepted" for the event ${event.id}, but GET /api/v1 has no such event.`,
    );
    assert.equal(entry.event?.event_id?.replaceAll("-", ""), event.id.replaceAll("-", ""));
  });
}
