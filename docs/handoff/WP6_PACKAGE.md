# WP6 reproducible package and independent consumer

WP6 starts at WP5 merge `82d8134eb9837a4bada70323ad9da46dceb4ddd3`. Kimi authors the package and Codex independently reviews it. Arun retains integration and release authority.

## Replay

Use the pinned Linux host, Node 20.20.2, npm 10.8.2, the retained offline npm cache, writable systemd user cgroups, and the WP4 reference CLIs. From a clean committed checkout, run:

```sh
eng/qualify-wp6.sh /absolute/fresh/evidence-directory
```

The outer gate runs the unchanged WP5 superset, all eight WP5R focused cases, the WP6 package adapter, strict evidence reconciliation, and a full-index binary-patch reconstruction. It refuses product, dependency, workflow, fixture, test, and retained qualification changes outside the WP6 scope. Raw commands, exits, logs, package archives, installed receipts, and a SHA-256 manifest are retained.

## Package identity and archive admission

Two clean, unequal checkout roots build and pack the exact candidate. The gate requires byte-identical compressed archives and matching normalized member inventories. It retains both archives separately. Any future raw archive difference must be retained and reconciled rather than hidden by normalization.

`eng/wp6-archive.mjs` validates gzip/tar structure before extraction. It accepts only canonical `package/` regular files and explicit directories. It rejects absolute or parent paths, backslashes, empty or current-directory segments, duplicate or colliding members, file/directory conflicts, symbolic and hard links, special entries, malformed checksums, truncation, missing terminators, and trailing bytes. Extraction requires a fresh destination. Cleanup starts only after this invocation successfully creates and opens that directory, and only while its entry still matches the open descriptor's device and inode. A create collision or replacement directory is preserved; an owned directory is removed after a write failure. The check and unlink are not atomic against an adversarial directory writer.

The qualification parser supports the candidate's tar format and per-entry PAX headers. It rejects global PAX and GNU long-name extensions rather than claiming support. Its limits are 64 MiB of decompressed archive data and 4,096 entries. These are qualification-adapter limits, not new product defaults or a hostile-archive sandbox.

## Installed consumer and rollback

The existing `eng/try-lifecycle.mjs` executes the exact candidate archive in an independently copied application. It retains the original requirements, a real failing acceptance change, its repair, controlled probes, and 25 negative controls. No production provider is contacted.

The separate WP6 consumer executes `node_modules/.bin/ts-assay` directly for `--version`, `doctor`, `scan`, `verify`, and receipt readback. Forward installation, rollback, and forward reinstall each bind the exact vendor archive consumed by npm, its SHA-256 and SHA-512 integrity, normalized archive members, observed installed bytes and modes, retained lock bytes, producer source, and immutable consumer-template identity. The bin mapping and execute permission are checked throughout. Npm's observed mode adjustment on the pinned host is explicit: ordinary 0644 package members become 0664, and the CLI target becomes 0775 after the execute bits are added. Repeated versions must restore identical installed payloads, locks, and fixed-clock scan JSON/SARIF. Live verification command identities and timings remain fresh.

The forward fixture is a local `0.1.2` package derived from the reviewed tree by changing only `package.json` and `package-lock.json`. It exists only to make forward and rollback stages distinguishable. It is not a release candidate. The exact candidate remains `0.1.1` and is independently qualified by the real lifecycle.

The installation adapter checks the expected vendor archive and current lock immediately before invoking npm, recomputes the resulting lock's package version and SHA-512 integrity, and compares every installed package member with that same vendor archive. Negative controls cover a wrong archive digest, a changed vendor copy, missing and malformed archives, a changed lock, an unusable installed executable, modified installed bytes, and a native `npm ci` stale-lock rejection. The native control requires offline `npm ci` and the exact 0.1.2-versus-0.1.1 package mismatch, not an unrelated permission error. Rejected controls preserve the last verified consumer. These are trusted local lifecycle controls, not protection against an adversarial package manager or output directory.

Evidence validation independently fixes the expected 55-command inventory, verbs, arguments and exits, requires every raw log, and reconciles stage-specific stdout. Every producer clone, build and pack is bound to its distinct root and pack destination. It recomputes stage bindings from retained locks and installed inventories, requires exact one-to-one archive/installed membership, and compares raw receipt and SARIF identities against the immutable consumer source, policy and configuration. It verifies the current Git tree, independent producer pack records, raw lifecycle completion, all 25 unique expected lifecycle controls and their outcomes, and the complete logged receipt projections against genuine archive-backed readbacks. It extracts each stage's exact archive into a temporary consumer and performs eight genuine producer-matching receipt readbacks.

The qualification runs Codex's unchanged-evidence control and requires all twelve counterfeit-evidence mutations to be rejected: invalid receipt bytes, wrong stage archive, forged installed identities, missing test logs, duplicate commands, a self-approved wrong exit, a genuine receipt from different source, a missing CLI hidden by a duplicate member, verification replaced by the version command, one archive reused as two builds, an incorrect Git tree, and an incomplete lifecycle. Recorded absolute output paths are normalized only at their retained `/wp6/rollback/<stage>/` evidence suffix so copied evidence remains portable. A manifest alone is not semantic evidence.

## Provenance and trusted-publishing preparation

No release is authorized by WP6. A later release candidate must be built from the exact reviewed consolidated commit, reproduce the package evidence, complete WP7 assessment and WP8 security remediation, and rotate every credential reported exposed during WP5 review.

If Arun separately authorizes publication, use one consolidated GitHub release commit under the estate's single-commit policy. Configure a protected GitHub Actions environment and npm trusted publishing for the exact repository, workflow, environment, and package name. The workflow should check out the reviewed commit, verify its expected tree, install only locked dependencies, rebuild and compare the package to the reviewed archive, and run `npm publish --provenance` through the trusted-publishing identity. Do not use a long-lived npm token in the workflow. Keep the archive digest, source tree, workflow identity, and npm provenance response as separate evidence. A hash is not a signature; successful trusted publishing is not production admission.

## Evidence boundary

WP6 establishes the observed package and consumer behavior on the pinned host and local fixtures. It does not establish dependency security, universal npm reproducibility, registry availability, application correctness beyond the executed cases, production readiness, or publication authority. Credential rotation remains outstanding before any release.
