# Releasing the protocol

This repo publishes no package. It makes git tags. Each SDK repo pins one tag in its file `.protocol-ref`. The CI of the SDK repo clones that tag and runs the drivers of the SDK against the scenarios of the tag.

The SDK repos have their own release steps:

- [`rustybar-php/docs/RELEASING.md`](https://github.com/amedina068/rustybar-php/blob/main/docs/RELEASING.md)
- [`rustybar-laravel/docs/RELEASING.md`](https://github.com/amedina068/rustybar-laravel/blob/main/docs/RELEASING.md)
- [`rustybar-js/docs/RELEASING.md`](https://github.com/amedina068/rustybar-js/blob/main/docs/RELEASING.md)

## The tags

The tags are `protocol-vX.Y.Z`:

- `X.Y` is the protocol version of `PROTOCOL.md`. Today it is `1.0`.
- `Z` goes up for a change that does not change the protocol: a new scenario, a fix in the reference server, or a new runner option.

The first tag is `protocol-v1.0.0`.

## Make a tag

1. Make sure that `main` is green.
2. Tag the commit on `main` and push the tag:

   ```sh
   git tag protocol-v1.0.1
   git push origin protocol-v1.0.1
   ```

3. In each SDK repo, open a pull request that sets the new tag in `.protocol-ref`. CI of that pull request runs the drivers against the new tag.

Do not move or delete a tag after an SDK repo pins it.

## The schema copy

`protocol/ingest-v1.schema.json` is a copy of `docs/ingest-v1.schema.json` of the server. When the server ships protocol v1, set `server_tag` in `protocol/server.lock`. Then `scripts/check-schema.mjs` compares the two copies on each pull request.

## Before SDK 1.0.0

`PLAN.md` gives the gates:

- The contract suite passes against the rustybar image of `protocol/server.lock`. Today the lock has no server tag, because the server has no v1 endpoint yet.
- Two owner apps ran the SDKs in production for two weeks.
- The README of each package has the support table.
