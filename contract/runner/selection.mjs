// The choice of the scenarios that each driver runs.
//
// A driver names its scenarios in the list `scenarios` of driver.json. A
// scenario with the field `capability` is opt-in: it runs only for a driver
// that lists the capability in `capabilities`, or that names the scenario.
// Thus a new scenario does not change the result of a driver that does not
// know it.

/**
 * The scenarios that a tag of this repo removed, with the reason. A driver
 * that still names one gets a warning, and the runner does not run it. Thus
 * the drivers of an older tag keep working.
 */
export const REMOVED_SCENARIOS = Object.freeze({
  bridge_exception:
    "Mothtrap server v0.9.0 removed the grouping bridge between rollbar-php and protocol v1. Remove the scenario from driver.json.",
});

/** True when the driver runs the scenario. */
export function runsScenario(driver, scenario) {
  if ((driver.scenarios ?? []).includes(scenario.name)) return true;
  return Boolean(scenario.capability) && (driver.capabilities ?? []).includes(scenario.capability);
}

/**
 * The problems of the drivers. `errors` stop the run: an unknown scenario
 * name or an unknown capability. `warnings` do not: a removed scenario.
 */
export function checkDrivers(drivers, scenarios) {
  const names = new Set(scenarios.map((scenario) => scenario.name));
  const capabilities = new Set(scenarios.map((scenario) => scenario.capability).filter(Boolean));
  const errors = [];
  const warnings = [];
  for (const driver of drivers) {
    for (const name of driver.scenarios ?? []) {
      if (REMOVED_SCENARIOS[name]) {
        warnings.push(`The driver ${driver.name} names the removed scenario ${name}. ${REMOVED_SCENARIOS[name]}`);
      } else if (!names.has(name)) {
        errors.push(`The driver ${driver.name} names the unknown scenario ${name}.`);
      }
    }
    for (const capability of driver.capabilities ?? []) {
      if (!capabilities.has(capability)) {
        errors.push(`The driver ${driver.name} names the unknown capability ${capability}.`);
      }
    }
  }
  return { errors, warnings };
}
