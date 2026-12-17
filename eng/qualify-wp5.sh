#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 || -z $1 ]]; then
  printf 'Usage: eng/qualify-wp5.sh <fresh-external-directory>\n' >&2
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
base=25d1117acc715b9dfc017747614d36ac92253767
head=$(git rev-parse HEAD)
tree=$(git rev-parse 'HEAD^{tree}')
run identity git log -1 --format='%H %T %P'
run ancestry git merge-base --is-ancestor "$base" "$head"
run retained-files git diff --exit-code "$base" "$head" -- eng/qualify-wp{0,1,2,3,4}.sh package.json package-lock.json src/{process-owner,analyzer,catalog}.ts
run before git status --porcelain
[[ ! -s $out/before.log ]]
run syntax bash -n eng/qualify-wp5.sh
run shellcheck shellcheck -s bash eng/qualify-wp5.sh
for file in eng/wp5*.mjs; do
  run "syntax-$(basename -- "$file")" node --check "$file"
done
run wp4 eng/qualify-wp4.sh "$out/wp4"
[[ $(wc -l < "$out/wp4/commands.tsv") == 50 ]]
run retained-manifest node eng/validate-wp4-evidence.mjs "$out/wp4" --manifest-only
run resources node eng/wp5.mjs "$stage/work" "$out/wp5"
run after git status --porcelain
[[ ! -s $out/after.log && $(git rev-parse HEAD) == "$head" ]]
printf '%s %s\n' "$head" "$tree" > "$out/result.txt"
(
  cd -- "$out"
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -- > "$stage/manifest.sha256"
  mv -- "$stage/manifest.sha256" manifest.sha256
  sha256sum -c manifest.sha256 > /dev/null
)
printf 'WP5 qualification passed. Evidence in %s\n' "$out"
