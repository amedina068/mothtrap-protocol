# rustybar protocol

The ingest protocol v1 of [rustybar](https://github.com/amedina068/rustybar), a self-hosted error tracker, and its contract suite. The SDKs send errors and log messages with this protocol (`POST /api/ingest/v1/batch`).

This repo has:

- the protocol (`protocol/PROTOCOL.md`) and the JSON Schema of a batch,
- the reference ingest server, the contract runner and the 37 contract scenarios (`contract/`),
- the `reference-client` driver, which sends hand-made batches with no SDK.

The SDKs are in their own repos. Each SDK repo pins a tag of this repo and runs its drivers against the scenarios of that tag.

Status: nothing is published to Packagist or npm yet. The rustybar server gets the v1 endpoint in v0.4.0.

## The SDKs

| Package | Registry | Repo | Purpose |
|---|---|---|---|
| `rustybar/rustybar-php` | Packagist | [`amedina068/rustybar-php`](https://github.com/amedina068/rustybar-php) | The PHP core: client, scope, serializer, transport and error handlers. No framework code. |
| `rustybar/rustybar-laravel` | Packagist | [`amedina068/rustybar-laravel`](https://github.com/amedina068/rustybar-laravel) | The Laravel integration: exception handler, log channel, queue, console, breadcrumbs, `rustybar:test`. |
| `@rustybar/browser` | npm | [`amedina068/rustybar-js`](https://github.com/amedina068/rustybar-js) | The browser core: global handlers, stack parser, breadcrumbs, transport with no preflight. |
| `@rustybar/vue` | npm | [`amedina068/rustybar-js`](https://github.com/amedina068/rustybar-js) | The Vue 3 plugin and the Inertia helper. Safe for Inertia SSR. |

`@rustybar/node` and a Python SDK come when an app needs them.

## Support

| SDK | Protocol | Oldest rustybar | Runtimes |
|---|---|---|---|
| PHP 0.1.x | 1.0 | v0.4.0 | PHP 8.2 to 8.5, Laravel 11, 12 and 13 |
| JS 0.1.x | 1.0 | v0.4.0 | Modern browsers, Vue 3.3 and later, Inertia 1 to 3 |

SDK 1.x keeps PHP 8.2 and Laravel 11. SDK 2.x drops them.

## Quick start: Laravel with Vue and Inertia

This is the shape of a Laravel app with Vue and Inertia, such as the apps of the owner.

### The back end

1. Open the project in rustybar. Copy the server key (`rbs_...`) and the browser key (`rbp_...`) from the Keys page.
2. Install the package:

   ```sh
   composer require rustybar/rustybar-laravel
   ```

3. Add the values to `.env`:

   ```dotenv
   RUSTYBAR_URL=https://errors.example.com
   RUSTYBAR_KEY=rbs_...
   ```

4. In `config/logging.php`, add the channel and put it in the `stack` channel:

   ```php
   'stack' => [
       'driver' => 'stack',
       'channels' => ['daily', 'rustybar'],
   ],

   'rustybar' => [
       'driver' => 'rustybar',
       'level' => 'warning',
   ],
   ```

5. Set the release in the deploy script, before `config:cache`:

   ```sh
   export RUSTYBAR_RELEASE="$(git rev-parse --short HEAD)"
   ```

6. Send a test exception and a test message:

   ```sh
   php artisan rustybar:test
   ```

Exceptions need no step. The package registers itself with the exception handler of Laravel.

### The front end

1. Install the packages:

   ```sh
   npm install @rustybar/browser @rustybar/vue
   ```

2. Add the values to `.env`:

   ```dotenv
   VITE_RUSTYBAR_URL="${RUSTYBAR_URL}"
   VITE_RUSTYBAR_BROWSER_KEY=rbp_...
   VITE_RUSTYBAR_RELEASE="${RUSTYBAR_RELEASE}"
   ```

3. In `resources/js/app.js` (or `app.ts`), install the plugin in `setup` of `createInertiaApp`:

   ```js
   import { createRustybar } from '@rustybar/vue'
   import { instrumentInertia } from '@rustybar/vue/inertia'
   import { router } from '@inertiajs/vue3'

   // in setup({ el, App, props, plugin }):
   const app = createApp({ render: () => h(App, props) }).use(plugin)
   app.use(createRustybar({
     url: import.meta.env.VITE_RUSTYBAR_URL,
     key: import.meta.env.VITE_RUSTYBAR_BROWSER_KEY,
     environment: import.meta.env.MODE,
     release: import.meta.env.VITE_RUSTYBAR_RELEASE,
   }))
   instrumentInertia(router, {
     user: (page) => (page.props.auth?.user ? { id: page.props.auth.user.id } : null),
   })
   app.mount(el)
   ```

The SSR entry (`resources/js/ssr.js`) needs no change. On the SSR server, the plugin installs nothing.

CAUTION: Never put the server key (`rbs_...`) in a `VITE_` variable. Vite copies each `VITE_` variable into the public bundle. The server refuses a server key from a browser page.

Each package README has all the options, the privacy defaults and the troubleshooting list.

## Privacy defaults

All SDKs send little personal data by default:

- The user has only `id`. The email, the name and the IP address need an option.
- The request headers are an allow list. `Authorization`, `Cookie`, `Set-Cookie` and `Proxy-Authorization` are never sent unless the app names them.
- No request body, no cookies and no frame arguments.
- A scrubber with the rules of the server puts `[Filtered]` in place of the values of sensitive keys and card numbers.

## The repo

```
rustybar-protocol/
├── protocol/   the protocol (PROTOCOL.md), the JSON Schema, the OpenAPI document, the Postman collection and server.lock
├── contract/   the reference server, the contract runner, the scenarios and the reference-client driver
├── scripts/    the schema check
└── docs/       RELEASING.md: the protocol tags
```

- [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md) is the ingest protocol v1. The owner approved it on 2026-12-16.
- [`protocol/ingest-v1.openapi.yaml`](protocol/ingest-v1.openapi.yaml) is the endpoint in OpenAPI 3.1 form. [`protocol/rustybar-ingest.postman_collection.json`](protocol/rustybar-ingest.postman_collection.json) is a Postman collection for it. [`protocol/README.md`](protocol/README.md) tells how to use them.
- [`contract/README.md`](contract/README.md) describes the reference server, the 37 contract scenarios and the drivers.
- [`docs/RELEASING.md`](docs/RELEASING.md) describes the protocol tags that the SDK repos pin.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) has the setup and the checks.

## License

MIT. See [LICENSE](LICENSE).
