# WP8 dependency inventory

**Security is Inconclusive.** This inventory uses local files only. It records the inputs for [review of the offline policy](WP8_OFFLINE_POLICY.md).

| Baseline              | Identity                                                            |
| --------------------- | ------------------------------------------------------------------- |
| WP7 merge             | `2714a83134da6338d13f28d0d6c80604dbd33ebc`.                         |
| WP7 reviewed head     | `09dbbcf1dc8a14769ac3f7d41ee4d1fa34a77fd3`.                         |
| WP7 tree              | `9048aa07e042680304e1a5eb2123be014db8b622`.                         |
| Source lock SHA-256   | `55a2c2cc8e0d20fdc1ffb49a48bd143f7e808135e913c86ef1b1c2d2a59a19d4`. |
| Consumer lock SHA-256 | `7d6a99b44c0519920e5422a50cf74118ea713acd12f7106e1dd6089f555d18e3`. |
| Package SHA-256       | `0d5bfec282f9f1d449f5bad5fa6493de0284578a845b27418330a0ca432626c2`. |

## What the lock covers

The root has two direct runtime dependencies and five direct development dependencies.
The lock contains 120 registry package occurrences in addition to the root.
There are 19 runtime and 101 development occurrences.
All 120 cached archives match the SHA-512 integrity values.
This check confirms the locked bytes. It cannot establish the safety of their contents.

Node 20.20.2 and npm 10.8.2 supplied the virtual tree.
An independent traversal reproduced all 184 resolved edges.
These comprise 164 ordinary dependencies, five development dependencies and 15 required peer dependencies.
The optional peer `eslint → jiti` is absent.
The review archive retains every edge, occurrence, URL, integrity value and shortest path in `complete-graphs.json`.

The reservation, fulfillment and registry fixture locks each contain only their root.
The alternate WP6 fixture retains a separate consumer lock.
Its bytes match the lifecycle lock. Its original role as a negative control remains unchanged.
The WP7 projects have separate locks. They supply regression evidence outside this product graph.

## Source and installed package

The two WP7 builds produced identical packages with 54 files each.
Neither archive embeds a package lock. Each install must supply its own lock.
The lifecycle and initial consumer locks have identical bytes.
Rollback restored those same bytes. The forward and reinstall stages use the metadata-only 0.1.2 fixture.

Each consumer lock has 21 edges and 20 dependencies.
The local archive accounts for one dependency. The registry supplies the other 19.
Eighteen match the source runtime by name, version, origin and integrity.
The following two differences matter during reconciliation.

- `@nodelib/fs.walk` requests `fastq` in range `^1.6.0`. Source resolves `1.20.1`. Consumers resolve `1.20.3`. Scan both resolutions.
- Consumers place `glob-parent@5.1.2` at the top level. Source nests that version under `fast-glob`. Compare occurrence paths within each graph.

## Historical WP0 audit

WP0 ran `npm audit --json` at `3a2441acf429db805efc853adfc8aa9489022157` and recorded exit 1.
The source lock is byte-identical to that baseline.
The [original report](WP0_BASELINE.md) records 12 affected package names across 13 development locations.
Five names have advisory records. Seven inherit findings through other dependencies.
The records contain ten distinct advisory identifiers.
The report supplies no fresh result for either consumer.

| Historical severity | Package                                | Version           | Advisory identifiers or inherited dependency                                                    |
| ------------------- | -------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| Critical            | `cross-spawn`                          | `7.0.6`           | `GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh`, `GHSA-w3gc-668g-rf8f`                             |
| High                | `brace-expansion`                      | `2.1.4`, `1.1.18` | `GHSA-6j4f-fj2g-mc7p`, `GHSA-q2hr-2g5m-vwhr`, `GHSA-qhr7-859c-m2p7`                             |
| High                | `js-yaml`                              | `4.3.1`           | `GHSA-2883-xcg3-v3hh`                                                                           |
| Moderate            | `@typescript-eslint/eslint-plugin`     | `8.18.0`          | Via `@typescript-eslint/type-utils`, `@typescript-eslint/utils`                                 |
| Moderate            | `@typescript-eslint/parser`            | `8.18.0`          | Via `@typescript-eslint/typescript-estree`                                                      |
| Moderate            | `@typescript-eslint/type-utils`        | `8.18.0`          | Via `@typescript-eslint/typescript-estree`, `@typescript-eslint/utils`                          |
| Moderate            | `@typescript-eslint/typescript-estree` | `8.18.0`          | Via `minimatch`                                                                                 |
| Moderate            | `@typescript-eslint/utils`             | `8.18.0`          | Via `@typescript-eslint/typescript-estree`                                                      |
| Moderate            | `minimatch`                            | `9.0.9`           | `GHSA-c859-jr93-m5j4`, `GHSA-g3hv-75wg-m249`                                                    |
| Moderate            | `typescript-eslint`                    | `8.18.0`          | Via `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser`, `@typescript-eslint/utils` |
| Low                 | `@eslint/plugin-kit`                   | `0.2.8`           | `GHSA-xffm-g5w8-qvg7`                                                                           |
| Low                 | `eslint`                               | `9.17.0`          | Via `@eslint/plugin-kit`                                                                        |

### Paths for High and Critical entries

- `typescript-eslint → @typescript-eslint/parser → @typescript-eslint/typescript-estree → minimatch → brace-expansion@2.1.4`
- `eslint → minimatch → brace-expansion@1.1.18`
- `eslint → cross-spawn@7.0.6`
- `eslint → @eslint/eslintrc → js-yaml@4.3.1`

The raw report SHA-256 is `01e53af3111f2f27a82ca0a980311b8503afc1ec4339322c2e43b2905649a2a5`.
The evidence includes the original JSON and command ledger.
See `historical/occurrences.json` for all ranges, inherited paths and identifiers.
Review each historical entry against fresh evidence. An absent match alone cannot prove a fix.

## Locked source versions

Each row identifies one location in the root lock.
Paths are relative to the top `node_modules/` directory.
The table preserves every nested copy.

### Runtime dependencies

| Location                             | Version  | Relationship |
| ------------------------------------ | -------- | ------------ |
| `@nodelib/fs.scandir`                | `2.1.5`  | Transitive   |
| `@nodelib/fs.stat`                   | `2.0.5`  | Transitive   |
| `@nodelib/fs.walk`                   | `1.2.8`  | Transitive   |
| `braces`                             | `3.0.3`  | Transitive   |
| `fast-glob`                          | `3.3.2`  | Direct       |
| `fast-glob/node_modules/glob-parent` | `5.1.2`  | Transitive   |
| `fastq`                              | `1.20.1` | Transitive   |
| `fill-range`                         | `7.1.1`  | Transitive   |
| `is-extglob`                         | `2.1.1`  | Transitive   |
| `is-glob`                            | `4.0.3`  | Transitive   |
| `is-number`                          | `7.0.0`  | Transitive   |
| `merge2`                             | `1.4.1`  | Transitive   |
| `micromatch`                         | `4.0.8`  | Transitive   |
| `picomatch`                          | `2.3.2`  | Transitive   |
| `queue-microtask`                    | `1.2.3`  | Transitive   |
| `reusify`                            | `1.1.0`  | Transitive   |
| `run-parallel`                       | `1.2.0`  | Transitive   |
| `to-regex-range`                     | `5.0.1`  | Transitive   |
| `typescript`                         | `5.7.3`  | Direct       |

### Development dependencies

| Location                                                            | Version   | Relationship |
| ------------------------------------------------------------------- | --------- | ------------ |
| `@eslint-community/eslint-utils`                                    | `4.10.1`  | Transitive   |
| `@eslint-community/eslint-utils/node_modules/eslint-visitor-keys`   | `3.4.3`   | Transitive   |
| `@eslint-community/regexpp`                                         | `4.12.2`  | Transitive   |
| `@eslint/config-array`                                              | `0.19.2`  | Transitive   |
| `@eslint/core`                                                      | `0.9.1`   | Transitive   |
| `@eslint/eslintrc`                                                  | `3.3.6`   | Transitive   |
| `@eslint/js`                                                        | `9.17.0`  | Direct       |
| `@eslint/object-schema`                                             | `2.1.7`   | Transitive   |
| `@eslint/plugin-kit`                                                | `0.2.8`   | Transitive   |
| `@eslint/plugin-kit/node_modules/@eslint/core`                      | `0.13.0`  | Transitive   |
| `@humanfs/core`                                                     | `0.19.2`  | Transitive   |
| `@humanfs/node`                                                     | `0.16.8`  | Transitive   |
| `@humanfs/types`                                                    | `0.15.0`  | Transitive   |
| `@humanwhocodes/module-importer`                                    | `1.0.1`   | Transitive   |
| `@humanwhocodes/retry`                                              | `0.4.3`   | Transitive   |
| `@types/estree`                                                     | `1.0.9`   | Transitive   |
| `@types/json-schema`                                                | `7.0.15`  | Transitive   |
| `@types/node`                                                       | `22.10.5` | Direct       |
| `@typescript-eslint/eslint-plugin`                                  | `8.18.0`  | Transitive   |
| `@typescript-eslint/parser`                                         | `8.18.0`  | Transitive   |
| `@typescript-eslint/scope-manager`                                  | `8.18.0`  | Transitive   |
| `@typescript-eslint/type-utils`                                     | `8.18.0`  | Transitive   |
| `@typescript-eslint/types`                                          | `8.18.0`  | Transitive   |
| `@typescript-eslint/typescript-estree`                              | `8.18.0`  | Transitive   |
| `@typescript-eslint/typescript-estree/node_modules/brace-expansion` | `2.1.4`   | Transitive   |
| `@typescript-eslint/typescript-estree/node_modules/minimatch`       | `9.0.9`   | Transitive   |
| `@typescript-eslint/utils`                                          | `8.18.0`  | Transitive   |
| `@typescript-eslint/visitor-keys`                                   | `8.18.0`  | Transitive   |
| `acorn`                                                             | `8.18.0`  | Transitive   |
| `acorn-jsx`                                                         | `5.3.2`   | Transitive   |
| `ajv`                                                               | `6.15.0`  | Transitive   |
| `ansi-styles`                                                       | `4.3.0`   | Transitive   |
| `argparse`                                                          | `2.0.1`   | Transitive   |
| `balanced-match`                                                    | `1.0.2`   | Transitive   |
| `brace-expansion`                                                   | `1.1.18`  | Transitive   |
| `callsites`                                                         | `3.1.0`   | Transitive   |
| `chalk`                                                             | `4.1.2`   | Transitive   |
| `color-convert`                                                     | `2.0.1`   | Transitive   |
| `color-name`                                                        | `1.1.4`   | Transitive   |
| `concat-map`                                                        | `0.0.1`   | Transitive   |
| `cross-spawn`                                                       | `7.0.6`   | Transitive   |
| `debug`                                                             | `4.4.3`   | Transitive   |
| `deep-is`                                                           | `0.1.4`   | Transitive   |
| `escape-string-regexp`                                              | `4.0.0`   | Transitive   |
| `eslint`                                                            | `9.17.0`  | Direct       |
| `eslint-scope`                                                      | `8.4.0`   | Transitive   |
| `eslint-visitor-keys`                                               | `4.2.1`   | Transitive   |
| `espree`                                                            | `10.4.0`  | Transitive   |
| `esquery`                                                           | `1.7.0`   | Transitive   |
| `esrecurse`                                                         | `4.3.0`   | Transitive   |
| `estraverse`                                                        | `5.3.0`   | Transitive   |
| `esutils`                                                           | `2.0.3`   | Transitive   |
| `fast-deep-equal`                                                   | `3.1.3`   | Transitive   |
| `fast-json-stable-stringify`                                        | `2.1.0`   | Transitive   |
| `fast-levenshtein`                                                  | `2.0.6`   | Transitive   |
| `file-entry-cache`                                                  | `8.0.0`   | Transitive   |
| `find-up`                                                           | `5.0.0`   | Transitive   |
| `flat-cache`                                                        | `4.0.1`   | Transitive   |
| `flatted`                                                           | `3.4.4`   | Transitive   |
| `glob-parent`                                                       | `6.0.2`   | Transitive   |
| `globals`                                                           | `14.0.0`  | Transitive   |
| `graphemer`                                                         | `1.4.0`   | Transitive   |
| `has-flag`                                                          | `4.0.0`   | Transitive   |
| `ignore`                                                            | `5.3.2`   | Transitive   |
| `import-fresh`                                                      | `3.3.1`   | Transitive   |
| `imurmurhash`                                                       | `0.1.4`   | Transitive   |
| `isexe`                                                             | `2.0.0`   | Transitive   |
| `js-yaml`                                                           | `4.3.1`   | Transitive   |
| `json-buffer`                                                       | `3.0.1`   | Transitive   |
| `json-schema-traverse`                                              | `0.4.1`   | Transitive   |
| `json-stable-stringify-without-jsonify`                             | `1.0.1`   | Transitive   |
| `keyv`                                                              | `4.5.4`   | Transitive   |
| `levn`                                                              | `0.4.1`   | Transitive   |
| `locate-path`                                                       | `6.0.0`   | Transitive   |
| `lodash.merge`                                                      | `4.6.2`   | Transitive   |
| `minimatch`                                                         | `3.1.5`   | Transitive   |
| `ms`                                                                | `2.1.3`   | Transitive   |
| `natural-compare`                                                   | `1.4.0`   | Transitive   |
| `optionator`                                                        | `0.9.4`   | Transitive   |
| `p-limit`                                                           | `3.1.0`   | Transitive   |
| `p-locate`                                                          | `5.0.0`   | Transitive   |
| `parent-module`                                                     | `1.0.1`   | Transitive   |
| `path-exists`                                                       | `4.0.0`   | Transitive   |
| `path-key`                                                          | `3.1.1`   | Transitive   |
| `prelude-ls`                                                        | `1.2.1`   | Transitive   |
| `prettier`                                                          | `3.4.2`   | Direct       |
| `punycode`                                                          | `2.3.1`   | Transitive   |
| `resolve-from`                                                      | `4.0.0`   | Transitive   |
| `semver`                                                            | `7.8.5`   | Transitive   |
| `shebang-command`                                                   | `2.0.0`   | Transitive   |
| `shebang-regex`                                                     | `3.0.0`   | Transitive   |
| `strip-json-comments`                                               | `3.1.1`   | Transitive   |
| `supports-color`                                                    | `7.2.0`   | Transitive   |
| `ts-api-utils`                                                      | `1.4.3`   | Transitive   |
| `type-check`                                                        | `0.4.0`   | Transitive   |
| `typescript-eslint`                                                 | `8.18.0`  | Direct       |
| `undici-types`                                                      | `6.20.0`  | Transitive   |
| `uri-js`                                                            | `4.4.1`   | Transitive   |
| `which`                                                             | `2.0.2`   | Transitive   |
| `word-wrap`                                                         | `1.2.5`   | Transitive   |
| `yocto-queue`                                                       | `0.1.0`   | Transitive   |
