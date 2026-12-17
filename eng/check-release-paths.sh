#!/usr/bin/env bash
# Run from the candidate checkout before publishing. Inspect path names only.
set -euo pipefail
export LC_ALL=C

reject_reserved_paths() {
  local path blocked=0
  while IFS= read -r -d '' path; do
    case "/$path/" in
      */[aA][aA][aA].[mM][dD]/*) blocked=1 ;;
    esac
  done
  if ((blocked)); then
    printf 'Reserved credential filename in %s. Publication blocked.\n' "$1" >&2
    return 1
  fi
}

root=$(git rev-parse --show-toplevel)
cd -- "$root"
git ls-tree -r -z --full-tree --name-only HEAD | reject_reserved_paths HEAD
git ls-files --cached --full-name -z | reject_reserved_paths index
