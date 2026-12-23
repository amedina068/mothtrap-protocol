// Each outage scenario passes for a client that obeys the rule, and fails for
// a client that breaks the rule. The test runs the real runner with the
// drivers of a temporary folder.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("../run.mjs", import.meta.url));
const client = fileURLToPath(new URL("../fixtures/outage-client.mjs", import.meta.url));

/** Runs one variant of the client with the scenarios. Resolves the results of the runner. */
async function run(variant, capabilities, scenarios) {
  const root = mkdtempSync(join(tmpdir(), "mothtrap-runner-"));
  try {
    const folder = join(root, "contract", "drivers", variant);
    mkdirSync(folder, { recursive: true });
    const driver = { name: variant, kind: "server", command: [process.execPath, client, variant], scenarios, capabilities };
    writeFileSync(join(folder, "driver.json"), JSON.stringify(driver));
    const results = join(root, "results.json");
    const args = [runner, "--root", root, "--json", results, ...scenarios.flatMap((name) => ["--scenario", name])];
    const env = { ...process.env, GITHUB_STEP_SUMMARY: "" };
    const code = await new Promise((resolve) => {
      execFile(process.execPath, args, { env }, (error) => resolve(error ? error.code : 0));
    });
    const rows = JSON.parse(readFileSync(results, "utf8"));
    return { code, rows: Object.fromEntries(rows.map((row) => [row.scenario, row])) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const PAUSE = [
  "outage_pause",
  "outage_proxy_error",
  "outage_probe",
  "outage_recovery",
  "outage_html_answer",
  "outage_redirect",
  "outage_foreign_refusal",
  "outage_key_refused",
  "outage_large_answer",
  "outage_retry_after",
];
const APP_PATH = ["app_path_single_send", "app_path_time_limit", "app_path_split_limit", "app_path_slow_server"];

/** The variant of the client, its capabilities, the scenarios that pass, and the failure of each other scenario. */
const cases = [
  ["background", [], [...PAUSE, "outage_queue"], {}],
  ["app_path", ["app_path"], [...PAUSE, ...APP_PATH, "outage_shared_pause", "sdk_never_throws"], {}],
  [
    "no_pause",
    [],
    [],
    {
      outage_pause: /drops the items of the pause/,
      outage_proxy_error: /drops the items of the pause/,
      outage_recovery: /drops the items of the pause/,
    },
  ],
  ["short_pause", [], [], { outage_pause: /drops the items of the pause/ }],
  ["keeps_paused_items", [], ["outage_pause"], { outage_recovery: /drops the items of the pause/ }],
  ["retries_probe", [], ["outage_pause"], { outage_probe: /one request with no retry, got 2/ }],
  ["pauses_one_time", [], ["outage_pause"], { outage_probe: /drops the items of the pause/ }],
  ["never_returns", [], ["outage_pause"], { outage_recovery: /outage back 1/ }],
  ["ignores_proxy_errors", [], ["outage_pause"], { outage_proxy_error: /drops the items of the pause/ }],
  [
    "accepts_each_body",
    [],
    ["outage_pause"],
    { outage_html_answer: /drops the items of the pause/, outage_redirect: /drops the items of the pause/ },
  ],
  ["follows_redirects", [], ["outage_html_answer"], { outage_redirect: /follows no redirect/ }],
  ["turns_off_with_no_code", [], ["outage_key_refused"], { outage_foreign_refusal: /outage probe/ }],
  ["never_turns_off", [], ["outage_foreign_refusal"], { outage_key_refused: /sends nothing after the refusal, got 4/ }],
  ["keeps_queue", [], ["outage_recovery"], { outage_queue: /outage waiting 1/ }],
  ["ignores_slow_server", ["app_path"], ["app_path_single_send"], { app_path_slow_server: /drops the items of the pause/ }],
  ["retries_on_app_path", ["app_path"], [], { app_path_single_send: /expected 1 request, got 2/ }],
  ["long_timeout", ["app_path"], ["app_path_single_send"], { app_path_time_limit: /the app waited 5\d+ ms/ }],
  [
    "limit_for_each_request",
    ["app_path"],
    ["app_path_single_send", "app_path_time_limit"],
    { app_path_split_limit: /the app waited [23]\d+ ms/ },
  ],
  ["ignores_retry_after", [], ["outage_pause"], { outage_retry_after: /the longer of the two waits wins, .* got 7 requests/ }],
  ["shortens_pause", ["app_path"], ["outage_pause"], { outage_retry_after: /the longer of the two waits wins, .* got 4 requests/ }],
  ["reads_large_answers", [], ["outage_html_answer"], { outage_large_answer: /drops the items of the pause/ }],
  ["one_store_for_all_cases", ["app_path"], ["app_path_single_send"], { sdk_never_throws: /new, empty state store for each case.*got 0/ }],
  ["pause_in_memory", ["app_path"], ["outage_pause"], { outage_shared_pause: /drops the items of the pause/ }],
  ["each_process_probes", ["app_path"], ["outage_pause"], { outage_shared_pause: /expected 3 requests, got \d+: .*probe \d, outage probe \d/ }],
];

describe("the outage scenarios", { concurrency: 4 }, () => {
  for (const [variant, capabilities, passes, failures] of cases) {
    test(`the client "${variant}"`, async () => {
      const { code, rows } = await run(variant, capabilities, [...passes, ...Object.keys(failures)]);
      for (const name of passes) assert.equal(rows[name].status, "pass", `${name}: ${rows[name].detail}`);
      for (const [name, detail] of Object.entries(failures)) {
        assert.equal(rows[name].status, "fail", `${name} must fail`);
        assert.match(rows[name].detail, detail);
      }
      assert.equal(code, Object.keys(failures).length > 0 ? 1 : 0);
    });
  }
});
