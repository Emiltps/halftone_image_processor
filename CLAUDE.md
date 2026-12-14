# Halftone Image Processor

Turns images into layered halftone dots, in CMYK or custom inks, as SVG, PNG or JPG. One core is shared by a browser app and a command line tool.

## Commands

- `npm run check`: type check, test and build. Run it before every commit.
- `npm run test:browser`: Playwright tests of the built app. Run them after changing `src/web`.
- `npm run sample`: write a comparison to `out/sample` and check tone
- `npm run dev`: browser app
- `npm run halftone -- <image> -o out/result.svg`: command line tool

## Rules

- `src/core` stays free of DOM and Node APIs. Image decoding and file access belong in `src/cli` and `src/web`.
- Defaults, limits and validation live in `src/core/options.ts`, so both interfaces behave the same.
- Node runs the TypeScript directly: use `.ts` in import paths, and no enums, namespaces or parameter properties.
- This repository is public. Never commit secrets, personal images or local paths. Put experiments in `out/`.
- Work on a branch and merge through a pull request. Do not push to `main`.
- Commits and pull requests carry no AI attribution lines.

## Skills

Project skills are in `.claude/skills`: `commit`, `add-effect`, `verify-output` and `release`.
