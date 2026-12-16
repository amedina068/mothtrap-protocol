# Releasing the SDKs

This file describes how the SDKs get to Packagist and npm. Nothing is published yet. The owner must do the one-time setup first.

## Versions and tags

- The PHP pair (`rustybar/rustybar-php` and `rustybar/rustybar-laravel`) releases together with one version.
- The JS packages (`@rustybar/browser` and `@rustybar/vue`) release together with one version.
- A PHP release does not make a JS release, and a JS release does not make a PHP release.
- The monorepo tags are `php-v1.2.3` and `js-v1.2.3`. The PHP mirrors get the plain tag `v1.2.3`.
- The versions start at `0.1.0`. `1.0.0` comes after two owner apps ran the SDKs in production for two weeks (`PLAN.md`, section 4).
- `scripts/check-versions.mjs` makes sure that each package of a language has the same version, and that each CHANGELOG has a section for it. CI runs it on each pull request.

## One-time setup

The owner does these steps one time. Until then, a tag runs the checks and publishes nothing.

### The PHP mirrors

Packagist reads a package only from the root of a git repo. So each PHP package gets a read-only mirror repo.

1. Create two empty public repos: `amedina068/rustybar-php` and `amedina068/rustybar-laravel`.
2. In each mirror, turn off issues and pull requests. Set the description to "Read-only mirror of php/<package> in amedina068/rustybar-sdks."
3. Make a fine-grained GitHub token with "Contents: read and write" on the two mirrors only.
4. In the monorepo, add the token as the secret `RUSTYBAR_MIRROR_TOKEN`.
5. Do a first split by hand, so the mirrors have a `main` branch:

   ```sh
   scripts/split-php.sh 0.1.0          # dry run: prints the commands
   scripts/split-php.sh 0.1.0 --push   # splits and pushes
   ```

6. On packagist.org, submit each mirror: `https://github.com/amedina068/rustybar-php` and `https://github.com/amedina068/rustybar-laravel`. The vendor name is `rustybar`.
7. Turn on the GitHub hook of Packagist for each mirror, so a new tag updates the package.
8. In the monorepo, set the repository variable `PHP_MIRRORS_READY` to `true`.

The split script uses `git subtree split`. It needs the full git history and a clean working tree. Each split branch is a new history of one folder, so the mirrors get only the commits that changed that package.

The `composer.json` of `rustybar-laravel` has a path repository (`../rustybar-php`) for work in the monorepo. Composer reads `repositories` only from the root package, so an app that installs the package from Packagist ignores it.

### npm

1. Create the npm organization `rustybar`. The owner decided on the scope `@rustybar` on 2026-12-16.
2. For each package (`@rustybar/browser` and `@rustybar/vue`), add a trusted publisher on npmjs.com:
   - Provider: GitHub Actions.
   - Repository: `amedina068/rustybar-sdks`.
   - Workflow: `release.yml`.
3. In the monorepo, set the repository variable `NPM_PUBLISH_READY` to `true`.

The release job uses OIDC with `--provenance`. The repo has no npm token.

## Make a release

1. Make sure that `main` is green: PHP, JS, the contract suite and the protocol checks.
2. In a pull request, change the version in each place:
   - PHP: `php/rustybar-php/src/Version.php` and `php/rustybar-laravel/src/ClientFactory.php`.
   - JS: `js/browser/package.json`, `js/browser/src/version.ts`, `js/vue/package.json`, `js/vue/src/version.ts`, and the dependency of `@rustybar/vue` on `@rustybar/browser`.
3. In the same pull request, move the `Unreleased` entries of each CHANGELOG to a new section `## [x.y.z] - YYYY-MM-DD`.
4. Run `node scripts/check-versions.mjs php x.y.z` or `node scripts/check-versions.mjs js x.y.z`.
5. Merge the pull request.
6. Tag the merge commit on `main` and push the tag:

   ```sh
   git tag php-v0.1.0
   git push origin php-v0.1.0
   ```

7. `release.yml` runs:
   1. It makes sure that the tag is on `main` and that the versions match the tag.
   2. It runs the tests of the language and the contract suite.
   3. For `php-v*`: it splits both packages and pushes `main` and the tag `vx.y.z` to the mirrors. Packagist reads the new tag.
   4. For `js-v*`: it builds and publishes both packages with provenance.
8. Make a GitHub release for the tag. Copy the CHANGELOG sections into it.

For a pre-release of the JS packages, such as `0.1.0` before `1.0.0`, add `--tag next` to the `npm publish` commands, so `npm install` does not pick it by default.

## Before 1.0.0

`PLAN.md` gives the gates:

- The contract suite passes against the rustybar image of `protocol/server.lock`. Today the lock has no server tag, because the server has no v1 endpoint yet.
- Two owner apps ran the SDKs in production for two weeks.
- The README of each package has the support table.

## The schema copy

`protocol/ingest-v1.schema.json` is a copy of `docs/ingest-v1.schema.json` of the server. When the server ships protocol v1, set `server_tag` in `protocol/server.lock`. Then `scripts/check-schema.mjs` compares the two copies on each pull request.
