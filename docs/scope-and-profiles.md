# Scope and profiles

`domainGlobs` and `boundaryGlobs` name the only source files inspected. `excludedGlobs` records matching TypeScript/TSX files removed from that candidate scope. Optional `generatedGlobs` explicitly removes generated files while preserving their paths, byte lengths, hashes, and `generated` disposition in v0.3 identity evidence. The producer does not guess that a file is generated from its contents.

The receipt lists scanned paths, excluded paths, and every unmatched glob. An unmatched inclusion glob makes scope incomplete and authority false. An unmatched exclusion is visible but does not invent omitted source. Exclusion matching retains its TypeScript/TSX meaning; generated JavaScript under an excluded build directory does not make that exclusion a TypeScript source match.

Symbolic-link source files are recorded but not followed. Policy-matched `.cts`, `.mts`, `.js`, `.jsx`, `.cjs`, and `.mjs` files are `unsupported` rather than silently ignored. Symlinks, unsupported sources, and selected files not loaded by `tsconfig` make identity/scope incomplete and cannot produce an authoritative Pass.

`new` blocks every configured error finding. `converge` requires a reviewed baseline entry containing the exact finding fingerprint, rationale, reviewer, and review date. Baseline findings remain in the receipt with `baseline: true`; a new fingerprint blocks. The tool never rewrites a baseline.

Finding fingerprints retain the reviewed `ruleId`, portable path, line, column, and message identity. They are stable across unequal checkout roots when those observation fields are equal. Distinct locations, rules, or messages retain distinct identities.

npm/yarn/pnpm workspace expansion is not implicit. A detected workspace manifest is bound and marked unsupported, and only the selected project is analyzed. Direct `tsconfig` project references are bound to their resolved configuration bytes. This is not a claim to enumerate an entire recursive monorepo configuration closure.
