# WP8 offline verification policy for review

**Security remains Inconclusive.** Kimi reviews this proposal under [assignment #542](http://localhost:3000/arun/TypeScriptAssay/pulls/9#issuecomment-542).
Arun controls retrieval, remediation and integration. This checkpoint authorizes none of them.

Read the [dependency inventory](WP8_DEPENDENCY_INVENTORY.md) and [input identities and controls](WP8_INPUTS.json) together.
The JSON file records the proposed limits, expected exits and SHA-256 digests.
A null database candidate means we still need a fresh input.

## 1. Approve the input route

Reuse the Linux AMD64 binaries from the local SecurityAssay bundle.
Syft 1.55.0 produces the software bill of materials.
Grype 0.121.0 compares it with a schema 6 database.
The archive, binary and configuration hashes match the recorded SecurityAssay pins.
The local database build time is `2026-11-15T06:19:39Z`. Keep it as expired evidence only.
No scanner ran during inventory.

Prefer an owner-supplied offline bundle with verified origin and checksums.
Alternatively, Arun can authorize a bounded retrieval after Kimi reviews the proposal.

1. Read the official Grype schema 6 listing from `https://grype.anchore.io/databases/v6/latest.json` once.
2. Allow one listed database archive from that same HTTPS host under `/databases/v6/`.
   Require a matching SHA-256 value in the listing.
   Refuse redirects, credentials, uploads and all other hosts.
   Limit the listing to 2 MiB and the archive to 2 GiB.
3. Preserve the raw listing, URL, response headers, retrieval times, byte counts and digests.
   Record signature status separately. A checksum from the same origin cannot authenticate a publisher independently.
4. Inspect the archive in isolation. Reject links, traversal, duplicate paths and unexpected files.
   Limit extraction to 6 GiB in a fresh directory. Preserve existing caches.
5. Bind the exact schema version, build time, source, import metadata and every database file digest.
   Record the immutable execution image digest, tool versions and configuration hashes.
   Require independent review of those bytes before use.
   Stop on missing metadata, unsupported formats or conflicting identities.

This route excludes registry downloads, live audits, GitHub and package changes.
Obtain separate authorization for any missing dependency inputs after the baseline scans.

## 2. Enforce freshness and isolation

Use trusted UTC time. Record the database build time and the cutoff exactly 86,400 seconds later.
Check freshness before and after every control and scan, including the final decision.
Require `built <= observed < cutoff`. Reject backward clock movement and future builds.
Never use the download time as the build time.
The pinned Grype configuration disables its age check. The independent time check is mandatory.
Expiry stops the run. Retain partial outputs and mark security Inconclusive.
A replacement database requires new control runs and scans for every graph.

Run one scanner at a time under a pinned local image with pulling disabled.
Use a non-root identity, a read-only root, no capabilities and no privilege escalation.
Deny networking. Exclude host sockets, credentials, home directories and unrelated files.
Use an explicit environment with updates and external sources disabled.
Mount only verified tools, configuration, database and current inputs as read-only files.
Use private temporary storage and a separate empty output directory.
Never execute package code during scanning.

| Resource                     | Per invocation                                                  |
| ---------------------------- | --------------------------------------------------------------- |
| Processor and memory         | Two CPUs, 4,096 MiB, no swap.                                   |
| Tasks and wall time          | 128 tasks, 180 seconds.                                         |
| Temporary storage and output | 256 MiB temporary storage, 128 MiB total output.                |
| Cleanup                      | Remove the exact scope and all descendants within five seconds. |

Test isolation before execution. Stop if isolation fails.
Terminate the entire scope on timeout, cancellation or overflow. Preserve partial logs.
Check all input hashes again. Reject unproven cleanup and altered inputs.

## 3. Establish control behavior before scanning candidates

Use the exact control files in the evidence archive. The JSON list specifies all 17 cases.
Run the real producers for the known and clean controls.
Use the same validation path for every candidate.
Keep native exits distinct from the decision exits below.

| Case                                              | Required observation                                                                                                                  | Decision              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Known advisory                                    | The two-dependency lock includes `js-yaml@4.3.1`. Require `GHSA-2883-xcg3-v3hh` or a reviewed equivalent identifier at High severity. | Fail, exit 1.         |
| Clean                                             | The pinned `is-number@7.0.0` lock yields one dependency, complete coverage and zero matches.                                          | Pass, exit 0.         |
| Missing input or unsupported coverage             | Preserve the missing evidence. Refuse authority.                                                                                      | Inconclusive, exit 2. |
| Expired or future database                        | Reject the stale decision.                                                                                                            | Inconclusive, exit 2. |
| Malformed, duplicate or contradictory data        | Reject before acceptance, including wrong identities and ignored matches.                                                             | ToolFailure, exit 3.  |
| Failed launch, cancellation or incomplete cleanup | Retain the error and partial receipt.                                                                                                 | ToolFailure, exit 3.  |

Request unfiltered JSON without a scanner severity threshold.
Expect native exit 0 on both successful scans, including the known advisory.
Reject any mismatch between native status and report content.
A changed advisory or unexpected clean-control finding requires review. Never silently replace a control.
Do not scan candidates until every control matches its expectation.

## 4. Reconcile every scan

Scan the unchanged baseline before proposing repairs.
Use separate fresh directories for the source lock and both independently generated package-consumer locks.
Repeat for the corrected candidate. Retain the lifecycle, rollback and reinstall locks separately.
Bind each lock to its archive, vendor integrity, install record and source tree.
Compare the installed package inventory with its lock.
The local package and project root require explicit first-party identities.
Keep them outside third-party matching. Keep development dependencies in the source scan.

Reconcile each registry occurrence by location, name, version, origin and integrity.
Preserve nested copies and the two `fastq` versions when present.
Reject unexplained additions, omissions or duplicates.
Compare Syft JSON with the lock and Grype input.
Check all returned artifact identifiers, database identity, tool versions and ignored matches.
Require nonempty inventory coverage even when the finding list is empty.

Retain raw bytes, command arguments, times, exits, input digests, policy and process records.
Reject duplicate JSON members, stale reports, truncation, conflicting results and mismatched source identities.
Bind the decision to all three scans and the same database and policy hashes.

Apply the following precedence to the decision.

1. ToolFailure, exit 3. A producer or integrity check failed.
2. Fail, exit 1. A valid current scan found an unapproved High or Critical dependency.
3. Inconclusive, exit 2. Required coverage, severity or current evidence is missing.
4. Pass, exit 0. Every required scan and control completed with no unapproved blocking findings.

Expired reports carry no current decision. Preserve all findings when another condition takes precedence.
Record every lesser finding and its disposition. This proposal grants no exceptions.

## 5. Remediate only after authorization

Reconcile each historical entry with its current dependency path and advisory identifiers.
Document every retained, resolved, disputed or unassessed entry.
Propose the smallest compatible version changes. Record registry origins, checksums and before/after graphs.
Obtain Arun’s approval for the exact changes. Avoid automatic dependency rewrites.

Run every WP0–WP7 gate again at the corrected head.
Preserve 146 distinct tests, 51 observations, 15 killed mutations and 17 rejected counterfeits.
Reproduce both packages, installation, rollback, reinstall and archived receipt readback.
Explain changed digests. Repeat all three WP7 projects across unequal roots.
Preserve 40 files and 84 named tests. Expect two scoped Pass results and the STEAssay Fail with 57 findings.

Submit the exact tree, raw receipts, verified manifests and patch to Kimi.
Leave the pull request open for Arun.
Credential rotation, publication and production admission require separate decisions.
