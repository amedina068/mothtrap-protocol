# The Mothtrap ingest protocol

This folder is the contract between the SDKs and the Mothtrap server.

| File | Content |
|---|---|
| `PROTOCOL.md` | The ingest protocol, version 1.3. The owner approved version 1 on 2026-12-16. |
| `ingest-v1.schema.json` | The JSON Schema (draft 2020-12) of a batch. Each SDK test validates the batches of the SDK against it. |
| `server.lock` | The Mothtrap server tag that the schema copy comes from. |
| `ingest-v1.openapi.yaml` | The endpoint `POST /api/ingest/v1/batch` in OpenAPI 3.1 form: the keys, the answers, the headers and each error code. Its request body refers to `ingest-v1.schema.json`. |
| `mothtrap-ingest.postman_collection.json` | A Postman collection (v2.1.0) for the endpoint: a batch with the server key, a batch with the browser key in the query, the CORS preflight and a note about gzip. |

## The schema `$id`

The `$id` of the schema is the GitHub URL of the file in this repo:

```text
https://github.com/amedina068/mothtrap-protocol/raw/main/protocol/ingest-v1.schema.json
```

The schema does not use a domain of its own, because the owner does not own one for this project.

Protocol 1.0 used the `$id` of the old repo name, `amedina068/rustybar-protocol`. GitHub sends the old URL to the new repo.

## The check against the server

The server repo gets its own copy at `docs/ingest-v1.schema.json`. The two copies must be the same, except for `$id`.

`scripts/check-schema.mjs` does this check:

1. It reads `server.lock`.
2. If `server_tag` is `null`, it only makes sure that the schema is valid JSON with the expected `$id`.
3. If the schema title names a newer minor version than `protocol` of the lock, it also stops after the `$id` check. The pinned server has no copy of that version yet.
4. Else it downloads the server copy at that tag with `gh api` and compares the two copies.

`server_tag` is `v0.9.0`, the first released server with the schema of protocol 1.3. `image_digest` is the digest of its image. The script compares the schema with the copy of that server. The last lock of protocol 1.2 was `v0.6.0`, the last lock of protocol 1.1 was `v0.5.0`, and the last lock of protocol 1.0 was `v0.4.0`.

A later protocol version can change the schema before a server release has it. When the schema title has a newer minor version than `protocol` in `server.lock`, the script only checks the `$id`. The reference server in `contract/server` still runs the scenarios in the SDK repos.

## The OpenAPI document and the Postman collection

The server repo `amedina068/mothtrap` makes these two files. Its copies are `docs/api/ingest-v1.openapi.yaml` and the folder "Ingest v1" of the Postman collection in `docs/api/`. A Mothtrap instance serves them at `/docs/ingest-v1.json` and `/docs/postman.json`.

The copy in this folder differs in three places only: the text of `info.description`, the `$ref` of the request body, which points to `ingest-v1.schema.json` in this folder, and the description of the answer `RetryLater`. The server gets the new description of `RetryLater` when it copies `protocol-v1.3.2`. If `PROTOCOL.md` and the OpenAPI document do not agree, `PROTOCOL.md` is correct.

To use the collection, import it into Postman. Set `baseUrl` to the URL of the server, and set `serverKey` and `browserKey` to the keys of a project. The file holds no key. Each send gets a new item id.

`scripts/check-api-files.mjs` checks that the OpenAPI document names each error code of section 6 and refers to the schema file, and that no file holds a key. CI runs it on each pull request.

## A change to the protocol

1. Change `PROTOCOL.md` and `ingest-v1.schema.json` in the same PR.
2. Change the reference server in `contract/server` in the same PR.
3. Add or change the contract scenarios in `contract/scenarios`.
4. If the change is in a released server, set `server_tag` in `server.lock`.

A minor version (1.x) can only add. `PROTOCOL.md`, section 15, gives the rules.
