import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';

const [sourceArgument, recordArgument, outputArgument] = process.argv.slice(2);
if (sourceArgument === undefined || recordArgument === undefined || outputArgument === undefined) {
  throw new Error(
    'Usage: test-wp0-gate.mjs <built-checkout> <successful-gate-output> <new-output>'
  );
}
const source = resolve(sourceArgument);
const record = resolve(recordArgument);
const output = resolve(outputArgument);
assert.notEqual(existsSync(output), true, `Output already exists: ${output}`);
assert.equal(output.startsWith(source + sep), false, 'Control output must be outside the checkout');
mkdirSync(output, { recursive: true });
const bin = join(output, 'bin');
mkdirSync(bin);
const realNode = process.execPath;
const fixedClock = '2026-12-13T00:00:00.000Z';

const run = (command, arguments_, options = {}) =>
  spawnSync(command, arguments_, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    timeout: 60_000,
    ...options
  });

const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeDouble = (name, content) => {
  const file = join(bin, name);
  writeFileSync(file, content);
  chmodSync(file, 0o700);
};

const missingPolicy = join(output, 'missing-policy');
mkdirSync(missingPolicy);
const toolJson = join(output, 'tool.json');
const toolSarif = join(output, 'tool.sarif');
const toolControl = run(
  realNode,
  [
    'dist/src/cli.js',
    'scan',
    missingPolicy,
    '--clock',
    fixedClock,
    '--json',
    toolJson,
    '--sarif',
    toolSarif,
    '--compat',
    'v0.1'
  ],
  { cwd: source }
);
writeFileSync(join(output, 'tool.log'), toolControl.stdout + toolControl.stderr);
assert.equal(toolControl.status, 2);
assert.equal(readJson(toolJson).verdict.kind, 'ToolFailure');

const thirtySource = join(output, 'thirty.cjs');
writeFileSync(
  thirtySource,
  'const test = require("node:test"); for (let n=1; n<=30; n++) test("control "+n, () => {});\n'
);
const thirty = run(realNode, ['--test', '--test-reporter=tap', thirtySource]);
assert.equal(thirty.status, 0);
assert.match(thirty.stdout, /# pass 30\n/);
writeFileSync(join(output, 'thirty.tap'), thirty.stdout);

const selfWrongScope = readJson(join(record, 'self-verify.json'));
selfWrongScope.scope.scannedPaths = ['src/canonical.ts'];
writeJson(join(output, 'self-wrong-scope.json'), selfWrongScope);
const violatingMissingFinding = readJson(join(record, 'violating-scan.json'));
violatingMissingFinding.findings = [];
violatingMissingFinding.verdict.findings = [];
writeJson(join(output, 'violating-missing-finding.json'), violatingMissingFinding);

const playgroundRaw = readFileSync(join(record, 'playground-tests.log'), 'utf8');
const tapSeparator = 'TAP version 13\n';
const playgroundParts = playgroundRaw.split(tapSeparator);
assert.equal(playgroundParts.length, 3);
const [playgroundPrefix, reservationStream, workflowStream] = playgroundParts;
const playgroundMutations = {
  'moved-pass':
    playgroundPrefix +
    tapSeparator +
    reservationStream.replace('# pass 14\n', '# pass 14\n# pass 3\n') +
    tapSeparator +
    workflowStream.replace('# pass 3\n', ''),
  'moved-fail':
    playgroundPrefix +
    tapSeparator +
    reservationStream.replace('# fail 0\n', '# fail 0\n# fail 0\n') +
    tapSeparator +
    workflowStream.replace('# fail 0\n', ''),
  'no-second-stream':
    playgroundPrefix +
    tapSeparator +
    reservationStream +
    '# tests 3\n# suites 0\n# pass 3\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n'
};
for (const [name, content] of Object.entries(playgroundMutations)) {
  writeFileSync(join(output, `playground-${name}.log`), content);
}

writeDouble(
  'npm',
  `#!/bin/bash
set -eu
case "$*" in
  '--version') printf '10.8.2\n' ;;
  'ci --offline --ignore-scripts') cat "$RECORD/install-offline.log" ;;
  'run format:check') cat "$RECORD/format.log" ;;
  'run lint'|'run typecheck'|'run build') cat "$RECORD/$2.log" ;;
  'test') cat "$RECORD/core-tests.log" ;;
  'run test:lifecycle') cat "$RECORD/lifecycle-tests.log" ;;
  'run test:playground')
    case "$CASE" in
      wrong-count)
        awk '/^TAP version 13/ && ++n==2 {exit} {print}' "$RECORD/playground-tests.log"
        cat "$PROBE/thirty.tap" ;;
      missing-count)
        awk 'BEGIN {n=0} /^TAP version 13/ {n++} n==2 && /^# pass 3$/ {next} {print}' \
          "$RECORD/playground-tests.log" ;;
      duplicate-count)
        cat "$RECORD/playground-tests.log"
        printf '# pass 3\n' ;;
      moved-pass|moved-fail|no-second-stream)
        cat "$PROBE/playground-$CASE.log" ;;
      *) cat "$RECORD/playground-tests.log" ;;
    esac ;;
  *) exit 64 ;;
esac
`
);

writeDouble(
  'node',
  `#!/bin/bash
set -eu
if [[ $1 != dist/src/cli.js ]]; then exec "$REAL" "$@"; fi
case "$2" in
 doctor)
   if [[ $3 == . ]]; then cat "$RECORD/doctor-self.log"; else cat "$RECORD/doctor-clean.log"; fi
   exit 0 ;;
 scan|verify) ;;
 *) exit 64 ;;
esac
dest=$7
name=$(basename "$dest" .json)
orig="$RECORD/$name"
case "$name" in
 clean-scan-*) status=2; log=scan-clean-a
   if [[ $CASE == toolfailure ]]; then
     cp "$PROBE/tool.json" "$dest"
     cp "$PROBE/tool.sarif" "$9"
     cat "$PROBE/tool.log"
     exit 2
   fi
   if [[ $CASE == wrong-exit ]]; then exit 1; fi ;;
 clean-verify) status=0; log=verify-clean
   if [[ $CASE == clean-verify-inconclusive ]]; then
     cp "$RECORD/clean-scan-a.json" "$dest"
     cp "$RECORD/clean-scan-a.sarif" "$9"
     cat "$RECORD/scan-clean-a.log"
     exit 0
   fi ;;
 violating-scan) status=1; log=scan-violating
   if [[ $CASE == violating-missing-finding ]]; then
     cp "$PROBE/violating-missing-finding.json" "$dest"
   fi ;;
 self-verify) status=0; log=verify-self
   if [[ $CASE == invalid-json ]]; then printf '{' > "$dest"; exit 0; fi
   if [[ $CASE == self-wrong-scope ]]; then
     cp "$PROBE/self-wrong-scope.json" "$dest"
   fi ;;
 *) exit 64 ;;
esac
if [[ $name != violating-scan || $CASE != violating-missing-finding ]]; then
  if [[ $name != self-verify || $CASE != self-wrong-scope ]]; then cp "$orig.json" "$dest"; fi
fi
cp "$orig.sarif" "$9"
cat "$RECORD/$log.log"
exit "$status"
`
);

writeDouble(
  'sha256sum',
  `#!/bin/bash
if [[ $CASE == hash-error ]]; then
  printf 'control hash failure, exit 74\n' >&2
  exit 74
fi
if [[ $CASE == hash-verify-error && $1 == -c ]]; then
  printf 'control hash verification failure, exit 74\n' >&2
  exit 74
fi
exec /usr/bin/sha256sum "$@"
`
);

const scenarios = [
  'unmodified',
  'wrong-exit',
  'invalid-json',
  'toolfailure',
  'wrong-count',
  'missing-count',
  'duplicate-count',
  'moved-pass',
  'moved-fail',
  'no-second-stream',
  'clean-verify-inconclusive',
  'self-wrong-scope',
  'violating-missing-finding',
  'hash-error',
  'hash-verify-error'
];
const observations = [];
for (const scenario of scenarios) {
  const scenarioOutput = join(output, scenario);
  const result = run(join(source, 'eng/qualify-wp0.sh'), [scenarioOutput], {
    cwd: source,
    env: {
      ...process.env,
      REAL: realNode,
      PATH: bin + ':' + process.env.PATH,
      RECORD: record,
      PROBE: output,
      CASE: scenario
    }
  });
  assert.equal(result.error, undefined);
  writeFileSync(join(output, scenario + '.log'), result.stdout + result.stderr);
  const successMarker = existsSync(join(scenarioOutput, 'result.txt'));
  let directValidatorExit = null;
  if (Object.hasOwn(playgroundMutations, scenario)) {
    const directValidator = run(
      realNode,
      ['eng/validate-wp0-evidence.mjs', 'tap', join(output, `playground-${scenario}.log`), '14,3'],
      { cwd: source }
    );
    directValidatorExit = directValidator.status;
    writeFileSync(
      join(output, `${scenario}-validator.log`),
      directValidator.stdout + directValidator.stderr
    );
    assert.notEqual(directValidator.status, 0, `${scenario} standalone validator passed`);
  }
  if (scenario === 'unmodified') {
    assert.equal(result.status, 0, `${scenario}: ${result.stdout}${result.stderr}`);
    assert.equal(successMarker, true);
  } else {
    assert.notEqual(result.status, 0, `${scenario} incorrectly passed`);
    assert.equal(successMarker, false, `${scenario} left a success marker`);
  }
  const scans = ['clean-scan-a.json', 'clean-scan-b.json']
    .map((name) => join(scenarioOutput, name))
    .filter((file) => existsSync(file))
    .map((file) => readJson(file).verdict.kind);
  const playground = readFileSync(join(scenarioOutput, 'playground-tests.log'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('# pass '));
  const manifest = join(scenarioOutput, 'manifest.sha256');
  const observation = {
    scenario,
    exit: result.status,
    successMarker,
    directValidatorExit,
    scans,
    playground,
    manifestBytes: existsSync(manifest) ? statSync(manifest).size : null
  };
  observations.push(observation);
  console.log(JSON.stringify(observation));
}
writeJson(join(output, 'controls.json'), observations);
console.log(`WP0 gate controls passed: ${scenarios.length}/${scenarios.length}`);
