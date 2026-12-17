#!/usr/bin/env bash
# Exercise the release guard in a disposable repository with empty files.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
guard="$root/eng/check-release-paths.sh"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
cd -- "$work"
git init -q
git config user.name 'Release guard test'
git config user.email 'guard@example.invalid'
cp -- "$root/.gitignore" .
mkdir -p nested
touch nested/aaa.md.example
git add .gitignore nested/aaa.md.example
git commit -qm 'Clean baseline'
"$guard"

expect_block() {
  local rc=0
  "$guard" >out 2>err || rc=$?
  [[ $rc == 1 ]]
  grep -Fxq "Reserved credential filename in $1. Publication blocked." err
}

for name in aaa.md nested/AAA.MD $'nested/new\nline/AaA.mD'; do
  mkdir -p -- "$(dirname -- "$name")"
  touch -- "$name"
  git check-ignore -q -- "$name"
  "$guard"
  git add -f -- "$name"
  expect_block index
  git rm -q --cached -- "$name"
done

git add -f -- aaa.md
git commit -qm 'Synthetic inherited filename'
git rm -q --cached -- aaa.md
expect_block HEAD
git commit -qm 'Drop the reserved path'
"$guard"
printf 'Passed ignored, forced, mixed-case, nested, newline, inherited and recovery cases.\n'
