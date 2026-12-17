# Alternate-source WP6 evidence fixture

This fixture preserves the alternate-source test from review #118.
Codex copied `playground/application-template` and retained the extra exported constant in `reservation.ts`.
Codex installed the 0.2.0 candidate archive offline and ran the installed `ts-assay` executable.

The alternate consumer uses the same package, policy and lock as the initial consumer.
Its source digest differs.
The receipt records a Pass for the alternate source.
The fixture includes the receipt, SARIF report and command outputs.

The evidence control substitutes these results and updates their hashes.
The validator must reject the mismatch between the scanned and verified sources.
The published package excludes this fixture.
