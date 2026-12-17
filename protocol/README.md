# The rustybar ingest protocol

This folder is the contract between the SDKs and the rustybar server.

| File | Content |
|---|---|
| `PROTOCOL.md` | The ingest protocol, version 1. The owner approved it on 2026-12-16. |
| `ingest-v1.schema.json` | The JSON Schema (draft 2020-12) of a batch. Each SDK test validates the batches of the SDK against it. |
| `server.lock` | The rustybar server tag that the schema copy comes from. |

## The schema `$id`

The `$id` of the schema is the GitHub URL of the file in this repo:

```text
https://github.com/amedina068/rustybar-protocol/raw/main/protocol/ingest-v1.schema.json
```

The owner does not own the domain `rustybar.dev`. Thus the schema does not use it.

## The check against the server

The server repo gets its own copy at `docs/ingest-v1.schema.json`. The two copies must be the same, except for `$id`.

`scripts/check-schema.mjs` does this check:

1. It reads `server.lock`.
2. If `server_tag` is `null`, it only makes sure that the schema is valid JSON with the expected `$id`.
3. Else it downloads the server copy at that tag with `gh api` and compares the two copies.

Today `server_tag` is `null`, because the server has no v1 endpoint yet. The reference server in `contract/server` stands in for it.

## A change to the protocol

1. Change `PROTOCOL.md` and `ingest-v1.schema.json` in the same PR.
2. Change the reference server in `contract/server` in the same PR.
3. Add or change the contract scenarios in `contract/scenarios`.
4. If the change is in a released server, set `server_tag` in `server.lock`.

A minor version (1.x) can only add. `PROTOCOL.md`, section 15, gives the rules.
