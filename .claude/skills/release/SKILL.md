---
name: release
description: Prepare and publish a version of this project with a changelog, version bump, tag and GitHub release.
disable-model-invocation: true
---

# Release

A release is public. Get explicit confirmation before each push and before publishing.

1. **Start clean.** Switch to `main`, pull, and confirm `git status` is empty and CI passed on the latest commit.
2. **Choose the version** from the Unreleased notes in `CHANGELOG.md`: major for breaking changes, minor for features, patch for fixes. Before 1.0.0, breaking changes are minor. The first release uses the version already in `package.json`.
3. **Prepare it** on a `chore/release-X.Y.Z` branch:
   - If the version changes, run `npm version X.Y.Z --no-git-tag-version`.
   - Rename Unreleased in `CHANGELOG.md` to `X.Y.Z - YYYY-MM-DD`, and add an empty Unreleased section above it.
   - Run `npm run check` and `npm run sample`.
   - Commit as `chore: release X.Y.Z`.
4. **Confirm, then push** the branch and open a pull request. Wait for it to be merged.
5. **Tag the merged commit.** Pull `main`, check that `package.json` has the new version, and run `git tag -a vX.Y.Z -m "vX.Y.Z"`.
6. **Confirm, then publish.** Push only that tag with `git push origin vX.Y.Z`. Create the GitHub release from the tag, with that version's changelog section as its notes. Use `gh release create` if `gh` is installed; otherwise give the user the link and the notes.

Never move or reuse a published tag. Fix mistakes with a new patch version.
