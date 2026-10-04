# How we work

Two people, each with AI agents. These rules keep `master` green and stop us colliding.

## Branches and worktrees

- `master` is always green (`make test` passes). **Nobody commits to it directly.** Everything lands through a pull request.
- One section = one branch = one worktree. Branch name `sec/S04-continuity`; worktrees inside the main `CoverageOS/.worktrees/` folder (gitignored):
  ```
  git fetch origin
  git worktree add .worktrees/S04 -b sec/S04-continuity origin/master
  ```
- Claim the section in `tasks/todo.md` (your name, status) and push that one-line change to `master` through a tiny PR first, so the other person sees it.
- A section edits only the paths it owns (master spec §9). A shared contract change is its own small PR (`contracts/<change>`): edit `services/core/app/contracts`, run `make contracts`, commit the regenerated `packages/contracts` files, and tell the other person.
- Spikes and experiments go on `spike/<name>` branches and are merged only as docs plus scripts, never with secrets or captured output.

## Before you open a PR

1. `make test` and `make contracts-check` pass.
2. No edits outside the section's owned paths.
3. Section acceptance tests from its spec sheet all pass, and the PR description maps each one to a test name.
4. `git grep` finds no keys, tokens, card numbers, phone numbers or real names. `.env`, `data/`, `private/` and every `evidence/` folder stay untracked.
5. Run `/code-review` and fix what it finds.

## Merging

- The other person (or the review agent, for solo hours) reviews the PR. **Squash-merge or fast-forward**, so `master` history stays linear and readable.
- After merge: delete the remote branch, then `git worktree remove .worktrees/S04` and `git branch -d sec/S04-continuity`.
- Rebase your branch on `origin/master` before opening the PR. Never force-push `master`.

## Commits

- Plain messages in the form `type(scope): what and why in one line`. Types: `feat fix test docs chore spike`.
- No `Co-Authored-By` trailers and no mention of AI tools in commits or PR descriptions.
- Small commits, one idea each, tests first.

## Secrets and data

- Secrets live only in the root `.env` (gitignored). `.env.example` lists names, never values.
- Demo data is synthetic. The real policy goes in `private/` and is never committed.
- Never log raw document text or vault values. The LLM only sees masked text.

## Agents

- Every subagent brief states: the owned paths, "no commits to master", "plain commit messages with no co-author lines", and where to write its report.
- Agents run in their own worktree (`isolation: worktree`), and their result is merged through the same PR path. Prune finished agent worktrees the same day.

## Weekly housekeeping

- `git worktree list` should show only branches you are actively working on. `git worktree prune` and delete merged branches.
- Keep `tasks/todo.md` and `tasks/lessons.md` current.
