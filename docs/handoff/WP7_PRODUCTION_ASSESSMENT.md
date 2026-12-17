# WP7 assessment of TypeScriptAssay

## Decision

**Hold release and production admission.** The candidate is useful for a supervised internal trial. Arun owns that decision. Keep a human review step for each blocking observation.

This assessment starts at WP6 merge `5165f49911e25fd89d50570d1438998ade96bb24`. It changes qualification tools and documentation only. The [Gantt and evidence index](WP7_GANTT.md) identifies the retained gates and open decisions.

Three projects outside the TypeScriptAssay repository supplied the assessment inputs. All three belong to the CanonFlow estate. They use TypeScript 5.7.3. These examples cannot establish performance across other teams, languages, runtime versions or frameworks.

## Observations

| Project                    | Domain | Boundary | Tests | Scan         | Hits | Verify |
| -------------------------- | -----: | -------: | ----: | ------------ | ---- | -----: |
| UXAssay `87989cc`          |      5 |        5 |   5/5 | Inconclusive | 0    |  Pass. |
| CanonFlow Design `3b1c3d1` |      2 |        8 |   5/5 | Inconclusive | 0    |  Pass. |
| STEAssay `32ba36c`         |      3 |       17 | 74/74 | Fail         | 57   |  Fail. |

All three projects passed compilation, build and the selected tests. Only the two Pass receipts grant scoped authority. A static scan cannot establish required test success. A blocking observation can establish Fail before tests run.

The two source roots for each scan differed in length. One included an apostrophe. Each pair produced identical JSON and identical SARIF with a fixed clock. Live verification records separate process identifiers and timing. Each scan and verification went through CLI readback. The runner compares finding fingerprints, rule IDs, locations and counts between formats.

### What the 57 STEAssay observations mean

Each row describes a configured policy decision. A reviewer must check the surrounding code before changing application behavior.

| Rule    | Count | Example at the pinned revision                                                 | Review decision                                                               |
| ------- | ----: | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| TSA-B03 |    29 | `playground/app.ts:21` asserts a generic element type after a null check.      | Check the element type at runtime where a mismatch matters.                   |
| TSA-I02 |    15 | `src/core/analyzer.ts:184` appends to a local collection.                      | Distinguish local accumulation from mutation visible to callers.              |
| TSA-B01 |     8 | `playground/investigation.ts:26` accepts a typed policy in an exported helper. | Check whether the caller already validated the value.                         |
| TSA-D01 |     3 | `src/core/analyzer.ts:108` throws on an embedded NUL byte.                     | Decide whether the parser should return an explicit error.                    |
| TSA-D03 |     2 | `src/core/analyzer.ts:127` indexes an array inside a length-bounded loop.      | The rule does not recognize this guard. Retain the case for precision review. |

We retained all findings and original severities. These counts describe policy matches. They cannot estimate precision, recall or defects prevented. The projects supplied no independent set of labelled defects. Future evaluation should compare human decisions with compiler, linter and TypeScriptAssay observations on the same changes.

## Reproduction

Use the reviewed Linux host with systemd user scopes, cgroup v2 and available file watches. Select Node 20.20.2 and npm 10.8.2. Use the locked offline cache and the pinned local Git repositories in [the project inventory](../../eng/wp7-projects.json). Review their build and test commands first. The runner executes trusted project code.

Use a clean checkout of the reviewed candidate. Set `DEVELOPER` to the parent of the CanonFlow repositories. Set `OUT` to a new directory outside the checkout. Its parent must exist.

```sh
export npm_config_offline=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false
npm ci --offline --ignore-scripts
npm run build
node --test --test-reporter=tap eng/wp7-tap.test.mjs
node eng/wp7-assess.mjs "$DEVELOPER" "$OUT"
```

The [runner](../../eng/wp7-assess.mjs) extracts each pinned tree twice. It installs dependencies without lifecycle scripts. CanonFlow Design also needs its checked-in declaration patch. The runner applies that patch explicitly in both temporary roots.

The UXAssay and Design copies retain their original file roles and rule settings. The runner replaces their legacy shell commands with structured compiler, build and test declarations. STEAssay uses an assessment policy for its root TypeScript project. It includes 20 tracked TypeScript files and excludes the separate native playground. The two files in that subproject received no assessment. Browser tests did not run. No original checkout changes.

The [TAP reporter](../../eng/wp7-tap.mjs) inserts the current run and source identifiers into live Node output. Its digest forms part of the command arguments. Ordinary unbound TAP produced ToolFailure in the first trial despite five passing tests. The evidence retains that trial. The reporter tests check failure and skip preservation and rejection of an invalid binding.

A separate run established the expected test counts and names. The inventory also fixes the observed WP7 source and findings digests for regression replay. These digests record observations after the initial assessment. They do not independently establish correctness.

Expect the runner to exit 0 when it reproduces the table, including the STEAssay Fail. Check each project receipt before using a result. The output directory contains command logs, declarations, raw test streams, receipts and the summary. A missing summary means the assessment did not finish.

## Limits and next decisions

- Keep unsupported workspace or test evidence visible. The assessment does not cover recursive workspace closure.
- A command exit in a legacy policy cannot prove test counts. Structured tests require a trusted report producer.
- Keep cleanup failures non-authoritative. On this host, earlier watch exhaustion coincided with two failed runs. Both failures remain in the WP6 history. The same binaries passed after watch capacity recovered. The comparison cannot establish a single cause.
- The historical [WP0 audit](WP0_BASELINE.md) reported 12 vulnerabilities, including two high and one critical. Current security is **Inconclusive**. WP7 did not refresh advisory data, change dependencies or run an online audit.
- WP8 requires separate input authorization and a reviewed security assessment. Rotate affected credentials before any publication. GitHub, npm publication and production admission each require Arun's authorization.
