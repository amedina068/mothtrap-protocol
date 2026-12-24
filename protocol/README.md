# The Mothtrap ingest protocol

This folder is the contract between the SDKs and the Mothtrap server.

| File | Content |
|---|---|
| `PROTOCOL.md` | The ingest protocol, version 1.3. |
| `ingest-v1.schema.json` | The JSON Schema (draft 2020-12) of a batch. Each SDK test validates the batches of the SDK against it. |
| `server.lock` | The Mothtrap server release that has the same schema: its protocol version, its tag and the digest of its image. |
| `ingest-v1.openapi.yaml` | The endpoint `POST /api/ingest/v1/batch` in OpenAPI 3.1 form: the keys, the answers, the headers and each error code. Its request body refers to `ingest-v1.schema.json`. |
| `mothtrap-ingest.postman_collection.json` | A Postman collection (v2.1.0) for the endpoint: a batch with the server key, a batch with the browser key in the query, a deploy with the server key, the CORS preflight and a note about gzip. |

## The schema `$id`

The `$id` of the schema is the GitHub URL of the file in this repo:

```text
https://github.com/amedina068/mothtrap-protocol/raw/main/protocol/ingest-v1.schema.json
```

Protocol 1.0 used the `$id` of the old repo name, `amedina068/rustybar-protocol`. GitHub sends the old URL to the new repo.

## The check against the server

The server repo has a copy of the schema at `docs/ingest-v1.schema.json`. The two copies must be the same. The check ignores the `$id`.

`scripts/check-schema.mjs` does this check:

1. It reads `server.lock`.
2. If `server_tag` is `null`, it only makes sure that the schema is valid JSON with the expected `$id`.
3. If the schema title has a newer minor version than `protocol` of the lock, it also stops after the `$id` check. The pinned server has no copy of that version.
4. Else it downloads the server copy at that tag with `gh api` and compares the two copies.

The first server with a new protocol version comes after the change in this repo. Until then, the reference server in `contract/server` runs the scenarios of the new version.

## The OpenAPI document and the Postman collection

These two files come from the server repo [`amedina068/mothtrap`](https://github.com/amedina068/mothtrap). Its copies are `docs/api/ingest-v1.openapi.yaml` and the folder "Ingest v1" of the Postman collection in `docs/api/`. A Mothtrap instance serves them at `/docs/ingest-v1.json` and `/docs/postman.json`.

The OpenAPI copy in this folder has other file names and another `$ref`, because it points to the files of this folder. The protocol version in its examples can also be older. If `PROTOCOL.md` and the OpenAPI document do not agree, `PROTOCOL.md` is correct.

To use the collection, import it into Postman. Set `baseUrl` to the URL of the server, and set `serverKey` and `browserKey` to the keys of a project. The file has no key. Each send gets a new item id.

`scripts/check-api-files.mjs` checks that the OpenAPI document names each error code of section 6 and refers to the schema file, and that no file has a key. CI runs it on each pull request.

## A change to the protocol

[`CONTRIBUTING.md`](../CONTRIBUTING.md#a-change-to-the-protocol) gives the steps. A minor version (1.x) can only add. [`PROTOCOL.md`](PROTOCOL.md#15-versioning-and-compatibility), section 15, gives the rules.
