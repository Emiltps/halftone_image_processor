# Contributing

## Set up

Use Node.js 24 or newer, then run `npm ci`. For the browser tests, also run `npx playwright install chromium webkit` once. CI runs all of the checks below.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the browser app |
| `npm run halftone -- --help` | Run the command line tool |
| `npm test` | Run the tests |
| `npm run test:browser` | Test the built app in Chromium and WebKit, the engine Safari uses |
| `npm run sample` | Write a source and halftone comparison to `out/sample` |
| `npm run check` | Type check, test and build |

## Project layout

- `src/core`: colour separation, dots and SVG. No browser or Node APIs, which `npm run typecheck` enforces.
- `src/cli`: command line tool
- `src/web`: browser app
- `test`: tests for the core and the command line tool, with browser tests in `test/browser`

## Make a change

1. Branch from an up-to-date `main`, for example `feat/line-screen` or `fix/edge-dots`.
2. Keep each commit to one logical change, with its tests. `npm run check` should pass at every commit.
3. Add user-visible changes to `CHANGELOG.md` under Unreleased.
4. Open a pull request and wait for CI to pass.

### Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`.

- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`
- Scopes: `core`, `cli`, `web`. Leave the scope out for anything else.
- Write the summary as an instruction, such as `fix(core): fill dots at image corners`. Use the body to explain why when it is not obvious.

### Keep private things private

This repository is public, and its history is permanent. Do not commit secrets, personal photos, images you have no right to share, or paths from your own computer. `out/` is ignored, so use it for experiments.

## Maintainers: publishing

Merging to `main` publishes the app to <https://emiltps.github.io/halftone_image_processor/> once all checks pass. This needs Settings > Pages > Source set to GitHub Actions.

## Maintainers: protect main

After CI has run once, go to Settings > Rules > Rulesets on GitHub and add a branch ruleset for the default branch. Set enforcement to Active, then turn on:

- Require a pull request before merging
- Require status checks to pass, with the `check` job selected
- Block force pushes
