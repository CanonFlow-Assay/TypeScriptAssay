# WP5 determinism and resource qualification

WP5 begins at WP4 merge `25d1117acc715b9dfc017747614d36ac92253767`. The assignment is local Forgejo PR #5, comment 473. Kimi reviews the branch. Arun retains integration authority.

## Replay

Use the pinned Linux host, a live systemd user manager with writable cgroup v2 controls, Node 20.20.2, npm 10.8.2, the retained offline cache and ShellCheck. Set `REFCLI`, `WP1_LEGACY_CLI` and `WP2_PRIOR_CLI` to the same separately built producers as WP4. Run `eng/qualify-wp5.sh /absolute/fresh/evidence-directory` from a clean checkout. The gate verifies that the retained scripts, scanner, command owner and package files are unchanged from the merge. It runs `eng/qualify-wp4.sh` intact, including both scoped verifiers and all prior controls. The WP4 cumulative patch still starts at the original WP3 merge. The WP5 review also includes a separate patch from the actual WP4 merge.

The gate writes commands and raw logs, checks nested evidence, runs the host measurements and controls, and verifies the outer SHA-256 manifest before announcing success. Use a fresh external destination. Preserve failed runs. The test projects and compiler outputs are disposable. The committed generator, input counts and per-file source hashes identify them.

For review #113 and subsequent WP5 qualification, also run `node eng/wp5r/qualify.mjs /absolute/fresh/review-directory` against that build as an unprivileged user. Require both gates. This second gate adapts Kimi’s two probes and keeps the retained WP0–WP5 launcher unchanged. It checks the armed and disarmed 128-file runs, a writable pair, both permission orders, a competing JSON create, a replacement SARIF with a competing JSON create, and a partial JSON write. It saves each CLI invocation, output, trace when present, and surviving artifacts. The three readable pairs require strict readback and matching SARIF digests.

## Approved Linux envelope

On 2026-12-14 Arun approved `eng/wp5-limits.json` for this qualification after a pilot and calibration on Linux 7.0.0-44-generic x86_64. The two sizes of TypeScript projects covered 128 and 1,024 files. Across both exercises the slowest observed verification took 6.274 s. The largest measured per-worker values rounded up to 763 MiB aggregate RSS and 39 tasks. The largest project had 1,029 regular input files and 1,489,005 input bytes. Approval applies to the WP5 runner only. Ordinary invocations keep their existing resource defaults.

| Measure                         | Limit per verification                                             |
| ------------------------------- | ------------------------------------------------------------------ |
| Elapsed time and cleanup grace  | 20 s plus 5 s for cleanup                                          |
| Sampled aggregate RSS and tasks | 1,280 MiB and 80 Linux tasks                                       |
| Parallel workers                | 2 in the qualification process                                     |
| Regular input files and bytes   | 1,280 files and 2 MiB per fixture root                             |
| Standard output and error       | 64 KiB combined CLI logs and 1 MiB combined per structured command |
| Receipt and SARIF               | 2 MiB combined                                                     |

The outer transient scope enforces kernel memory and task ceilings for the CLI group with no swap and a runtime backstop. WP3R owns its separate command scopes, deadlines, combined command logs and descendant cleanup. The monitor samples the CLI and owned processes about every 20 ms, follows child PIDs and their exact command cgroups, and sums resident pages and thread counts. RSS can double count shared pages and miss short peaks. It is a sampled stop threshold across groups. The kernel cap on the outer scope alone does not cover sibling command scopes. Input checks run before launch. Artifact sizes are admission checks after exit. A run requires the supervisor result, exit, strict receipt, evidence hashes and cleanup proof. Raw output alone cannot admit a run.

The first pilot refused completion when an empty outer scope remained active with zero tasks. The recorded PIDs were gone. Stopping the exact scope retired it. The runner now inspects surviving scopes, explicitly stops its own empty unit and checks all observed groups and PIDs for absence. A surviving command scope, unproved cleanup, a controller event or an exceeded limit fails qualification. The reason systemd retained the empty unit was not established. Earlier WP4 incidents and their attribution limits are retained in review 104 and the WP3R evidence.

## Measurement and determinism

Cold means the first invocation on a newly generated checkout. Warm repeats the same checkout with prior compiler output. Each invocation starts a new CLI process. No host caches are flushed. The compiler writes to a sibling outside the source tree. A TAP test runs functions compiled from the first and last modules. Serial verification covers both unequal roots, followed by a simultaneous pair. The fixture generator places one expected assertion warning every 64 domain files. Exact scope, source bytes, warning locations, identities and multiplicity are checked.

At a fixed clock, three scans per size must match byte for byte in JSON and SARIF. Five live verifications per size must produce identical SARIF. Each live JSON receipt must read back and be canonical. Fresh run IDs, execution times, TAP durations and the digests that bind these values necessarily vary. The comparison records these differences separately, checks report linkage and test names and compares all remaining data in order. Full original bytes remain in each run directory. A scan with pending tests must be Inconclusive. A completed successful verification must be authoritative.

## Interruption and authority

The compiler and receipt construction run synchronously. The CLI gives pending signals a poll turn before each command launch and after `finish()` has constructed the provisional receipt and SARIF. The cancellation cutoff is the abort-state check immediately after that last poll turn. A cancellation during a command keeps its partial capture. If cancellation is observed through the cutoff after both commands pass, the CLI rebuilds the decision as non-authoritative from the same captures and freshness checks. The controls send real signals on compiler reads and while sorting findings inside `finish()`. Signals after the cutoff, including during output validation, serialization and file writes, are outside this guarantee.

Only an interrupted analysis may add the true-only `decisionInputs.analysisCancelled` marker on an identified current receipt. Readback rejects contradictions, malformed markers and cancelled commands carrying that extra marker. Legacy projection retains a cancellation reason. Existing uninterrupted receipt shapes do not change. Older strict consumers may reject the new interrupted shape.

If a verified project disappears, an Inconclusive receipt with failed freshness can be saved at previously absent external output paths with unchanged existing parent directories. Both files use exclusive creation. An occupied destination or unavailable parent blocks the fallback. The protected control intentionally has no valid receipt and must preserve the producer’s sentinel.

The fallback holds both file descriptors through validation. If creation or writing fails, it rolls back the new names in reverse order. It compares each descriptor’s device and inode with the current directory entry without following symlinks. A missing or replaced name is left alone. Failures return ToolFailure. The two files can be visible at different times. The pair is not crash-atomic, and a final identity check and unlink are separate system calls. This assumes trusted output directories with no adversarial swaps between those calls. Filesystem failures during cleanup can prevent removal.

The remaining controls cover an active test with a detached grandchild, a deadline, a command exceeding the real log cap, an unexpected detached survivor, a reduced 300 MiB RSS threshold with a bounded allocation, file and byte limits, and excess concurrency. No destructive memory exhaustion is required. These are trusted fixtures on a pinned host. Hostile changes to the user manager, deliberate migration into unrelated services, forced machine shutdown and unbounded workloads are outside the evidence. Packaging, security, admission and publication remain separate.
