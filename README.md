# Mothtrap protocol

[Mothtrap](https://github.com/amedina068/mothtrap) is a self-hosted error tracker. It had the name rustybar before protocol 1.1. This repo has the ingest protocol v1 of Mothtrap and its contract suite. The SDKs send errors and log messages with this protocol (`POST /api/ingest/v1/batch`). The PHP and Laravel SDKs can also send deploys.

[Mothtrap server](https://github.com/amedina068/mothtrap) · [Website](https://mothtrap.amedina.me) · [CLI](https://github.com/amedina068/mothtrap-cli)

This repo has:

- the protocol ([`protocol/PROTOCOL.md`](protocol/PROTOCOL.md)) and the JSON Schema of a batch,
- the reference ingest server, the contract runner and the contract scenarios ([`contract/`](contract/README.md)),
- the `reference-client` and `reference-client-app-path` drivers, which send hand-made batches with no SDK.

If you want to send errors from an app, you do not need this repo. Use an SDK from the table below.

## The SDKs

Each SDK is in its own repo. The README of each package has the install steps, the options and the troubleshooting list.

| Package | README | Purpose |
|---|---|---|
| [`mothtrap/mothtrap-php`](https://packagist.org/packages/mothtrap/mothtrap-php) | [`mothtrap-php`](https://github.com/amedina068/mothtrap-php#readme) | The PHP core: client, scope, serializer, transport and error handlers. No framework code. |
| [`mothtrap/mothtrap-laravel`](https://packagist.org/packages/mothtrap/mothtrap-laravel) | [`mothtrap-laravel`](https://github.com/amedina068/mothtrap-laravel#readme) | The Laravel integration: exception handler, log channel, queue, console, breadcrumbs and `mothtrap:test`. |
| [`@mothtrap/browser`](https://www.npmjs.com/package/@mothtrap/browser) | [`mothtrap-js/browser`](https://github.com/amedina068/mothtrap-js/tree/main/browser#readme) | The browser core: global handlers, stack parser, breadcrumbs and a transport with no preflight. |
| [`@mothtrap/vue`](https://www.npmjs.com/package/@mothtrap/vue) | [`mothtrap-js/vue`](https://github.com/amedina068/mothtrap-js/tree/main/vue#readme) | The Vue 3 plugin and the Inertia helper. Safe for Inertia SSR. |
| [`@mothtrap/react`](https://www.npmjs.com/package/@mothtrap/react) | [`mothtrap-js/react`](https://github.com/amedina068/mothtrap-js/tree/main/react#readme) | The React 18 and 19 integration: the error boundary, the root error handlers and the Inertia helper. Safe for Inertia SSR. |
| [`@mothtrap/node`](https://www.npmjs.com/package/@mothtrap/node) | [`mothtrap-js/node`](https://github.com/amedina068/mothtrap-js/tree/main/node#readme) | The Node.js SDK: the process handlers, the scope for each request and the Express-style middleware. |
| [`mothtrap`](https://pypi.org/project/mothtrap/) | [`mothtrap-python`](https://github.com/amedina068/mothtrap-python#readme) | The Python SDK: the exception hook, the logging handler, and the integrations for WSGI, ASGI (FastAPI and Starlette), Django, Flask, Celery and RQ. |
| [`mothtrap`](https://crates.io/crates/mothtrap) (Rust) | [`mothtrap-rust`](https://github.com/amedina068/mothtrap-rust#readme) | The Rust SDK: the panic hook, and the integrations for `tracing`, `log`, `tower`, axum and anyhow. |
| [`github.com/amedina068/mothtrap-go`](https://pkg.go.dev/github.com/amedina068/mothtrap-go) | [`mothtrap-go`](https://github.com/amedina068/mothtrap-go#readme) | The Go SDK: the panic functions, the middleware for `net/http` and Gin, and the `log/slog` handler. |

Each SDK repo pins a tag of this repo in its file `.protocol-ref`. The CI of the SDK repo runs its drivers against the scenarios of that tag.

## Versions

The protocol version is 1.4. The JavaScript SDKs speak protocol 1.4 from version 0.9. The Rust and Go SDKs speak protocol 1.4 from version 0.1, and they do not send `debug_meta`. The current releases of the PHP, Laravel and Python SDKs speak protocol 1.3. The "Support" section of each package README gives the protocol, the runtimes and the oldest server for each SDK version.

| Protocol | First server | What it adds |
|---|---|---|
| 1.0 | v0.4.0 | The item type `event`. |
| 1.1 | v0.5.0 | The Mothtrap names in place of the rustybar names. |
| 1.2 | v0.6.0 | The item type `deploy`. |
| 1.3 | v0.9.0 | Optional fields for linked exceptions and exception groups. |
| 1.4 | v0.12.0 | The optional field `debug_meta`: the debug ids of the JavaScript files. |

The [releases of the server](https://github.com/amedina068/mothtrap/releases) give the newest server version.

The old names stay valid until server v1.0.0. [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md#changes-in-11), "Changes in 1.1", gives the rules. A server older than v0.5.0 accepts only the keys with the old prefixes `rbs_` and `rbp_`. The new prefixes `mts_` and `mtp_` need server v0.5.0.

## When Mothtrap is down

A Mothtrap outage must never affect the app, and an SDK must not add latency to the app. A lost event is acceptable. [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md#7-rate-limits-and-retries), section 7, gives the rules for each SDK:

- An SDK that sends on the app path, for example in PHP, tries one time and waits 2 seconds at most.
- A background sender, for example in a browser, tries 3 retries at most.
- After a failed send, the SDK sends nothing for 60 seconds. Then one request finds out if the server is back.
- An answer from a proxy, for example a maintenance page, also counts as a failed send. On the app path, a flush of more than 1 second also starts the 60 seconds.

An SDK version obeys these rules when its `.protocol-ref` is `protocol-v1.3.2` or later and its drivers run the outage scenarios.

## Privacy defaults

All SDKs send little personal data by default:

- The user has only `id`. The email, the name and the IP address need an option.
- The request headers are an allow list. `Authorization`, `Cookie`, `Set-Cookie` and `Proxy-Authorization` are never sent unless the app names them.
- No request body, no cookies and no frame arguments.
- A scrubber with the rules of the server puts `[Filtered]` in place of the values of sensitive keys and card numbers.

## The repo

```
mothtrap-protocol/
├── protocol/   the protocol (PROTOCOL.md), the JSON Schema, the OpenAPI document, the Postman collection and server.lock
├── contract/   the reference server, the contract runner, the scenarios and the two reference drivers
├── scripts/    the checks of the schema, the OpenAPI document and the Postman collection
└── docs/       RELEASING.md: the protocol tags
```

- [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md) is the ingest protocol v1, version 1.4.
- [`protocol/ingest-v1.openapi.yaml`](protocol/ingest-v1.openapi.yaml) is the endpoint in OpenAPI 3.1 form. [`protocol/mothtrap-ingest.postman_collection.json`](protocol/mothtrap-ingest.postman_collection.json) is a Postman collection for it. [`protocol/README.md`](protocol/README.md) tells how to use them.
- [`contract/README.md`](contract/README.md) describes the reference server, the contract scenarios and the drivers.
- [`docs/RELEASING.md`](docs/RELEASING.md) describes the protocol tags that the SDK repos pin.
- [`CHANGELOG.md`](CHANGELOG.md) gives the changes of each protocol tag.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) has the setup, the checks and the address for a security problem.

## License

MIT. See [LICENSE](LICENSE).
