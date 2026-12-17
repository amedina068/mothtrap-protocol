# The contract suite

The contract suite proves that each SDK sends what `protocol/PROTOCOL.md` describes. A real SDK in a small app sends to a server. Then a check reads what the server received.

Today the server is the reference server in `server/`, because the rustybar server has no v1 endpoint yet. Later the same scenarios run against the rustybar image (`PLAN.md`, slice S9).

## Parts

| Folder | Content |
|---|---|
| `server/` | The reference ingest server (Node). It implements `POST /api/ingest/v1/batch` and a control API for the tests. |
| `runner/` | The runner. It starts the reference server, runs each driver with each scenario, and prints one table. |
| `scenarios/` | One file for each scenario: the server setup, the faults and the check. |
| `drivers/` | The `reference-client` driver. It sends hand-made batches with no SDK. |

Each SDK repo has its own drivers in `contract/drivers/`. A driver is a small app that runs one scenario with the real SDK.

| SDK repo | Drivers |
|---|---|
| [`rustybar-php`](https://github.com/amedina068/rustybar-php) | `php-plain` |
| [`rustybar-laravel`](https://github.com/amedina068/rustybar-laravel) | `laravel-11`, `laravel-12`, `laravel-13` |
| [`rustybar-js`](https://github.com/amedina068/rustybar-js) | `browser`, `vue` |

## Run the suite

```sh
cd contract
npm ci
node runner/run.mjs
```

Options:

| Option | Effect |
|---|---|
| `--root <dir>` | Reads the drivers from `<dir>/contract/drivers` and starts each driver command in `<dir>`. The default is this repo. |
| `--driver <name>` | Runs only this driver. You can give the option more than one time. |
| `--scenario <name>` | Runs only this scenario. You can give the option more than one time. |
| `--skip-setup` | Does not run the setup commands of the drivers. |
| `--json <file>` | Writes the results as JSON. |
| `--verbose` | Prints the batches and the driver output of each failed scenario. |

The runner exits with code 1 when a scenario fails. A cell has one of these values:

| Value | Meaning |
|---|---|
| `pass` | The check passed. |
| `fail` | The check failed, or the driver exited with an error. |
| `skip` | The scenario needs the rustybar server. The reference server cannot prove it. |
| `n/a` | The driver does not run this scenario. |

## Run the reference server alone

```sh
node contract/server/cli.mjs --port 8787
```

The first line on stdout is JSON with the URL and the test keys. Add `--lenient` to accept a batch that does not match the schema, as the rustybar server does.

The server listens only on a loopback address, for example `127.0.0.1`, because the control API has no authentication. If `--host` is not a loopback address, the server stops with exit code 2. To listen on another address on a closed network, add `--allow-remote`.

The server knows these keys:

| Key | Scope | Active |
|---|---|---|
| `rbs_0123456789abcdef0123456789abcdef` | server | yes |
| `rbp_fedcba9876543210fedcba9876543210` | browser | yes |
| `rbs_dddddddddddddddddddddddddddddddd` | server | no |
| `rbp_dddddddddddddddddddddddddddddddd` | browser | no |

## What the reference server does

It obeys `PROTOCOL.md`:

- The key checks of section 3, in order: the failure limit of the client address, `missing_key`, `malformed_key`, `invalid_key`, `key_disabled`, `server_key_in_browser`, `key_in_query`, `spool_full`.
- The CORS answers of section 4. The preflight gets `204`.
- The body rules: `Content-Type`, `Content-Encoding` (`gzip`, `zstd`, `deflate`, `br`), the 20 MiB limit before and after the decode, `invalid_json`, `invalid_batch`, `too_many_items`. The server reads the body only after the key checks. Thus the record of a refused key has no `raw_bytes`.
- The item results of section 6: `invalid_item`, `unsupported_item_type`, `item_type_not_allowed`, `item_too_large`, `rate_limited`. A batch with no accepted item gets `422 no_item_accepted`.
- The token bucket of section 7 with the partial take, the `RateLimit-*` headers, `Retry-After` and `Rustybar-Rate-Limits`.
- Idempotency (section 8): a duplicate id gets `accepted` and the server keeps one event.

It is stricter than the rustybar server in one way. In the strict mode (the default), it validates each batch against `protocol/ingest-v1.schema.json`:

- A batch that does not match at the top level gets `400 invalid_batch`.
- An event that does not match gets the item result `invalid_item`, with the schema path.
- An item with no `id` gets `invalid_item`.

Thus an SDK bug fails a test at once.

It also has a small model of the grouping (`server/grouping.mjs`). The model reads the custom fingerprint, the exception types, the in-app frames and the message template. It removes the content hash from a JavaScript bundle name and reads a PHP 8.4 closure name as `{closure}`. The model proves that an SDK sends stable values. It does not prove the hash of the rustybar server.

## The control API

The control API is for test tools only. A web page cannot call it:

- Each request must have the header `rustybar-control: 1`. Without it, the server answers `403 control_header_required`. `server.mjs` exports the header as `CONTROL_HEADERS`.
- The answers have no CORS headers.
- The `Host` of the request must be a loopback name, for example `127.0.0.1` or `localhost`. Else the server answers `403 control_host_not_allowed`. This stops DNS rebinding. `--allow-remote` turns this check off.

| Request | Effect |
|---|---|
| `GET /__control/requests` | Each request to the ingest path: method, headers, query, status, the decoded batch, the answer. The server keeps the newest `maxRequests` records (default 1,000). |
| `GET /__control/events` | Each accepted event, one for each id, with the count of duplicates. |
| `GET /__control/issues` | The groups of the grouping model, with `times_seen`. |
| `POST /__control/reset` | Clears all state. |
| `POST /__control/config` | Changes the config: `strict`, `rateLimitPerMinute`, `supportedTypes`, `spoolFull`, `maxBodyBytes`, `maxItemBytes`, `failureLimit`, `maxRequests`, `keys`. |
| `POST /__control/faults` | Adds faults. Each fault applies to one `POST`, in order. |

A fault is one of these objects:

| Fault | Effect |
|---|---|
| `{"status": 503, "code": "cannot_store", "retryAfter": 2}` | Answers this error. `rateLimits` sets `Rustybar-Rate-Limits`. |
| `{"dropResponse": true}` | Keeps the items, then closes the connection with no answer. |
| `{"delayMs": 10000}` | Waits, then answers as usual. |
| `{"html": true}` | Answers `200` with an HTML page. |

## Run the suite in an SDK repo

Each SDK repo pins a tag of this repo in the file `.protocol-ref`, for example `protocol-v1.0.0`. The script `scripts/fetch-protocol.sh` of the SDK repo clones that tag into `.rustybar-protocol/` and installs the reference server. Then the SDK repo runs:

```sh
node .rustybar-protocol/contract/runner/run.mjs --root .
```

The runner reads the drivers of the SDK repo and the scenarios of the pinned tag.

## Write a driver

1. In the SDK repo, make a folder `contract/drivers/<name>/`.
2. Add `driver.json`:

   ```json
   {
     "name": "php-plain",
     "kind": "server",
     "setup": [["composer", "install", "--no-interaction"]],
     "command": ["php", "contract/drivers/php-plain/run.php"],
     "scenarios": ["exception_basic", "message_template"]
   }
   ```

   The paths in `setup` and `command` are relative to the root of the SDK repo.

3. Make the command run one scenario. The runner adds the scenario name as the last argument.
4. At the end, print one JSON line on stdout, for example `{"ok": true}`. Some scenarios read more fields (see below).
5. Exit with code 0. A code that is not 0 fails the scenario.

The runner gives the command these environment variables:

| Variable | Value |
|---|---|
| `RUSTYBAR_URL` | The base URL of the server. |
| `RUSTYBAR_SERVER_KEY`, `RUSTYBAR_BROWSER_KEY` | The active keys. |
| `RUSTYBAR_DISABLED_SERVER_KEY`, `RUSTYBAR_DISABLED_BROWSER_KEY` | The disabled keys. |
| `RUSTYBAR_DOWN_URL` | A URL with no server, for the "server is down" case. |
| `RUSTYBAR_CONTROL_URL` | The base URL of the control API. Send the header `rustybar-control: 1` with each request. |
| `RUSTYBAR_RELEASE`, `RUSTYBAR_ENVIRONMENT` | `contract@1.2.3` and `contract`. |
| `RUSTYBAR_SCENARIO` | The scenario name. |

## The scenarios

| Scenario | What the driver does | Passes when |
|---|---|---|
| `exception_basic` | Throws an unhandled exception with `exception_basic` in the message. | One event with the type, the message, `mechanism.handled` false and frames with lines. PHP: the throw frame has its source line. No frame has `in_app`. |
| `handled_exception` | Catches an exception and sends it with `captureException`. | `mechanism.handled` is true. |
| `frame_names` | Throws from known functions. Prints `expect.frames` (newest first: `function`, `line`). | The newest frames match. PHP: the oldest frame has no function. |
| `exception_chain` | Throws `outer` with the cause `inner`. | The list is newest first: `outer`, then `inner`. |
| `message_template` | Sends `Order {order} failed` with `order` = 42. | `message.formatted` and `message.template` are correct. |
| `log_levels` | Sends one message for each level. | Six events with the six levels. |
| `release_environment` | Configures release and environment from the variables. | The event has both values. |
| `user_default` | Sets a user with id 42, an email and a name. | `user` has only `id`. |
| `user_opt_in` | The same, with the email option on. | `user` has `id` and `email`. |
| `request_allow_list` | Makes a request with `Authorization`, `Cookie`, `X-Custom`, `Accept` and `User-Agent`. | Only allow-listed headers. `body_omitted` is `policy`. No query in the URL. |
| `pii_server_scrub` | Makes a request with a `password` field (`hunter2-secret`), a `session` cookie (`session-secret-cookie`) and `Authorization: Bearer secret-auth-token`, with the body policy `always`. | No secret is on the wire. The body is there. |
| `breadcrumbs_context` | Adds the breadcrumb `first step` and one more, the tag `contract=yes` and the context `order.id = 7`. | All are in the event, oldest breadcrumb first. |
| `fingerprint_override` | Sends two different errors with the fingerprint `contract-group`. | One issue, seen 2 times. |
| `dedupe` | Sends 10 equal errors. Sends one exception object two times. | 10 events in 1 issue. |
| `batching` | Captures 3 events, then flushes one time. | One request with 3 items. |
| `gzip` | Sends an event larger than 1 KiB. | The body is gzip. |
| `idempotent_retry` | Sends one event. The server drops the first answer. | The retry has the same id. One event. |
| `retry_5xx` | Sends one event. The server answers `503`, then `500`. | Three requests with the same ids. |
| `retry_after` | Sends one event. The server answers `429` with `Retry-After: 1`. | The retry comes 1 second or more later. |
| `retry_limit` | Sends one event. The server answers `503` four times. | 4 requests, then the SDK drops the batch. |
| `rate_limit` | Sends 4 events, one flush for each. The key limit is 2 each minute. | `202`, `202`, `429`, then no request. |
| `unsupported_type` | Sends 2 events, one flush for each. The server does not accept `event`. | One request only. |
| `invalid_key` | Sends 3 events with the disabled key, one flush for each. Prints `sdk_errors`, the count of errors that the SDK logged. | One request, `sdk_errors` = 1, the app works. |
| `too_large` | Sends 4 messages, each with about 3 KB of `extra`, in one flush. The body limit is 10,000 bytes. | `413`, then two halves with `202`. |
| `payload_budget` | Attaches a deep, wide value with long strings to `extra`. | The event is in the budget and valid. |
| `fatal_error` | Uses all the PHP memory. | One `fatal` event with `mechanism.synthetic` true. |
| `queue_job` | Runs `FirstJob` (adds the breadcrumb `first-job-crumb`, then fails) and `SecondJob` (fails). | Two events with `contexts.job`. No leak of breadcrumbs. |
| `console_command` | Runs the failing command `contract:fail`. | One event with `contexts.command`. |
| `log_no_double` | Reports an exception and logs it. | One event. |
| `bridge_exception` | (The rustybar server only.) | Skipped on the reference server. |
| `browser_no_preflight` | Throws one error in a page. | No `OPTIONS`. `text/plain`, key in the query. |
| `browser_pagehide` | Throws an error, then leaves the page at once. | The event arrives. |
| `browser_bundle_hash` | Throws the same error from `app-aaaa1111.js` and `app-bbbb2222.js`. | One issue. |
| `server_key_in_browser` | Uses the server key in a page and throws 3 errors. Prints `sdk_errors`. | No request. The SDK sends nothing with a server key. `sdk_errors` = 1. |
| `vue_error_handler` | A component `CheckoutForm` throws. The app has its own `errorHandler`. Prints `previous_handler_called`. | The event has the component and the lifecycle. The old handler ran. |
| `inertia_ssr` | Renders the app on the server with the plugin. Prints `ssr_ok` and `html`. | No error, no request. |
| `sdk_never_throws` | Sends with the server down, with a slow answer (10 s) and with an HTML answer. Prints `timeout_ms` and `cases` (`name`, `ms`, `ok`). | Each case ends in the timeout plus 100 ms. |

## The real server

`PLAN.md`, slice S9, runs this suite against the rustybar image. That needs a second backend in the runner. The backend makes the keys with `project:create --json` and reads the results through `/api/v1`. The scenarios stay the same.
