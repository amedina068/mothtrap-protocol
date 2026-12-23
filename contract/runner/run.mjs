#!/usr/bin/env node
// The contract runner. It runs each driver with each scenario against a
// server, and prints one table.
//
//   node contract/runner/run.mjs [--root <dir>] [--driver php-plain]
//                                [--scenario exception_basic] [--skip-setup]
//                                [--json results.json] [--verbose]
//                                [--server-url http://127.0.0.1:8080]
//                                [--project-per-scenario]
//                                [--known-failures known.json]
//
// The drivers are in <root>/contract/drivers. The runner starts each driver
// command in <root>. The default root is this repo. An SDK repo sets --root to
// its own folder, so the runner uses the drivers of the SDK repo.
//
// With no --server-url, the runner starts the reference server. With
// --server-url, it sends to a running Mothtrap server. Then it reads the keys
// and the API token from environment variables, never from arguments, so that
// they do not show in a process list or a CI log. It reads MOTHTRAP_CONTRACT_*
// first, and the old names RUSTYBAR_CONTRACT_* as a fallback.
//
// contract/README.md describes the drivers, the scenarios and the output.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { assertStored, RealServerBackend, ReferenceBackend } from "./backends.mjs";
import { checkDrivers, runsScenario } from "./selection.mjs";

const contractDir = join(dirname(fileURLToPath(import.meta.url)), "..");

const { values } = parseArgs({
  options: {
    root: { type: "string" },
    driver: { type: "string", multiple: true },
    scenario: { type: "string", multiple: true },
    "skip-setup": { type: "boolean", default: false },
    json: { type: "string" },
    verbose: { type: "boolean", default: false },
    "server-url": { type: "string" },
    "known-failures": { type: "string" },
    "store-timeout": { type: "string", default: "30" },
    "project-per-scenario": { type: "boolean", default: false },
  },
});

const repoRoot = values.root ? resolve(values.root) : join(contractDir, "..");
const driversDir = join(repoRoot, "contract", "drivers");

export const RELEASE = "contract@1.2.3";
export const ENVIRONMENT = "contract";

async function loadScenarios() {
  const dir = join(contractDir, "scenarios");
  const files = readdirSync(dir).filter((file) => file.endsWith(".mjs")).sort();
  const scenarios = [];
  for (const file of files) {
    const module = await import(pathToFileURL(join(dir, file)).href);
    scenarios.push(module.default);
  }
  return scenarios;
}

function loadDrivers() {
  const dir = driversDir;
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "driver.json")))
    .map((entry) => JSON.parse(readFileSync(join(dir, entry.name, "driver.json"), "utf8")))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function run(command, { env = {}, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(error) });
    });
  });
}

/** A port with no server on it, for the "server is down" cases. */
function closedPort() {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function lastJsonLine(stdout) {
  const lines = stdout.trim().split("\n").reverse();
  for (const line of lines) {
    try {
      return JSON.parse(line);
    } catch {
      // Not JSON. Read the line before it.
    }
  }
  return null;
}

async function waitForQuiet(backend, quietMs, maxMs) {
  const started = Date.now();
  let lastCount = -1;
  let lastChange = Date.now();
  while (Date.now() - started < maxMs) {
    const count = await backend.requestCount();
    if (count !== lastCount) {
      lastCount = count;
      lastChange = Date.now();
    } else if (Date.now() - lastChange >= quietMs) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * The value of MOTHTRAP_CONTRACT_<name>, or of the old name
 * RUSTYBAR_CONTRACT_<name>. The old name works until server v1.0.0. The
 * runner prints a warning with the names only, never the value.
 */
function contractEnv(name, env = process.env) {
  const value = env[`MOTHTRAP_CONTRACT_${name}`];
  if (value) return value;
  const old = env[`RUSTYBAR_CONTRACT_${name}`];
  if (old) {
    console.error(`RUSTYBAR_CONTRACT_${name} is an old name. Use MOTHTRAP_CONTRACT_${name}.`);
  }
  return old || undefined;
}

/** The backend of --server-url, or the reference server. */
function chooseBackend() {
  const url = values["server-url"];
  if (!url) return new ReferenceBackend();
  const perScenario = values["project-per-scenario"];
  const required = perScenario ? ["API_TOKEN"] : ["SERVER_KEY", "BROWSER_KEY", "API_TOKEN"];
  const names = [
    "SERVER_KEY",
    "BROWSER_KEY",
    "API_TOKEN",
    "DISABLED_SERVER_KEY",
    "DISABLED_BROWSER_KEY",
    "LEGACY_SERVER_KEY",
    "LEGACY_BROWSER_KEY",
    "ORIGIN_BROWSER_KEY",
  ];
  const found = Object.fromEntries(names.map((name) => [name, contractEnv(name)]));
  const missing = required.filter((name) => !found[name]).map((name) => `MOTHTRAP_CONTRACT_${name}`);
  if (missing.length > 0) {
    console.error(`--server-url needs the environment variables ${missing.join(", ")}.`);
    process.exit(2);
  }
  return new RealServerBackend({
    url,
    serverKey: found.SERVER_KEY,
    browserKey: found.BROWSER_KEY,
    apiToken: found.API_TOKEN,
    disabledServerKey: found.DISABLED_SERVER_KEY,
    disabledBrowserKey: found.DISABLED_BROWSER_KEY,
    legacyServerKey: found.LEGACY_SERVER_KEY,
    legacyBrowserKey: found.LEGACY_BROWSER_KEY,
    originBrowserKey: found.ORIGIN_BROWSER_KEY,
    storeTimeoutMs: Number(values["store-timeout"]) * 1000,
    projectPerScenario: perScenario,
  });
}

/**
 * The environment of a driver run. Each value goes under MOTHTRAP_<name>, and
 * also under the old name RUSTYBAR_<name>, so that the drivers of protocol 1.0
 * still work. The old names go away with server v1.0.0.
 */
function driverEnv(values) {
  const env = {};
  for (const [name, value] of Object.entries(values)) {
    env[`MOTHTRAP_${name}`] = value ?? "";
    env[`RUSTYBAR_${name}`] = value ?? "";
  }
  return env;
}

/**
 * The known failures: a map from "<scenario>" or "<driver>/<scenario>" to the
 * URL of the issue that tracks the failure. The file is a JSON object. It is
 * the map, or it has the map in the field known_failures.
 */
function loadKnownFailures() {
  if (!values["known-failures"]) return new Map();
  const parsed = JSON.parse(readFileSync(values["known-failures"], "utf8"));
  const map = parsed?.known_failures ?? parsed ?? {};
  return new Map(Object.entries(map));
}

async function main() {
  const scenarios = await loadScenarios();
  let drivers = loadDrivers();
  if (values.driver) drivers = drivers.filter((driver) => values.driver.includes(driver.name));
  if (drivers.length === 0) {
    console.error(`No driver matches. Each driver needs ${driversDir}/<name>/driver.json.`);
    process.exit(2);
  }

  const { errors, warnings } = checkDrivers(drivers, scenarios);
  for (const warning of warnings) console.error(warning);
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exit(2);
  }

  const backend = chooseBackend();
  const known = loadKnownFailures();
  const server = await backend.start();
  const downUrl = `http://127.0.0.1:${await closedPort()}`;
  const results = [];
  const runs = drivers.flatMap((driver) =>
    scenarios
      .filter((scenario) => !values.scenario || values.scenario.includes(scenario.name))
      .filter((scenario) => runsScenario(driver, scenario) && !backend.skipReason(scenario))
      .map((scenario) => ({ driver: driver.name, scenario: scenario.name })),
  );
  await backend.plan?.(runs);
  console.log(`Backend: ${backend.name === "real" ? `the Mothtrap server at ${values["server-url"]}` : "the reference server"}.`);

  for (const driver of drivers) {
    if (!values["skip-setup"]) {
      for (const step of driver.setup ?? []) {
        console.log(`[${driver.name}] setup: ${step.join(" ")}`);
        const result = await run(step, { timeoutMs: 600_000 });
        if (result.code !== 0) {
          console.error(backend.redact(result.stdout), backend.redact(result.stderr));
          console.error(`The setup of ${driver.name} failed.`);
          process.exit(1);
        }
      }
    }

    for (const scenario of scenarios) {
      if (values.scenario && !values.scenario.includes(scenario.name)) continue;
      const row = { driver: driver.name, scenario: scenario.name, status: "n/a", detail: "" };
      results.push(row);
      if (!runsScenario(driver, scenario)) continue;
      const skip = backend.skipReason(scenario);
      if (skip) {
        row.status = "skip";
        row.detail = skip;
        continue;
      }

      let keys;
      try {
        keys = await backend.prepare(scenario, driver);
      } catch (error) {
        row.status = "fail";
        row.detail = backend.redact(error.message);
        continue;
      }

      const started = Date.now();
      const result = await run([...driver.command, scenario.name], {
        timeoutMs: scenario.timeoutMs ?? 90_000,
        env: driverEnv({
          URL: server.url,
          CONTROL_URL: server.controlUrl,
          DOWN_URL: downUrl,
          SERVER_KEY: keys.server,
          BROWSER_KEY: keys.browser,
          DISABLED_SERVER_KEY: keys.disabledServer,
          DISABLED_BROWSER_KEY: keys.disabledBrowser,
          LEGACY_SERVER_KEY: keys.legacyServer,
          LEGACY_BROWSER_KEY: keys.legacyBrowser,
          ORIGIN_BROWSER_KEY: keys.originBrowser,
          RELEASE,
          ENVIRONMENT,
          SCENARIO: scenario.name,
          OUTAGE_PAUSE_MS: scenario.pauseMs && String(scenario.pauseMs),
        }),
      });
      await waitForQuiet(backend, scenario.settleMs ?? 300, 15_000);

      const output = lastJsonLine(result.stdout);
      if (result.code !== 0 || output === null) {
        row.ms = Date.now() - started;
        row.status = "fail";
        row.detail = backend.redact(`The driver exited with code ${result.code}. ${result.stderr.trim().slice(-800)}`);
        if (values.verbose) console.error(backend.redact(result.stdout));
        markKnown(row, known);
        continue;
      }

      let context;
      try {
        context = await backend.load({ driver, output, release: RELEASE, environment: ENVIRONMENT });
        await scenario.check(context);
        if (backend.name === "real") {
          assertStored(context);
          if (scenario.checkServer) await scenario.checkServer(context);
        }
        row.status = "pass";
      } catch (error) {
        row.status = "fail";
        row.detail = backend.redact(error.message.split("\n").slice(0, 6).join(" "));
        if (values.verbose) {
          console.error(`--- ${driver.name} / ${scenario.name}`);
          console.error(backend.redact(error.stack ?? error));
          const batches = context?.requests.map((r) => ({ status: r.status, batch: r.batch, response: r.response }));
          console.error(backend.redact(JSON.stringify(batches ?? [], null, 2).slice(0, 4000)));
          console.error(backend.redact(result.stderr));
        }
      }
      row.ms = Date.now() - started;
      markKnown(row, known);
    }
  }

  await backend.close();
  report(results, drivers);
  const failed = results.filter((row) => row.status === "fail");
  process.exit(failed.length > 0 ? 1 : 0);
}

/**
 * A failure in the list of known failures gets the status "known" and does
 * not fail the run. A known failure that passes gets a note, so that the
 * list stays short.
 */
function markKnown(row, known) {
  const issue = known.get(`${row.driver}/${row.scenario}`) ?? known.get(row.scenario);
  if (!issue) return;
  if (row.status === "fail") {
    row.status = "known";
    row.detail = `${row.detail} Known failure: ${issue}`;
  } else if (row.status === "pass") {
    row.detail = `The known failure ${issue} passes now. Remove it from the list.`;
  }
}

function report(results, drivers) {
  const scenarioNames = [...new Set(results.map((row) => row.scenario))];
  const cell = (driver, scenario) =>
    results.find((row) => row.driver === driver && row.scenario === scenario)?.status ?? "n/a";
  const header = ["scenario", ...drivers.map((driver) => driver.name)];
  const rows = scenarioNames.map((scenario) => [
    scenario,
    ...drivers.map((driver) => cell(driver.name, scenario)),
  ]);
  const widths = header.map((_, column) =>
    Math.max(...[header, ...rows].map((row) => row[column].length)),
  );
  const line = (row) => row.map((value, column) => value.padEnd(widths[column])).join("  ");
  console.log("");
  console.log(line(header));
  console.log(line(widths.map((width) => "-".repeat(width))));
  for (const row of rows) console.log(line(row));

  const count = (status) => results.filter((row) => row.status === status).length;
  console.log("");
  const totals = `pass ${count("pass")}, fail ${count("fail")}, known ${count("known")}, skip ${count("skip")}`;
  console.log(totals);
  for (const row of results.filter((r) => r.status !== "n/a" && r.detail)) {
    console.log(`${row.status}: ${row.driver} / ${row.scenario}: ${row.detail}`);
  }

  const markdown = [
    "## Contract suite",
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
    "",
    totals,
    "",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  if (values.json) {
    mkdirSync(dirname(values.json), { recursive: true });
    writeFileSync(values.json, JSON.stringify(results, null, 2));
  }
}

await main();
