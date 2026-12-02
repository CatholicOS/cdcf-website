#!/bin/bash
# Biome lint over the files this branch changes, the way Codacy sees a PR.
#
# Codacy runs Biome (with this repo's biome.json) on every pull request and
# fails its check on any NEW issue. The codebase as a whole has older
# findings Codacy does not gate on, so linting everything would bury the
# ones a PR adds. This lints only what differs from the base branch:
# committed changes since the merge base, uncommitted edits, and new
# untracked files.
#
# Usage: npm run lint:biome [-- <base-ref>]   (default base: origin/main)
#
# Keep the @biomejs/biome version in package.json at the one Codacy runs
# (the preferredVersion of the @codacy/tools-biome-2 adapter).

set -euo pipefail

base="${1:-origin/main}"
merge_base="$(git merge-base "$base" HEAD)"

mapfile -t files < <(
  {
    git diff --name-only --diff-filter=ACMR "$merge_base" --
    git ls-files --others --exclude-standard
  } | grep -E '\.(ts|tsx|js|jsx|mjs|cjs|json|jsonc|css)$' | sort -u
)

if [ "${#files[@]}" -eq 0 ]; then
  echo "biome: no changed JS/TS/JSON/CSS files since ${base}."
  exit 0
fi

exec npx --no-install biome lint \
  --no-errors-on-unmatched \
  --files-ignore-unknown=true \
  "${files[@]}"
