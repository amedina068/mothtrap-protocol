# Contributing

This repo has the Mothtrap ingest protocol v1, the reference server and the contract suite. The SDKs are in their own repos:

- [`amedina068/mothtrap-php`](https://github.com/amedina068/mothtrap-php)
- [`amedina068/mothtrap-laravel`](https://github.com/amedina068/mothtrap-laravel)
- [`amedina068/mothtrap-js`](https://github.com/amedina068/mothtrap-js)
- [`amedina068/mothtrap-python`](https://github.com/amedina068/mothtrap-python)
- [`amedina068/mothtrap-rust`](https://github.com/amedina068/mothtrap-rust)
- [`amedina068/mothtrap-go`](https://github.com/amedina068/mothtrap-go)

Report a problem of one SDK in the repo of that SDK. Report a problem of the protocol, the schema or a scenario in this repo.

## Before you start

- Read [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md). Each SDK sends what it describes.
- An SDK never holds the app when the server is down. `PROTOCOL.md`, section 7, gives the rules.
- An SDK never throws into the app. Each public function catches its own errors and logs them one time.
- An SDK sends no personal data by default, except `user.id`.

## Setup

You need Node 22.12 or later with npm.

```sh
git clone https://github.com/amedina068/mothtrap-protocol.git
cd mothtrap-protocol
npm ci --prefix contract
```

## Checks

| Part | Commands |
|---|---|
| `contract` | `npm test` (the reference server and the runner), `node runner/run.mjs` (the contract suite with the two reference drivers) |
| The schema | `node scripts/check-schema.mjs` |
| The OpenAPI document and the Postman collection | `node scripts/check-api-files.mjs` |

To run the drivers of an SDK against your local change, run the runner of this repo with `--root` in the SDK repo:

```sh
cd ../mothtrap-php
node ../mothtrap-protocol/contract/runner/run.mjs --root .
```

## A change to the protocol

1. Change `protocol/PROTOCOL.md` and `protocol/ingest-v1.schema.json`.
2. Change the reference server in `contract/server` and its tests.
3. Add or change the scenarios in `contract/scenarios`.
4. Add the change to `CHANGELOG.md`, under "Unreleased".
5. Merge the pull request and make a new protocol tag. [`docs/RELEASING.md`](docs/RELEASING.md) gives the steps.
6. In each SDK repo, change the SDK and its tests. In the same pull request, set the new tag in `.protocol-ref`.

A minor protocol version (1.x) can only add. `PROTOCOL.md`, section 15, gives the rules.

## Pull requests

- Keep a pull request small: one slice, one fix or one feature.
- Add tests for each change to the reference server.
- Write the docs in plain English: short sentences, active voice, one instruction for each step.
- Use conventional commits, for example `fix(contract): read the retry delay in seconds`.
- CI must be green before a merge.

## Security

Do not open a public issue for a security problem. Use the [private report form](https://github.com/amedina068/mothtrap/security/advisories/new) of the Mothtrap server repo, also for a problem of the protocol or of an SDK.
