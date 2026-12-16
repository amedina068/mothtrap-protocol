#!/usr/bin/env node
// Makes sure that the packages of one language have the same version in each
// place, and that each CHANGELOG has a section for it.
//
//   node scripts/check-versions.mjs            checks all packages
//   node scripts/check-versions.mjs php 0.2.0  checks the PHP pair for a release
//   node scripts/check-versions.mjs js 0.2.0   checks the JS packages for a release
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const match = (path, pattern) => {
  const found = pattern.exec(read(path));
  if (!found) throw new Error(`${path} has no version that matches ${pattern}.`);
  return found[1];
};

const groups = {
  php: [
    ["php/rustybar-php/src/Version.php", match("php/rustybar-php/src/Version.php", /SDK_VERSION = '([^']+)'/)],
    ["php/rustybar-laravel/src/ClientFactory.php", match("php/rustybar-laravel/src/ClientFactory.php", /VERSION = '([^']+)'/)],
  ],
  js: [
    ["js/browser/package.json", JSON.parse(read("js/browser/package.json")).version],
    ["js/browser/src/version.ts", match("js/browser/src/version.ts", /SDK_VERSION = "([^"]+)"/)],
    ["js/vue/package.json", JSON.parse(read("js/vue/package.json")).version],
    ["js/vue/src/version.ts", match("js/vue/src/version.ts", /SDK_VERSION = "([^"]+)"/)],
  ],
};
const changelogs = {
  php: ["php/rustybar-php/CHANGELOG.md", "php/rustybar-laravel/CHANGELOG.md"],
  js: ["js/browser/CHANGELOG.md", "js/vue/CHANGELOG.md"],
};

const [language, wanted] = process.argv.slice(2);
const names = language ? [language] : Object.keys(groups);
let failed = false;
for (const name of names) {
  if (!groups[name]) {
    console.error(`Unknown language "${name}". Use php or js.`);
    process.exit(2);
  }
  const expected = wanted ?? groups[name][0][1];
  for (const [path, version] of groups[name]) {
    if (version !== expected) {
      console.error(`${path} has version ${version}. Expected ${expected}.`);
      failed = true;
    }
  }
  for (const path of changelogs[name]) {
    if (!read(path).includes(`## [${expected}]`)) {
      console.error(`${path} has no section "## [${expected}]".`);
      failed = true;
    }
  }
  if (!failed) console.log(`The ${name} packages have the version ${expected}.`);
}
process.exit(failed ? 1 : 0);
