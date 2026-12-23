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
  startsPause(status) {
    return super.startsPause(status) && !(status > 504);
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
