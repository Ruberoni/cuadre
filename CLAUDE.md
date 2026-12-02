@AGENTS.md

## Claude Code notes

- **Preview pane:** `.claude/launch.json` defines `web` and `api` (needs `node` on the `PATH`; run `docker compose up -d` first for a healthy `/health`; stop previews before switching worktrees, they share ports 5173 and 3000).
- **Branch hook:** sessions start on a generated `claude/<random>` branch; `.claude/hooks/branch-name.mjs` blocks `git push` and `gh pr create` until renamed with `git branch -m <type>/<issue>-<slug>`.
