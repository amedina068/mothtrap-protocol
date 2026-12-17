#!/usr/bin/env node
// The contract runner. It runs each driver with each scenario against the
// reference server, and prints one table.
//
//   node contract/runner/run.mjs [--root <dir>] [--driver php-plain]
//                                [--scenario exception_basic] [--skip-setup]
//                                [--json results.json]
//
// The drivers are in <root>/contract/drivers. The runner starts each driver
// command in <root>. The default root is this repo. An SDK repo sets --root to
// its own folder, so the runner uses the drivers of the SDK repo.
//
// contract/README.md describes the drivers, the scenarios and the output.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CONTROL_HEADERS, createReferenceServer, TEST_KEYS } from "../server/server.mjs";
import { Context } from "./context.mjs";

const contractDir = join(dirname(fileURLToPath(import.meta.url)), "..");

const { values } = parseArgs({
  options: {
    root: { type: "string" },
    driver: { type: "string", multiple: true },
    scenario: { type: "string", multiple: true },
    "skip-setup": { type: "boolean", default: false },
    json: { type: "string" },
    verbose: { type: "boolean", default: false },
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

async function waitForQuiet(base, quietMs, maxMs) {
  const started = Date.now();
  let lastCount = -1;
  let lastChange = Date.now();
  while (Date.now() - started < maxMs) {
    const requests = await (await fetch(`${base}/__control/requests`, { headers: CONTROL_HEADERS })).json();
    if (requests.length !== lastCount) {
      lastCount = requests.length;
      lastChange = Date.now();
    } else if (Date.now() - lastChange >= quietMs) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function main() {
  const scenarios = await loadScenarios();
  const byName = new Map(scenarios.map((scenario) => [scenario.name, scenario]));
  let drivers = loadDrivers();
  if (values.driver) drivers = drivers.filter((driver) => values.driver.includes(driver.name));
  if (drivers.length === 0) {
    console.error(`No driver matches. Each driver needs ${driversDir}/<name>/driver.json.`);
    process.exit(2);
  }

  for (const driver of drivers) {
    for (const name of driver.scenarios) {
      if (!byName.has(name)) {
        console.error(`The driver ${driver.name} names the unknown scenario ${name}.`);
        process.exit(2);
      }
    }
  }

  const reference = createReferenceServer();
  const base = await reference.listen();
  const downUrl = `http://127.0.0.1:${await closedPort()}`;
  const results = [];

  for (const driver of drivers) {
    if (!values["skip-setup"]) {
      for (const step of driver.setup ?? []) {
        console.log(`[${driver.name}] setup: ${step.join(" ")}`);
        const result = await run(step, { timeoutMs: 600_000 });
        if (result.code !== 0) {
          console.error(result.stdout, result.stderr);
          console.error(`The setup of ${driver.name} failed.`);
          process.exit(1);
        }
      }
    }

    for (const scenario of scenarios) {
      if (values.scenario && !values.scenario.includes(scenario.name)) continue;
      const row = { driver: driver.name, scenario: scenario.name, status: "n/a", detail: "" };
      results.push(row);
      if (!driver.scenarios.includes(scenario.name)) continue;
      if (scenario.requiresRealServer) {
        row.status = "skip";
        row.detail = scenario.requiresRealServer;
        continue;
      }

      await fetch(`${base}/__control/reset`, { method: "POST", headers: CONTROL_HEADERS });
      if (scenario.server) {
        await fetch(`${base}/__control/config`, {
          method: "POST",
          headers: CONTROL_HEADERS,
          body: JSON.stringify(scenario.server),
        });
      }
      if (scenario.faults) {
        await fetch(`${base}/__control/faults`, {
          method: "POST",
          headers: CONTROL_HEADERS,
          body: JSON.stringify(scenario.faults),
        });
      }

      const started = Date.now();
      const result = await run([...driver.command, scenario.name], {
        timeoutMs: scenario.timeoutMs ?? 90_000,
        env: {
          RUSTYBAR_URL: base,
          RUSTYBAR_CONTROL_URL: base,
          RUSTYBAR_DOWN_URL: downUrl,
          RUSTYBAR_SERVER_KEY: TEST_KEYS.server,
          RUSTYBAR_BROWSER_KEY: TEST_KEYS.browser,
          RUSTYBAR_DISABLED_SERVER_KEY: TEST_KEYS.disabledServer,
          RUSTYBAR_DISABLED_BROWSER_KEY: TEST_KEYS.disabledBrowser,
          RUSTYBAR_RELEASE: RELEASE,
          RUSTYBAR_ENVIRONMENT: ENVIRONMENT,
          RUSTYBAR_SCENARIO: scenario.name,
        },
      });
      await waitForQuiet(base, scenario.settleMs ?? 300, 15_000);
      row.ms = Date.now() - started;

      const output = lastJsonLine(result.stdout);
      if (result.code !== 0 || output === null) {
        row.status = "fail";
        row.detail = `The driver exited with code ${result.code}. ${result.stderr.trim().slice(-800)}`;
        if (values.verbose) console.error(result.stdout);
        continue;
      }

      const context = await Context.load(base, { driver, output, release: RELEASE, environment: ENVIRONMENT });
      try {
        await scenario.check(context);
        row.status = "pass";
      } catch (error) {
        row.status = "fail";
        row.detail = error.message.split("\n").slice(0, 6).join(" ");
        if (values.verbose) {
          console.error(`--- ${driver.name} / ${scenario.name}`);
          console.error(error);
          console.error(JSON.stringify(context.requests.map((r) => r.batch), null, 2).slice(0, 4000));
          console.error(result.stderr);
        }
      }
    }
  }

  await reference.close();
  report(results, drivers);
  const failed = results.filter((row) => row.status === "fail");
  process.exit(failed.length > 0 ? 1 : 0);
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
  console.log(`pass ${count("pass")}, fail ${count("fail")}, skip ${count("skip")}`);
  for (const row of results.filter((r) => r.status === "fail" || r.status === "skip")) {
    console.log(`${row.status}: ${row.driver} / ${row.scenario}: ${row.detail}`);
  }

  const markdown = [
    "## Contract suite",
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
    "",
    `pass ${count("pass")}, fail ${count("fail")}, skip ${count("skip")}`,
    "",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  if (values.json) {
    mkdirSync(dirname(values.json), { recursive: true });
    writeFileSync(values.json, JSON.stringify(results, null, 2));
  }
}

await main();
