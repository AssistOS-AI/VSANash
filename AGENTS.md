# Agent Instructions (VSANash)

All human-readable content generated in repository files (HTML, Markdown, JS/TS, CSS, JSON/YAML, etc.) must be written
in English by default.

English DS documents are canonical and live in `docs/specs`. Romanian translations live in `docs/ro-specs` using the
same DS filenames (for example `docs/specs/DS001-Vision.md` and `docs/ro-specs/DS001-Vision.md`).

Never run destructive Git commands, even for cleanup. This includes (but is not limited to) `git reset`, `git clean`,
`git checkout --`, `git restore`, `git rebase`, and any force-push or history-rewriting operation. If Git state needs
changes, explain the safest commands for the user to run instead.
