# Contributing

This repo holds all rustybar SDKs. One pull request can change the protocol, the schema, the SDKs and the contract scenarios together, so the SDKs do not drift apart.

The PHP packages also have read-only mirror repos for Packagist. Send each issue and each pull request to this repo, not to a mirror.

## Before you start

- Read [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md). Each SDK sends what it describes.
- An SDK never throws into the app. Each public function catches its own errors and logs them one time.
- An SDK sends no personal data by default, except `user.id`.
- An SDK has no runtime dependencies, except its own core package and the framework.

## Setup

You need PHP 8.2 or later with Composer, and Node 22.12 or later with npm.

```sh
git clone https://github.com/amedina068/rustybar-sdks.git
cd rustybar-sdks
npm ci --prefix contract
composer update --working-dir php/rustybar-php
composer update --working-dir php/rustybar-laravel
npm ci --prefix js
```

The PHP and JS tests start the reference server of `contract/server`, so install `contract/` first.

## Checks

Run the checks of each part that you changed.

| Part | Commands |
|---|---|
| `php/rustybar-php` | `vendor/bin/phpunit`, `vendor/bin/pint --test`, `vendor/bin/phpstan analyse` |
| `php/rustybar-laravel` | the same three commands |
| `js` | `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`, `npm run size` |
| `contract` | `npm test` (the reference server), `node runner/run.mjs` (the contract suite) |
| The repo | `node scripts/check-schema.mjs`, `node scripts/check-versions.mjs` |

PHPStan runs at level max. Pint formats the PHP code. Biome formats and lints the JS code.

To test `rustybar-laravel` with another Laravel version:

```sh
cd php/rustybar-laravel
composer require "laravel/framework:11.*" "orchestra/testbench:9.*" --dev --no-update
composer update --with-all-dependencies
vendor/bin/phpunit
```

The browser drivers of the contract suite use Playwright with Chromium. Run `npx playwright install chromium` in `contract/`, or set `PW_EXECUTABLE_PATH` to a local Chromium or Chrome.

## A change to the protocol

1. Change `protocol/PROTOCOL.md` and `protocol/ingest-v1.schema.json`.
2. Change the reference server in `contract/server` and its tests.
3. Add or change the scenarios in `contract/scenarios`.
4. Change each SDK, with its tests.

A minor protocol version (1.x) can only add. `PROTOCOL.md`, section 15, gives the rules.

## Pull requests

- Keep a pull request small: one slice, one fix or one feature.
- Add tests. Each SDK test validates its batches against the JSON Schema.
- Update the README and the `Unreleased` section of the CHANGELOG of each package that you changed.
- Write the docs in plain English: short sentences, active voice, one instruction for each step.
- Use conventional commits, for example `fix(laravel): keep the job scope until the report`.
- CI must be green before a merge.

## Security

Do not open a public issue for a security problem. Write to the owner through the contact on the GitHub profile of `amedina068`.
