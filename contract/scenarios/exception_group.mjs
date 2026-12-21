import assert from "node:assert/strict";

const MEMBER_SOURCE = /^[A-Za-z_$][\w$]*\[(\d+)\]$/;

export default {
  name: "exception_group",
  capability: "exception_group",
  protocol: "1.3",
  description:
    "The app sends a group of two exceptions with the message group: an ExceptionGroup in Python or an AggregateError in JavaScript. The first member has the message first, the second member has the message second. The first exception has is_exception_group true. Each member has parent_id 0 and a source such as exceptions[0] or errors[0], in the order of the group (PROTOCOL.md, section 10, \"Linked exceptions and exception groups\").",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.deepEqual(ctx.schemaErrors(), []);
    const exceptions = event.exceptions ?? [];
    const [root] = exceptions;
    assert.ok(root, "the event has exceptions");
    assert.match(root.message ?? "", /group/);
    assert.equal(root.mechanism?.is_exception_group, true, "the first exception has is_exception_group true");
    assert.equal(root.mechanism?.exception_id, 0, "the first exception has exception_id 0");
    assert.equal(root.mechanism?.parent_id, undefined, "the first exception has no parent_id");
    exceptions.forEach((exception, index) => {
      assert.equal(exception.mechanism?.exception_id, index, `exception ${index} has exception_id ${index}`);
      if (index > 0) {
        assert.equal(exception.mechanism.type, "chained", `mechanism.type of exception ${index}`);
        assert.ok(exception.mechanism.parent_id < index, `the parent of exception ${index} comes before it`);
      }
    });
    const members = exceptions.filter(
      (exception, index) => index > 0 && exception.mechanism.parent_id === 0 && MEMBER_SOURCE.test(exception.mechanism.source ?? ""),
    );
    assert.equal(members.length, 2, `the group has ${members.length} members`);
    assert.match(members[0].message ?? "", /first/);
    assert.match(members[1].message ?? "", /second/);
    assert.deepEqual(
      members.map((member) => Number(MEMBER_SOURCE.exec(member.mechanism.source)[1])),
      [0, 1],
      "the sources of the members are in the order of the group",
    );
  },
};
