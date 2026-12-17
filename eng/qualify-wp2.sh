#!/usr/bin/env bash
set -euo pipefail
shopt -s dotglob nullglob

if [[ $# != 1 || -z $1 ]]; then
  printf 'Usage: eng/qualify-wp2.sh <fresh-external-directory>\n' >&2
  exit 64
fi
if [[ -z ${WP1_LEGACY_CLI:-} || ! -f $WP1_LEGACY_CLI ]]; then
  printf 'Set WP1_LEGACY_CLI to a separately built approved WP1 CLI.\n' >&2
  exit 64
fi
WP1_LEGACY_CLI=$(realpath -- "$WP1_LEGACY_CLI")
if [[ -z ${WP2_PRIOR_CLI:-} || ! -f $WP2_PRIOR_CLI ]]; then
  printf 'Set WP2_PRIOR_CLI to a separately built reviewed b12c92f CLI.\n' >&2
  exit 64
fi
WP2_PRIOR_CLI=$(realpath -- "$WP2_PRIOR_CLI")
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
  printf 'PASS %-28s exit=%s\n' "$name" "$actual"
}

head=$(git rev-parse HEAD)
mkdir -p "$stage/root-a/unequal/checkout" "$stage/root-b/a/much/longer/unequal/root" "$stage/scope"
git archive "$head" | tar -x -C "$stage/root-a/unequal/checkout"
git archive "$head" | tar -x -C "$stage/root-b/a/much/longer/unequal/root"
git archive "$head" | tar -x -C "$stage/scope"
first="$stage/root-a/unequal/checkout"
second="$stage/root-b/a/much/longer/unequal/root"
cp eng/wp2.tsassay.json "$stage/scope/.tsassay.json"
run before 0 git status --porcelain
[[ ! -s $out/before.log ]]
run first-install 0 npm --prefix "$first" ci --offline --ignore-scripts
run second-install 0 npm --prefix "$second" ci --offline --ignore-scripts
run scope-install 0 npm --prefix "$stage/scope" ci --offline --ignore-scripts
run reference-build 0 npm --prefix "$second" run build
reference_cli="$second/dist/src/cli.js"
run wp1 0 env WP1_REFERENCE_CLI="$reference_cli" eng/qualify-wp1.sh "$out/wp1"
shellcheck_bin=$(sed -n 's/^shellcheck=available://p' "$out/wp1/wp0/tool-availability.txt")
[[ -x $shellcheck_bin ]] || { printf 'ShellCheck is required.\n' >&2; exit 1; }
run shellcheck 0 "$shellcheck_bin" -s bash eng/qualify-wp2.sh
run syntax 0 bash -n eng/qualify-wp2.sh
if command -v shfmt > /dev/null; then
  run shfmt 0 shfmt -d eng/qualify-wp2.sh
else
  printf 'shfmt=unavailable\n' > "$out/tool-availability.txt"
fi
run wp2-tests 0 npm run test:wp2
run wp2-tap 0 node eng/validate-wp0-evidence.mjs tap "$out/wp2-tests.log" 13
run lifecycle 0 npm run lifecycle -- "$out/lifecycle"
run review-heldout 0 python3 eng/review-wp2/heldout.py "$out/heldout" "$WP1_LEGACY_CLI"
run review-portability 0 python3 eng/review-wp2/portability.py "$out/portability"
run review-compat 0 python3 eng/review-wp2/compat.py "$out/compat"
run review-followups 0 python3 eng/review-wp2/followups.py "$out/followups"
run review-binding 0 python3 eng/review-wp2/binding.py "$out/binding"
run review-diagnostics 0 python3 eng/review-wp2/diagnostics.py "$out/diagnostics" "$WP2_PRIOR_CLI"
run review-glob-branches 0 python3 eng/review-wp2/glob-branches.py "$out/glob-branches"
run review-diagnostic-paths 0 python3 eng/review-wp2/diagnostic-paths.py "$out/diagnostic-paths"
run review-task-bases 0 python3 eng/review-wp2/task-bases.py "$out/task-bases"

cli=dist/src/cli.js
clock=2026-12-13T00:00:00.000Z
observe() {
  local name=$1 expected=$2 mode=$3 target=$4
  run "$name" "$expected" node "$cli" "$mode" "$target" --clock "$clock" \
    --json "$out/$name.json" --sarif "$out/$name.sarif"
  run "read-$name" "$expected" node "$cli" read "$out/$name.json"
}
observe first 2 scan "$first"
observe second 2 scan "$second"
run stable-root-json 0 cmp "$out/first.json" "$out/second.json"
run stable-root-sarif 0 cmp "$out/first.sarif" "$out/second.sarif"
observe verified 0 verify "$first"
observe violation 1 scan "$first/tests/fixtures/rules/TSA-B02/bad"
observe broken 3 scan "$stage/absent"
run legacy-exit 2 node "$cli" read "$out/broken.json" --compat v0.1
observe scope 0 verify "$stage/scope"
run reference-identity 0 sha256sum "$reference_cli"
run reference-scope 0 node "$reference_cli" verify "$stage/scope" --clock "$clock" \
  --json "$out/reference.json" --sarif "$out/reference.sarif"
run stable-scope-sarif 0 cmp "$out/scope.sarif" "$out/reference.sarif"
run reconcile 0 node eng/validate-wp2-evidence.mjs "$out" "$first" "$second"
run after 0 git status --porcelain
[[ ! -s $out/after.log && $(git rev-parse HEAD) == "$head" ]]
(
  cd -- "$out"
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -- > "$stage/manifest.sha256"
  mv -- "$stage/manifest.sha256" manifest.sha256
  sha256sum -c manifest.sha256 > /dev/null
)
printf 'WP2 qualification passed. Evidence: %s\n' "$out"
