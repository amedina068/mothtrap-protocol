# The contract suite

The contract suite proves that each SDK sends what `protocol/PROTOCOL.md` describes. A real SDK in a small app sends to a server. Then a check reads what the server received.

The runner has two backends. By default, it starts the reference server in `server/`. With `--server-url`, it sends to a running Mothtrap server (see "The real-server backend" below). The CI of the server repo runs the suite against the image under test.

## Parts

| Folder | Content |
|---|---|
| `server/` | The reference ingest server (Node). It implements `POST /api/ingest/v1/batch` and a control API for the tests. |
| `runner/` | The runner. It starts the reference server or the proxy of a real server, runs each driver with each scenario, and prints one table. |
| `scenarios/` | One file for each scenario: the server setup, the faults and the check. |
| `drivers/` | The drivers `reference-client` (a background sender) and `reference-client-app-path` (an SDK on the app path). They send hand-made batches with no SDK. |

Each SDK repo has its own drivers in `contract/drivers/`. A driver is a small app that runs one scenario with the real SDK. The `driver.json` of each driver lists its scenarios. This table gives the drivers of the SDK repos on 2026-12-21:

| SDK repo | Driver | What it runs | Scenarios |
|---|---|---|---|
| [`mothtrap-php`](https://github.com/amedina068/mothtrap-php) | `php-plain` | A PHP CLI script and a `php -S` app with `mothtrap/mothtrap-php` only. | 29: the event scenarios, the retries, the limits, `request_allow_list`, `pii_server_scrub` and `fatal_error`. Capability: `exception_source`. |
| [`mothtrap-laravel`](https://github.com/amedina068/mothtrap-laravel) | `laravel-11`, `laravel-12`, `laravel-13` | A small Laravel app (Testbench) with `mothtrap/mothtrap-laravel`: routes, queue jobs, commands and log calls. | 21 each: the event scenarios of `php-plain` with no retry scenario, and `queue_job`, `console_command` and `log_no_double`. Capability: `exception_source`. |
| [`mothtrap-js`](https://github.com/amedina068/mothtrap-js) | `browser` | A static page with the IIFE build of `@mothtrap/browser` in Chromium (Playwright). The origin of the page is not the origin of the server, so CORS is real. | 30: the event scenarios, the retries, the limits, the `browser_*` scenarios and `server_key_in_browser`. Capabilities: `exception_source` and `exception_group`. |
| [`mothtrap-js`](https://github.com/amedina068/mothtrap-js) | `vue` | A Vue 3 page with `@mothtrap/vue` (ESM and an import map) in Chromium, and an Inertia SSR render in Node.js. | 5: `exception_basic`, `breadcrumbs_context`, `vue_error_handler`, `inertia_ssr` and `protocol_header`. |
| [`mothtrap-js`](https://github.com/amedina068/mothtrap-js) | `react` | A React 19 page with `@mothtrap/react` (a production bundle) in Chromium, and an Inertia SSR render in Node.js. | 4: `exception_basic`, `breadcrumbs_context`, `inertia_ssr` and `protocol_header`. |
| [`mothtrap-js`](https://github.com/amedina068/mothtrap-js) | `node` | A Node.js script with the build of `@mothtrap/node`, a `node:http` server with the Express-style middleware, and a child process for the uncaught exception. | 30: the scenarios of `php-plain` with no `fatal_error`, and `queue_job` and `log_no_double`. Capabilities: `exception_source` and `exception_group`. |
| [`mothtrap-python`](https://github.com/amedina068/mothtrap-python) | `python-plain` | A Python script and a `wsgiref` app with the `mothtrap` package only. A child process raises the uncaught exception. | 30: the same scenarios as `node`. Capabilities: `exception_source`, `exception_group` and `in_app_rule`. |

The counts do not include the opt-in scenarios (see "Capabilities"). The capabilities of each driver add their scenarios. The `laravel-*` drivers declare `exception_source` with `mothtrap-php` 0.4.0 and later (protocol 1.3). "The scenarios" below tells which drivers can run each opt-in scenario.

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
| `--server-url <url>` | Uses the real-server backend with the Mothtrap server at `<url>`. |
| `--project-per-scenario` | Real server only. Makes a new project for each scenario through `POST /api/v1/projects`. |
| `--store-timeout <seconds>` | Real server only. The time to wait for the worker to store the events. The default is 30. |
| `--known-failures <file>` | A JSON map from `<scenario>` or `<driver>/<scenario>` to the URL of an issue. The file can also have the map in the field `known_failures`. |

The runner exits with code 1 when a scenario fails. A known failure does not change the exit code. A cell has one of these values:

| Value | Meaning |
|---|---|
| `pass` | The check passed. |
| `fail` | The check failed, or the driver exited with an error. |
| `known` | The check failed, and the file of `--known-failures` names the scenario. |
| `skip` | The backend cannot run the scenario. The runner prints the reason. |
| `n/a` | The driver does not run this scenario. |

## Run the reference server alone

```sh
node contract/server/cli.mjs --port 8787
```

The first line on stdout is JSON with the URL and the test keys. Add `--lenient` to accept a batch that does not match the schema, as the Mothtrap server does.

The server listens only on a loopback address, for example `127.0.0.1`, because the control API has no authentication. If `--host` is not a loopback address, the server stops with exit code 2. To listen on another address on a closed network, add `--allow-remote`.

The server knows these keys:

| Key | Scope | Active |
|---|---|---|
| `mts_0123456789abcdef0123456789abcdef` | server | yes |
| `mtp_fedcba9876543210fedcba9876543210` | browser | yes |
| `mts_dddddddddddddddddddddddddddddddd` | server | no |
| `mtp_dddddddddddddddddddddddddddddddd` | browser | no |
| `rbs_0123456789abcdef0123456789abcdef` | server, old prefix | yes |
| `rbp_fedcba9876543210fedcba9876543210` | browser, old prefix | yes |
| `mtp_a11a11a11a11a11a11a11a11a11a11a1` | browser, with allowed origins | yes |

The keys `rbs_` and `rbp_` have the prefixes of protocol 1.0. The server accepts them, as a server of protocol 1.1 does until v1.0.0.

The last key has the allowed origins `https://allowed.example` and `https://*.allowed.example` (`CONTRACT_ALLOWED_ORIGINS` in `server.mjs`).

## What the reference server does

It obeys `PROTOCOL.md`:

- The key checks of section 3, in order: the failure limit of the client address, `missing_key`, `malformed_key`, `invalid_key`, `key_disabled`, `server_key_in_browser`, `key_in_query`, `spool_full`.
- The CORS answers of section 4. The preflight gets `204`.
- The allowed origins of section 4: a browser key with a list refuses a request with no `Origin` or with another origin (`403 origin_not_allowed`). An allowed origin gets its own origin in `Access-Control-Allow-Origin`, also in the preflight.
- The body rules: `Content-Type`, `Content-Encoding` (`gzip`, `zstd`, `deflate`, `br`), the 20 MiB limit before and after the decode, `invalid_json`, `invalid_batch`, `too_many_items`. The server reads the body only after the key checks. Thus the record of a refused key has no `raw_bytes`.
- The item results of section 6: `invalid_item`, `unsupported_item_type`, `item_type_not_allowed`, `item_too_large`, `rate_limited`. A batch with no accepted item gets `422 no_item_accepted`.
- The item types `event` and `deploy` (protocol 1.2). A browser key gets `item_type_not_allowed` for a deploy. The server keeps the deploys apart from the events.
- The token bucket of section 7 with the partial take, the `RateLimit-*` headers, `Retry-After` and `Mothtrap-Rate-Limits`.
- The names of protocol 1.0 ("Changes in 1.1"): the key prefixes `rbs_` and `rbp_`, and the request header `Rustybar-Protocol`. Each answer has `Mothtrap-Protocol` and `Rustybar-Protocol`, and each rate-limit entry is in `Mothtrap-Rate-Limits` and in `Rustybar-Rate-Limits`.
- Idempotency (section 8): a duplicate id gets `accepted` and the server keeps one event or one deploy.
- The protocol headers on each answer of the ingest path, also on an error answer. The default protocol version is 1.3.

It is stricter than the Mothtrap server in one way. In the strict mode (the default), it validates each batch against `protocol/ingest-v1.schema.json`:

- A batch that does not match at the top level gets `400 invalid_batch`.
- An event or a deploy that does not match gets the item result `invalid_item`, with the schema path.
- An item with no `id` gets `invalid_item`.
- An event with an exception tree that breaks a rule of protocol 1.3 gets `invalid_item` (`PROTOCOL.md`, section 10, "Linked exceptions and exception groups"). JSON Schema cannot check these rules, so `exceptionTreeErrors` in `server.mjs` checks them. The recording proxy of the real-server backend also reports them as schema errors.

Thus an SDK bug fails a test at once.

It also has a small model of the grouping (`server/grouping.mjs`). The model reads the custom fingerprint, the exception types, the in-app frames and the message template. It removes the content hash from a JavaScript bundle name and reads a PHP 8.4 closure name as `{closure}`. The model proves that an SDK sends stable values. It does not prove the hash of the Mothtrap server.

## The control API

The control API is for test tools only. A web page cannot call it:

- Each request must have the header `mothtrap-control: 1`. The server also accepts the old name `rustybar-control: 1`. Without one of them, the server answers `403 control_header_required`. `server.mjs` exports the header as `CONTROL_HEADERS`.
- The answers have no CORS headers.
- The `Host` of the request must be a loopback name, for example `127.0.0.1` or `localhost`. Else the server answers `403 control_host_not_allowed`. This stops DNS rebinding. `--allow-remote` turns this check off.

| Request | Effect |
|---|---|
| `GET /__control/requests` | Each request to the ingest path: method, headers, query, status, the decoded batch, the answer. The server keeps the newest `maxRequests` records (default 1,000). |
| `GET /__control/events` | Each accepted event, one for each id, with the count of duplicates. |
| `GET /__control/deploys` | Each accepted deploy, one for each id, with the count of duplicates. |
| `GET /__control/issues` | The groups of the grouping model, with `times_seen`. |
| `POST /__control/reset` | Clears all state. |
| `POST /__control/config` | Changes the config: `strict`, `rateLimitPerMinute`, `supportedTypes` (default `["event", "deploy"]`), `spoolFull`, `maxBodyBytes`, `maxItemBytes`, `failureLimit`, `maxRequests`, `keys`, `headerNames`, `protocolVersion`. With `headerNames: ["rustybar"]` and `protocolVersion: "1.0"`, the server sends only the old header names, as a server older than v0.5.0 does. |
| `POST /__control/faults` | Adds faults. Each fault applies to one `POST`, in order. |

A fault is one of these objects:

| Fault | Effect |
|---|---|
| `{"status": 503, "code": "cannot_store", "retryAfter": 2}` | Answers this error. `rateLimits` sets `Mothtrap-Rate-Limits` and `Rustybar-Rate-Limits`. |
| `{"dropResponse": true}` | Keeps the items, then closes the connection with no answer. |
| `{"delayMs": 10000}` | Waits, then answers as usual. With `status`, it answers the error after the wait. |
| `{"html": true}` | Answers `200` with an HTML page. `status` changes the status. `location` sets the header `Location`. |
| `{"largeBytes": 262144}` | Answers `202` with a JSON body that has an empty list `items` and a text of this size. `status` changes the status. |

## Run the suite in an SDK repo

Each SDK repo pins a tag of this repo in the file `.protocol-ref`, for example `protocol-v1.1.0`. The script `scripts/fetch-protocol.sh` of the SDK repo clones that tag into `.mothtrap-protocol/` and installs the reference server. Then the SDK repo runs:

```sh
node .mothtrap-protocol/contract/runner/run.mjs --root .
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
     "scenarios": ["exception_basic", "message_template"],
     "capabilities": ["source_context"]
   }
   ```

   The paths in `setup` and `command` are relative to the root of the SDK repo. `capabilities` is optional (see "Capabilities" below).

3. Make the command run one scenario. The runner adds the scenario name as the last argument.
4. At the end, print one JSON line on stdout, for example `{"ok": true}`. Some scenarios read more fields (see below).
5. Exit with code 0. A code that is not 0 fails the scenario.
6. Start each scenario run with a new, empty state store, and delete it at the end. Else the outage pause or the turn-off of one run stops the sends of the next run.

The runner gives the command these environment variables:

| Variable | Value |
|---|---|
| `MOTHTRAP_URL` | The base URL of the server. |
| `MOTHTRAP_SERVER_KEY`, `MOTHTRAP_BROWSER_KEY` | The active keys. |
| `MOTHTRAP_DISABLED_SERVER_KEY`, `MOTHTRAP_DISABLED_BROWSER_KEY` | The disabled keys. |
| `MOTHTRAP_LEGACY_SERVER_KEY`, `MOTHTRAP_LEGACY_BROWSER_KEY` | Active keys with the old prefixes `rbs_` and `rbp_`. They are empty on the real-server backend when the runner has no such keys. |
| `MOTHTRAP_ORIGIN_BROWSER_KEY` | An active browser key with the allowed origins `https://allowed.example` and `https://*.allowed.example`. It is empty on the real-server backend when the runner has no such key. |
| `MOTHTRAP_DOWN_URL` | A URL with no server, for the "server is down" case. |
| `MOTHTRAP_CONTROL_URL` | The base URL of the control API. Send the header `mothtrap-control: 1` with each request. It is empty on the real-server backend. |
| `MOTHTRAP_RELEASE`, `MOTHTRAP_ENVIRONMENT` | `contract@1.2.3` and `contract`. |
| `MOTHTRAP_SCENARIO` | The scenario name. |
| `MOTHTRAP_OUTAGE_PAUSE_MS` | The length of the outage pause for this scenario, in milliseconds. If it is empty, the driver keeps the default of the SDK (60 seconds). |

The runner also gives each value under the old name `RUSTYBAR_*`, for example `RUSTYBAR_URL`, so that the drivers of protocol 1.0 still work. The old names go away with server v1.0.0. A driver reads the `MOTHTRAP_*` names.

## Capabilities

Some scenarios are opt-in. Such a scenario has a capability, for example `queue_bound`. It runs only for a driver that lists the capability in `capabilities` of `driver.json`, or that names the scenario in `scenarios`. Thus a new opt-in scenario does not change the result of a driver that does not know it.

The runner stops with exit code 2 when a driver names an unknown scenario or an unknown capability.

A scenario that a tag removed gets a warning, and the runner does not run it. Thus a driver of an older tag keeps working. `runner/selection.mjs` lists the removed scenarios:

| Removed scenario | Tag | Reason |
|---|---|---|
| `bridge_exception` | `protocol-v1.3.0` | Mothtrap server v0.9.0 removed the grouping bridge between rollbar-php and protocol v1. |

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
| `idempotent_retry` | Sends one event. The server drops the first answer. | The retry has the same id. One event. A background sender only. |
| `retry_5xx` | Sends one event. The server answers `503`, then `500`. | Three requests with the same ids. A background sender only. |
| `retry_after` | Sends one event. The server answers `429` with `Retry-After: 1`. | The retry comes 1 second or more later. A background sender only. |
| `retry_limit` | Sends one event. The server answers `503` four times. | 4 requests, then the SDK drops the batch. A background sender only. |
| `rate_limit` | Sends 4 events, one flush for each. The key limit is 2 each minute. | `202`, `202`, `429`, then no request. |
| `unsupported_type` | Sends 2 events, one flush for each. The server does not accept `event`. | One request only. |
| `unsupported_type_legacy_header` | The same as `unsupported_type`. The server acts as a server older than v0.5.0: it sends only `Rustybar-Protocol: 1.0` and `Rustybar-Rate-Limits`. | One request only. The SDK reads the old header name. |
| `protocol_header` | Sends one message. | Each request has `Mothtrap-Protocol: 1.1` or later, or, for a browser request with no custom header, the query parameter `protocol=1.1` or later. No request has `Rustybar-Protocol`. `sdk.name` starts with `mothtrap.`. |
| `invalid_key` | Sends 3 events with the disabled key, one flush for each. Prints `sdk_errors`, the count of errors that the SDK logged. | One request, `sdk_errors` = 1, the app works. |
| `too_large` | Sends 4 messages, each with about 3 KB of `extra`, in one flush. The body limit is 10,000 bytes. | `413`, then two halves with `202`. |
| `payload_budget` | Attaches a deep, wide value with long strings to `extra`. | The event is in the budget and valid. |
| `fatal_error` | Uses all the PHP memory. | One `fatal` event with `mechanism.synthetic` true. |
| `queue_job` | Runs `FirstJob` (adds the breadcrumb `first-job-crumb`, then fails) and `SecondJob` (fails). | Two events with `contexts.job`. No leak of breadcrumbs. |
| `console_command` | Runs the failing command `contract:fail` of any CLI framework. Opt-in with the capability `console_command` (see below). | One event with `contexts.command.name` and the same `transaction`. |
| `log_no_double` | Reports an exception and logs it. | One event. |
| `browser_no_preflight` | Throws one error in a page. | No `OPTIONS`. `text/plain`, key in the query, `protocol=1.1` or later in the query. |
| `browser_pagehide` | Throws an error, then leaves the page at once. | The event arrives. |
| `browser_bundle_hash` | Throws the same error from `app-aaaa1111.js` and `app-bbbb2222.js`. | One issue. |
| `server_key_in_browser` | Uses the server key in a page and throws 3 errors. Prints `sdk_errors`. | No request. The SDK sends nothing with a server key. `sdk_errors` = 1. |
| `browser_origin_not_allowed` | Uses the key `MOTHTRAP_ORIGIN_BROWSER_KEY` on a page with an origin that is not in its list. Sends 3 events, one flush for each. Prints `sdk_errors`. | One request, and it gets `403 origin_not_allowed`. No request after it. `sdk_errors` = 1. On the real server, the scenario needs the origin key (below). |
| `vue_error_handler` | A component `CheckoutForm` throws. The app has its own `errorHandler`. Prints `previous_handler_called`. | The event has the component and the lifecycle. The old handler ran. |
| `inertia_ssr` | Renders the app on the server with the plugin. Prints `ssr_ok` and `html`. | No error, no request. |
| `sdk_never_throws` | Sends one event with the server down, with a slow answer (10 s) and with an HTML answer. Prints `timeout_ms` and `cases` (`name`, `ms`, `ok`). | Each case ends in the timeout plus 100 ms. The server gets exactly 2 requests on the app path, and 2 or more from a background sender. Use a new client with a new, empty state store for each case. Else the outage pause of the first case stops the sends of the other cases. |

### The opt-in scenarios of a server SDK

Each scenario of this table has a capability (see "Capabilities"). The SDK agents of `mothtrap-js` and `mothtrap-python` reported these cases as missing. The `reference-client` driver runs each one with the smallest code that the check needs, so CI runs each check.

| Scenario | Capability | What the driver does | Passes when | Drivers that can opt in |
|---|---|---|---|---|
| `uncaught_exit_flush` | `uncaught_exit` | Runs a child process that ends with an uncaught exception with `uncaught_exit_flush` in the message: one time with no SDK, one time with the SDK. Prints `native_exit_code` and `child_exit_code`. | One event with `mechanism.handled` false. The two exit codes are the same and not 0. | `node`, `python-plain`, `php-plain` |
| `unhandled_rejection` | `unhandled_rejection` | Runs a Node.js child process that rejects a promise with no handler: one time with no SDK, one time with the SDK. Prints both exit codes. | One event with `mechanism.type` `onunhandledrejection` and `mechanism.handled` false. The two exit codes are the same and not 0. | `node` |
| `scope_isolation` | `concurrent_scopes` | Runs two tasks at the same time. Each one sets the user `task-<name>`, the tag `task=<name>` and the breadcrumb `crumb-<name>`, waits for the other, and sends `scope_isolation <name>`. Then sends `scope_isolation main` from the global scope. | Three events. Each task event has only its own user, tag and breadcrumb. The main event has none of them. | `node`, `python-plain` |
| `source_context` | `source_context` | Throws from a line of app code with the text `source_context`. Can print `expect.context_line`. | The throw frame has `context.line` with the text, 1 to 5 lines before it and at most 5 after it. | `node`, `python-plain`, `php-plain`, `laravel-*` |
| `in_app_rule` | `in_app_rule` | Sets an in-app rule that includes the driver code and excludes a helper. The helper throws. Prints `expect.frames` (newest first: `in_app`, optional `function`). | The frames have the expected `in_app` values: false for the excluded frame, true for the included frame. | `node`, `python-plain`, `php-plain` |
| `server_name_os` | `host_context` | Sends one message with the default options. Prints `expect.server_name`, the host name of the runtime. | `server_name` is the host name. `contexts.os.name` and `contexts.runtime.name` are there. | `node`, `python-plain`, `php-plain`, `laravel-*` |
| `queue_overflow` | `queue_bound` | Sets the queue bound to a small number. The server holds the first request for 2 seconds. Captures 4 times the bound or more. Prints `queue_size`, `captured` and `capture_ms`. | The server gets 1 to `queue_size` events. The captures took less than 1 second. No capture threw. | `node`, `python-plain` |
| `console_command` | `console_command` | See the table above. Can print `expect.command` when the command has another name. | See the table above. | `laravel-*` (by name), `node`, `python-plain` |
| `exception_chain_source` | `exception_source` | Protocol 1.3. Sends one event for each chain of exceptions, for example `raise ... from cause` and an implicit context in Python, or `new Error(message, { cause })` in JavaScript. Prints `expect.chains`: for each event, the `message` of the first exception and the `sources` of the others. | Each linked exception has `mechanism.type` `chained`, the expected `source`, `exception_id` (its position) and `parent_id` (the exception before it). The first exception has `exception_id` 0. | `node`, `python-plain`, `php-plain`, `laravel-*`, `browser` |
| `exception_group` | `exception_group` | Protocol 1.3. Sends an `ExceptionGroup` or an `AggregateError` with the message `group` and the members `first` and `second`. | The first exception has `is_exception_group` true and `exception_id` 0. The two members have `parent_id` 0 and the sources `exceptions[0]` and `exceptions[1]` (or `errors[0]` and `errors[1]`), in order. | `node`, `python-plain`, `browser` |

### The outage scenarios

These scenarios test the rules of `PROTOCOL.md`, section 7, "The app path" and "The outage pause". The driver sends each message with one capture and one flush. The text of each message must be exact, because the check reads it. "Wait" means: sleep for `MOTHTRAP_OUTAGE_PAUSE_MS` plus 500 ms.

Start each scenario run with a new, empty state store, and delete it at the end. In `outage_shared_pause`, only the processes of that run share it.

| Scenario | Capability | What the driver does | Passes when |
|---|---|---|---|
| `outage_pause` | `outage_pause` | Sends `outage first`. The server answers `503`. Sends `outage paused 1`, `outage paused 2` and `outage paused 3`. Prints `paused_ms`, the time of the last 3 captures and flushes. | The server gets only the requests of `outage first`: 1 on the app path, 4 for a background sender. `paused_ms` is less than 500. |
| `outage_proxy_error` | `outage_pause` | The same steps. The server answers `522` with an HTML page. | One request. |
| `outage_probe` | `outage_pause` | Sends `outage first`. Waits. Sends `outage probe`. The server answers `503` again. Sends `outage paused 1` and `outage paused 2`. | The probe is one request, after the full pause. No other request comes after it. |
| `outage_recovery` | `outage_pause` | Sends `outage first`, then `outage paused 1`. Waits. The server is back. Sends `outage back 1`, `outage back 2` and `outage back 3`. | The three last messages arrive. `outage paused 1` never arrives. |
| `outage_html_answer` | `outage_pause` | The same steps as `outage_recovery`. The first answer is `200` with an HTML page. | One request before the pause, with no retry. The three last messages arrive. |
| `outage_redirect` | `outage_pause` | The same steps as `outage_recovery`. The first answer is `302` with a `Location`. | The same result. No request follows the redirect. |
| `outage_foreign_refusal` | `outage_pause` | Sends `outage first`, then `outage paused 1`. Waits. Sends `outage probe`, then `outage paused 2`. Waits. Sends `outage back`. The first answer is `404` and the second is `403`, each with an HTML page. | Three requests: `outage first`, `outage probe` and `outage back`. The SDK does not turn off. |
| `outage_key_refused` | `outage_pause` | The same steps as `outage_recovery`. The first answer is `403` with the code `key_disabled`. | One request. The SDK turns off, so it sends nothing after the pause. |
| `outage_large_answer` | `outage_pause` | The same steps as `outage_recovery`. The first answer is `202` with a valid JSON body of 256 KiB. | One request before the pause, with no retry. The three last messages arrive. |
| `outage_retry_after` | `outage_pause` | The same steps as `outage_recovery`. The last failed answer has `Retry-After: 5`. On the app path, the server also holds this answer for 1.2 seconds. | The server gets only the requests of `outage first`. The SDK drops `outage back 1`, `outage back 2` and `outage back 3`, because the pause is 5 seconds. |
| `outage_queue` | `background_queue` | Captures `outage first` and starts a flush. After 200 ms, captures `outage waiting 1`, `outage waiting 2` and `outage waiting 3` with no flush. The server holds the first request for 500 ms, then the request and its retries fail. The driver waits for the end of the first flush. Waits. Sends `outage back`. | `outage back` arrives. The three messages that waited never arrive. |
| `outage_shared_pause` | `shared_pause` | One process sends `outage first`. Then N processes at the same time send `outage paused <n>`, one for each process. Waits. N processes at the same time send `outage probe <n>`. Waits. One process sends `outage back`. All the processes use the same state store. Prints `processes`, the number N (2 or more). | Three requests: `outage first`, one of the probes, and `outage back`. |
| `app_path_single_send` | `app_path` | Sends one message in the long-running mode of the SDK, for example the mode of a queue worker. The server answers `503` one time. | One request. |
| `app_path_time_limit` | `app_path` | Captures more than 100 messages in the long-running mode of the SDK, with the default timeouts, then flushes. The server does not answer. Prints `captured` and `app_ms`, the time of all the captures and the flush. | `app_ms` is 2,250 or less. One request. |
| `app_path_split_limit` | `app_path` | Captures 10 messages in the long-running mode of the SDK, then flushes one time. The server answers `413` after 700 ms, and does not answer the first half. Prints `captured` and `app_ms`, as for `app_path_time_limit`. | `app_ms` is 2,250 or less. Two requests: the batch and the first half. |
| `app_path_slow_server` | `app_path` | The same steps as `outage_pause`. The server accepts the first message after 1.2 seconds. | One request with `202`. `paused_ms` is less than 500. |

A driver tells the runner how its SDK sends:

- A driver with the capability `app_path` has an SDK that sends on the app path, for example each PHP SDK, also in a queue worker. The runner expects one request for each send. The driver must not name `retry_limit`, `retry_5xx`, `retry_after` or `idempotent_retry`. If it names one of them, the runner stops with exit code 2.
- A driver with no `app_path` has a background sender. The runner expects 1 request and 3 retries. The driver names the retry scenarios.
- If one SDK has the two ways to send, it has two drivers. For example, a PHP SDK with a local agent has one driver for the direct send and one driver for the agent.

To adopt the scenarios, change the driver of each SDK:

| Driver | Add to `capabilities` | Remove from `scenarios` |
|---|---|---|
| `php-plain` | `app_path`, `outage_pause`, `shared_pause` | `retry_limit`, `retry_5xx`, `retry_after`, `idempotent_retry` |
| `laravel-11`, `laravel-12`, `laravel-13` | `app_path`, `outage_pause`, `shared_pause` | None |
| `node`, `browser`, `python-plain` | `outage_pause`, `background_queue` | None |
| `vue`, `react` | None. The `browser` driver tests the same sender. | None |

Each driver also sets the pause of its SDK from `MOTHTRAP_OUTAGE_PAUSE_MS`, so each SDK needs an option for the length of the pause. The option must accept 2 seconds.

Each driver that runs `sdk_never_throws` uses a new client with a new, empty state store for each case. The runner now counts the requests of this scenario, also for a driver with no new capability.

`runner/test/outage.test.mjs` proves each scenario. It runs the runner with a client that obeys the rules, and with clients that break one rule each (`runner/fixtures/outage-client.mjs`).

### The server scenarios

The server scenarios test the server, not an SDK. Only the `reference-client` driver runs them. Each request has the header `x-contract-probe` with the name of the probe.

| Scenario | What the driver does | Passes when |
|---|---|---|
| `server_errors` | Sends 12 requests that the server must refuse: no key, a malformed key, an unknown key, a server key in the query, a server key with `Origin`, the path `/api/ingest/v2/batch`, a `GET`, the type `application/xml`, the encoding `snappy`, a body that is not JSON, a batch with no item list, and 101 items. | Each answer has the status and the error code of sections 3 and 6, a message and a `docs` URL. Each `POST` answer has `Access-Control-Allow-Origin: *`. No event is stored. |
| `server_key_disabled` | Sends with the disabled server key and with the disabled browser key. | Both get `403 key_disabled`. |
| `server_cors` | Sends a preflight, then a simple browser `POST` with the browser key in the query. | The preflight gets `204` and the headers of section 4. The `POST` gets `202` with `Access-Control-Allow-Origin` and `Access-Control-Expose-Headers`. No answer has `Access-Control-Allow-Credentials`. |
| `server_item_results` | Sends a batch with a valid event, an item with a bad id, an item of an unknown type and an item with data that is not an object. Then sends a batch with no valid item. | The first answer is `202` with one result for each item, in order, and a `Mothtrap-Rate-Limits` entry with the reason `unsupported`. `Rustybar-Rate-Limits` has the same value. The second answer is `422 no_item_accepted`. Both have the rate-limit headers. |
| `server_idempotency` | Sends the same batch two times. | Both items are `accepted` with the same id. The server keeps one event, and the issue counts it one time. |
| `server_legacy_key` | Sends a batch with the old-prefix server key (`rbs_`) in the header, a batch with the old-prefix browser key (`rbp_`) in the query, and a batch with a key of the prefix `xxs_`. | The first two get `202`. The last one gets `401 malformed_key`. On the real server, the scenario needs the legacy keys (below). |
| `server_allowed_origins` | Sends batches with the browser key that has allowed origins, in the query: from `https://allowed.example`, `https://shop.allowed.example`, `https://other.example`, `https://a.b.allowed.example` and `http://allowed.example`, and one with no `Origin`. Then sends a preflight from an allowed origin and one from another origin, with the key in the query. | The first two get `202`, with the origin of the request in `Access-Control-Allow-Origin` and `Origin` in `Vary`. The other four get `403 origin_not_allowed` with `Access-Control-Allow-Origin: *`. The allowed preflight gets `204` with the origin. The other preflight gets `403` with no `Access-Control-Allow-Origin`. On the real server, the scenario needs the origin key (below). |
| `deploy_accepted` | Sends a deploy with a release, an environment, the start and end times, a name and a URL, with the server key. | `202`, the item is accepted, and the server keeps one deploy. On the real server, the stored deploy has the same release, environment, name and URL, and no commit. |
| `deploy_with_commit` | Sends a deploy with a 40-character SHA and the repository `owner/name`. | `202`, the item is accepted. On the real server, the stored deploy has the same SHA and repository. |
| `deploy_browser_key_refused` | Sends an event and a deploy in one batch, with the browser key in the query. | `202`. The event is accepted. The deploy gets `item_type_not_allowed` with the path `/items/1/type`. No deploy is stored. |
| `deploy_duplicate_is_idempotent` | Sends the same deploy batch two times. | Both items are `accepted` with the same id. The server keeps one deploy. |
| `server_legacy_header` | Sends a batch as a client of protocol 1.0: `Rustybar-Protocol: 1.0`, no `Mothtrap-Protocol`, the SDK name `rustybar.contract.reference` and an item of an unknown type. Then sends a preflight that asks for `rustybar-protocol`. | The batch gets `202` with `Mothtrap-Protocol` and `Rustybar-Protocol` of the same value, 1.1 or later. `Mothtrap-Rate-Limits` and `Rustybar-Rate-Limits` have the same `unsupported` entry. The preflight allows `mothtrap-protocol` and `rustybar-protocol`. |

Each answer of the server scenarios must have `Mothtrap-Protocol` with a version of 1.1 or later, and `Rustybar-Protocol` with the same value.

Each deploy scenario uses a new release name, for example `contract-deploy@1a2b3c4d`, so that the deploys of older runs on a real server do not mix in.

### Scenarios of a newer protocol

A scenario can name the oldest protocol version that it needs in the field `protocol`, for example `protocol: "1.2"` for the deploy scenarios. The runner skips the scenario on a server of an older protocol, with the reason. Thus the suite stays green against a server of protocol 1.1, for example the Mothtrap image of v0.5.0. The image of `protocol/server.lock` (v0.9.0) has protocol 1.3, so the deploy scenarios and the scenarios of protocol 1.3 run against it.

- The reference backend has protocol 1.3. The scenarios `exception_chain_source` and `exception_group` have `protocol: "1.3"`, so the runner skips them on a server of protocol 1.2, for example the image of v0.6.0.
- The real-server backend reads the protocol of the server one time at the start: it sends a `GET` to the ingest path and reads `Mothtrap-Protocol` (or `Rustybar-Protocol`) of the `405` answer. A `GET` needs no key and does not count as a key failure.

## The real-server backend

With `--server-url`, the runner sends to a running Mothtrap server. The scenarios stay the same.

The runner reads the keys and the API token from environment variables. It never takes them as arguments, so that they do not show in a process list or a CI log:

| Variable | Value |
|---|---|
| `MOTHTRAP_CONTRACT_SERVER_KEY` | An active server key (`mts_`). |
| `MOTHTRAP_CONTRACT_BROWSER_KEY` | An active browser key (`mtp_`) of the same project. |
| `MOTHTRAP_CONTRACT_API_TOKEN` | An API token with the abilities `issues:read` and `releases:read`. With `--project-per-scenario`, it also needs `projects:write`, and the two keys are optional. |
| `MOTHTRAP_CONTRACT_DISABLED_SERVER_KEY`, `MOTHTRAP_CONTRACT_DISABLED_BROWSER_KEY` | Optional. Two keys with `is_active` false. Without them, the scenarios that need them are skipped. |
| `MOTHTRAP_CONTRACT_LEGACY_SERVER_KEY`, `MOTHTRAP_CONTRACT_LEGACY_BROWSER_KEY` | Optional. Two active keys of the same project with the old prefixes `rbs_` and `rbp_`. Without them, `server_legacy_key` is skipped. |
| `MOTHTRAP_CONTRACT_ORIGIN_BROWSER_KEY` | Optional. An active browser key with the allowed origins `https://allowed.example` and `https://*.allowed.example`. Without it, `server_allowed_origins` and `browser_origin_not_allowed` are skipped. Mothtrap server v0.5.0 has no allowed origins, so the suite skips the two scenarios against it. Server v0.6.0 has them. Its script `scripts/contract-suite.sh --image` makes the key. |

The runner also reads the old names `RUSTYBAR_CONTRACT_*` until server v1.0.0. If a `MOTHTRAP_CONTRACT_*` variable is not set, the runner reads the old name and prints a warning with the two names. It never prints a value.

How the backend works:

1. The runner starts a recording proxy (`runner/proxy.mjs`) on `127.0.0.1`. The drivers get the URL of the proxy as `MOTHTRAP_URL`.
2. The proxy forwards each request to the server. It keeps a record of each request in the shape of the reference server: method, headers, query, the decoded batch, the schema errors, the status, the answer and its headers. The records hold no key.
3. The proxy applies the faults of a scenario. A `status` or `html` fault answers with no call to the server. A `dropResponse` fault forwards the request, then closes the connection. A `delayMs` fault waits, then forwards the request.
4. After the driver ends, the runner reads each accepted event through `GET /api/v1/projects/{project}/events/{event_id}`. The worker stores an event some time after the `202` answer, so the runner waits for it.
5. The runner reads each accepted deploy: it finds the release in `GET /api/v1/projects/{project}/releases`, then the deploy in `GET /api/v1/projects/{project}/releases/{release}/deploys` by `client_id`. It also waits for the worker.
6. The runner reads the issues of the events through `GET /api/v1/issues/{issue}`. `times_seen` counts only the events of the scenario. Thus a server that has older data gives the same result.

The checks:

- `ctx.events` has the event data that the client sent, for each item that the server accepted.
- `ctx.issues` has the issues of the server, with `id`, `title`, `level` and `times_seen`.
- `ctx.stored` has the answer of the API for each event.
- `ctx.deploys` has the deploy data that the client sent, for each deploy that the server accepted. `ctx.storedDeploys` has the stored rows of each deploy.
- Each scenario also gets the check that the server stored each accepted event and each accepted deploy. A scenario can add a `checkServer(ctx)` function for the stored values.

A real server has no control API. A scenario that changes the server config (`server` in the scenario file: the rate limit, the body limit or the item types) is skipped on the real server, with the reason.

The server loads new keys on a timer. Thus the runner waits until the server accepts the server key before the first scenario. With `--project-per-scenario`, the runner makes all projects first. Then it waits until the server accepts the newest key.

Example against a local server:

```sh
export MOTHTRAP_CONTRACT_SERVER_KEY=...   # from install --json or project:create --json
export MOTHTRAP_CONTRACT_BROWSER_KEY=...
export MOTHTRAP_CONTRACT_API_TOKEN=...    # from token:create --json
node contract/runner/run.mjs --server-url http://127.0.0.1:8080
```
