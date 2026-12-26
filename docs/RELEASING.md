# Releasing the protocol

This repo publishes no package. It makes git tags. Each SDK repo pins one tag in its file `.protocol-ref`. The CI of the SDK repo clones that tag and runs the drivers of the SDK against the scenarios of the tag.

The SDK repos have their own release steps:

- [`mothtrap-php/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-php/blob/main/docs/RELEASING.md)
- [`mothtrap-laravel/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-laravel/blob/main/docs/RELEASING.md)
- [`mothtrap-js/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-js/blob/main/docs/RELEASING.md)
- [`mothtrap-python/docs/RELEASING.md`](https://github.com/amedina068/mothtrap-python/blob/main/docs/RELEASING.md)

## The tags

The tags are `protocol-vX.Y.Z`:

- `X.Y` is the protocol version of `PROTOCOL.md`. Today it is `1.4`.
- `Z` goes up for a change that does not change the protocol: a new scenario, a new rule of SDK behavior that changes no request and no answer, a fix in the reference server, or a new runner option.

[`CHANGELOG.md`](../CHANGELOG.md) gives the changes of each tag.

## Make a tag

1. Make sure that `main` is green.
2. Make sure that `CHANGELOG.md` has a section for the tag.
3. Tag the commit on `main` and push the tag:

   ```sh
   git tag protocol-vX.Y.Z
   git push origin protocol-vX.Y.Z
   ```

4. Create a GitHub release for the tag, with the notes of its `CHANGELOG.md` section.
5. In each SDK repo, open a pull request that sets the new tag in `.protocol-ref`. The CI of that pull request runs the drivers against the new tag.

Do not move or delete a tag after an SDK repo pins it.

## The schema copy

`protocol/ingest-v1.schema.json` is a copy of `docs/ingest-v1.schema.json` of the server. `protocol/server.lock` pins the server release of that copy:

- `protocol` is the protocol version of the release.
- `server_tag` is the tag of the release.
- `image_digest` is the digest of its image.

`scripts/check-schema.mjs` compares the two copies on each pull request. If `server_tag` is `null`, or if the schema has a newer protocol version than the lock, the script only checks the `$id`.

When a server release has the schema of a new protocol version, set the three fields in `protocol/server.lock`.
