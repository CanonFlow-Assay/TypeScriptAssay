# TypeScriptAssay

TypeScriptAssay is a deterministic engineering-policy verifier for explicitly scoped, functional TypeScript. Its governing law is:

```text
authority ≤ evidence ≤ observed scope
```

A pass means only: under the pinned toolchain, reviewed policy, and explicitly scanned scope, the stated checks observed no blocking violation. It is not a claim of universal correctness, runtime completeness, security certification, or business correctness.

The functional shape it protects is:

```text
unknown external input → runtime decode / validate → trusted immutable domain data
                       → explicit discriminated outcomes → named effect adapters
```

It is framework-neutral for inspected projects: their code need not use Node, fp-ts, Effect, Zod, Valibot, ArkType, React, Next.js, NestJS, or a result library. The `ts-assay` CLI runs on Node `>=20.20.2 <21`.

## What it is not

It is not an auto-refactoring engine, framework generator, AI-agent orchestrator, CI platform, test runner, runtime schema validator, security review, or replacement for human domain judgment. There is no `--fix`, telemetry, SaaS dependency, AI call, or release automation in this repository. Publishing is a separate human-authorized action.

## Install and run from this checkout

Authoring and CI evidence are pinned to Node `20.20.2`, npm `10.8.2`, and TypeScript `5.7.3` in the repository and lockfile. The published CLI declares the tested consumer runtime range Node `>=20.20.2 <21`; it does not impose an npm engine.

```text
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:wp1
npm run test:wp2
npm run test:pnpm
npm run build
node dist/src/cli.js doctor examples/clean
node dist/src/cli.js verify examples/clean --json artifacts/receipt.json --sarif artifacts/report.sarif
node dist/src/cli.js read artifacts/receipt.json
node dist/src/cli.js explain TSA-D02
```

`doctor` describes installed tooling and policy readiness; it makes no compliance claim. `scan` performs static analysis and records required evidence as `not-run`. `verify` executes every configured required command and binds its status, exit code, and output digest to its receipt. Receipts also bind the resolved `tsconfig`/`extends` chain, exact config digests, and effective Compiler API options digest.

`scan`, `verify` and `read` exit `0` for Pass, `1` for Fail, `2` for Inconclusive and `3` for ToolFailure. Producer failures have first priority. Known violations or failed required commands outrank evidence gaps. Only a complete, successful verification can be authoritative.

The default receipt is `ts-assay-receipt/0.3`. It adds per-file source dispositions and digests, raw and normalized policy identity, applicable lock and direct project-reference evidence, portable effective compiler options, and a fail-closed identity binding. Append `--compat v0.1` to select the original wire format and shared exit 2 for Inconclusive and ToolFailure. The reader recognizes v0.1, v0.2 and v0.3 automatically. It checks recorded evidence without rerunning commands or making a new compliance claim. See the [WP1 decision contract](docs/handoff/WP1_RECEIPTS.md) and [WP2 identity contract](docs/handoff/WP2_IDENTITY.md).

Single-project verification accepts `pnpm-lock.yaml` and records its exact byte digest in the default receipt. Use the current receipt format for pnpm. The v0.1 format cannot represent a pnpm lock. Mixing npm and pnpm locks in the nearest lock directory prevents an authoritative result. See [dependency evidence](docs/evidence-model.md) for precedence and workspace limits.

## Runnable playground

Run `npm run playground` for the [reservation application](playground/README.md): strict typed outcomes, runtime decoding, fourteen acceptance tests, and five real compiler/test mutation comparisons with raw evidence and offline investigation advice. Surviving candidates remain unresolved; the existing checker receipt retains its original authority. The pinned Node 20.20.2/npm 10.8.2 lane passes all 46 engine regressions, including the installed package consumer, plus the playground acceptance and adapter regressions.

## Policy

Create `.tsassay.json` at the project root:

```json
{
  "schemaVersion": "ts-assay-policy/0.1",
  "profile": "new",
  "domainGlobs": ["src/domain/**/*.ts"],
  "boundaryGlobs": ["src/adapters/**/*.ts"],
  "excludedGlobs": ["dist/**", "node_modules/**"],
  "generatedGlobs": ["src/generated/**"],
  "requiredCommands": ["npm run typecheck", "npm test"],
  "escapeHatches": {
    "assertions": "forbid",
    "nonNullAssertions": "forbid",
    "directives": "forbid"
  },
  "discriminantFields": ["kind", "type"],
  "transportTypeNames": ["UserDto"]
}
```

See [scope and profiles](docs/scope-and-profiles.md), [the evidence model](docs/evidence-model.md), the [rule catalog](docs/rule-catalog.md), and [release preparation](docs/release-preparation.md) for the policy contract and local package proof.

## Relationship to adjacent tools

| Tool or project                          | Role                                            | TypeScriptAssay difference                                                                                                 |
| ---------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| TypeScript compiler                      | Type soundness and project diagnostics          | Uses its pinned Compiler API and TypeChecker to observe a narrow policy; it does not replace compilation.                  |
| ESLint                                   | Configurable syntactic/style linting            | Makes deterministic policy receipts tied to scope, command evidence, profiles, and authority.                              |
| Test runners                             | Execute behavioral tests                        | `verify` records their configured real exit evidence; it does not replace tests.                                           |
| Runtime schema validators                | Decode values at runtime                        | Does not validate JSON itself or select a validation library.                                                              |
| `functional-skills/idiomatic-typescript` | Guidance for agents and developers writing code | Teaches good functional TypeScript; this project checks selected observable properties of existing code.                   |
| FsAssay                                  | F# verifier                                     | Shares evidence-bounded authority ideas, but has a TypeScript Compiler API implementation and TypeScript-specific hazards. |
| CSharpAssay                              | C# verifier                                     | Shares the four-state verdict discipline, but does not use Roslyn or make C# architecture claims.                          |

## Limits

`readonly` is static surface evidence, not deep runtime immutability. Classes, enums, assertions, and promises are not universal bans; assertions are explicit escape-hatch evidence and any other restriction must be an explicit future policy choice. Discriminated-union, dynamic-access, boundary, effect, and transport rules each observe the exact bounded subset stated in the catalog. No rule proves every external input was validated or every effect is pure.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Licensed under [Apache-2.0](LICENSE).

For the interactive local browser lab, run `npm run playground:serve` and open http://127.0.0.1:4318. It exercises the actual domain and reads local evidence files; it does not run the checker in the browser.

## Independent application lifecycle

Run `npm run lifecycle` on pinned Node 20.20.2/npm 10.8.2 from a clean committed checkout. The [lifecycle preview](docs/application-lifecycle.md) installs a real local package into an independent consumer, freezes original requirements/tests/contracts, retains a failing added acceptance case, repairs it, and checks registered contract and loopback HTTP resilience fixtures. Source/package/compiler/evidence changes and forged readiness cannot waive the original obligations. No package is published.

## Estate evidence

The estate test lane uses the checked-in Node and npm pins. Run the
reservation mutation experiment and the independent lifecycle consumer
as separate commands. Keep the surviving mutations and the lifecycle
consumer archive identity with their respective receipts.
