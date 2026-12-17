#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { existsSync, lstatSync, realpathSync, readFileSync } from 'node:fs';
import { canonicalJson } from './canonical.js';
import { findRule, ruleCatalogDigest } from './catalog.js';
import {
  evaluateOwned,
  runtimeToolchain,
  toolFailureEvaluation,
  writeArtifacts
} from './evidence.js';
import { loadPolicy } from './policy.js';
import { validateArtifactPaths } from './artifact-paths.js';
import { readReceipt } from './receipt.js';
import { exitCode } from './verdict.js';
import { producerVersion } from './version.js';
import { redactRoot } from './identity.js';

interface OutputOptions {
  readonly legacy: boolean;
  readonly json: string;
  readonly sarif: string;
  readonly clock: string | undefined;
}

// A producer can unlink its working directory. In that case only a partial
// result may be saved, at fresh destinations under unchanged external parents.
const absent = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) === undefined;
const freshParents = (paths: readonly string[]): string | undefined => {
  try {
    if (!paths.every(absent)) return undefined;
    return canonicalJson(
      paths.map((path) => {
        const parent = realpathSync(dirname(resolve(path)));
        const stat = lstatSync(parent);
        return [parent, stat.dev, stat.ino];
      })
    );
  } catch {
    return undefined;
  }
};

const usage = (): string => `ts-assay ${producerVersion}

Usage:
  ts-assay --version
  ts-assay doctor [path]
  ts-assay read <receipt.json> [--compat v0.1]
  ts-assay scan <path> [--json <file>] [--sarif <file>] [--clock <ISO-8601>] [--compat v0.1]
  ts-assay verify <path> [--json <file>] [--sarif <file>] [--clock <ISO-8601>] [--compat v0.1]
  ts-assay explain <rule-id>
`;

const parseOutputs = (arguments_: readonly string[]): OutputOptions => {
  const options = new Map<string, string>();
  for (let index = 0; index < arguments_.length; index += 2) {
    const option = arguments_.at(index);
    const value = arguments_.at(index + 1);
    if (!option || !['--json', '--sarif', '--clock', '--compat'].includes(option))
      throw new Error('Unknown option ' + String(option));
    if (options.has(option)) throw new Error('Duplicate option ' + option);
    if (!value || value.startsWith('--')) throw new Error(option + ' requires a value');
    if (option === '--compat' && value !== 'v0.1') throw new Error('Expected --compat v0.1');
    options.set(option, value);
  }
  const rawClock = options.get('--clock') ?? process.env.TS_ASSAY_CLOCK;
  if (
    rawClock !== undefined &&
    (!/^\d{4}-\d{2}-\d{2}T/.test(rawClock) || !Number.isFinite(Date.parse(rawClock)))
  )
    throw new Error('Expected an ISO-8601 clock');
  return {
    json: options.get('--json') ?? 'artifacts/ts-assay-receipt.json',
    sarif: options.get('--sarif') ?? 'artifacts/ts-assay.sarif',
    clock: rawClock === undefined ? undefined : new Date(rawClock).toISOString(),
    legacy: options.has('--compat')
  };
};

const readRecorded = (path: string | undefined, options: readonly string[]): number => {
  const legacy = options.length === 2 && options[0] === '--compat' && options[1] === 'v0.1';
  try {
    if (!path || (!legacy && options.length !== 0))
      throw new Error('Expected read <receipt.json> [--compat v0.1]');
    const receipt = readReceipt(readFileSync(path));
    const { schemaVersion, verdict, mode } = receipt;
    process.stdout.write(
      canonicalJson({
        kind: 'ReceiptReadback',
        schemaVersion,
        mode,
        verdict,
        recordedAuthoritative: receipt.authoritative,
        complianceClaim: false,
        projectConfigRecorded: receipt.projectConfig !== undefined
      })
    );
    return exitCode(verdict.kind, legacy);
  } catch (error) {
    process.stderr.write(
      canonicalJson({
        kind: 'ToolFailure',
        error: error instanceof Error ? error.message : String(error)
      })
    );
    return exitCode('ToolFailure', legacy);
  }
};

const readable = (receipt: Awaited<ReturnType<typeof evaluateOwned>>['receipt']): string => {
  const findingSummary =
    receipt.findings.length === 0 ? 'none' : `${receipt.findings.length} finding(s)`;
  return [
    `TypeScriptAssay ${receipt.mode}`,
    `verdict: ${receipt.verdict.kind}`,
    `authoritative: ${receipt.authoritative}`,
    `scope: ${receipt.scope.scannedPaths.length} scanned, ${receipt.scope.excludedPaths.length} excluded`,
    `findings: ${findingSummary}`,
    ...receipt.findings.map(
      (finding) =>
        `${finding.path}:${finding.line}:${finding.column} ${finding.ruleId} ${finding.message}`
    )
  ].join('\n');
};

const main = async (): Promise<number> => {
  const [command, first, ...remaining] = process.argv.slice(2);
  if (command === undefined || command === '--help' || command === '-h') {
    process.stdout.write(usage());
    return 0;
  }
  if (command === '--version') {
    process.stdout.write(producerVersion + '\n');
    return 0;
  }
  if (command === 'read') return readRecorded(first, remaining);
  if (command === 'explain') {
    const rule = first === undefined ? undefined : findRule(first);
    if (rule === undefined) {
      process.stderr.write(`Unknown rule: ${first ?? '(missing)'}\n`);
      return 2;
    }
    process.stdout.write(canonicalJson({ ...rule, ruleCatalogDigest }));
    return 0;
  }
  if (command === 'doctor') {
    const target = first ?? '.';
    try {
      const loaded = loadPolicy(resolve(target));
      process.stdout.write(
        canonicalJson({
          kind: 'Doctor',
          policy: { path: '.tsassay.json', ready: true, digest: loaded.digest },
          commandMode:
            loaded.policy.schemaVersion === 'ts-assay-policy/0.1' ? 'trusted-shell' : 'structured',
          toolchain: runtimeToolchain(),
          complianceClaim: false
        })
      );
      return 0;
    } catch (error) {
      process.stdout.write(
        canonicalJson({
          kind: 'Doctor',
          policy: { ready: false, error: error instanceof Error ? error.message : String(error) },
          complianceClaim: false
        })
      );
      return 2;
    }
  }
  if (command !== 'scan' && command !== 'verify') {
    process.stderr.write(usage());
    return exitCode('ToolFailure');
  }
  if (first === undefined || first.startsWith('--')) {
    process.stderr.write(`${command} requires a target path\n`);
    return exitCode('ToolFailure');
  }
  let output: OutputOptions;
  try {
    output = parseOutputs(remaining);
  } catch (error) {
    process.stderr.write(
      `ToolFailure: ${error instanceof Error ? error.message : String(error)}\n`
    );
    return exitCode('ToolFailure');
  }
  let artifactPathsSafe = true;
  let policyAvailable = false;
  try {
    const loaded = loadPolicy(resolve(first));
    policyAvailable = true;
    try {
      validateArtifactPaths(resolve(first), [output.json, output.sarif], loaded);
    } catch (error) {
      artifactPathsSafe = false;
      throw error;
    }
    if (output.legacy && loaded.policy.schemaVersion === 'ts-assay-policy/0.2')
      throw new Error('Structured command evidence requires the current receipt schema');
    const paths = [output.json, output.sarif];
    const parents = freshParents(paths);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.on('SIGINT', cancel);
    process.on('SIGTERM', cancel);
    let evaluation;
    try {
      evaluation = await evaluateOwned(
        loaded,
        command,
        controller.signal,
        output.clock,
        resolve(first)
      );
    } finally {
      process.off('SIGINT', cancel);
      process.off('SIGTERM', cancel);
    }
    let exclusive = false;
    try {
      if (absent(loaded.root)) {
        artifactPathsSafe = false;
        if (
          evaluation.receipt.verdict.kind !== 'Inconclusive' ||
          evaluation.receipt.decisionInputs.inputsFresh ||
          parents === undefined ||
          parents !== freshParents(paths)
        ) {
          throw new Error('Project removed and partial artifacts cannot be written safely.');
        }
        exclusive = true;
      } else {
        validateArtifactPaths(resolve(first), paths, loaded);
      }
    } catch (error) {
      artifactPathsSafe = false;
      throw error;
    }
    writeArtifacts(
      evaluation,
      output.json,
      output.sarif,
      output.legacy,
      exclusive ? 'exclusive' : 'normal'
    );
    process.stdout.write(
      `${readable(evaluation.receipt)}\njson: ${output.json}\nsarif: ${output.sarif}\n`
    );
    return exitCode(evaluation.receipt.verdict.kind, output.legacy);
  } catch (error) {
    const message = redactRoot(
      resolve(first),
      error instanceof Error ? error.message : String(error)
    );
    const failure = toolFailureEvaluation(command, message, output.clock);
    let written = false;
    try {
      if (!artifactPathsSafe || (!policyAvailable && [output.json, output.sarif].some(existsSync)))
        throw new Error('Unsafe failure-artifact destination');
      validateArtifactPaths(resolve(first), [output.json, output.sarif]);
      writeArtifacts(failure, output.json, output.sarif, output.legacy);
      written = true;
    } catch {
      /* Never overwrite observed inputs with a failure artifact. */
    }
    process.stdout.write(readable(failure.receipt) + '\n');
    if (written) process.stdout.write(`json: ${output.json}\nsarif: ${output.sarif}\n`);
    else process.stderr.write('ToolFailure: failure artifacts unavailable.\n');
    return exitCode('ToolFailure', output.legacy);
  }
};

process.exitCode = await main();
