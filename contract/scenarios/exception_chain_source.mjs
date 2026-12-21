import assert from "node:assert/strict";

export default {
  name: "exception_chain_source",
  capability: "exception_source",
  protocol: "1.3",
  description:
    "The app sends one event for each chain of exceptions, for example raise ... from cause (__cause__) and an implicit context (__context__) in Python, or new Error(message, { cause }) in JavaScript. The driver prints expect.chains: for each event, the message of the first exception and the sources of the other exceptions. Each linked exception has mechanism.type chained, its source, its exception_id and its parent_id (PROTOCOL.md, section 10, \"Linked exceptions and exception groups\").",
  check(ctx) {
    const chains = ctx.output.expect?.chains;
    assert.ok(Array.isArray(chains) && chains.length > 0, "the driver prints expect.chains");
    assert.equal(ctx.events.length, chains.length, `expected ${chains.length} events, got ${ctx.events.length}`);
    assert.deepEqual(ctx.schemaErrors(), []);
    for (const chain of chains) {
      const event = ctx.eventData.find((data) => data.exceptions?.[0]?.message === chain.message);
      assert.ok(event, `an event has the first exception "${chain.message}"`);
      const exceptions = event.exceptions;
      assert.equal(exceptions.length, chain.sources.length + 1, `the chain "${chain.message}" has ${exceptions.length} exceptions`);
      if (exceptions.length > 1) {
        assert.equal(exceptions[0].mechanism?.exception_id, 0, `the first exception of "${chain.message}" has exception_id 0`);
        assert.equal(exceptions[0].mechanism?.parent_id, undefined, "the first exception has no parent_id");
      }
      chain.sources.forEach((source, offset) => {
        const index = offset + 1;
        const mechanism = exceptions[index].mechanism ?? {};
        assert.equal(mechanism.type, "chained", `mechanism.type of exception ${index} of "${chain.message}"`);
        assert.equal(mechanism.source, source, `mechanism.source of exception ${index} of "${chain.message}"`);
        assert.equal(mechanism.exception_id, index, `mechanism.exception_id of exception ${index} of "${chain.message}"`);
        assert.equal(mechanism.parent_id, index - 1, `mechanism.parent_id of exception ${index} of "${chain.message}"`);
      });
    }
  },
};
