import assert from "node:assert/strict";

const TASKS = ["a", "b"];

export default {
  name: "scope_isolation",
  capability: "concurrent_scopes",
  description:
    "Two tasks run at the same time, for example two requests or two async tasks. Each task sets the user task-<name>, the tag task=<name> and the breadcrumb crumb-<name>. Then it waits for the other task and sends the message \"scope_isolation <name>\". After both tasks, the app sends \"scope_isolation main\" from the global scope. No data of a task is in another event (PROTOCOL.md, section 10, \"The scope of a request or a task\").",
  check(ctx) {
    assert.equal(ctx.events.length, 3, `expected 3 events, got ${ctx.events.length}`);
    const find = (name) => {
      const event = ctx.eventData.find((data) => data.message?.formatted === `scope_isolation ${name}`);
      assert.ok(event, `the event "scope_isolation ${name}" arrived`);
      return event;
    };
    const crumbs = (event) => (event.breadcrumbs ?? []).map((crumb) => crumb.message);
    for (const name of TASKS) {
      const other = TASKS.find((task) => task !== name);
      const event = find(name);
      assert.equal(event.tags?.task, name, `the tag task of the task ${name}`);
      assert.equal(String(event.user?.id), `task-${name}`, `the user of the task ${name}`);
      assert.ok(crumbs(event).includes(`crumb-${name}`), `the event of the task ${name} has crumb-${name}`);
      assert.ok(!crumbs(event).includes(`crumb-${other}`), `crumb-${other} leaked into the task ${name}`);
    }
    const main = find("main");
    assert.equal(main.tags?.task, undefined, "a tag of a task leaked into the global scope");
    assert.equal(main.user?.id, undefined, "a user of a task leaked into the global scope");
    for (const name of TASKS) {
      assert.ok(!crumbs(main).includes(`crumb-${name}`), `crumb-${name} leaked into the global scope`);
    }
  },
};
