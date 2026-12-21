# AGENTS.md

See [CLAUDE.md](./CLAUDE.md): commands, the rules for plugins here, and how a release works. Each
package's README says what it needs from its host.

## Production deployments

Deploy only when requested. Commit the intended changes and push them to a pull request
before deploying. Verify that the exact changes being deployed are covered by an open or
merged PR. An open PR is sufficient. Never deploy uncommitted changes or changes without
a PR. Report the PR link and deployed commit.
