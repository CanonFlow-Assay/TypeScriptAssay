# WP2 project, source, policy, and observation identity

WP2 starts from the WP1 merge `8d47ec63edd6231362dc8bf456fd8015ab10d4bb`. It preserves the WP1 decision table and exits, the original 46 core tests, 20 WP1 tests, 15 WP0 gate controls, and the additional lifecycle lanes. The package and producer version remain 0.1.1.

## Versioned contract

The default producer writes `ts-assay-receipt/0.3` with `ts-assay-identity/0.1`. The identity contains:

- Per-file normalized path, SHA-256, byte length, and `analyzed`, `unloaded`, `excluded`, `generated`, `symlink`, or `unsupported` disposition.
- A candidate digest over selected source path/digest pairs and a separate digest over the complete recorded source inventory.
- Exact raw policy text, raw-byte digest, normalized policy meaning, and normalized-policy digest.
- Nearest applicable npm lockfiles and primary-lock selection.
- Direct project-reference configuration paths and bytes, workspace-manifest identity, and portable effective compiler options.
- Explicit identity gaps, completeness, and a binding digest over identity, candidate, policy, project configuration, and package-lock facts.

v0.1 and v0.2 readers retain their historical shapes. Explicit `--compat v0.1` output omits v0.3 identity and uses the original SARIF projection and digest. No v0.1 field is silently reassigned the v0.3 digest algorithm. The v0.3 source and portable compiler-option algorithms apply only to v0.3.

Duplicate JSON members, including escaped spellings, are rejected in receipts, policies, project configuration, lockfiles, and workspace package manifests. Readback reconstructs normalized policy and SARIF, reconciles source/scope roles, checks all digests and completeness relationships, and rejects wrong-source, wrong-policy, wrong-config, wrong-lock, and wrong-observation mutations.

## Portable paths and findings

Source and diagnostic paths use normalized relative POSIX spelling with resolved `.` and `..` components. Absolute target, nested working-directory, and dot-dot invocation forms must not expose checkout roots in JSON or SARIF. Configuration and lock paths may use portable `../` spelling when the applicable input is above the policy root.

Finding fingerprints retain the existing rule/path/line/column/message algorithm. Equal observations therefore keep their identities across independent roots; distinct findings are not collapsed merely because a root path differs.

TypeScript's parsed `configFilePath` caused the two genuine WP0 fixtures to produce different effective-options digests across roots. WP2 removes that machine-specific field from the effective-options projection and converts path-valued options to portable form. Exact root and extended configuration bytes remain separately bound.

## Freshness and unsupported cases

Verification rechecks source inventory and bytes, policy bytes, configuration-chain bytes, direct-reference bytes, lockfiles, and workspace manifests after required commands. A change is stale evidence and cannot authorize verification. This is stable before/after observation, not a defense against transient changes restored between snapshots or a hostile writer consistently replacing all evidence.

Generated files require explicit `generatedGlobs`. Symlinks are not followed. Unsupported source extensions and npm/yarn/pnpm workspace expansion produce explicit identity gaps. Unloaded selected files are Inconclusive coverage, not ToolFailure. Only direct project-reference declarations are bound; recursive monorepo configuration closure remains unqualified.

## Qualification

From a clean committed checkout with Node 20.20.2, npm 10.8.2, TypeScript 5.7.3, the locked offline cache, and ShellCheck:

```sh
WP1_LEGACY_CLI=/absolute/approved-wp1/dist/src/cli.js \
WP2_PRIOR_CLI=/absolute/reviewed-b12c92f/dist/src/cli.js \
  eng/qualify-wp2.sh /absolute/fresh/wp2-evidence-directory
```

The superset gate runs WP0 and all 15 controls, WP1 with an independent-root reference CLI, 13 WP2 behavior tests, the actual installed-package lifecycle with its failing acceptance and 25 negative controls, unequal-root JSON/SARIF replay, strict identity mutations, and candidate/reference self-verification on all 17 declared WP2 files. It also runs Codex's nine retained controls: `heldout.py`, `portability.py`, `compat.py`, `followups.py`, `binding.py`, `diagnostics.py`, `glob-branches.py`, `diagnostic-paths.py`, and `task-bases.py`. The genuine WP1 CLI and reviewed b12c92f CLI are mandatory for independent compatibility and prior-diagnostic comparisons. The mixed harnesses cover original identity cases plus parent manifests, excluded sources, nearer policies, comma/range/nested globs, revision/toolchain bindings, malformed-lock failure artifacts, and punctuation-containing roots.

Static scans and SARIF must be byte-identical across roots. Verification receipts must agree semantically; their actual required-command output digests may differ when test logs contain timing data. The WP1 scope retains exactly 16 warnings in its original policy/test locations, and the WP2 scope retains exactly six inherited assertions in `canonical.ts` and `policy.ts`. The gate creates and verifies a SHA-256 manifest before reporting success. shfmt remains unavailable and is not claimed as executed.

## Review remediation

Codex review #96 reproduced nine findings at `b12c92f`. The correction protects selected shrinkwrap/parent locks and direct-reference configs as artifact inputs, re-resolves configuration selection after commands, detects ancestor workspace declarations and static-prefix directory links, validates direct-reference JSON members, binds scope roles and command inventories, normalizes quoted ancestor/sibling diagnostics, restores genuine WP1 digest algorithms and current legacy Inconclusive readback, and removes all new assertion sites before restoring the strict warning guard. All three unchanged review harnesses moved from failing to passing before their permanent inclusion in the gate.

Codex review #97 added six findings at `7372df4`. The correction protects workspace manifests and every source disposition, re-resolves policy selection from the original invocation target, checks each brace-expanded traversal root before descending, binds candidate revision and the full runtime toolchain, separates lock path discovery from content parsing for safe failure receipts, and normalizes complete quoted paths containing apostrophes. Followups moved from 2/8 to 8/8, all binding mutations were rejected, and punctuation-containing rooted outputs became byte-identical. These three additional harnesses are also permanent gate requirements.

Codex review #98 retained numeric-range and mixed-branch glob failures plus a quote-boundary diagnostic failure at `2ca4076`. Scope resolution now uses fast-glob's generated tasks as the single expansion model, checks every task base for linked components, and processes safe branches independently. All four equivalent forms retain the same safe files and blocking fingerprint. Known configuration/reference paths are replaced exactly before generic diagnostic normalization, making `Buyers' and Sellers' Portal` outputs byte-identical to the plain control. Both final harnesses are permanent gate requirements.

Codex review #99 found shared-base and escaped-literal symlink cases at `9dc0124`. Scope resolution now regenerates traversal tasks for every expanded positive pattern, walks each full literal base without interpreting it as another glob, and rechecks matched path components before admission. All eight task-base controls retain safe files and explicit symlink gaps without linked descendants. The earlier four blocked forms retain their Fail verdict and fingerprint. `task-bases.py` is the ninth permanent review harness.

WP2 retains the WP3 command/test-authority, rule-qualification, scale, package-reproducibility, dependency-remediation, and publication boundaries. The historical 12 npm audit observations are not a fresh security result. WP2 does not authorize GitHub activity, npm publication, production admission, or a compliance claim.
