#!/usr/bin/env bash
set -uo pipefail

usage() {
  printf 'Usage: eng/qualify-wp0.sh <fresh-output-directory>\n' >&2
}

if [ "$#" -ne 1 ]; then
  usage
  exit 64
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
output=$(realpath -m -- "$1")
expected_node=v20.20.2
expected_npm=10.8.2
expected_typescript=5.7.3

case "$output" in
  "$root")
    printf 'Output directory must not be the repository root.\n' >&2
    exit 64
    ;;
  "$root"/*)
    case "$output" in
      "$root/artifacts"/*) ;;
      *)
        printf 'Output inside the checkout must be under artifacts/.\n' >&2
        exit 64
        ;;
    esac
    ;;
esac

if [ -e "$output" ]; then
  printf 'Output directory already exists: %s\n' "$output" >&2
  exit 64
fi

mkdir -p -- "$output"
commands=$output/commands.tsv
: > "$commands"
: > "$output/tool-availability.txt"

write_manifest() (
  cd -- "$output" || exit 1
  shopt -s globstar nullglob
  files=(**/*)
  payloads=()
  for file in "${files[@]}"; do
    if [ -f "$file" ] && [ "$file" != manifest.sha256 ] && [ "$file" != manifest.sha256.tmp ]; then
      payloads+=("$file")
    fi
  done
  if [ "${#payloads[@]}" -eq 0 ]; then
    printf 'No evidence payloads were available for the manifest.\n' >&2
    exit 1
  fi
  sha256sum -- "${payloads[@]}" > manifest.sha256.tmp
  status=$?
  if [ "$status" -ne 0 ]; then
    rm -f -- manifest.sha256.tmp manifest.sha256
    exit "$status"
  fi
  mv -- manifest.sha256.tmp manifest.sha256
)

finalize() {
  local original_status=$?
  trap - EXIT
  write_manifest
  local manifest_status=$?
  if [ "$manifest_status" -ne 0 ]; then
    printf 'Evidence manifest generation failed with exit %s.\n' "$manifest_status" >&2
    exit "$manifest_status"
  fi
  if [ "$original_status" -eq 0 ]; then
    (cd -- "$output" && sha256sum -c manifest.sha256 > /dev/null)
    local verification_status=$?
    if [ "$verification_status" -ne 0 ]; then
      printf 'Evidence manifest verification failed with exit %s.\n' \
        "$verification_status" >&2
      exit "$verification_status"
    fi
    printf 'WP0 qualification passed. Evidence: %s\n' "$output" > "$output/result.txt"
    printf 'WP0 qualification passed. Evidence: %s\n' "$output"
  fi
  exit "$original_status"
}
trap finalize EXIT

record_command() {
  local name=$1 expected=$2 actual=$3
  shift 3
  {
    printf '%s\t%s\t%s\t' "$name" "$expected" "$actual"
    printf '%q ' "$@"
    printf '\n'
  } >> "$commands"
}

run_gate() {
  local name=$1 expected=$2
  shift 2
  "$@" > "$output/$name.log" 2>&1
  local actual=$?
  record_command "$name" "$expected" "$actual" "$@"
  if [ "$actual" -ne "$expected" ]; then
    printf 'Gate %s exited %s; expected %s. See %s.\n' \
      "$name" "$actual" "$expected" "$output/$name.log" >&2
    return 1
  fi
  printf 'PASS %-24s exit=%s\n' "$name" "$actual"
  return 0
}

require_fixed() {
  local file=$1 text=$2
  if ! grep -Fq -- "$text" "$file"; then
    printf 'Required evidence %s is absent from %s.\n' "$text" "$file" >&2
    return 1
  fi
}

require_empty() {
  local file=$1
  if [ -s "$file" ]; then
    printf 'Expected empty status output: %s.\n' "$file" >&2
    return 1
  fi
}

cd -- "$root" || exit 1

{
  printf 'commit='
  git rev-parse HEAD
  printf 'tree='
  git rev-parse 'HEAD^{tree}'
  printf 'node='
  node --version
  printf 'npm='
  npm --version
  printf 'typescript='
  node -p "require('./node_modules/typescript/package.json').version" 2>/dev/null || printf 'not-installed\n'
} > "$output/identity.txt" 2>&1

if [ "$(node --version)" != "$expected_node" ]; then
  printf 'Node %s is required; found %s.\n' "$expected_node" "$(node --version)" >&2
  exit 1
fi
if [ "$(npm --version)" != "$expected_npm" ]; then
  printf 'npm %s is required; found %s.\n' "$expected_npm" "$(npm --version)" >&2
  exit 1
fi

shellcheck_bin=$(command -v shellcheck || true)
if [ -z "$shellcheck_bin" ] && \
  [ -x /home/arun/Developer/CanonFlow-Assay/BashAssay/artifacts/toolchain/bin/shellcheck ]; then
  shellcheck_bin=/home/arun/Developer/CanonFlow-Assay/BashAssay/artifacts/toolchain/bin/shellcheck
fi
if [ -n "$shellcheck_bin" ]; then
  printf 'shellcheck=available:%s\n' "$shellcheck_bin" >> "$output/tool-availability.txt"
else
  printf 'shellcheck=unavailable\n' >> "$output/tool-availability.txt"
fi
if command -v shfmt > /dev/null 2>&1; then
  printf 'shfmt=available\n' >> "$output/tool-availability.txt"
else
  printf 'shfmt=unavailable\n' >> "$output/tool-availability.txt"
fi

run_gate bash-syntax 0 bash -n eng/qualify-wp0.sh || exit 1
run_gate controls-syntax 0 node --check eng/test-wp0-gate.mjs || exit 1
run_gate validator-syntax 0 node --check eng/validate-wp0-evidence.mjs || exit 1
if [ -n "$shellcheck_bin" ]; then
  run_gate shellcheck 0 "$shellcheck_bin" -s bash eng/qualify-wp0.sh || exit 1
fi
if command -v shfmt > /dev/null 2>&1; then
  run_gate shfmt 0 shfmt -d eng/qualify-wp0.sh || exit 1
fi

run_gate tracked-status-before 0 git status --porcelain --untracked-files=no || exit 1
require_empty "$output/tracked-status-before.log" || exit 1
run_gate diff-check-before 0 git diff --check || exit 1
run_gate install-offline 0 npm ci --offline --ignore-scripts || exit 1

installed_typescript=$(node -p "require('./node_modules/typescript/package.json').version")
if [ "$installed_typescript" != "$expected_typescript" ]; then
  printf 'TypeScript %s is required; found %s.\n' \
    "$expected_typescript" "$installed_typescript" >&2
  exit 1
fi

run_gate format 0 npm run format:check || exit 1
run_gate lint 0 npm run lint || exit 1
run_gate typecheck 0 npm run typecheck || exit 1
run_gate core-tests 0 npm test || exit 1
run_gate core-test-evidence 0 node eng/validate-wp0-evidence.mjs tap \
  "$output/core-tests.log" 46 || exit 1

run_gate playground-tests 0 npm run test:playground || exit 1
run_gate playground-test-evidence 0 node eng/validate-wp0-evidence.mjs tap \
  "$output/playground-tests.log" 14,3 || exit 1

run_gate lifecycle-tests 0 npm run test:lifecycle || exit 1
run_gate lifecycle-test-evidence 0 node eng/validate-wp0-evidence.mjs tap \
  "$output/lifecycle-tests.log" 13 || exit 1

run_gate build 0 npm run build || exit 1
run_gate doctor-clean 0 node dist/src/cli.js doctor examples/clean || exit 1
run_gate scan-clean-a 2 node dist/src/cli.js scan examples/clean \
  --clock 2026-12-13T00:00:00.000Z \
  --json "$output/clean-scan-a.json" --sarif "$output/clean-scan-a.sarif" --compat v0.1 || exit 1
run_gate scan-clean-b 2 node dist/src/cli.js scan examples/clean \
  --clock 2026-12-13T00:00:00.000Z \
  --json "$output/clean-scan-b.json" --sarif "$output/clean-scan-b.sarif" --compat v0.1 || exit 1

if ! cmp -s -- "$output/clean-scan-a.json" "$output/clean-scan-b.json"; then
  printf 'Repeated clean JSON receipts differ.\n' >&2
  exit 1
fi
if ! cmp -s -- "$output/clean-scan-a.sarif" "$output/clean-scan-b.sarif"; then
  printf 'Repeated clean SARIF reports differ.\n' >&2
  exit 1
fi

run_gate verify-clean 0 node dist/src/cli.js verify examples/clean \
  --clock 2026-12-13T00:00:00.000Z \
  --json "$output/clean-verify.json" --sarif "$output/clean-verify.sarif" --compat v0.1 || exit 1
run_gate scan-violating 1 node dist/src/cli.js scan tests/fixtures/rules/TSA-B02/bad \
  --clock 2026-12-13T00:00:00.000Z \
  --json "$output/violating-scan.json" --sarif "$output/violating-scan.sarif" --compat v0.1 || exit 1
require_fixed "$output/scan-violating.log" 'TSA-B02' || exit 1

run_gate doctor-self 0 node dist/src/cli.js doctor . || exit 1
run_gate verify-self 0 node dist/src/cli.js verify . \
  --clock 2026-12-13T00:00:00.000Z \
  --json "$output/self-verify.json" --sarif "$output/self-verify.sarif" --compat v0.1 || exit 1

run_gate validate-receipts 0 node eng/validate-wp0-evidence.mjs receipts "$output" || exit 1

run_gate tracked-status-after 0 git status --porcelain --untracked-files=no || exit 1
require_empty "$output/tracked-status-after.log" || exit 1
run_gate diff-check-after 0 git diff --check || exit 1
