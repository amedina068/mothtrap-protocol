import assert from "node:assert/strict";

export default {
  name: "console_command",
  capability: "console_command",
  description:
    "A console command or a CLI task fails, in any framework: an Artisan command, a Click or Typer command, or a command of a Node.js CLI. The event has contexts.command.name, and the command name as the transaction (PROTOCOL.md, section 10). The command name is contract:fail, or the value of expect.command that the driver prints.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const name = ctx.output.expect?.command ?? "contract:fail";
    assert.equal(event.contexts?.command?.name, name);
    assert.equal(event.transaction, name);
    const code = event.contexts.command.exit_code;
    if (code !== undefined) assert.ok(Number.isInteger(code), `contexts.command.exit_code is ${code}`);
  },
};
