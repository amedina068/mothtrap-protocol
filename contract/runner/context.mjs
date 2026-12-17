// The view of one scenario run that a scenario check reads.
import assert from "node:assert/strict";
import { CONTROL_HEADERS } from "../server/server.mjs";

export class Context {
  static async load(base, extra) {
    const get = async (path) =>
      (await fetch(`${base}/__control/${path}`, { headers: CONTROL_HEADERS })).json();
    const [requests, events, issues] = await Promise.all([
      get("requests"),
      get("events"),
      get("issues"),
    ]);
    return new Context({ requests, events, issues, ...extra });
  }

  constructor({ requests, events, issues, driver, output, release, environment, backend = "reference", stored = [] }) {
    /** "reference" or "real". */
    this.backend = backend;
    /**
     * The real-server backend only: what the server stored for each accepted
     * event, in the order of `events`. Each entry is the `data` of
     * GET /api/v1/projects/{project}/events/{event_id}: `issue`, `event`,
     * `exceptions`, `breadcrumbs`, `tags`, `user`, `request` and `contexts`.
     */
    this.stored = stored;
    /** Each request that reached the ingest path, in order. */
    this.requests = requests;
    /** The POST requests only. */
    this.posts = requests.filter((request) => request.method === "POST");
    /** The accepted events, one for each id. */
    this.events = events;
    /** The groups of the reference grouping model. */
    this.issues = issues;
    this.driver = driver;
    /** The last JSON line that the driver printed. */
    this.output = output;
    this.release = release;
    this.environment = environment;
  }

  /** The event data of the accepted events, in the order of arrival. */
  get eventData() {
    return this.events.map((event) => event.data);
  }

  /** Each item of each POST body, also items of refused requests. */
  get sentItems() {
    return this.posts.flatMap((request) => request.batch?.items ?? []);
  }

  /** The one accepted event. Fails when the run did not make exactly one. */
  onlyEvent() {
    assert.equal(
      this.events.length,
      1,
      `Expected 1 accepted event, got ${this.events.length}. Statuses: ${this.posts.map((r) => r.status).join(",")}`,
    );
    return this.events[0].data;
  }

  /** The schema errors that the reference server found. */
  schemaErrors() {
    return this.requests.flatMap((request) => request.schema_errors ?? []);
  }

  isServerSdk() {
    return this.events.some((event) => event.data.platform === "php") || this.driver.kind === "server";
  }
}
