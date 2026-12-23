# Releasing the protocol

This repo publishes no package. It makes git tags. Each SDK repo pins one tag in its file `.protocol-ref`. The CI of the SDK repo clones that tag and runs the drivers of the SDK against the scenarios of the tag.

The SDK repos have their own release steps:

- [`mothtrap-php/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-php/blob/main/docs/RELEASING.md)
- [`mothtrap-laravel/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-laravel/blob/main/docs/RELEASING.md)
- [`mothtrap-js/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-js/blob/main/docs/RELEASING.md)

## The tags

The tags are `protocol-vX.Y.Z`:

- `X.Y` is the protocol version of `PROTOCOL.md`. Today it is `1.3`.
- `Z` goes up for a change that does not change the protocol: a new scenario, a new rule of SDK behavior that changes no request and no answer, a fix in the reference server, or a new runner option.

The first tag is `protocol-v1.0.0`. The first tag of protocol 1.1 is `protocol-v1.1.0`. It changes the names from rustybar to Mothtrap. The first tag of protocol 1.2 is `protocol-v1.2.0`. It adds the `deploy` item. The first tag of protocol 1.3 is `protocol-v1.3.0`. It adds the exception tree, removes the Sentry and Rollbar text, and adds the opt-in scenarios.

## Make a tag

1. Make sure that `main` is green.
2. Make sure that `CHANGELOG.md` has a section for the tag.
3. Tag the commit on `main` and push the tag:

   ```sh
   git tag protocol-v1.3.2
   git push origin protocol-v1.3.2
   ```

4. Create a GitHub release for the tag, with the notes of its `CHANGELOG.md` section.
5. In each SDK repo, open a pull request that sets the new tag in `.protocol-ref`. CI of that pull request runs the drivers against the new tag.

Do not move or delete a tag after an SDK repo pins it.

## The schema copy

`protocol/ingest-v1.schema.json` is a copy of `docs/ingest-v1.schema.json` of the server. When a server release ships the schema of the protocol version, set `server_tag` in `protocol/server.lock`. Then `scripts/check-schema.mjs` compares the two copies on each pull request. If `server_tag` is `null`, the script only checks the `$id`.

Protocol 1.1 changed the schema. Server v0.5.0 is the first release with the schema of 1.1, so `server_tag` is `v0.5.0`.

Protocol 1.2 changed the schema again. Server v0.6.0 is the first release with the schema of 1.2, so `protocol` is `1.2`, `server_tag` is `v0.6.0` and `image_digest` is the digest of its image.

Protocol 1.3 changes the schema again. Server v0.9.0 is the first release with the schema of 1.3, so `protocol` is `1.3`, `server_tag` is `v0.9.0` and `image_digest` is the digest of its image.

## Before SDK 1.0.0

`PLAN.md` gives the gates:

- The contract suite passes against the Mothtrap image of `protocol/server.lock`. The lock is the release `v0.9.0` (protocol 1.3). The last lock of protocol 1.2 was `v0.6.0`, the last lock of protocol 1.1 was `v0.5.0`, and the last lock of protocol 1.0 was `v0.4.0`.
- Two owner apps ran the SDKs in production for two weeks.
- The README of each package has the support table.
