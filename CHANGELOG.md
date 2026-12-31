# Changelog

This file lists the changes of each protocol tag. `docs/RELEASING.md` gives the rules of the tags. Tags before `protocol-v1.2.0` have no entry here. `protocol/PROTOCOL.md`, "Changes in 1.1", gives the changes of protocol 1.1.

## [Unreleased]

### Added

- The texts for the Rust and Go SDKs: the platforms `rust` and `go`, the prefixes `cargo:` and `go:` of `sdk.packages`, the links of their errors, the `mechanism.type` `panic`, the exit codes and the stack of the capture call. The format and the schema do not change.
- `contract/README.md` gives the drivers `rust-plain`, `rust-abort` and `go-plain`.

### Changed

- The text about the user and the request headers gives the defaults of the SDKs of today. By default, the SDKs send the IP address of the client and the user fields that the app gives. They do not send `X-Forwarded-For`. The format does not change.
- At the end of a process, an SDK that still prepares its events on a background thread can wait 3 seconds more at most (`PROTOCOL.md`, section 2). The limit for the send stays 2 seconds. The format does not change.

## [1.4.0] - 2026-12-26

Protocol 1.4. Mothtrap server v0.12.0 is the first server with it.

### Added

- Protocol 1.4: the optional event field `debug_meta` with the debug ids of the JavaScript files in the stack (`PROTOCOL.md`, "Changes in 1.4" and section 10). The server can then find a source map with no release.
- The schema has the field. Its title is protocol 1.4. The OpenAPI document is version 1.4.0.
- The reference server speaks protocol 1.4.
- The opt-in scenario `debug_ids` of protocol 1.4 (capability `debug_ids`). The runner skips it on a server of an older protocol.

### Changed

- A long-running server SDK can send the first item after a quiet time early (`PROTOCOL.md`, section 2). A process that stops then loses fewer items.
- The state store of a PHP SDK is a private folder of files by default, not the cache of the app (`PROTOCOL.md`, sections 6 and 7).
- A server can have a limit for each issue (`PROTOCOL.md`, sections 6, 7 and 8). It counts a repeat over this limit, answers `accepted`, and does not store the details. An SDK needs no change.
- The planned item types move one minor version: `check_in` is 1.5 and `feedback` is 1.6.
- The texts of the repo are shorter and give the current SDKs and servers.

## [1.3.2] - 2026-12-23

No protocol change: the requests and the answers stay the same, and protocol 1.3 stays the same. The rules for the behavior of an SDK change.

### Added

- The outage pause (`PROTOCOL.md`, section 7). After a send that fails, an SDK drops its queue and opens no connection for 60 seconds. Then one request with no retry is the probe.
- A `2xx` or a `3xx` with no valid Mothtrap body starts an outage pause. The SDK does not follow a redirect.
- The rules of the app path (`PROTOCOL.md`, section 7). An SDK that holds the app sends one time and waits 2 seconds at most for one flush. A flush of more than 1 second starts an outage pause.
- The contract suite now has 76 scenarios. The new scenarios have these capabilities:
  - `outage_pause`: `outage_pause`, `outage_proxy_error`, `outage_probe`, `outage_recovery`, `outage_html_answer`, `outage_redirect`, `outage_foreign_refusal`, `outage_key_refused`, `outage_large_answer` and `outage_retry_after`.
  - `background_queue`: `outage_queue`.
  - `shared_pause`: `outage_shared_pause`.
  - `app_path`: `app_path_single_send`, `app_path_time_limit`, `app_path_split_limit` and `app_path_slow_server`.
- The limits for an answer (`PROTOCOL.md`, section 7). An SDK reads 64 KiB at most of a body. It uses 1 hour at most from the `Retry-After` of an answer with no Mothtrap error code.
- A background sender has a total timeout of 10 seconds for one request.
- The content of the log line of a pause, and what an explicit command shows (`PROTOCOL.md`, section 7).
- The field `location` of an `html` fault, for a redirect, and the fault `largeBytes`, for a large answer.
- The variable `MOTHTRAP_OUTAGE_PAUSE_MS` for a driver: the length of the pause in the scenario.
- The driver `reference-client-app-path`. The tests of the runner prove that each new scenario fails for a client that breaks the rule.

### Changed

- The scenario `sdk_never_throws` has a new requirement: a new client with a new, empty state store for each case. The runner now expects exactly 2 requests from a driver with `app_path`, and 2 or more from the others. All drivers that run this scenario must obey it, also with no new capability.
- A `401`, `403`, `404` or `405` turns off the client only with a Mothtrap error code in the body (`PROTOCOL.md`, section 6). With no code, it starts an outage pause. Before, a short fault of a proxy turned off the client.
- A PHP queue worker is on the app path, so it tries no retry. Before, section 7 told it to try 3 retries, and each job waited when the server was down.
- The scenarios `retry_limit`, `retry_5xx`, `retry_after` and `idempotent_retry` are for a background sender. The runner stops with exit code 2 when a driver with the capability `app_path` names one of them.
- The queue has a limit by count and a limit by bytes (`PROTOCOL.md`, section 2).
- At the end of a process, an SDK waits 2 seconds at most, and 0 seconds during an outage pause (`PROTOCOL.md`, section 2).
- `PROTOCOL.md` and `protocol/README.md` name server v0.9.0 as the first server with protocol 1.3 and as the server of the lock.

## [1.3.1] - 2026-12-22

No protocol change. Protocol 1.3 stays the same.

### Changed

- `protocol/server.lock` pins server `v0.9.0` with protocol `1.3` and the digest of the image `ghcr.io/amedina068/mothtrap:0.9.0`. `scripts/check-schema.mjs` compares the schema with the copy of v0.9.0 again.

### Removed

- The note that server v0.9.0 removed the routes for the SDKs of other error trackers, in `README.md` and in the introduction of `PROTOCOL.md`.

## [1.3.0] - 2026-12-21

Protocol 1.3. Mothtrap server v0.9.0 removes the routes for the SDKs of other error trackers. It copies this `PROTOCOL.md`, which has no text about these routes.

### Added

- Protocol 1.3: the optional fields `source`, `exception_id`, `parent_id` and `is_exception_group` in `exceptions[].mechanism` (`PROTOCOL.md`, "Changes in 1.3" and section 10, "Linked exceptions and exception groups"). An event tells the kind of each link between two exceptions, and has an `ExceptionGroup` or an `AggregateError` as a tree. A server of protocol 1.2 drops the fields and reads the list as a chain.
- The schema has the four fields. Its title is protocol 1.3. The OpenAPI document is version 1.3.0.
- The reference server speaks protocol 1.3. In strict mode, it refuses an event with a broken exception tree with `invalid_item`.
- Capabilities: a scenario with `capability` runs only for a driver that lists the capability in `capabilities` of `driver.json`, or that names the scenario. Thus the new scenarios do not change the results of a driver that does not name them.
- The opt-in scenarios of a server SDK, with their capabilities: `uncaught_exit_flush` (`uncaught_exit`), `unhandled_rejection` (`unhandled_rejection`), `scope_isolation` (`concurrent_scopes`), `source_context` (`source_context`), `in_app_rule` (`in_app_rule`), `server_name_os` (`host_context`) and `queue_overflow` (`queue_bound`).
- The opt-in scenarios of protocol 1.3: `exception_chain_source` (`exception_source`) and `exception_group` (`exception_group`). The runner skips them on a server of protocol 1.2.
- `PROTOCOL.md` has the rules that the new scenarios test. Section 2 has the queue bound and the end of a process. Section 10 has the explicit in-app rule, the source lines, the default `server_name` and `os` context, and the scope of a request or a task.
- The `reference-client` driver runs each new scenario, so CI runs each check. The contract suite now has 60 scenarios.
- `contract/README.md` gives each driver of the SDK repos, with the new drivers `react` and `node` of `mothtrap-js` and `python-plain` of `mothtrap-python`. `README.md` lists `@mothtrap/react`, `@mothtrap/node` and the Python SDK.

### Changed

- `console_command` has a meaning for each CLI framework and the capability `console_command`. A driver can print `expect.command`. The Laravel drivers keep their result.
- The planned item types move one minor version: `check_in` is protocol 1.4 and `feedback` is protocol 1.5.
- `PROTOCOL.md`, section 14, is now "Grouping": the grouping rules of protocol v1. The section numbers do not change.
- `PROTOCOL.md`, section 9, uses the constant names of the server: `http::MAX_BATCH_BYTES` and `http::MAX_BATCH_ITEMS`.
- `protocol/server.lock` pins server `v0.6.0` with protocol `1.2` and the digest of the image `ghcr.io/amedina068/mothtrap:0.6.0`. `scripts/check-schema.mjs` compared the schema with the copy of v0.6.0 until the schema became protocol 1.3. Until `protocol-v1.3.1`, it checked only the `$id`.

### Removed

- The text of `PROTOCOL.md` about the SDKs of other error trackers: the legacy key kinds and routes, the migration goal, the grouping bridge to protocol v1, and the closure fallback of v0.3.3. The names of protocol 1.0 (`rbs_`, `rbp_`, `Rustybar-Protocol`) stay until server v1.0.0.
- The empty scenario `bridge_exception`. A driver that still names it gets a warning, and the runner does not run it.

## [1.2.0] - 2026-12-18

Protocol 1.2. Mothtrap server v0.6.0 is the first server with protocol 1.2.

### Added

- The item type `deploy` (`PROTOCOL.md`, section 12). A deploy tells the server that a release went to an environment, and which commit it has. Only a server key can send a deploy. A browser key gets the item code `item_type_not_allowed`. (#21)
- The schema has the new definition `deploy`. The OpenAPI document, the Postman collection and the reference server have the deploy item. (#21)
- The contract scenarios `deploy_accepted`, `deploy_with_commit`, `deploy_duplicate_is_idempotent` and `deploy_browser_key_refused`. Each one has `protocol: "1.2"`, so the runner skips it on a server of protocol 1.1. (#21)
- The section "Allowed origins" (`PROTOCOL.md`, section 4) documents the list `allowed_origins` of a browser key and the answer `403 origin_not_allowed`. The code was in the error table of protocol 1.0, so the protocol version does not change for it. Mothtrap server v0.6.0 adds the list. (#20)
- The server scenario `server_allowed_origins` and the client scenario `browser_origin_not_allowed`. A browser SDK that gets `403 origin_not_allowed` turns itself off, logs one error and sends nothing more. On a real server, both scenarios need `MOTHTRAP_CONTRACT_ORIGIN_BROWSER_KEY`, else the runner skips them. The contract suite now has 52 scenarios. (#20, #22)

### Changed

- `protocol/server.lock` stays on server `v0.5.0` with protocol `1.1` until the release of server v0.6.0. Until then, `scripts/check-schema.mjs` checks only the `$id` of the schema.
