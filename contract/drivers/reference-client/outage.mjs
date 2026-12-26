// A small client that obeys the outage rules of PROTOCOL.md, section 7, and
// the steps of the outage scenarios. The two reference drivers use it. The
// tests of the runner change one rule at a time (runner/fixtures), so that
// they prove that each scenario fails for a client that breaks the rule.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const env = process.env;
const RETRY = [null, 408, 500, 502, 503, 504];
const MAX_ITEMS = 100;
const TURN_OFF = [401, 403, 404, 405];
const APP_PATH_LIMIT_MS = 2000;
const SLOW_FLUSH_MS = 1000;
const REQUEST_LIMIT_MS = 10_000;
const DEAD_PROBE_MS = 15_000;
const MAX_PROXY_WAIT_MS = 3_600_000;
const MAX_ANSWER_BYTES = 64 * 1024;
/** A timer with a longer wait fires at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, MAX_TIMER_MS)));

/** The JSON value of the text, or null, for example for the HTML of a proxy. */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const hasMothtrapCode = (body) => typeof body?.error?.code === "string";

/**
 * The wait of a Retry-After header in milliseconds, or null when the header is
 * missing or not valid. With no Mothtrap error code, the answer comes from a
 * proxy, so the wait is 1 hour at most. The client reads the date form that
 * RFC 9110 tells a server to send, not the two old forms.
 */
export function retryAfterMs(header, body, now = Date.now()) {
  let wait = null;
  if (/^\d+$/.test(header ?? "")) wait = Number(header) * 1000;
  else if (/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(header ?? "")) {
    wait = Math.max(0, Date.parse(header) - now);
  }
  if (wait === null || Number.isNaN(wait)) return null;
  return hasMothtrapCode(body) ? wait : Math.min(wait, MAX_PROXY_WAIT_MS);
}

/** The text of the answer, or null when it is larger than 64 KiB. */
async function readText(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    // The end of the loop cancels the body, and this closes the connection.
    if (size > MAX_ANSWER_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The pause of one process: `until` is the end of the pause, or 0. */
export class MemoryStore {
  #until = 0;

  until() {
    return this.#until;
  }

  /** A second start never makes the active pause shorter. */
  startPause(until) {
    this.#until = Math.max(this.#until, until);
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
 * The pause of all the processes that use the same folder. Each start of a
 * pause makes the file `pause-<end>`, and the latest end counts. Thus two
 * processes that start a pause at the same time cannot make it shorter.
 */
export class FileStore {
  constructor(folder) {
    this.folder = folder;
  }

  #ends() {
    return readdirSync(this.folder)
      .filter((name) => name.startsWith("pause-"))
      .map((name) => Number(name.slice("pause-".length)));
  }

  until() {
    return Math.max(0, ...this.#ends());
  }

  startPause(until) {
    writeFileSync(join(this.folder, `pause-${until}`), "");
  }

  /** Removes the pauses that are over. An active pause of another process stays. */
  clear() {
    for (const end of this.#ends()) {
      if (end <= Date.now()) rmSync(join(this.folder, `pause-${end}`), { force: true });
    }
  }

  /**
   * Each claim is one file, and only one process can make it. If the process
   * of a claim ends with no result, the next claim is free after 15 seconds.
   */
  claimProbe() {
    const until = this.until();
    for (let claim = 1; ; claim += 1) {
      const file = join(this.folder, `probe-${until}-${claim}`);
      try {
        closeSync(openSync(file, "wx"));
        return true;
      } catch (error) {
        if (error.code !== "EEXIST" || Date.now() - statSync(file).mtimeMs < DEAD_PROBE_MS) return false;
      }
    }
  }
}

export class OutageClient {
  queue = [];
  dropped = 0;
  /** True after Mothtrap refused the key. The client sends nothing more. */
  off = false;
  redirect = "manual";
  /** The limit of one request, with the body of the answer included. */
  requestLimitMs = REQUEST_LIMIT_MS;

  constructor({ appPath, store = new MemoryStore(), url = env.MOTHTRAP_URL }) {
    this.url = url;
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
      const probe = this.store.until() > 0;
      if (!this.canSend(deadline) || (probe && !this.store.claimProbe())) {
        this.dropped += items.length;
        continue;
      }
      await this.send(items, { probe, deadline });
      sent = true;
    }
    if (sent && this.isSlow(Date.now() - started)) this.startPause(0);
  }

  canSend(deadline) {
    return !this.off && Date.now() >= this.store.until() && Date.now() < deadline;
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
    if (TURN_OFF.includes(status)) return hasMothtrapCode(body) ? "off" : "pause";
    return "done";
  }

  async send(items, { probe, deadline, canSplit = true }) {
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
      if (answer.status === 413 && canSplit && items.length > 1) await this.sendHalves(items, deadline);
      return;
    }
  }

  /** The halves are not a retry. They use the deadline of the flush. */
  async sendHalves(items, deadline) {
    const middle = Math.ceil(items.length / 2);
    for (const half of [items.slice(0, middle), items.slice(middle)]) {
      if (this.canSend(deadline)) await this.send(half, { probe: false, deadline, canSplit: false });
      else this.dropped += half.length;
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
    const limit = Math.min(this.requestLimitMs, deadline - Date.now());
    const timer = setTimeout(() => abort.abort(), Math.max(0, limit));
    try {
      const response = await fetch(`${this.url}/api/ingest/v1/batch`, {
        method: "POST",
        redirect: this.redirect,
        headers: {
          authorization: `Bearer ${env.MOTHTRAP_SERVER_KEY}`,
          "content-type": "application/json",
          "mothtrap-protocol": "1.4",
          "user-agent": "mothtrap.contract.reference/0.1.0",
        },
        body: JSON.stringify({
          sent_at: new Date().toISOString(),
          sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
          items,
        }),
        signal: abort.signal,
      });
      const body = parseJson(await readText(response));
      return { status: response.status, body, retryAfter: retryAfterMs(response.headers.get("retry-after"), body) };
    } catch {
      return { status: null, body: null, retryAfter: null };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * The steps of each outage scenario. `makeClient(options)` gives a new client
 * with a new state store.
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

  const captureThenFlush = async (captured) => {
    const client = makeClient();
    const started = Date.now();
    for (let n = 1; n <= captured; n += 1) client.capture(`app path ${n}`);
    await client.flush();
    return { captured, app_ms: Date.now() - started };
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
    outage_large_answer: recovery,
    outage_retry_after: recovery,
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
    app_path_time_limit: () => captureThenFlush(150),
    app_path_split_limit: () => captureThenFlush(10),
    async sdk_never_throws() {
      const cases = [];
      for (const [name, url] of [
        ["down", env.MOTHTRAP_DOWN_URL],
        ["slow", env.MOTHTRAP_URL],
        ["html", env.MOTHTRAP_URL],
      ]) {
        cases.push({ name, ms: await sendEach(makeClient({ url }), [`Never throws ${name}`]), ok: true });
      }
      return { timeout_ms: APP_PATH_LIMIT_MS, cases };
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
