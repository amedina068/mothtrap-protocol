// The rules of the deploy item in protocol/ingest-v1.schema.json (PROTOCOL.md,
// section 12).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { validateBatch } from "../server.mjs";

const FULL_SHA = "0123456789abcdef0123456789abcdef01234567";

function deployBatch(data) {
  return {
    sent_at: "2026-12-16T10:00:00.250Z",
    sdk: { name: "mothtrap.test", version: "0.1.0" },
    items: [{ type: "deploy", id: "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f", data }],
  };
}

function deploy(overrides = {}) {
  return { release: "shop@2026.12.16+a1b2c3d", environment: "production", ...overrides };
}

const paths = (errors) => errors.map((error) => error.instancePath);

describe("the deploy item", () => {
  test("a deploy with a release and an environment is valid", () => {
    assert.deepEqual(validateBatch(deployBatch(deploy())), []);
  });

  test("a deploy with each optional field is valid", () => {
    const data = deploy({
      started_at: "2026-12-16T09:58:00Z",
      finished_at: "2026-12-16T10:00:00Z",
      commit: { sha: FULL_SHA, repository: "acme/shop" },
      name: "forge #123",
      url: "https://forge.example.com/deployments/123",
    });
    assert.deepEqual(validateBatch(deployBatch(data)), []);
  });

  test("a 40 character SHA is valid", () => {
    assert.deepEqual(validateBatch(deployBatch(deploy({ commit: { sha: FULL_SHA } }))), []);
  });

  test("a 7 character SHA is valid", () => {
    assert.deepEqual(validateBatch(deployBatch(deploy({ commit: { sha: "a1b2c3d" } }))), []);
  });

  test("the SHA HEAD is not valid", () => {
    const errors = validateBatch(deployBatch(deploy({ commit: { sha: "HEAD" } })));
    assert.ok(paths(errors).includes("/items/0/data/commit/sha"), JSON.stringify(errors));
  });

  test("a SHA with uppercase letters, 6 characters or 41 characters is not valid", () => {
    for (const sha of ["A1B2C3D", "a1b2c3", `${FULL_SHA}0`]) {
      const errors = validateBatch(deployBatch(deploy({ commit: { sha } })));
      assert.ok(paths(errors).includes("/items/0/data/commit/sha"), sha);
    }
  });

  test("a repository URL is not valid. The repository is owner/name", () => {
    const errors = validateBatch(
      deployBatch(deploy({ commit: { sha: FULL_SHA, repository: "https://github.com/a/b" } })),
    );
    assert.ok(paths(errors).includes("/items/0/data/commit/repository"), JSON.stringify(errors));
  });

  test("a repository of more than 200 characters is not valid", () => {
    const repository = `acme/${"a".repeat(196)}`;
    const errors = validateBatch(deployBatch(deploy({ commit: { sha: FULL_SHA, repository } })));
    assert.ok(paths(errors).includes("/items/0/data/commit/repository"));
  });

  test("a commit with no SHA is not valid", () => {
    const errors = validateBatch(deployBatch(deploy({ commit: { repository: "acme/shop" } })));
    assert.ok(paths(errors).includes("/items/0/data/commit"), JSON.stringify(errors));
  });

  test("a deploy with no release or no environment is not valid", () => {
    for (const field of ["release", "environment"]) {
      const data = deploy();
      delete data[field];
      const errors = validateBatch(deployBatch(data));
      assert.ok(paths(errors).includes("/items/0/data"), field);
    }
  });

  test("a URL that is not http or https is not valid", () => {
    const errors = validateBatch(deployBatch(deploy({ url: "javascript:alert(1)" })));
    assert.ok(paths(errors).includes("/items/0/data/url"), JSON.stringify(errors));
  });
});
