# Changelog

This file lists the changes of each protocol tag. `docs/RELEASING.md` gives the rules of the tags. Tags before `protocol-v1.2.0` have no entry here. `protocol/PROTOCOL.md`, "Changes in 1.1", gives the changes of protocol 1.1.

## [Unreleased]

### Changed

- `protocol/server.lock` pins server `v0.6.0` with protocol `1.2` and the digest of the image `ghcr.io/amedina068/mothtrap:0.6.0`. `scripts/check-schema.mjs` now compares the schema with the copy of v0.6.0. The contract suite passes against that image, with the deploy scenarios and the origin scenarios.

## [1.2.0] - 2026-12-18

Protocol 1.2. Mothtrap server v0.6.0 is the first server with protocol 1.2.

### Added

- The item type `deploy` (`PROTOCOL.md`, section 12). A deploy tells the server that a release went to an environment, and which commit it holds. Only a server key can send a deploy. A browser key gets the item code `item_type_not_allowed`. (#21)
- The schema has the new definition `deploy`. The OpenAPI document, the Postman collection and the reference server have the deploy item. (#21)
- The contract scenarios `deploy_accepted`, `deploy_with_commit`, `deploy_duplicate_is_idempotent` and `deploy_browser_key_refused`. Each one has `protocol: "1.2"`, so the runner skips it on a server of protocol 1.1. (#21)
- The section "Allowed origins" (`PROTOCOL.md`, section 4) documents the list `allowed_origins` of a browser key and the answer `403 origin_not_allowed`. The code was in the error table of protocol 1.0, so the protocol version does not change for it. Mothtrap server v0.6.0 adds the list. (#20)
- The server scenario `server_allowed_origins` and the client scenario `browser_origin_not_allowed`. A browser SDK that gets `403 origin_not_allowed` turns itself off, logs one error and sends nothing more. On a real server, both scenarios need `MOTHTRAP_CONTRACT_ORIGIN_BROWSER_KEY`, else the runner skips them. The contract suite now has 52 scenarios. (#20, #22)

### Changed

- `protocol/server.lock` stays on server `v0.5.0` with protocol `1.1` until the release of server v0.6.0. Until then, `scripts/check-schema.mjs` checks only the `$id` of the schema.
