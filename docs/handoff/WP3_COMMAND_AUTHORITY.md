# WP3 required commands and test authority

WP3 starts at WP2 integration `059cbf4b25e318793c2373916e43980569fc7347`. The target is the pinned Node 20.20.2, npm 10.8.2 and TypeScript 5.7.3 installation on Linux. No package or lock change is required.

## Choosing an execution contract

Treat the project, policy, program, arguments, environment and report producer as trusted local inputs. Review them before running `verify`. Literal arguments prevent implicit shell expansion. A chosen interpreter or build script can still run arbitrary code. There is no hostile-code sandbox.

- A `ts-assay-policy/0.1` policy explicitly selects the historical **trusted-shell** contract. Strings run through `/bin/sh -c`. The doctor identifies this mode. The existing v0.3 command status and output digest attest to process completion only. They establish no test counts. Historical v0.1–v0.3 readback and legacy projections remain available.
- A `ts-assay-policy/0.2` policy selects **structured** execution and `ts-assay-receipt/0.4`. Keep the WP2 policy fields and replace `requiredCommands` with an ordered array of 1–16 declarations. IDs must be unique. At least one declaration must be a test. Shell strings and implicit conversions are rejected. Explicit v0.1 projection of structured evidence is rejected before launch.
- Use `doctor` for readiness and `scan` for static observations. Neither runs a required command. An unexecuted command remains `not-run`. A static scan cannot borrow earlier test authority.

See [the executable WP3 policy](../../eng/wp3.tsassay.json). An example pair of declarations follows.

```json
[
  {
    "id": "compile",
    "kind": "check",
    "executable": "node",
    "args": ["node_modules/typescript/bin/tsc", "--noEmit"],
    "timeoutMs": 30000
  },
  {
    "id": "unit",
    "kind": "test",
    "executable": "node",
    "args": ["--test", "--test-reporter=tap", "dist/tests/unit.test.js"],
    "format": "tap",
    "expectedTests": 1,
    "timeoutMs": 30000
  }
]
```

Each executable runs with its argument vector in the selected policy directory. `timeoutMs` is an integer from 1 through 120000. Each test requires a positive exact `expectedTests` up to 100000. Only a complete stream with that many distinct passing tests can satisfy the obligation. The ID identifies the producer in the normalized policy. The application must separately review which tests that producer selects.

## Report producers

The sole report channel is freshly captured stdout. No ambient report files are discovered. Send diagnostics to stderr. For each launch the owner supplies `TS_ASSAY_RUN_ID` (32 lowercase hex characters, independently random) and `TS_ASSAY_SOURCE_DIGEST` (the 64-character WP2 source-set digest). The trusted producer must copy both into its report. Every run gets new values for the run identifier even with `--clock`. Do not wrap an old report with a new marker.

- **native** accepts one UTF-8 JSON object with exactly `schemaVersion` equal to `ts-assay-tests/0.1`, `runId`, `sourceDigest` and `tests`. Each test has only `name` and `status`. Status is `passed`, `failed` or `skipped`. Duplicate members and duplicate or empty names fail. Counts are computed from rows.
- **tap** accepts one flat Node TAP 13 stream. Print `console.log('ts-assay', process.env.TS_ASSAY_RUN_ID, process.env.TS_ASSAY_SOURCE_DIGEST)` once at the start of the first test file. The first two output lines must be `TAP version 13` and `# ts-assay RUN_ID SOURCE_DIGEST`. Subtest names, consecutive numbered outcomes, optional Node duration blocks, end plan and all seven totals must agree. Nested suites, TODO, extra streams and unrelated stdout are unsupported.
- **junit** accepts a bounded XML subset. After an optional UTF-8 XML declaration, require `<!-- ts-assay RUN_ID SOURCE_DIGEST -->` and one `testsuite` with `tests`, `failures`, `errors`, `skipped` and optional `name`. Require named `testcase` elements with optional `classname` and at most one `failure`, `error` or `skipped` child. A child can have a simple `message` and text. No nested suites, DTD, custom entities, extra properties or recovery. Convert a different dialect at its trusted producer. The supported examples are in [the report tests](../../tests/wp3-report.test.ts).

## Decisions and replay

The receipt keeps the command ID, normalized declaration in policy identity, exit, termination, UTC window, monotonic elapsed milliseconds, raw stdout and stderr as separate base64 strings, output digest, case inventory, counts and outcome. Raw streams may contain sensitive diagnostics. Keep the receipt private and review it before sharing. A fixed presentation clock does not rewrite real process observations. Static artifacts retain WP2 determinism. Compare verification semantics across runs because run IDs, walls, durations and logs can differ.

Readback decodes the raw streams again, reconstructs command evidence, checks the identity and SARIF bindings and recomputes the verdict. It verifies the recorded evidence at its original scope. A report marker and SHA-256 cannot authenticate a dishonest producer, prove coverage of unselected tests or establish current source freshness. Structured verification checks selected inputs between producers and at completion. Changes entirely within one invocation that are reversed before a check can escape detection.

| Observation                                                                                                                                     | Decision when alone  |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| All checks successful, complete inputs, required tests all passed                                                                               | Pass, exit 0         |
| Blocking static finding, failed check, or failed tests with matching nonzero exit                                                               | Fail, exit 1         |
| Missing, zero, skipped, wrong count, stale run, observed input drift, deadline or cancellation                                                  | Inconclusive, exit 2 |
| Unavailable ownership, failed launch, unexpected signal, malformed output, wrong source, contradiction, output overflow or leftover descendants | ToolFailure, exit 3  |

A nonzero test exit with no report is a broken producer. Exits 126 and 127 are reserved for execution failures. A failed case is retained even when another obligation is incomplete. ToolFailure takes precedence over Fail, then Inconclusive, then Pass. A stopped execution preserves preceding rows, the active capture and pending rows. Legacy strings retain the older execution-failure projection.

## Ownership and limits

The CLI runs serially. It requires a functioning systemd user manager, `/usr/bin/systemd-run`, `/usr/bin/systemctl`, Linux procfs and writable delegated cgroup v2 `cgroup.kill`. The supervisor checks its private scope before authorizing the child. It bounds combined output at 1 MiB per structured command (10 MiB for legacy), retains the captured prefix, and terminates the scope on overflow, cancellation, deadline or unexpected survivors. A separate systemd runtime limit backs up the owner. Cleanup checks the cgroup and recorded PIDs, including detached descendants. The CLI handles SIGINT and SIGTERM during execution. Forced death of the CLI, kernel stalls, independent services created outside the scope and hostile changes to the user manager are outside this guarantee. Review the Linux prerequisite before deploying legacy consumers.

## Offline qualification

Use the pinned Node bin directory and ShellCheck 0.11.0 on PATH. Set `REFCLI` to the estate TypeScriptAssay CLI, `WP1_LEGACY_CLI` to the separately built approved WP1 CLI and `WP2_PRIOR_CLI` to the reviewed b12c92f CLI. From a clean checkout run `eng/qualify-wp3.sh /fresh/external/directory`. It nests the complete WP2 gate, including WP1, WP0, all nine review harnesses and the lifecycle consumer. It stages the structured policy and the compatible estate policy separately, checks 20 additional tests and retains raw control receipts. The estate verifier uses its own historical command contract. The nested gates keep the 16 and six warning counts. The root manifest must verify before success is reported.

This work does not qualify recursive workspaces, WP5 scale budgets, package reproducibility, security remediation or production use. Integration remains with Arun after Kimi's independent review.
