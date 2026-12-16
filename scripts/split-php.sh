#!/usr/bin/env bash
# Splits the PHP packages out of the monorepo for their read-only mirror
# repos. Packagist reads a package only from the root of a git repo.
#
#   scripts/split-php.sh <version>           prints the commands (dry run)
#   scripts/split-php.sh <version> --push    splits and pushes to the mirrors
#
# The mirrors are github.com/amedina068/rustybar-php and
# github.com/amedina068/rustybar-laravel. docs/RELEASING.md describes the
# setup and the release.
set -euo pipefail

version="${1:-}"
mode="${2:-}"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]; then
  echo "Usage: scripts/split-php.sh <version> [--push], for example 0.1.0." >&2
  exit 2
fi

owner="${MIRROR_OWNER:-amedina068}"
# In CI, MIRROR_TOKEN is a token that can push to the two mirror repos.
if [[ -n "${MIRROR_TOKEN:-}" ]]; then
  base="https://x-access-token:${MIRROR_TOKEN}@github.com/${owner}"
else
  base="git@github.com:${owner}"
fi

run() {
  if [[ "$mode" == "--push" ]]; then
    "$@"
  else
    printf 'dry run:'
    printf ' %q' "$@"
    printf '\n'
  fi
}

cd "$(git rev-parse --show-toplevel)"
if [[ -n "$(git status --porcelain)" ]]; then
  echo "The working tree has changes. Commit or stash them first." >&2
  exit 1
fi

for package in rustybar-php rustybar-laravel; do
  branch="split/${package}"
  echo "Splitting php/${package} into the branch ${branch}."
  run git subtree split --prefix "php/${package}" -b "${branch}"
  run git push "${base}/${package}.git" "${branch}:refs/heads/main"
  run git push "${base}/${package}.git" "${branch}:refs/tags/v${version}"
  run git branch -D "${branch}"
done

if [[ "$mode" != "--push" ]]; then
  echo "This was a dry run. Add --push to split and push."
fi
