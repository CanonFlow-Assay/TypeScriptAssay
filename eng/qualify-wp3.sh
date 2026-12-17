#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || -z $1 ]]; then
  printf 'Usage: eng/qualify-wp3.sh <fresh-external-directory>\n' >&2
  exit 64
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
cd -- "$root"
out=$(realpath -m -- "$1")
if [[ $out == "$root" || $out == "$root/"* || -e $out ]]; then
  printf 'Choose a fresh directory outside the repository root.\n' >&2
  exit 64
fi
mkdir -- "$out"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
export npm_config_offline=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false

run() {
  local name=$1 expected=$2 actual=0
  shift 2
  "$@" > "$out/$name.log" 2>&1 || actual=$?
  {
    printf '%s\t%s\t%s\t' "$name" "$expected" "$actual"
    printf '%q ' "$@"
    printf '\n'
  } >> "$out/commands.tsv"
  if [[ $actual != "$expected" ]]; then
    printf '%s exited %s, expected %s. See %s/%s.log\n' "$name" "$actual" "$expected" "$out" "$name" >&2
    exit 1
  fi
  printf 'PASS %-24s exit=%s\n' "$name" "$actual"
}
if [[ -z ${REFCLI:-} || ! -f $REFCLI ]]; then
  printf 'Set REFCLI to the pinned estate TypeScriptAssay CLI.\n' >&2
  exit 64
fi
head=$(git rev-parse HEAD)
run before 0 git status --porcelain
[[ ! -s $out/before.log ]]
run identity 0 git log -1 --format='%H %T %P'
run reference-identity 0 sha256sum -- "$REFCLI" "${WP1_LEGACY_CLI:?}" "${WP2_PRIOR_CLI:?}"
run syntax 0 bash -n eng/qualify-wp3.sh
run shellcheck 0 shellcheck -s bash eng/qualify-wp3.sh
run validator-syntax 0 node --check eng/validate-wp3-evidence.mjs
run wp2 0 eng/qualify-wp2.sh "$out/wp2"
mkdir "$stage/scope" "$out/controls"
git archive "$head" | tar -x -C "$stage/scope"
scope="$stage/scope"
cp eng/wp3.tsassay.json "$scope/.tsassay.json"
run install 0 npm --prefix "$scope" ci --offline --ignore-scripts
cli=dist/src/cli.js
run doctor 0 node "$cli" doctor "$scope"
run scan 2 node "$cli" scan "$scope" --json "$out/scan.json" --sarif "$out/scan.sarif"
run verify 0 env WP3_TRACES="$out/controls" node "$cli" verify "$scope" --json "$out/verified.json" --sarif "$out/verified.sarif"
run readback 0 node "$cli" read "$out/verified.json"
cp eng/wp3-estate.tsassay.json "$scope/.tsassay.json"
run estate-doctor 0 node "$REFCLI" doctor "$scope"
run estate-verify 0 node "$REFCLI" verify "$scope" --json "$out/estate.json" --sarif "$out/estate.sarif"
run reconcile 0 node eng/validate-wp3-evidence.mjs "$out"
run wp3-tap 0 node eng/validate-wp0-evidence.mjs tap "$out/wp3.stdout" 20
run after 0 git status --porcelain
[[ ! -s $out/after.log && $(git rev-parse HEAD) == "$head" ]]
(
 cd -- "$out"
 find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -- > "$stage/manifest.sha256"
 mv -- "$stage/manifest.sha256" manifest.sha256
 sha256sum -c manifest.sha256 > /dev/null
)
printf 'WP3 qualification passed. Evidence in %s\n' "$out"
