# TypeScriptAssay production-oriented uplift handoff

## 1. Mission and authority

Build TypeScriptAssay into a deterministic, evidence-bounded TypeScript analysis CLI through small, independently reviewed modules. Preserve Node 20.20.2, npm 10.8.2, TypeScript 5.7.3, the Compiler API, the existing rule identities, and public v0.1 behavior unless a reviewed contract changes them.

TypeScriptAssay reports policy observations and evidence limits. It must not claim that a clean receipt proves correctness, runtime completeness, security, or production readiness. The TypeScript compiler and TypeChecker supply semantic observations within the loaded project; they do not execute the application or prove business behavior.

The governing law remains:

```text
authority ≤ evidence ≤ observed scope
```

This plan authorizes local Forgejo work only. It does not authorize GitHub activity, npm publication, a release tag, dependency updates, or a production claim. Those actions require separate owner authorization.

## 2. Starting point

The untouched WP0 source is commit `3a2441acf429db805efc853adfc8aa9489022157`, tree `bb1458824ef80fc0af8b16952aaec52137d77ff3`.

Observed WP0 results on the pinned toolchain:

- `npm run format:check`: exit 1; two committed configuration-firewall files require formatting.
- ESLint and TypeScript typechecking: exit 0.
- Core suite: 46 passed, zero failed; the installed-package consumer ran in that suite.
- Reservation suite: 14 passed; playground workflow suite: three passed.
- Lifecycle adapter suite: 13 passed.
- Clean example: `doctor` exit 0, `scan` Inconclusive with exit 2, and `verify` Pass with exit 0.
- Violating TSA-B02 fixture: `scan` Fail with exit 1 and the expected finding.
- `npm audit`: 12 dependency vulnerabilities, comprising two low, seven moderate, two high, and one critical. This is an online audit observation at the recorded time, not a permanent current-security claim.

Existing strengths include typed receipts, four named verdicts, deterministic JSON and SARIF, source/config/lock bindings, required-command execution, before/after input checks, artifact-alias protection, an installed-package consumer, and an application lifecycle preview. Preserve these requirements and their tests.

### Boundaries at the WP0 baseline

- Package version 0.1.1 and CLI-reported version 0.1.0 disagree.
- Inconclusive and ToolFailure share exit 2. Mixed-outcome precedence and strict receipt readback need explicit compatibility cases.
- Required commands are shell strings executed with `shell: true`. They are trusted local policy, not a hostile-command boundary. Structured execution, raw evidence retention, exact test-count evidence, descendant ownership, and cancellation remain incomplete.
- Receipts bind aggregate source content but not a validated per-file source map. Cross-root identity, path normalization, duplicate JSON members, and workspace/project-reference behavior need adversarial qualification.
- Eleven rules have good and bad fixtures, but that is not a complete precision/recall assessment. No independent held-out corpus or mutation-complete rule dossier exists.
- Scale budgets, reproducible archives across roots, offline install/rollback, dependency remediation, and a fresh reviewed security assessment are not qualified.
- The historical octokit/graphql.js exercise is single-agent evidence for six files. It is not current independent production approval.

## 3. Working agreement for Kimi, Codex, and Arun

### Repository and branches

- Private local repository: `http://localhost:3000/arun/TypeScriptAssay`.
- Integration branch: `codex/typescriptassay-production-integration`.
- WP0 author branch: `kimi/wp0-baseline-authority`.
- Later branches: `codex/wpN-short-name` or `kimi/wpN-short-name`.
- Keep each pull request scoped to one work package. Make atomic commits by coherent module or behavior.
- Do not push directly to the integration branch. Do not self-approve. Arun owns integration unless he explicitly delegates a merge.

### Author and reviewer rotation

| Author | Independent reviewer | Work packages               |
| ------ | -------------------- | --------------------------- |
| Kimi   | Codex                | WP0, WP2, WP4 and WP6.      |
| Codex  | Kimi                 | WP1, WP3, WP5, WP7 and WP8. |

The reviewer must inspect the full diff and execute checks relevant to the claim. The author must repair findings or retain their limits. Do not suppress a finding to obtain approval.

### Atomic change protocol

For each module:

1. Record the current source identity and retained acceptance cases.
2. Add a failing acceptance case when practical. Do not fabricate a red result.
3. Implement the smallest coherent change.
4. Run retained and new acceptance cases, including invalid input and missing evidence where relevant.
5. Run formatting, ESLint, typechecking, build, behavioral tests, and TypeScriptAssay on the declared scope. Keep compiler, test, static-analysis, and runtime evidence separate.
6. Commit source and tests without `dist/`, `node_modules/`, `artifacts/`, caches, credentials, or generated packages.
7. Attach raw evidence with SHA-256 manifests to the pull request. Record exact commands, exits, toolchain, source commit/tree, and unexecuted limits.
8. Request the named independent reviewer. Leave integration to Arun.

Use participant-specific credentials. Never print, commit, or attach them. GitHub and npm require separate owner approval and a consolidated release candidate. Avoid frequent remote polling and all iterative GitHub pushes.

## 4. Target design

### Domain and shell boundaries

Introduce behavior through bounded modules. Extract existing code when a work package needs it; do not reorganize unrelated files first.

- `model` owns readonly domain alternatives and four-state verdicts.
- `canonical` owns deterministic serialization and content hashing.
- `evidence` owns typed receipts, verdict composition, command evidence, and SARIF projection.
- `policy` and `scope` own validated policy, source membership, path safety, and coverage.
- `analyzer` owns Compiler API observations and must retain unsupported/incomplete project evidence.
- A future identity module owns per-file source and observation identities across roots.
- A future process/test adapter owns structured commands, test reports, deadlines, cancellation, and descendants.
- The CLI composes these decisions and maps outcomes to process exits.

Use literal discriminants for domain alternatives. Decode `unknown` external data without relying on assertions as runtime validation. Do not impose Effect, fp-ts, a schema library, or a test framework without a concrete reviewed need.

### Verdict and compatibility contract

WP1 must freeze executable meanings before changing behavior:

- `Pass`: all requested evidence is complete and successful, with no new blocking finding and no required-command failure.
- `Fail`: valid observed evidence contains a new blocking finding or required-command failure. Preserve known failures when additional evidence is missing.
- `Inconclusive`: requested evidence is absent, unsupported, unreadable, incomplete, stale, or intentionally not run.
- `ToolFailure`: the tool or producer cannot create a trustworthy receipt, or evidence contradicts the claimed execution.
- WP1 must assign distinct exits 0, 1, 2, and 3 to those outcomes while retaining the old exit mapping only through an explicit compatibility contract.

Do not treat an empty scope, malformed producer stream, stale result, missing required test, or failed process launch as Pass. Document mixed-outcome precedence with executable cases.

### Identity and evidence

Bind receipts to declared source membership and per-file content, policy bytes and normalized meaning, configuration chain, lockfile, toolchain, rule catalogue, and command/test producers. Include Git commit/tree and dirty state when available, or an explicit unversioned identity.

Keep `ts-assay-receipt/0.1` readable during migration. Add a versioned schema rather than silently changing v0.1 field meanings. Canonical output must be stable across repeated runs and independent checkout roots, with explicit path normalization and no checkout-root leakage.

SARIF is additive evidence, not a replacement for the native receipt. Preserve source dispositions and missing evidence in both representations. Hashes establish integrity relations, not signatures or truth.

### Required commands and tests

Prefer reviewed executable/argument arrays. If v0.1 shell commands remain supported, mark their trusted-shell boundary explicitly. Bound time, output, concurrency, and descendant lifetime. Preserve partial receipts and diagnostics on cancellation.

A successful test-runner process with zero executed required tests is not authority. Record producer, exact command, execution window, counts, failures, skips, and unsupported coverage. Do not add an unstable report parser when a supported TAP/JUnit/native route can supply the needed evidence.

## 5. Work package acceptance criteria

Each work package ends only after its acceptance evidence, independent review, and Arun's integration are complete.

### WP0 — Baseline, collaboration, and acceptance protocol

Author: Kimi. Reviewer: Codex.

- Preserve this plan, the untouched baseline, and `eng/qualify-wp0.sh`.
- Repair only the two formatting failures; make no analyzer, receipt, rule, CLI, or runtime behavior change.
- Run the exact pinned formatter, ESLint, typechecker, build, all existing test lanes, self-analysis, and clean/violating examples.
- Demonstrate byte-identical repeated JSON and SARIF and retain raw exits and source identities.

Acceptance: Codex reproduces the WP0 gate and agrees with the bounded scope.

### WP1 — Receipt, verdict, and compatibility domain

Author: Codex. Reviewer: Kimi.

- Freeze four-state precedence and distinct exit codes with executable cases.
- Align package, CLI, and receipt producer versions.
- Add strict receipt readback and v0.1 compatibility fixtures without silent field redefinition.
- Cover malformed input, duplicate/conflicting evidence, empty scope, producer failure, and retained known findings.

Acceptance: retained behavior remains equivalent unless a reviewed contract case changes it; all four outcomes match their exact exits and receipts.

### WP2 — Project, source, policy, and observation identity

Author: Kimi. Reviewer: Codex.

- Bind per-file source content, raw and normalized policy, tsconfig/extends and applicable project references, package locks, and source dispositions.
- Define stable finding identity across independent roots without deleting distinct observations.
- Add canonical JSON/SARIF readback and wrong-source/wrong-policy/wrong-config controls.
- Reject duplicate JSON members and normalize relative, nested, absolute, and separator-variant paths without checkout-root leakage.

Acceptance: repeated rooted runs are deterministic, identity mutations fail closed, and unsupported workspace/project cases remain explicit.

### WP3 — Required-command evidence, test authority, and cancellation

Author: Codex. Reviewer: Kimi.

- Add a reviewed structured-command contract while preserving an explicit v0.1 compatibility boundary.
- Capture raw logs and stable test-report evidence with exact counts.
- Reject zero, stale, contradictory, wrong-source, skipped-only, and failed-producer evidence.
- Own deadlines, descendants, cancellation, and partial receipts.

Acceptance: passing, failing, skipped, missing, stale, cancelled, and malicious producer cases retain distinct outcomes. Static scan never inherits ambient test success.

### WP4 — Rule qualification and held-out corpus

Author: Kimi. Reviewer: Codex.

- Freeze positive, negative, and adversarial cases for TSA-B01 through TSA-S01.
- Add focused properties only where they challenge real behavior.
- Qualify each rule change with a before/after dossier and retained observation identities.
- Use independently authored fixtures, deliberate scanner mutations, and held-out projects.

Acceptance: each changed rule has bounded precision/recall examples and mutation controls. No universal semantic claim.

### WP5 — Determinism, scale, and resource ownership

Author: Codex. Reviewer: Kimi.

- Measure cold/warm, serial/parallel, and synthetic large-source workloads.
- Bound memory, time, files, bytes, concurrency, and descendants; retain interrupted runs.
- Prove that cancellation leaves no unowned process or false complete receipt.
- Reproduce working-directory, resource, and intermittent failures with diagnostics.

Acceptance: owner-approved budgets pass on the pinned Linux host, outputs are stable, and resource limits fail closed with actionable evidence.

### WP6 — Reproducible package and independent consumer

Author: Kimi. Reviewer: Codex.

- Qualify `npm pack` contents and an independently built consumer.
- Reproduce archives across unequal roots and bind package/source identities.
- Exercise offline installation, rollback, lock integrity, archive-path validation, and installed CLI behavior.
- Prepare provenance and trusted-publishing procedures without publishing.

Acceptance: the exact archive passes independent consumer behavior and negative controls. Hashes are not signatures or production authority.

### WP7 — Held-out assessment and closure

Author: Codex. Reviewer: Kimi.

- Assess pinned external TypeScript projects outside the authored fixture corpus.
- Re-run all retained gates and reconcile coverage, outcomes, and limitations.
- Produce a consolidated evidence index, final Gantt, and release-candidate assessment.
- Arun decides on publication and production admission separately.

Acceptance: Kimi independently verifies the exact candidate and Arun decides whether to integrate. WP7 does not authorize release.

### WP8 — Dependency and security remediation

Author: Codex. Reviewer: Kimi.

- Review the baseline audit and select minimal dependency corrections without automatic `npm audit fix` rewrites.
- Bind any retrieved package/advisory inputs, hashes, and freshness window before use.
- Scan the source lock and both independently produced package-consumer locks where applicable.
- Retain known-advisory, clean, malformed, stale, missing-input, and contradictory-evidence controls.

Acceptance: a reviewed current scan has no unapproved High or Critical findings, all retained gates pass, and residual limits are explicit. A Pass becomes historical at its recorded freshness cutoff.

## 6. Required gates and evidence

For every TypeScript change, run the relevant formatter, ESLint, compiler, build, tests, and application acceptance commands. Run `eng/qualify-wp0.sh` as the retained baseline until a later package adds a superset gate. Apply TypeScriptAssay to the declared project scope with explicit `domainGlobs` and `boundaryGlobs`; do not imply that unscanned shell or playground files were observed.

Each pull request must include:

- Exact source commit, tree, base, and changed files.
- Commands and exit codes, including expected nonzero cases.
- Test counts and observed source/target coverage.
- Canonical artifacts and their SHA-256 manifest.
- Failures, missing evidence, unsupported cases, and unexecuted checks.
- The requested reviewer and integration status.

Do not convert an unexecuted check into a pass. Do not call compiler success, lint success, a static scan, or a test suite a complete application verification. Keep raw receipts unchanged in additive evidence.

## 7. Release boundary

After WP8, Arun separately decides whether to authorize a consolidated source release, one squashed GitHub push, npm trusted publishing, and production admission. The release candidate must reproduce its package and security evidence on the exact reviewed tree. No work package in this plan grants those permissions by itself.
