# TypeScriptAssay branch claims

| Package | Branch                                      | Base                                       | Author | Reviewer | Integration                                           |
| ------- | ------------------------------------------- | ------------------------------------------ | ------ | -------- | ----------------------------------------------------- |
| WP5     | `codex/wp5-determinism-scale-resources`     | `25d1117acc715b9dfc017747614d36ac92253767` | Codex  | Kimi     | Merged at `82d8134eb9837a4bada70323ad9da46dceb4ddd3`. |
| WP6     | `kimi/wp6-reproducible-package-consumer`    | `82d8134eb9837a4bada70323ad9da46dceb4ddd3` | Kimi   | Codex    | Arun.                                                 |
| WP8     | `codex/wp8-dependency-security-remediation` | `2714a83134da6338d13f28d0d6c80604dbd33ebc` | Codex  | Kimi     | Arun.                                                 |

Forgejo PR #5, comment #473 assigns WP5. PR #7, comment #504 assigns WP6. WP6 covers reproducible packaging, offline installation, rollback, archive safety and independent consumer behavior. Publication and production admission require separate owner authorization.

[PR #9, comment #542](http://localhost:3000/arun/TypeScriptAssay/pulls/9#issuecomment-542) assigns WP8. The first checkpoint covers the dependency inventory and proposed offline policy. Kimi reviews the inputs. Arun authorizes the input route before retrieval or dependency changes.
