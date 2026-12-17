# WP0 baseline and acceptance record

## Scope

WP0 freezes current behavior and the production-oriented uplift plan. It changes no analyzer, rule, receipt schema, CLI argument, verdict, or runtime decision. The only source edit is Prettier formatting in the two configuration-firewall files that failed the untouched baseline. The complete module sequence and review ownership are in [TypeScriptAssay production handoff](TYPESCRIPTASSAY_PRODUCTION_HANDOFF.md).

The untouched baseline was measured at commit `3a2441acf429db805efc853adfc8aa9489022157`, tree `bb1458824ef80fc0af8b16952aaec52137d77ff3`. The WP0 review head has a separate identity because it adds documentation, a qualification script, self-analysis policy, and formatting corrections.

## Untouched observed results

| Gate                      | Required result                            | Observed result                                                                                    |
| ------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Runtime                   | Node 20.20.2, npm 10.8.2, TypeScript 5.7.3 | Exact versions observed                                                                            |
| Format                    | Exit 0                                     | Exit 1; `playground/configuration-firewall/firewall.test.mjs` and `firewall.ts` require formatting |
| ESLint                    | Exit 0                                     | Exit 0                                                                                             |
| Typecheck                 | Exit 0                                     | Exit 0                                                                                             |
| Core tests                | Complete existing suite                    | 46 passed, zero failed, zero cancelled; includes installed-package consumer                        |
| Reservation tests         | Complete existing suite                    | 14 passed, zero failed                                                                             |
| Playground workflow tests | Complete existing suite                    | Three passed, zero failed                                                                          |
| Lifecycle adapter tests   | Complete existing suite                    | 13 passed, zero failed                                                                             |
| Build                     | Exit 0                                     | Exit 0                                                                                             |
| Clean doctor              | Exit 0                                     | Exit 0                                                                                             |
| Clean scan                | Inconclusive, exit 2                       | Inconclusive, exit 2; required command not run                                                     |
| Clean verify              | Pass, exit 0                               | Pass, exit 0                                                                                       |
| Violating scan            | Fail, exit 1                               | Fail, exit 1; expected TSA-B02 finding                                                             |
| Online npm audit          | Retain baseline, no automatic repair       | Exit 1; 12 vulnerabilities: two low, seven moderate, two high, one critical                        |

The audit observation belongs to its recorded execution time and registry response. It does not establish a later current-security result. WP8 owns reviewed dependency remediation and fresh security evidence.

## Retained acceptance cases

The qualification script requires:

1. Exact pinned Node, npm, and TypeScript versions.
2. Clean tracked source before and after qualification.
3. Locked offline dependency installation with install scripts disabled.
4. Formatting, `git diff --check`, ESLint, typechecking, and build success.
5. Exactly 46 core, 14 reservation, three playground workflow, and 13 lifecycle passing tests for this WP0 baseline, with zero failed, cancelled, skipped, or TODO tests. The validator compares complete TAP summary sequences and rejects missing, duplicate, malformed, and prefix-confused counts.
6. Clean `doctor` exit 0, `scan` Inconclusive/exit 2, and `verify` Pass/exit 0.
7. Violating `scan` Fail/exit 1 with TSA-B02 retained.
8. Byte-identical JSON and SARIF from two controlled-clock clean scans.
9. Semantic validation of verdict, authority, mode, scope, required-command status, findings, and SARIF for every retained CLI receipt. Exit codes and JSON parsing alone are insufficient.
10. Root `doctor` and self-`verify` Pass for the declared functional-core scope.
11. Successful manifest creation and verification before the success marker or message. Earlier failure status and partial logs remain retained.
12. The separate gate-control matrix must pass its unchanged case and reject every corrupted case.

Later work packages may add a superset gate. They must not silently reduce the WP0 acceptance cases or change expected counts to hide a lost test target. A deliberate test-count change requires a reviewed superset contract that retains the original cases.

## Replay

From a clean checkout of the candidate, with the pinned Node/bin directory first in `PATH`, run:

```bash
output="artifacts/wp0/$(git rev-parse HEAD)-$(date -u +%Y%m%dT%H%M%SZ)"
eng/qualify-wp0.sh "$output"
(
  cd "$output"
  sha256sum -c manifest.sha256
)
```

The output directory must be new. It may be under ignored `artifacts/` or outside the checkout. Expected nonzero results are explicit in `commands.tsv`. A failing gate stops the script and retains its logs and manifest. The gate creates and verifies `manifest.sha256` before writing `result.txt` or announcing success.

Run the independent gate mutations against that successful output. The control output must be new and outside the checkout:

```bash
node eng/test-wp0-gate.mjs "$PWD" "$output" "/tmp/ts-assay-wp0-controls-$(git rev-parse HEAD)"
```

The matrix requires one unchanged pass and fourteen nonzero rejections: wrong exit, invalid JSON, ToolFailure substituted for both Inconclusive scans, 30 workflow passes, missing and duplicate summaries, displaced pass and fail summaries, a missing second stream with orphaned totals, wrong clean-verify verdict, wrong self scope, missing violating finding, manifest creation failure, and manifest verification failure. The three stream mutations also fail the standalone validator. No negative case may leave `result.txt`. The doubles substitute recorded producer outputs; these controls qualify the gate, not the application.

ShellCheck 0.11.0 is available through the pinned local BashAssay toolchain at `/home/arun/Developer/CanonFlow-Assay/BashAssay/artifacts/toolchain/bin/shellcheck`. The gate uses ShellCheck from `PATH` or that local fallback and records the selected executable. The final qualification executes ShellCheck with Bash as the explicit shell dialect. shfmt remains unavailable; its unexecuted check is not reported as a pass.

## Self-analysis scope

The root `.tsassay.json` declares `src/model.ts` as the functional domain. It classifies `src/canonical.ts` as a serialization/hash adapter because it imports Node crypto and sorts an owned key list. It classifies `src/catalog.ts` as a catalogue/composition adapter because it calls the canonicalization/hash adapter. It does not relabel the process, filesystem, Compiler API, and CLI adapters as validated external boundaries. Their qualification belongs to later work packages. The receipt's scanned-path list is authoritative for the observed scope.

The first WP0 gate returned Fail with three findings in `canonical.ts`: TSA-E01 for Node crypto, TSA-I02 for the owned sort, and TSA-B03 for the object-record assertion. A targeted replay then retained the assertion warning and identified TSA-E02 where the catalogue domain imported the canonicalization adapter. The final policy keeps only the pure model in the domain and sets only `assertions` to `allow-with-receipt`. The TSA-B03 observation remains visible as a warning; non-null assertions and directives remain forbidden. Both failed receipts are retained in the review evidence.

Self-verification executes the pinned typecheck, core, playground, and lifecycle commands. Its Pass covers only the declared static scope and those executed commands.

## Authority boundaries

- Typechecking and Compiler API analysis do not prove business correctness or runtime completeness.
- The 46 core tests establish their exercised examples, including the local package consumer, not universal rule precision or recall.
- The reservation, playground, and lifecycle tests are separate evidence lanes and are not interchangeable with the core count.
- WP0 retains the package/CLI version mismatch and shared Inconclusive/ToolFailure exit as documented limitations for WP1.
- Required commands remain trusted shell strings at this baseline. No hostile-command sandbox or complete descendant ownership is claimed.
- No cross-root identity, independent held-out rule corpus, scale budget, cancellation envelope, reproducible release archive, or fresh remediated security result is qualified in WP0.
- WP0 does not authorize GitHub activity, npm publication, dependency updates, a release tag, or a production claim.

## Review remediation

Codex review #86 independently passed the real replay but requested changes after three gate-only controls returned false success. WP0-01 replaced both clean scans with a genuine ToolFailure/2 receipt; WP0-02 replaced three workflow passes with 30; WP0-03 injected hash exit 74. The original evidence also contained an RTK-truncated patch and attributed Kimi's commits to Codex.

The remediation adds semantic receipt/SARIF checks, exact per-stream TAP validation, manifest creation and verification enforcement, and executable gate controls. Review #88 confirmed the real replay but found three cross-stream false successes: displaced pass and fail summaries and workflow totals without a second stream. The parser now splits at anchored TAP version headers, requires the exact stream count, and validates one plan, numbered results, subtests, and one complete summary per stream. It rejects plans and summaries outside streams. The expanded 15-case matrix retains all three reproductions.

Review #88 also located ShellCheck 0.11.0 in BashAssay and observed SC2129. The gate now selects PATH or local BashAssay ShellCheck explicitly. Grouping the command-record writes under one redirection resolves SC2129 without suppression.

The evidence retains Codex's reviews and the remediation trials. The replacement evidence uses raw `rtk bypass git diff --binary` output and checks that applying the patch to the base reproduces the review-head tree. Branch commits use Kimi's Git identity.

## Review and next work

Codex reviews the complete WP0 diff and independently replays the gate. Arun owns integration. After integration, Codex starts WP1 from the exact merge commit and implements only the receipt, verdict, version, and compatibility domain described in the handoff plan.
