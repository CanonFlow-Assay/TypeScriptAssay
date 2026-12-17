# Alternate-source WP6 evidence fixture

Codex independently produced this genuine Pass receipt for review #118 by copying `playground/application-template`, adding an exported constant to `src/domain/reservation.ts`, installing the exact reviewed 0.1.1 archive, and executing the installed bin.

The receipt and SARIF are valid and have the same package version, policy and lock as the original consumer, but a different source digest. `verify.stdout`, `verify.stderr`, `read-verify.stdout` and `read-verify.stderr` retain the actual CLI outputs. `reservation.ts`, `policy.json` and `package-lock.json` identify the changed source and matching configuration.

The WP6 evidence-control runner substitutes these genuine bytes into the initial stage and updates their recorded hashes. The validator must reject the resulting scan/verify source contradiction. This fixture is test evidence, not a release artifact or proof of application correctness.
