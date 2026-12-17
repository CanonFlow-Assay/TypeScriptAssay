#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || -z $1 ]]; then
  printf 'Usage: eng/qualify-wp1.sh <fresh-external-directory>\n' >&2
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

head=$(git rev-parse HEAD)
run before 0 git status --porcelain
[[ ! -s $out/before.log ]]
run wp0 0 eng/qualify-wp0.sh "$out/wp0"
run controls 0 node eng/test-wp0-gate.mjs "$root" "$out/wp0" "$out/controls"
shellcheck_bin=$(sed -n 's/^shellcheck=available://p' "$out/wp0/tool-availability.txt")
[[ -x $shellcheck_bin ]] || { printf 'ShellCheck is required.\n' >&2; exit 1; }
run shellcheck 0 "$shellcheck_bin" -s bash eng/qualify-wp1.sh
run syntax 0 bash -n eng/qualify-wp1.sh
run wp1-tests 0 npm run test:wp1
run wp1-tap 0 node eng/validate-wp0-evidence.mjs tap "$out/wp1-tests.log" 20

cli=dist/src/cli.js
clock=2026-12-13T00:00:00.000Z
run version 0 node "$cli" --version
observe() {
  local name=$1 expected=$2 mode=$3 target=$4
  run "$name" "$expected" node "$cli" "$mode" "$target" --clock "$clock" \
    --json "$out/$name.json" --sarif "$out/$name.sarif"
  run "read-$name" "$expected" node "$cli" read "$out/$name.json"
}
observe pending 2 scan examples/clean
observe repeat 2 scan examples/clean
run stable-json 0 cmp "$out/pending.json" "$out/repeat.json"
run stable-sarif 0 cmp "$out/pending.sarif" "$out/repeat.sarif"
observe verified 0 verify examples/clean
observe violation 1 scan tests/fixtures/rules/TSA-B02/bad
observe broken 3 scan "$stage/absent"
run legacy-exit 2 node "$cli" read "$out/broken.json" --compat v0.1

# Give the second policy its own copy of the committed source and locked dependencies.
git archive "$head" | tar -x -C "$stage"
cp eng/wp1.tsassay.json "$stage/.tsassay.json"
cp "$stage/.tsassay.json" "$out/scope-policy.json"
sha256sum src/{cli,evidence,model,policy,receipt,sarif,verdict,version}.ts \
  tests/{assay,wp1,wp1-cli,wp1-reader,wp1-verdict}.test.ts \
  package.json package-lock.json tsconfig*.json > "$out/scope.sha256"
run scope-install 0 npm --prefix "$stage" ci --offline --ignore-scripts
run scope-doctor 0 node "$cli" doctor "$stage"
observe scope 0 verify "$stage"
if [[ -n ${WP1_REFERENCE_CLI:-} ]]; then
  run reference-identity 0 sha256sum "$WP1_REFERENCE_CLI"
  run reference-doctor 0 node "$WP1_REFERENCE_CLI" doctor "$stage"
  run reference 0 node "$WP1_REFERENCE_CLI" verify "$stage" --clock "$clock" \
    --json "$out/reference.json" --sarif "$out/reference.sarif"
fi
(cd -- "$stage" && sha256sum -c "$out/scope.sha256") > "$out/scope-comparison.log"
cmp eng/wp1.tsassay.json "$stage/.tsassay.json"
run reconcile 0 node eng/validate-wp1-evidence.mjs "$out"
run after 0 git status --porcelain
[[ ! -s $out/after.log && $(git rev-parse HEAD) == "$head" ]]
(
  cd -- "$out"
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -- > "$stage/manifest.sha256"
  mv -- "$stage/manifest.sha256" manifest.sha256
  sha256sum -c manifest.sha256 > /dev/null
)
printf 'WP1 qualification passed. Evidence: %s\n' "$out"
