#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 || -z $1 ]]; then
  printf 'Usage: eng/qualify-wp6.sh <fresh-external-directory>\n' >&2
  exit 64
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
cd -- "$root"
out=$(realpath -m -- "$1")
if [[ $out == "$root" || $out == "$root/"* || -e $out || -L $out ]]; then
  printf 'Choose a fresh directory outside the repository root.\n' >&2
  exit 64
fi
mkdir -- "$out"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
export npm_config_offline=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false
run() {
  local name=$1 status=0
  shift
  "$@" > "$out/$name.log" 2>&1 || status=$?
  {
    printf '%s\t0\t%s\t' "$name" "$status"
    printf '%q ' "$@"
    printf '\n'
  } >> "$out/commands.tsv"
  if [[ $status != 0 ]]; then
    printf '%s failed (%s). See %s/%s.log\n' "$name" "$status" "$out" "$name" >&2
    exit "$status"
  fi
  printf 'PASS %s\n' "$name"
}
base=82d8134eb9837a4bada70323ad9da46dceb4ddd3
head=$(git rev-parse HEAD)
tree=$(git rev-parse 'HEAD^{tree}')
run identity git log -1 --format='%H %T %P'
run ancestry git merge-base --is-ancestor "$base" "$head"
run retained-files git diff --exit-code "$base" "$head" -- src tests workflow playground package.json package-lock.json 'eng/qualify-wp[0-5].sh' 'eng/wp5*.mjs' 'eng/wp5r/*.mjs' ':(exclude)tests/fixtures/wp6/**'
run before git status --porcelain
[[ ! -s $out/before.log ]]
run syntax bash -n eng/qualify-wp6.sh
run shellcheck shellcheck -s bash eng/qualify-wp6.sh
for file in eng/wp6*.mjs eng/validate-wp6-evidence.mjs; do
  run "syntax-$(basename -- "$file")" node --check "$file"
done
run wp5 eng/qualify-wp5.sh "$out/wp5"
[[ $(wc -l < "$out/wp5/commands.tsv") == 17 ]]
run wp5r node eng/wp5r/qualify.mjs "$out/wp5r"
run wp6 node eng/wp6.mjs "$out/wp6"
run validate node eng/validate-wp6-evidence.mjs "$out"
run evidence-controls node eng/wp6-evidence-controls.mjs "$out" "$out/wp6-evidence-controls"
run patch git diff --binary --full-index "$base" "$head" --output="$out/candidate.patch"
run patch-base env GIT_INDEX_FILE="$stage/index" git read-tree "$base"
run patch-apply env GIT_INDEX_FILE="$stage/index" git apply --cached --whitespace=error-all --binary "$out/candidate.patch"
run patch-tree env GIT_INDEX_FILE="$stage/index" git write-tree
[[ $(<"$out/patch-tree.log") == "$tree" ]]
run after git status --porcelain
[[ ! -s $out/after.log && $(git rev-parse HEAD) == "$head" ]]
printf '%s %s\n' "$head" "$tree" > "$out/result.txt"
(
  cd -- "$out"
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -- > "$stage/manifest.sha256"
  mv -- "$stage/manifest.sha256" manifest.sha256
  sha256sum -c manifest.sha256 > /dev/null
)
printf 'WP6 qualification passed. Evidence in %s\n' "$out"
