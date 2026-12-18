#!/usr/bin/env node
// Makes sure that protocol/ingest-v1.schema.json is the same as the copy of the
// pinned server tag. protocol/README.md describes the check.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const EXPECTED_ID =
  "https://github.com/amedina068/mothtrap-protocol/raw/main/protocol/ingest-v1.schema.json";

const lock = JSON.parse(readFileSync(join(root, "protocol/server.lock"), "utf8"));
const local = JSON.parse(readFileSync(join(root, "protocol/ingest-v1.schema.json"), "utf8"));

if (local.$id !== EXPECTED_ID) {
  console.error(`The schema $id is "${local.$id}". It must be "${EXPECTED_ID}".`);
  process.exit(1);
}

if (lock.server_tag === null) {
  console.log("server.lock has no server tag. The schema copy has no server copy to compare.");
  process.exit(0);
}

const raw = execFileSync(
  "gh",
  [
    "api",
    `repos/amedina068/mothtrap/contents/${lock.schema_path}?ref=${lock.server_tag}`,
    "-H",
    "Accept: application/vnd.github.raw",
  ],
  { encoding: "utf8" },
);
const server = JSON.parse(raw);
delete server.$id;
delete local.$id;

if (JSON.stringify(server) !== JSON.stringify(local)) {
  console.error(
    `protocol/ingest-v1.schema.json is not the same as ${lock.schema_path} of ${lock.server_tag}.`,
  );
  process.exit(1);
}
console.log(`The schema copy is the same as the copy of ${lock.server_tag}.`);
