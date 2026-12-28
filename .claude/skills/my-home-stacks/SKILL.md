---
name: my-home-stacks
description: >-
  Work with stacked pull requests in my-home through the gh stack extension: how a GitHub stack works, who owns
  one, creating one, adding a layer to your own stack (such as github.com/NNTin/my-home/stack/676), when and how to update the
  whole stack by one rebase and push, fixing a layer in the middle, conflicts, which review approvals a rebase
  keeps, merging a whole or partial stack, and what CI runs for each pull request of a stack. Use when a pull
  request is based on another one, when told to add to or fix a stack, or when a stacked pull request's checks
  look skipped or light.
---

# Stacked pull requests

## When to stack

Pull requests target `develop`, the default branch; `main` follows it (`docs/ci.md` § From develop to main). A push
to a standalone pull request starts a full run of about 13 minutes, without browser checks; below the top of a
stack it starts the light check. So open your next pull request on top of your own open stack, or of your own
open pull request still in CI or review, and from `develop` only when you have none. Leave a pull request whose
full run is under way where it is.

One session owns a stack: the session that opens it owns every layer, and only it pushes, rebases or adds to it.
Another worker's work goes into a stack of its own, from `develop`; it never adds a layer to someone else's stack
or pushes its branches. A stack you don't own: don't touch it, start your own. A repair of shared CI starts from
`develop` as well, so it merges on its own (`docs/ci.md`).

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

`.github/workflows/pr.yml` reads `stack`. Only the top pull request runs everything: its head holds every change
below it.

| Pull request                   | Runs                                                                                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| standalone, or the stack's top | `check` in full, `test-postgres`, `docker`, `chart`, mutation (top: from `develop`, every layer); no preview, browser checks pass as skipped                                                                                 |
| below the top                  | light: `check` up to `pnpm typecheck` (privacy, title, goldens, ratchets, lint, format, types; no tests, build or bundle budget) and `chart`; `test-postgres`, `docker` and mutation skipped, browser checks pass as skipped |
| a push to `develop`            | `develop.yml`: the preview and its browser checks, `check` and `test-postgres` beside them; then `main` fast-forwards (`docs/ci.md` § From develop to main)                                                                  |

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

## Add a layer to your stack

Only the stack's own session adds a layer, on top:

```sh
gh stack checkout 676   # when the stack isn't in this worktree yet
gh stack top
gh stack add <session-branch>-<topic>
git commit ...
gh stack submit --auto
```

`gh stack submit --auto` pushes every branch of the stack atomically, opens the new draft pull request and appends
it to the stack; give it a title and body and `gh pr ready <n>` as in Create a stack. The new pull request is the
top: it runs the full pipeline, and the one below switches to light from its next push on.

The run that opening the pull request starts may have no stack in its event yet: it then runs as a standalone pull
request. Its documentation-only check and its mutation targets need nothing from you: a pull request without a
stack whose base isn't `develop` is judged against `develop`, every branch below included. Still, cancel that run
once the stack shows it, and let your next push run with the stack:

```sh
gh run list --branch "$(git branch --show-current)" --workflow pr.yml --limit 1 --json databaseId --jq '.[0].databaseId'
gh run cancel <run-id>
```

A re-run replays the same event and doesn't help; only a new push does. Hold back your last commit until the stack
shows the pull request if you have nothing more to push.

## Update the stack: rebase every layer, push once

Rebase a stack only when:

1. it conflicts with `develop`;
2. a lower layer of the same stack changed; or
3. it needs a change that just landed on `develop`, such as a CI fix or code it builds on.

Never rebase just because `develop` moved, and don't treat a ⚠ in `gh stack view` as a reason on its own.
`develop`'s ruleset doesn't require a branch to be up to date, so a pull request behind `develop` still merges, and
`develop`'s own full run tests the combination after the merge. Every rebase gives every layer a new head and a new
CI run. After a partial merge GitHub rebases the remaining layers itself (Merge a stack).

When one of these holds, the owning session rebases the whole stack and pushes it once:

```sh
gh stack view                  # the layers, bottom first
gh stack rebase                # fetches, rebases the bottom onto develop and each layer onto the one below
gh stack push                  # every branch at once, atomic, --force-with-lease per branch
```

Every layer gets its new head together and CI runs on all of them at once: light below the top, full on the top.
Never update layer by layer, never wait for one layer's CI before updating the next, and never merge `develop` or
a lower branch into a layer. For case 2, `gh stack rebase --no-trunk` rebases the layers onto each other without
taking `develop`.

Before `gh stack push`, `origin/<branch>` still holds each layer's old head. Compare each layer's own commits, old
against new, with `git range-diff`; for the bottom the old base is where it left `develop`:

```sh
git range-diff "$(git merge-base origin/<layer-1> origin/develop)..origin/<layer-1>" origin/develop..<layer-1>
git range-diff origin/<layer-1>..origin/<layer-2> <layer-1>..<layer-2>
```

## Approvals after a rebase

A layer whose rebase had no conflict and whose `git range-diff` shows every commit unchanged (`=`) keeps its
Orchestrator review approval. A layer whose conflicts had to be resolved, or whose own diff changed (`!`), needs a
re-review. Report, per layer, the pull request, its new head and "range-diff unchanged" or "changed: <why>".

## Fix a failing pull request in the middle

1. Find the layer that broke: `gh pr checks <n>`, `gh run view <run> --log-failed`. A failure in the top's full run
   may come from any layer: `git log --oneline origin/develop..HEAD` and the failing file tell which.
2. Switch to that layer (`gh stack down`, `gh stack up`) and commit the fix there.
3. `gh stack rebase --upstack` rebases every layer above it, then `gh stack push` pushes them all once. The fixed
   layer's own diff changed, so it needs a re-review; the layers above keep theirs when `git range-diff` shows them
   unchanged.

## Conflicts

In `gh stack rebase`: fix the files, `git add <files>`, `gh stack rebase --continue`; `gh stack rebase --abort`
restores every branch. Then `gh stack push`. Each layer whose conflict you resolved needs a re-review.

## Merge a stack

The orchestrator merges; a worker never does. A stack merges from the bottom up, as one squash commit per pull request:

```sh
gh stack merge <stack> --squash
gh stack merge <pr> --squash
```

The first merges the whole stack; the second merges every pull request up to and including `<pr>` (the partial
merge). GitHub checks every merged pull request's rules, and a failing required check on any pull request below
blocks the merge. After a partial merge GitHub retargets the next pull request to `develop` and rebases the ones
above itself: each gets a new head, so the stack's branches in your worktree are stale. Take GitHub's, for each
layer left:

```sh
git fetch origin
git status
git switch -C <layer-branch> origin/<layer-branch>
```

`git status` first: a commit you have not pushed is lost by `switch -C`; push it after re-applying it with
`git cherry-pick`.
