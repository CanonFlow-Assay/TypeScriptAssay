# WP1 decision and readback contract

> WP2 retains this decision and compatibility contract. The current producer defaults to v0.3 with the additive identity evidence in [WP2 identity](WP2_IDENTITY.md); v0.1 and v0.2 remain readable.

The baseline is the WP0 merge `9e585c0170bc5dae1c8cbcd2734edbb4212f8b23`. WP1 changes verdict composition, exits, producer version reporting and receipt readback. The package version stays at 0.1.1.

## Decision table

Apply the first applicable row. Retain every observation, including blocking findings, command outcomes, missing evidence and diagnostics from the lower rows.

| Priority | Evidence                                                                                               | Verdict      | Default exit | Explicit v0.1 exit |
| -------- | ------------------------------------------------------------------------------------------------------ | ------------ | ------------ | ------------------ |
| 1        | Malformed or contradictory evidence, failed analyzer or project load, failed launch or broken producer | ToolFailure  | 3            | 2                  |
| 2        | A new blocking finding or an executed required command failed                                          | Fail         | 1            | 1                  |
| 3        | Empty or incomplete scope, stale inputs, missing verification lock, or unexecuted required evidence    | Inconclusive | 2            | 2                  |
| 4        | All requested evidence complete and successful                                                         | Pass         | 0            | 0                  |

A failed command takes precedence over a missing lock. A tool failure takes precedence over both. A stale input invalidates authorization even when the original observations include known failures. A static scan cannot grant authority. A verify request with no required command is incomplete. The existing trusted shell command adapter and its evidence limits remain in place. A command exit does not establish a named test count.

## Compatibility

The default producer writes `ts-assay-receipt/0.2`. It retains the WP0 fields and adds `decisionInputs` with the expected commands, input freshness and tool failures. The checker recomputes the verdict from this evidence. Select `--compat v0.1` for the WP0 wire shape and shared exit 2. Both outputs use the current producer version and the decision table above. The compatibility option does not restore bugs in precedence.

The four original fixtures under `tests/fixtures/wp1/` cover the old producer's four outcomes. They come from the merge checkout with a fixed clock. The missing-target message uses a portable path. Keep the original historical M1 example readable even though it predates project-configuration evidence. Reading historical data never grants fresh authority.

The two additional WP0 fixtures cover review #92. The locked receipt from Kimi’s reproduction records TS2688, a blocking TSA-B02 finding and a passing command. The original 0.1.0 producer assigned ToolFailure before considering findings. Readback checks the ordered analyzer diagnostics against that error. Replacing only the verdict with Fail must produce an invalid-receipt diagnostic on stderr and no recorded verdict on stdout. The genuine receipt and the rejected mutation both exit 3 by default.

The same WP0 producer could override an analyzer failure with Inconclusive when verifying without a lockfile. The second fixture preserves this historical exception and its exact missing-lock reason. It remains readable with exit 2. Neither fixture can authorize verification.

## Reading a receipt

Use `node dist/src/cli.js read receipt.json` after building. The input schema selects the decoder. The process returns the recorded verdict's current exit code. Append `--compat v0.1` for the old mapping. Missing files, invalid UTF-8, duplicate JSON members (including escaped spellings), malformed or contradictory evidence, unsupported schemas and failed integrity checks produce ToolFailure. The reader never runs a recorded command. Its summary reports `recordedAuthoritative`, `projectConfigRecorded` and `complianceClaim: false`.

The decoder checks closed record shapes, supported producer and catalog versions, scope membership, command rows and exits, finding fingerprints, the finding-set digest, and the digest of the reconstructed SARIF. It reconciles the v0.2 command inventory, verdict, authority and decision diagnostics. The TypeScript lifecycle consumer uses the same decoder and checks the actual SARIF companion. Package metadata supplies the CLI, doctor, receipt and SARIF driver version.

The reader supports the retained 0.1.0 producer fixtures and the current 0.1.1 projection. Historical evidence lacks the full command inventory and freshness flag. Only the recorded relationships can be checked. For example, the old producer could report Inconclusive for a missing lock even when a command failed. Reading an archive preserves that observation. New evaluations retain the failure under both output options.

Readback checks internal consistency. It cannot establish provenance, reproduce external source or command bytes, or grant fresh verification. The existing trusted command adapter, project identity and policy profiles remain in place. The `doctor` readiness check and `explain` lookup do not issue verdicts.

## Offline qualification

Use a clean commit with Node 20.20.2, npm 10.8.2, the locked offline cache and ShellCheck available. Choose a fresh output directory outside the checkout.

```sh
eng/qualify-wp1.sh /tmp/typescriptassay-wp1-evidence
```

The gate runs WP0 in explicit v0.1 mode, including the original 46 core, 14 reservation, 3 playground and 13 lifecycle tests, the unchanged receipt/TAP validator and all 15 controls. The separate WP1 lane requires 20 tests, including a 64-case decision matrix. It checks fixed-clock byte equality, both wire formats, exact exits, readback, producer versions and the actual SARIF files.

The original self-check still uses the root policy. For the additional 13-file scope, the gate stages the committed tree with `eng/wp1.tsassay.json` as `.tsassay.json` and compares the staged inputs against the checkout. Its required commands run typechecking and the WP1 tests. Existing assertions in the policy loader and original tests remain visible as TSA-B03 warnings. Set `WP1_REFERENCE_CLI` to an absolute built TypeScriptAssay CLI path to run an additional independent doctor and verify on those same inputs. Inspect `commands.tsv` and verify `manifest.sha256` from inside the output directory.

WP2 source and policy identity, WP3 command and test authority, dependency remediation, publication and production admission remain separate work.
