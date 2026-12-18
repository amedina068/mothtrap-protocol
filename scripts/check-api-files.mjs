#!/usr/bin/env node
// Checks the OpenAPI document and the Postman collection of the ingest
// endpoint. protocol/README.md describes the files.
//
// - The OpenAPI document refers to the schema file next to it.
// - The OpenAPI document names each error code of section 6 of PROTOCOL.md.
// - The Postman collection is a v2.1.0 collection with the "Ingest v1" folder.
// - Neither file holds a key. Each variable is empty, except baseUrl.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");

const OPENAPI = "protocol/ingest-v1.openapi.yaml";
const COLLECTION = "protocol/mothtrap-ingest.postman_collection.json";
const POSTMAN_SCHEMA = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";
const KEY = /(mt|rb)[sp]_[0-9a-f]{32}/;

const problems = [];

// The codes of the error table and of the item error table of section 6.
function errorCodes() {
  const protocol = read("protocol/PROTOCOL.md");
  const from = protocol.indexOf("## 6. Responses and error codes");
  const to = protocol.indexOf("## 7. ");
  const codes = new Set();

  for (const line of protocol.slice(from, to).split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const code =
      cells.length === 6 && cells[1].startsWith("`")
        ? cells[2]
        : cells.length === 4 && cells[1].startsWith("`")
          ? cells[1]
          : null;

    if (code && code !== "`code`") {
      codes.add(code.replaceAll("`", ""));
    }
  }

  return codes;
}

const openapi = read(OPENAPI);

if (!openapi.includes("$ref: 'ingest-v1.schema.json'")) {
  problems.push(`${OPENAPI} does not refer to ingest-v1.schema.json.`);
}

const codes = errorCodes();

if (codes.size < 20) {
  problems.push(`PROTOCOL.md section 6 gives only ${codes.size} codes. The table format changed.`);
}

for (const code of codes) {
  if (!openapi.includes(`- ${code}\n`)) {
    problems.push(`${OPENAPI} does not list the error code ${code}.`);
  }
}

const text = read(COLLECTION);
const collection = JSON.parse(text);

if (collection.info?.schema !== POSTMAN_SCHEMA) {
  problems.push(`${COLLECTION} is not a Postman collection v2.1.0.`);
}

if (collection.item?.map((folder) => folder.name).join() !== "Ingest v1") {
  problems.push(`${COLLECTION} must have one folder: "Ingest v1".`);
}

for (const { key, value } of collection.variable ?? []) {
  if (key !== "baseUrl" && value !== "") {
    problems.push(`${COLLECTION}: the variable ${key} must be empty.`);
  }
}

for (const [file, content] of [
  [OPENAPI, openapi],
  [COLLECTION, text],
]) {
  if (KEY.test(content)) {
    problems.push(`${file} holds a key. Remove it.`);
  }
}

if (problems.length) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

console.log(`The OpenAPI document names the ${codes.size} error codes. The Postman collection holds no key.`);
