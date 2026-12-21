import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkDrivers, REMOVED_SCENARIOS, runsScenario } from "../selection.mjs";

const plain = { name: "exception_basic" };
const optIn = { name: "queue_overflow", capability: "queue_bound" };

describe("the choice of the scenarios", () => {
  test("a driver runs a scenario that it names", () => {
    assert.equal(runsScenario({ scenarios: ["exception_basic"] }, plain), true);
    assert.equal(runsScenario({ scenarios: [] }, plain), false);
  });

  test("a scenario with a capability runs only for a driver that lists the capability or the name", () => {
    assert.equal(runsScenario({ scenarios: ["exception_basic"] }, optIn), false);
    assert.equal(runsScenario({ scenarios: [], capabilities: ["queue_bound"] }, optIn), true);
    assert.equal(runsScenario({ scenarios: ["queue_overflow"] }, optIn), true);
  });

  test("a capability does not select a scenario with no capability", () => {
    assert.equal(runsScenario({ capabilities: ["queue_bound"] }, plain), false);
  });

  test("a driver with no lists runs nothing", () => {
    assert.equal(runsScenario({}, plain), false);
    assert.equal(runsScenario({}, optIn), false);
  });

  test("an unknown scenario or capability is an error, a removed scenario is a warning", () => {
    const removed = Object.keys(REMOVED_SCENARIOS)[0];
    const { errors, warnings } = checkDrivers(
      [{ name: "php", scenarios: ["exception_basic", removed, "nope"], capabilities: ["queue_bound", "time_travel"] }],
      [plain, optIn],
    );
    assert.deepEqual(errors, [
      "The driver php names the unknown scenario nope.",
      "The driver php names the unknown capability time_travel.",
    ]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], new RegExp(`removed scenario ${removed}`));
  });

  test("bridge_exception is a removed scenario", () => {
    assert.ok(REMOVED_SCENARIOS.bridge_exception);
  });
});
