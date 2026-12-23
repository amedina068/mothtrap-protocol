// The reference client of the outage scenarios with one broken rule. The tests
// of the runner use it to prove that each scenario fails for such a client.
//
//   node outage-client.mjs <variant> <scenario>
import { fileURLToPath } from "node:url";
import { FileStore, MemoryStore, OutageClient, outageScenarios, runScript } from "../../drivers/reference-client/outage.mjs";

const self = fileURLToPath(import.meta.url);

class NoPause extends OutageClient {
  startPause() {}
}

/** A probe that fails does not start a new pause. */
class PausesOneTime extends OutageClient {
  startPause(retryAfter) {
    if (this.store.until() === 0) super.startPause(retryAfter);
    else this.store.clear();
  }
}

/** It uses Retry-After in place of the longer wait. */
class ShortPause extends OutageClient {
  startPause(retryAfter) {
    this.store.startPause(Date.now() + retryAfter);
  }
}

/** It keeps the items of the pause and sends them later. */
class KeepsPausedItems extends OutageClient {
  kept = [];

  capture(text) {
    if (Date.now() < this.store.until()) this.kept.push(text);
    else for (const each of [...this.kept.splice(0), text]) super.capture(each);
  }
}

class RetriesProbe extends OutageClient {
  retries() {
    return 3;
  }
}

class RetriesOnAppPath extends OutageClient {
  retries(probe) {
    return probe ? 0 : 3;
  }
}

class NeverReturns extends OutageClient {
  startPause() {
    this.store.startPause(Date.now() + 3_600_000);
  }
}

/** It starts a pause only for the statuses of the retry table. */
class IgnoresProxyErrors extends OutageClient {
  outcome(answer) {
    return answer.status > 504 ? "done" : super.outcome(answer);
  }
}

/** It reads only the status of a 2xx or a 3xx. */
class AcceptsEachBody extends OutageClient {
  outcome(answer) {
    return answer.status !== null && answer.status < 400 ? "done" : super.outcome(answer);
  }
}

class FollowsRedirects extends OutageClient {
  redirect = "follow";
}

/** It turns off for a 401, 403, 404 or 405 of a proxy. */
class TurnsOffWithNoCode extends OutageClient {
  outcome(answer) {
    return [401, 403, 404, 405].includes(answer.status) ? "off" : super.outcome(answer);
  }
}

/** It starts a pause when Mothtrap refuses the key, and tries again later. */
class NeverTurnsOff extends OutageClient {
  outcome(answer) {
    const outcome = super.outcome(answer);
    return outcome === "off" ? "pause" : outcome;
  }
}

/** It keeps the items that wait when a pause starts, and sends them later. */
class KeepsQueue extends OutageClient {
  old = [];

  dropQueue() {
    this.old.push(...this.queue.splice(0));
  }

  flush() {
    if (Date.now() >= this.store.until()) this.queue.unshift(...this.old.splice(0));
    return super.flush();
  }
}

class IgnoresSlowServer extends OutageClient {
  isSlow() {
    return false;
  }
}

/** It gives 2 seconds to each batch, not to the flush, and has no pause. */
class LimitForEachBatch extends NoPause {
  send(items, options) {
    return super.send(items, { ...options, deadline: this.deadline() });
  }
}

class EachProcessProbes extends FileStore {
  claimProbe() {
    return true;
  }
}

const background = { appPath: false };
const appPath = { appPath: true };

const variants = {
  background: () => new OutageClient(background),
  app_path: (store) => new OutageClient({ ...appPath, store }),
  no_pause: () => new NoPause(background),
  pauses_one_time: () => new PausesOneTime(background),
  short_pause: () => new ShortPause(background),
  keeps_paused_items: () => new KeepsPausedItems(background),
  retries_probe: () => new RetriesProbe(background),
  never_returns: () => new NeverReturns(background),
  ignores_proxy_errors: () => new IgnoresProxyErrors(background),
  accepts_each_body: () => new AcceptsEachBody(background),
  follows_redirects: () => new FollowsRedirects(background),
  turns_off_with_no_code: () => new TurnsOffWithNoCode(background),
  never_turns_off: () => new NeverTurnsOff(background),
  keeps_queue: () => new KeepsQueue(background),
  ignores_slow_server: () => new IgnoresSlowServer(appPath),
  retries_on_app_path: () => new RetriesOnAppPath(appPath),
  limit_for_each_batch: () => new LimitForEachBatch(appPath),
  pause_in_memory: () => new OutageClient({ ...appPath, store: new MemoryStore() }),
  each_process_probes: (store) =>
    new OutageClient({ ...appPath, store: store ? new EachProcessProbes(store.folder) : undefined }),
};

const [variant, scenario, folder, text] = process.argv.slice(2);
if (scenario === "--child") {
  const client = variants[variant](new FileStore(folder));
  client.capture(text);
  await client.flush();
} else {
  const scenarios = outageScenarios(variants[variant], (shared, message) =>
    runScript([self, variant, "--child", shared, message]),
  );
  console.log(JSON.stringify({ ok: true, ...(await scenarios[scenario]()) }));
}
