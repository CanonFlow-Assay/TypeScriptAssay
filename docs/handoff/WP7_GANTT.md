# TypeScriptAssay Gantt and evidence index

This index records the integration sequence on local Forgejo. Each merge depends on the preceding row. The WP7 pull request binds the final candidate commit and tree to its evidence archive.

| Work                           | Author | Reviewer | 13 Dec. 2026 | 14 Dec. 2026 | Record                                                                                            |
| ------------------------------ | ------ | -------- | ------------ | ------------ | ------------------------------------------------------------------------------------------------- |
| WP0 baseline                   | Kimi   | Codex    | Merged       |              | [#1](http://localhost:3000/arun/TypeScriptAssay/pulls/1) `9e585c0`.                               |
| WP1 receipts                   | Codex  | Kimi     | Merged       |              | [#2](http://localhost:3000/arun/TypeScriptAssay/pulls/2) `8d47ec6`.                               |
| WP2 identity                   | Kimi   | Codex    | Merged       |              | [#3](http://localhost:3000/arun/TypeScriptAssay/pulls/3) `059cbf4`.                               |
| WP3 test authority             | Codex  | Kimi     | Merged       |              | [#4](http://localhost:3000/arun/TypeScriptAssay/pulls/4) `342f0df`.                               |
| WP3R cleanup                   | Codex  | Kimi     |              | Merged       | [#6](http://localhost:3000/arun/TypeScriptAssay/pulls/6) `dd2ed8c`.                               |
| WP4 rules                      | Kimi   | Codex    |              | Merged       | [#5](http://localhost:3000/arun/TypeScriptAssay/pulls/5) `25d1117`.                               |
| WP5 resources and cancellation | Codex  | Kimi     |              | Merged       | [#7](http://localhost:3000/arun/TypeScriptAssay/pulls/7) `82d8134`.                               |
| WP6 package consumer           | Kimi   | Codex    |              | Merged       | [#8](http://localhost:3000/arun/TypeScriptAssay/pulls/8) `5165f49`.                               |
| WP7 held-out assessment        | Codex  | Kimi     |              | In review    | [Candidate assessment](WP7_PRODUCTION_ASSESSMENT.md).                                             |
| WP8 security                   | Codex  | Kimi     |              | Pending      | [Security scope](TYPESCRIPTASSAY_PRODUCTION_HANDOFF.md#wp8--dependency-and-security-remediation). |
| Release decisions              | Arun   |          |              | Blocked      | Security, credential rotation and separate approvals remain open.                                 |

## How to check the evidence

Use the pinned environment in the [assessment](WP7_PRODUCTION_ASSESSMENT.md#reproduction). Run the retained gate from a clean checkout. Set `GATE` to a new external directory. Use paths to the reviewed CLI builds recorded in the evidence.

```sh
export REFCLI WP1_LEGACY_CLI WP2_PRIOR_CLI
eng/qualify-wp6.sh "$GATE"
(cd "$GATE" && sha256sum --quiet --check manifest.sha256)
```

The table gives the expected exits per nested command ledger. A counted command can require a nonzero exit. The levels overlap. Do not add their tests or payload totals.

| Scope                                    | Commands | Gate directory            | Decision evidence                                                   |
| ---------------------------------------- | -------: | ------------------------- | ------------------------------------------------------------------- |
| [WP0](WP0_BASELINE.md)                   |       27 | `wp5/wp4/wp3/wp2/wp1/wp0` | Baseline receipts and tests.                                        |
| [WP1](WP1_RECEIPTS.md)                   |       30 | `wp5/wp4/wp3/wp2/wp1`     | Verdict precedence and legacy readback.                             |
| [WP2](WP2_IDENTITY.md)                   |       40 | `wp5/wp4/wp3/wp2`         | Identity and nine review harnesses.                                 |
| [WP3 and WP3R](WP3_COMMAND_AUTHORITY.md) |       17 | `wp5/wp4/wp3`             | Required tests, owner teardown and failure evidence.                |
| [WP4](WP4_RULE_QUALIFICATION.md)         |       50 | `wp5/wp4`                 | 146 distinct tests, 51 observations and 15 scanner mutations.       |
| [WP5](WP5_RESOURCES.md)                  |       17 | `wp5`                     | Resource matrix and cleanup. See also the eight controls in `wp5r`. |
| [WP6](WP6_PACKAGE.md)                    |       22 | Gate root                 | Package identity, lifecycle, rollback and 17 counterfeit controls.  |

The [WP6 independent review](http://localhost:3000/arun/TypeScriptAssay/pulls/8#issuecomment-528) covers the approved parent. The 0.1.2 package serves only as a rollback fixture. Recreate package evidence at the reviewer's own checkout because producer logs bind absolute paths.

For WP7, start with the archive manifest and candidate identity. The gate index locates each command ledger. Compare the held-out summary with the original receipts. Review the first unbound TAP failure separately. The 84 external tests are a separate population from the 146 retained tests. Read the [release limits](WP7_PRODUCTION_ASSESSMENT.md#limits-and-next-decisions) before interpreting any positive result.
