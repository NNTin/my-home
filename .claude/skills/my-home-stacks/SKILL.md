---
name: my-home-stacks
description: >-
  Work with stacked pull requests in my-home through the gh stack extension: how a GitHub stack works, creating
  one, adding a pull request to an existing stack (such as github.com/NNTin/my-home/stack/676), updating and
  fixing a branch in the middle, conflicts, merging a whole or partial stack, and what CI runs for each pull
  request of a stack. Use when a pull request is based on another one, when told to add to or fix a stack, or
  when a stacked pull request's checks look skipped or light.
---

# Stacked pull requests

## When to stack

Pull requests target `develop`, the default branch; `main` follows it (`docs/ci.md` § From develop to main). A push
to a standalone pull request starts a full run of about 13 minutes, without browser checks; below the top of a
stack it starts the light check. So open a pull request on top of the open stack, or of any open pull request
still in CI or review, and from `develop` only when none is. Leave a pull request whose full run is under way where
it is.

Stack only on a branch that already holds what yours builds on. When the open pull request's branch is behind
`develop` and lacks a merged change yours depends on, start from `develop` instead, or wait until it merges; never
merge `develop` into another worker's branch to make room. A repair of shared CI starts from `develop` as well, so
it merges on its own (`docs/ci.md`).

No pull request sets the visual baseline's hashes: `develop`'s run opens the pull request that does.

## How a stack works

A stack is a chain of pull requests, each based on the branch of the one below it; the bottom one targets
`develop`. GitHub groups them as one stack with a number and a page, `https://github.com/NNTin/my-home/stack/676`.
Each pull request shows only its own layer's diff. GitHub evaluates every pull request in it against `develop`'s
rules (the default branch's ruleset: required checks `check`, `test-postgres`, `docker`, `chart`), and a pull request can merge
only together with every pull request below it.

The `pull_request` event of a stacked pull request carries `stack`: `number`, `position` (1 is the bottom),
`size` and `base.ref`/`base.sha` (`develop` and its head).

```sh
gh extension install github/gh-stack
gh stack checkout 676
gh stack view
gh api repos/NNTin/my-home/stacks/676 --jq '.pull_requests[] | "\(.number) \(.head.ref) <- \(.base.ref)"'
gh pr view 678 --json baseRefName,headRefName
```

`gh stack checkout` imports the stack into `.git/gh-stack` and switches to its top branch; in a session
worktree, use a scratch clone when you only want to look. `gh stack up`, `down`, `top` and `bottom` move between
its branches.

## What CI runs in a stack

`.github/workflows/ci.yml` reads `stack`. Only the top pull request runs everything: its head holds every change
below it.

| Pull request                   | Runs                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| standalone, or the stack's top | everything but the preview: `check` in full, `test-postgres`, `docker`, `chart`, mutation (top: from `develop`, every layer); browser checks pass as skipped                               |
| below the top                  | light: `check` up to `pnpm typecheck` (privacy, title, goldens, ratchets, lint, format, types) and `chart`; `test-postgres`, `docker` and mutation skipped, browser checks pass as skipped |
| a push to `develop`            | everything, with the preview and its browser checks; then `main` fast-forwards (`docs/ci.md` § From develop to main)                                                                       |

The top is judged documentation only (`docs/deployment.md`) over the whole stack against `develop`, not its own
layer: a top that only changes docs still runs everything when a layer below changes code. The job `changes`
writes which one it chose to its summary. A skipped required job counts as passed. A lower pull
request's light run is no proof of its own: read the top pull request's run before saying a stack is green.

GitHub re-runs a pull request's CI only on its own events. When the top pull request leaves the stack (closed,
unstacked), the new top's last run was light, and a re-run replays the old event: push a commit to the new top.

## Create a stack

```sh
git fetch origin develop
gh stack init --base develop <session-branch>-layer-1
git commit ...
gh stack add <session-branch>-layer-2
git commit ...
gh stack submit --auto
```

Branch names follow the session's namespace rules. `gh stack submit --auto` pushes every branch, opens draft pull
requests with generated titles and links them as a stack; then give each pull request a conventional title and a
body with `gh pr edit <n> --title ... --body-file ...` and `gh pr ready <n>`. Pull requests that already exist
become a stack with `gh stack link <pr-1> <pr-2> <pr-3>`, bottom first.

## Add a pull request to an existing stack

The branches below belong to other workers: never push them, so never run `gh stack submit`, `push`, `sync` or
`rebase` in a stack holding them; those push every branch of the stack.

```sh
top=$(gh api repos/NNTin/my-home/stacks/676 --jq '.pull_requests[-1].head.ref')
git fetch origin "$top"
git switch -c <session-branch>-<topic> "origin/$top"
git commit ...
git push -u origin HEAD
gh pr create --base "$top" --title '...' --body-file body.md
gh stack link 676 <your-pr-number>
```

`gh stack link <stack> <pr>` appends to the top of stack `<stack>` and never removes a pull request. Your pull
request is now the top: it runs the full pipeline, and the one below switches to light from its next push on.

The run that opening the pull request starts has no stack in its event, even with `gh stack link <stack> <branch>`,
which opens the pull request before linking it: it runs as a standalone pull request. Its documentation-only check
and its mutation targets need nothing from you: a pull request without a stack whose base isn't `develop` is judged
against `develop`, every branch below included. Still, link at once, cancel that run, and let your next push run with
the stack:

```sh
gh run list --branch "$(git branch --show-current)" --workflow CI --limit 1 --json databaseId --jq '.[0].databaseId'
gh run cancel <run-id>
```

A re-run replays the same event and doesn't help; only a new push does. Hold back your last commit until the link if
you have nothing more to push.

## Update a branch: merge, don't rebase

Pull requests are squash-merged; a branch takes `develop`, or the branch below it, by a merge, and is rebased only
on a conflict. `gh stack rebase` instead rebases every branch above the change, even one already up to date, and
`gh stack push` force-pushes them all (with lease): every pull request above gets a new head and its pipeline
runs again. A merge clears `gh stack view`'s "needs rebase" (⚠) as well.

`develop` moved, from the bottom up, each branch by its owner:

```sh
git switch <bottom-branch> && git fetch origin develop && git merge origin/develop && git push
git switch <next-branch> && git fetch origin && git merge origin/<bottom-branch> && git push
```

GitHub's merge box may offer "Rebase stack" instead; that button is the owner's.

## Fix a failing pull request in the middle

1. Find the layer that broke: `gh pr checks <n>`, `gh run view <run> --log-failed`. A failure in the top's full run
   may come from any layer: `git log --oneline origin/develop..HEAD` and the failing file tell which.
2. Commit the fix on that layer's branch and `git push`. Its owner fixes it if it isn't your branch: tell them,
   or the orchestrator.
3. Each branch above merges the one below and pushes, bottom up, as above. Every push above re-runs CI there:
   light below the top, full on the top only.

Rebase instead, with `gh stack rebase --upstack` then `gh stack push`, only when the merge conflicts and every
branch from the change up is yours.

## Conflicts

- In a merge: fix the files, `git add <files>`, `git commit --no-edit`, `git push`.
- In `gh stack rebase`: fix the files, `git add <files>`, `gh stack rebase --continue`; `gh stack rebase --abort`
  restores every branch. Then `gh stack push`.

## Merge a stack

The orchestrator merges; a worker never does. A stack merges from the bottom up, as one squash commit per pull request:

```sh
gh stack merge <stack> --squash
gh stack merge <pr> --squash
```

The first merges the whole stack; the second merges every pull request up to and including `<pr>` (the partial
merge). GitHub checks every merged pull request's rules, and a failing required check on any pull request below
blocks the merge. After a partial merge GitHub retargets the next pull request to `develop` and rebases the ones
above itself: each gets a new head, so a branch you hold locally is stale. Take GitHub's:

```sh
git fetch origin
git status
git switch -C <your-branch> origin/<your-branch>
```

`git status` first: a commit you have not pushed is lost by `switch -C`; push it after re-applying it with
`git cherry-pick`.
