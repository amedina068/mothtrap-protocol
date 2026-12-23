// A small client that obeys the outage rules of PROTOCOL.md, section 7, and
// the steps of the outage scenarios. The two reference drivers use it. The
// tests of the runner change one rule at a time (runner/fixtures), so that
// they prove that each scenario fails for a client that breaks the rule.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const env = process.env;
const RETRY = [null, 408, 500, 502, 503, 504];
const MAX_ITEMS = 100;
const TURN_OFF = [401, 403, 404, 405];
const APP_PATH_LIMIT_MS = 2000;
const SLOW_FLUSH_MS = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The JSON value of the text, or null, for example for the HTML of a proxy. */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The pause of one process: `until` is the end of the pause, or 0. */
export class MemoryStore {
  #until = 0;

  until() {
    return this.#until;
  }

  startPause(until) {
    this.#until = until;
  }

  clear() {
    this.#until = 0;
  }

  /** True for the one caller that can send the probe of this pause. */
  claimProbe() {
    return true;
  }
}

/**
 * The pause of all the processes that use the same folder. A real SDK also
 * gives a time limit to the claim of the probe, because a process can die.
 */
export class FileStore {
  constructor(folder) {
    this.folder = folder;
  }

  until() {
    try {
      return Number(readFileSync(join(this.folder, "until"), "utf8"));
    } catch {
      return 0;
    }
  }

  startPause(until) {
    const temporary = join(this.folder, randomUUID());
    writeFileSync(temporary, String(until));
    renameSync(temporary, join(this.folder, "until"));
  }

  clear() {
    rmSync(join(this.folder, "until"), { force: true });
  }

  claimProbe() {
    try {
      closeSync(openSync(join(this.folder, `probe-${this.until()}`), "wx"));
      return true;
    } catch {
      return false;
    }
  }
}

export class OutageClient {
  queue = [];
  dropped = 0;
  /** True after Mothtrap refused the key. The client sends nothing more. */
  off = false;
  redirect = "manual";

  constructor({ appPath, store = new MemoryStore() }) {
    this.appPath = appPath;
    this.store = store;
    this.pauseMs = Number(env.MOTHTRAP_OUTAGE_PAUSE_MS || 60_000);
  }

  capture(text) {
    if (this.off || Date.now() < this.store.until()) this.dropped += 1;
    else this.queue.push({ type: "event", id: randomUUID(), data: this.#event(text) });
  }

  async flush() {
    const started = Date.now();
    const deadline = this.deadline();
    let sent = false;
    while (this.queue.length > 0) {
      const items = this.queue.splice(0, MAX_ITEMS);
      const until = this.store.until();
      const probe = until > 0;
      if (this.off || Date.now() < until || (probe && !this.store.claimProbe())) {
        this.dropped += items.length;
        continue;
      }
      await this.send(items, { probe, deadline });
      sent = true;
    }
    if (sent && this.isSlow(Date.now() - started)) this.startPause(0);
  }

  /** The time limit of one flush. Only the app path has it. */
  deadline() {
    return this.appPath ? Date.now() + APP_PATH_LIMIT_MS : Infinity;
  }

  /** On the app path, a slow flush starts a pause, also when the server accepts it. */
  isSlow(ms) {
    return this.appPath && ms > SLOW_FLUSH_MS;
  }

  retries(probe) {
    return this.appPath || probe ? 0 : 3;
  }

  /** What the answer means after the last retry: "pause", "off" or "done". */
  outcome({ status, body }) {
    if (status === null || status === 408 || status >= 500) return "pause";
    if (status < 400) return Array.isArray(body?.items) ? "done" : "pause";
    if (TURN_OFF.includes(status)) return typeof body?.error?.code === "string" ? "off" : "pause";
    return "done";
  }

  async send(items, { probe, deadline }) {
    for (let attempt = 0; ; attempt += 1) {
      const answer = await this.#request(items, deadline);
      const { retryAfter } = answer;
      if (RETRY.includes(answer.status) && attempt < this.retries(probe)) {
        await sleep(retryAfter ?? Math.random() * 1000 * 2 ** attempt);
        continue;
      }
      const outcome = this.outcome(answer);
      if (outcome === "pause") this.startPause(retryAfter ?? 0);
      else if (probe) this.store.clear();
      if (outcome === "off") this.off = true;
      return;
    }
  }

  /** The longer of the two waits wins. */
  startPause(retryAfter) {
    this.store.startPause(Date.now() + Math.max(this.pauseMs, retryAfter));
    this.dropQueue();
  }

  /** The items that wait are old after the pause, so the client drops them. */
  dropQueue() {
    this.dropped += this.queue.splice(0).length;
  }

  #event(text) {
    return {
      timestamp: new Date().toISOString(),
      level: "info",
      platform: "other",
      release: env.MOTHTRAP_RELEASE,
      environment: env.MOTHTRAP_ENVIRONMENT,
      message: { formatted: text },
    };
  }

  /** The status is null when the server gives no answer. */
  async #request(items, deadline) {
    const abort = new AbortController();
    const timer = deadline === Infinity ? null : setTimeout(() => abort.abort(), Math.max(0, deadline - Date.now()));
    try {
      const response = await fetch(`${env.MOTHTRAP_URL}/api/ingest/v1/batch`, {
        method: "POST",
        redirect: this.redirect,
        headers: {
          authorization: `Bearer ${env.MOTHTRAP_SERVER_KEY}`,
          "content-type": "application/json",
          "mothtrap-protocol": "1.3",
          "user-agent": "mothtrap.contract.reference/0.1.0",
        },
        body: JSON.stringify({
          sent_at: new Date().toISOString(),
          sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
          items,
        }),
        signal: abort.signal,
      });
      const text = await response.text();
      const header = response.headers.get("retry-after");
      return { status: response.status, body: parseJson(text), retryAfter: header === null ? null : Number(header) * 1000 };
    } catch {
      return { status: null, body: null, retryAfter: null };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * The steps of each outage scenario. `makeClient` gives a new client.
 * `runProcess(folder, text)` runs a child process that shares the pause in the
 * folder and sends one message.
 */
export function outageScenarios(makeClient, runProcess) {
  const afterPause = () => sleep(Number(env.MOTHTRAP_OUTAGE_PAUSE_MS) + 500);
  const sendEach = async (client, texts) => {
    const started = Date.now();
    for (const text of texts) {
      client.capture(text);
      await client.flush();
    }
    return Date.now() - started;
  };
  const pause = async () => {
    const client = makeClient();
    await sendEach(client, ["outage first"]);
    return { paused_ms: await sendEach(client, ["outage paused 1", "outage paused 2", "outage paused 3"]) };
  };

  const recovery = async () => {
    const client = makeClient();
    await sendEach(client, ["outage first", "outage paused 1"]);
    await afterPause();
    await sendEach(client, ["outage back 1", "outage back 2", "outage back 3"]);
    return {};
  };

  return {
    outage_pause: pause,
    outage_proxy_error: pause,
    async outage_probe() {
      const client = makeClient();
      await sendEach(client, ["outage first"]);
      await afterPause();
      await sendEach(client, ["outage probe", "outage paused 1", "outage paused 2"]);
      return {};
    },
    outage_recovery: recovery,
    outage_html_answer: recovery,
    outage_redirect: recovery,
    outage_key_refused: recovery,
    async outage_foreign_refusal() {
      const client = makeClient();
      await sendEach(client, ["outage first", "outage paused 1"]);
      await afterPause();
      await sendEach(client, ["outage probe", "outage paused 2"]);
      await afterPause();
      await sendEach(client, ["outage back"]);
      return {};
    },
    async outage_queue() {
      const client = makeClient();
      const first = sendEach(client, ["outage first"]);
      await sleep(200);
      for (const n of [1, 2, 3]) client.capture(`outage waiting ${n}`);
      await first;
      await afterPause();
      await sendEach(client, ["outage back"]);
      return {};
    },
    app_path_slow_server: pause,
    async outage_shared_pause() {
      const folder = mkdtempSync(join(tmpdir(), "mothtrap-contract-"));
      const together = (name) => Promise.all([1, 2, 3, 4].map((n) => runProcess(folder, `outage ${name} ${n}`)));
      try {
        await runProcess(folder, "outage first");
        await together("paused");
        await afterPause();
        await together("probe");
        await afterPause();
        await runProcess(folder, "outage back");
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
      return { processes: 4 };
    },
    async app_path_single_send() {
      await sendEach(makeClient(), ["app path"]);
      return {};
    },
    async app_path_time_limit() {
      const client = makeClient();
      const captured = 150;
      const started = Date.now();
      for (let n = 1; n <= captured; n += 1) client.capture(`app path ${n}`);
      await client.flush();
      return { captured, app_ms: Date.now() - started };
    },
  };
}

/** Runs a Node.js script and resolves when it ends. */
export function runScript(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ["ignore", "ignore", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`The child process ended with code ${code}.`))));
  });
}
