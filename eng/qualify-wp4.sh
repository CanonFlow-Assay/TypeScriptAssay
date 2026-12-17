#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || -z $1 ]]; then
  printf 'Usage: eng/qualify-wp4.sh <fresh-external-directory>\n' >&2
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
  printf 'PASS %-28s exit=%s\n' "$name" "$actual"
}

if [[ -z ${REFCLI:-} || ! -f $REFCLI ]]; then
  printf 'Set REFCLI to the pinned estate TypeScriptAssay CLI.\n' >&2
  exit 64
fi
if [[ -z ${WP1_LEGACY_CLI:-} || ! -f $WP1_LEGACY_CLI ]]; then
  printf 'Set WP1_LEGACY_CLI to the approved WP1 CLI.\n' >&2
  exit 64
fi
if [[ -z ${WP2_PRIOR_CLI:-} || ! -f $WP2_PRIOR_CLI ]]; then
  printf 'Set WP2_PRIOR_CLI to the reviewed WP2 CLI.\n' >&2
  exit 64
fi
head=$(git rev-parse HEAD)
tree=$(git rev-parse 'HEAD^{tree}')
base=342f0df3260a979d028ea527bbd233251bfd378a
run before 0 git status --porcelain
[[ ! -s $out/before.log ]]
run identity 0 git log -1 --format='%H %T %P'
run base-identity 0 git show -s --format='%H %T' "$base"
run reference-identity 0 sha256sum -- "$REFCLI" "$WP1_LEGACY_CLI" "$WP2_PRIOR_CLI"
run syntax 0 bash -n eng/qualify-wp4.sh
run shellcheck 0 shellcheck -s bash eng/qualify-wp4.sh
run validator-syntax 0 node --check eng/validate-wp4-evidence.mjs
run oracle-syntax 0 node --check eng/check-wp4-corpus.mjs
run mutation-syntax 0 node --check eng/mutate-wp4.mjs
run wp3 0 eng/qualify-wp3.sh "$out/wp3"
run wp4-tests 0 npm run test:wp4
run wp4-tap 0 node eng/validate-wp0-evidence.mjs tap "$out/wp4-tests.log" 17
run original-99 0 node --test --test-reporter=tap dist/tests/assay.test.js \
  dist/tests/wp1*.test.js dist/tests/wp2*.test.js dist/tests/wp3*.test.js
run original-99-tap 0 node eng/validate-wp0-evidence.mjs tap "$out/original-99.log" 99
run combined-116 0 node --test --test-reporter=tap dist/tests/assay.test.js \
  dist/tests/wp1*.test.js dist/tests/wp2*.test.js dist/tests/wp3*.test.js dist/tests/wp4*.test.js
run combined-116-tap 0 node eng/validate-wp0-evidence.mjs tap "$out/combined-116.log" 116
run corpus 0 node eng/check-wp4-corpus.mjs dist
run mutations 0 node eng/mutate-wp4.mjs "$out/mutations"

mkdir -p "$stage/first/short" "$stage/second/a/much/longer/unequal/root"
first="$stage/first/short"
second="$stage/second/a/much/longer/unequal/root"
git archive "$head" tests/fixtures/wp4 | tar -x -C "$first"
git archive "$head" tests/fixtures/wp4 | tar -x -C "$second"
cli=dist/src/cli.js
clock=2026-12-13T00:00:00.000Z
for name in qualification fulfillment registry; do
  if [[ $name == qualification ]]; then
    relative=tests/fixtures/wp4/qualification
  else
    relative=tests/fixtures/wp4/heldout/$name
  fi
  for root_name in first second; do
    if [[ $root_name == first ]]; then target_root=$first; else target_root=$second; fi
    run "$root_name-$name" 1 node "$cli" scan "$target_root/$relative" --clock "$clock" \
      --json "$out/$root_name-$name.json" --sarif "$out/$root_name-$name.sarif"
    run "read-$root_name-$name" 1 node "$cli" read "$out/$root_name-$name.json"
  done
  run "stable-$name-json" 0 cmp "$out/first-$name.json" "$out/second-$name.json"
  run "stable-$name-sarif" 0 cmp "$out/first-$name.sarif" "$out/second-$name.sarif"
done

run binary-patch 0 git diff --binary "$base" "$head"
mv -- "$out/binary-patch.log" "$out/binary-patch.patch"
mkdir "$stage/reconstructed"
git archive "$base" | tar -x -C "$stage/reconstructed"
run patch-apply 0 git -C "$stage/reconstructed" apply --whitespace=error "$out/binary-patch.patch"
run reconstruct-init 0 git -C "$stage/reconstructed" init
run reconstruct-add 0 git -C "$stage/reconstructed" add -A
run reconstructed-tree 0 git -C "$stage/reconstructed" write-tree
[[ $(< "$out/reconstructed-tree.log") == "$tree" ]]
printf 'base=%s\nhead=%s\ntree=%s\nreconstructed=%s\n' \
  "$base" "$head" "$tree" "$(< "$out/reconstructed-tree.log")" > "$out/reconstruction.txt"

mkdir "$stage/scope"
git archive "$head" | tar -x -C "$stage/scope"
scope="$stage/scope"
cp eng/wp4.tsassay.json "$scope/.tsassay.json"
run scope-install 0 npm --prefix "$scope" ci --offline --ignore-scripts
run doctor 0 node "$cli" doctor "$scope"
run scan 2 node "$cli" scan "$scope" --json "$out/scan.json" --sarif "$out/scan.sarif"
run verify 0 env WP3_TRACES="$out/controls" node "$cli" verify "$scope" \
  --json "$out/verified.json" --sarif "$out/verified.sarif"
run readback 0 node "$cli" read "$out/verified.json"
cp eng/wp4-estate.tsassay.json "$scope/.tsassay.json"
run estate-doctor 0 node "$REFCLI" doctor "$scope"
run estate-verify 0 node "$REFCLI" verify "$scope" --json "$out/estate.json" --sarif "$out/estate.sarif"
run reconcile 0 node eng/validate-wp4-evidence.mjs "$out"
run after 0 git status --porcelain
[[ ! -s $out/after.log && $(git rev-parse HEAD) == "$head" ]]
printf 'WP4 qualification passed for %s tree %s\n' "$head" "$tree" > "$out/result.txt"
(
  cd -- "$out"
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -- > "$stage/manifest.sha256"
  mv -- "$stage/manifest.sha256" manifest.sha256
  sha256sum -c manifest.sha256 > /dev/null
)
node eng/validate-wp4-evidence.mjs "$out" --manifest-only
printf 'WP4 qualification passed. Evidence in %s\n' "$out"
