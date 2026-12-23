# Mothtrap protocol

Mothtrap (formerly rustybar) is a self-hosted error tracker. This repo has the ingest protocol v1 of [Mothtrap](https://github.com/amedina068/mothtrap) and its contract suite. The SDKs send errors and log messages with this protocol (`POST /api/ingest/v1/batch`).

This repo has:

- the protocol (`protocol/PROTOCOL.md`) and the JSON Schema of a batch,
- the reference ingest server, the contract runner and the 76 contract scenarios (`contract/`),
- the `reference-client` and `reference-client-app-path` drivers, which send hand-made batches with no SDK.

The SDKs are in their own repos. Each SDK repo pins a tag of this repo and runs its drivers against the scenarios of that tag.

Status: nothing is published to Packagist, npm or PyPI yet. The server got the v1 endpoint in v0.4.0. Protocol 1.1 changes the names from rustybar to Mothtrap. The server has protocol 1.1 from v0.5.0. Until server v1.0.0, the old names stay valid. [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md), "Changes in 1.1", gives the rules. Protocol 1.2 adds the `deploy` item. Server v0.6.0 is the first server with protocol 1.2. Protocol 1.3 adds optional fields for linked exceptions and exception groups. Server v0.9.0 is the first server with protocol 1.3.

## The SDKs

| Package | Registry | Repo | Purpose |
|---|---|---|---|
| `mothtrap/mothtrap-php` | Packagist | [`amedina068/mothtrap-php`](https://github.com/amedina068/mothtrap-php) | The PHP core: client, scope, serializer, transport and error handlers. No framework code. |
| `mothtrap/mothtrap-laravel` | Packagist | [`amedina068/mothtrap-laravel`](https://github.com/amedina068/mothtrap-laravel) | The Laravel integration: exception handler, log channel, queue, console, breadcrumbs, `mothtrap:test`. |
| `@mothtrap/browser` | npm | [`amedina068/mothtrap-js`](https://github.com/amedina068/mothtrap-js) | The browser core: global handlers, stack parser, breadcrumbs, transport with no preflight. |
| `@mothtrap/vue` | npm | [`amedina068/mothtrap-js`](https://github.com/amedina068/mothtrap-js) | The Vue 3 plugin and the Inertia helper. Safe for Inertia SSR. |
| `@mothtrap/react` | npm | [`amedina068/mothtrap-js`](https://github.com/amedina068/mothtrap-js) | The React 18 and 19 integration: the error boundary, the root error handlers and the Inertia helper. Safe for Inertia SSR. |
| `@mothtrap/node` | npm | [`amedina068/mothtrap-js`](https://github.com/amedina068/mothtrap-js) | The Node.js SDK: the process handlers, the scope for each request, and the Express-style middleware. |
| `mothtrap` | PyPI | [`amedina068/mothtrap-python`](https://github.com/amedina068/mothtrap-python) | The Python SDK: the exception hook, the logging handler, and the WSGI, ASGI, Django and Flask integrations. |

## Support

| SDK | Protocol | Oldest server | Runtimes |
|---|---|---|---|
| PHP 0.2.x | 1.1 | v0.4.0 | PHP 8.2 to 8.5, Laravel 11, 12 and 13 |
| JS 0.2.x | 1.1 | v0.4.0 | Modern browsers, Vue 3.3 and later, Inertia 1 to 3 |
| PHP 0.1.x | 1.0 | v0.4.0 | PHP 8.2 to 8.5, Laravel 11, 12 and 13 |
| JS 0.1.x | 1.0 | v0.4.0 | Modern browsers, Vue 3.3 and later, Inertia 1 to 3 |

A server older than v0.5.0 accepts only the keys with the old prefixes `rbs_` and `rbp_`. The new prefixes `mts_` and `mtp_` need server v0.5.0.

SDK 1.x keeps PHP 8.2 and Laravel 11. SDK 2.x drops them.

## Quick start: Laravel with Vue and Inertia

This is the shape of a Laravel app with Vue and Inertia, such as the apps of the owner.

### The back end

1. Open the project in Mothtrap. Copy the server key (`mts_...`) and the browser key (`mtp_...`) from the Keys page.
2. Install the package:

   ```sh
   composer require mothtrap/mothtrap-laravel
   ```

3. Add the values to `.env`:

   ```dotenv
   MOTHTRAP_URL=https://errors.example.com
   MOTHTRAP_KEY=mts_...
   ```

4. In `config/logging.php`, add the channel and put it in the `stack` channel:

   ```php
   'stack' => [
       'driver' => 'stack',
       'channels' => ['daily', 'mothtrap'],
   ],

   'mothtrap' => [
       'driver' => 'mothtrap',
       'level' => 'warning',
   ],
   ```

5. Set the release in the deploy script, before `config:cache`:

   ```sh
   export MOTHTRAP_RELEASE="$(git rev-parse --short HEAD)"
   ```

6. Send a test exception and a test message:

   ```sh
   php artisan mothtrap:test
   ```

Exceptions need no step. The package registers itself with the exception handler of Laravel.

### The front end

1. Install the packages:

   ```sh
   npm install @mothtrap/browser @mothtrap/vue
   ```

2. Add the values to `.env`:

   ```dotenv
   VITE_MOTHTRAP_URL="${MOTHTRAP_URL}"
   VITE_MOTHTRAP_BROWSER_KEY=mtp_...
   VITE_MOTHTRAP_RELEASE="${MOTHTRAP_RELEASE}"
   ```

3. In `resources/js/app.js` (or `app.ts`), install the plugin in `setup` of `createInertiaApp`:

   ```js
   import { createMothtrap } from '@mothtrap/vue'
   import { instrumentInertia } from '@mothtrap/vue/inertia'
   import { router } from '@inertiajs/vue3'

   // in setup({ el, App, props, plugin }):
   const app = createApp({ render: () => h(App, props) }).use(plugin)
   app.use(createMothtrap({
     url: import.meta.env.VITE_MOTHTRAP_URL,
     key: import.meta.env.VITE_MOTHTRAP_BROWSER_KEY,
     environment: import.meta.env.MODE,
     release: import.meta.env.VITE_MOTHTRAP_RELEASE,
   }))
   instrumentInertia(router, {
     user: (page) => (page.props.auth?.user ? { id: page.props.auth.user.id } : null),
   })
   app.mount(el)
   ```

The SSR entry (`resources/js/ssr.js`) needs no change. On the SSR server, the plugin installs nothing.

CAUTION: Never put the server key (`mts_...` or `rbs_...`) in a `VITE_` variable. Vite copies each `VITE_` variable into the public bundle. The server refuses a server key from a browser page.

Each package README has all the options, the privacy defaults and the troubleshooting list.

## When Mothtrap is down

A Mothtrap outage must never affect the app, and an SDK must not add latency to the app. A lost event is acceptable. [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md), section 7, gives the rules for each SDK:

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
├── scripts/    the schema check
└── docs/       RELEASING.md: the protocol tags
```

- [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md) is the ingest protocol v1, version 1.3. The owner approved version 1 on 2026-12-16.
- [`protocol/ingest-v1.openapi.yaml`](protocol/ingest-v1.openapi.yaml) is the endpoint in OpenAPI 3.1 form. [`protocol/mothtrap-ingest.postman_collection.json`](protocol/mothtrap-ingest.postman_collection.json) is a Postman collection for it. [`protocol/README.md`](protocol/README.md) tells how to use them.
- [`contract/README.md`](contract/README.md) describes the reference server, the 76 contract scenarios and the drivers.
- [`docs/RELEASING.md`](docs/RELEASING.md) describes the protocol tags that the SDK repos pin.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) has the setup and the checks.

## License

MIT. See [LICENSE](LICENSE).
