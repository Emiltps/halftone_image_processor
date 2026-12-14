---
name: commit
description: Commit work in this repository with checks, small logical commits and Conventional Commit messages. Use when asked to commit, save progress in git, or prepare a branch for a pull request.
---

# Commit

This repository is public, so treat every commit as permanent and visible.

1. **Check the branch.** Run `git status -sb`. If on `main`, create a branch such as `feat/<topic>` or `fix/<topic>`.
2. **Check the author.** `git config user.email` must be a GitHub noreply address. If it is not, stop and ask.
3. **Run `npm run check`.** Fix failures before committing. If `src/web` changed, also run `npm run test:browser`. If output changed, also use the `verify-output` skill.
4. **Read the whole diff**, including untracked files. Stop if you find secrets, personal images, or local paths such as a home folder.
5. **Split the work** into one logical change per commit, with tests beside the code they cover. Each commit should pass on its own.
6. **Update `CHANGELOG.md`** under Unreleased if users will notice the change.
7. **Stage files by name.** Do not use `git add .` or `git add -A`. Confirm with `git diff --cached --stat`.
8. **Write the message** as `type(scope): summary`, using the types and scopes in `CONTRIBUTING.md`. Add a body only to explain why. Add no co-author or generated-by lines.

Push only when asked. Before pushing, review `git log origin/main..HEAD`. Never force-push `main`.
