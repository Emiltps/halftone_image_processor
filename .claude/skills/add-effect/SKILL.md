---
name: add-effect
description: Add a new image effect, dot shape, colour split or output option across the core, command line tool, browser app, tests and docs. Use when asked for a new way to process images in this repository.
---

# Add an effect

Work from the core outwards, so both interfaces share one implementation.

1. **Find where it fits.** The pipeline has four stages:
   - Adjustments, image to image: `src/core/adjust.ts`
   - Colour split, image to ink planes: `src/core/color.ts` for CMYK, `src/core/palette.ts` for custom inks
   - Screening, plane to marks: `src/core/halftone.ts`
   - Output, marks to a file: `src/core/svg.ts`

   Change one stage if possible. Put a distinct effect in its own file, and export it from `src/core/index.ts`.
2. **Add options.** Types go in `src/core/types.ts`; defaults, limits and validation go in `src/core/options.ts`. Defaults must keep existing output the same.
3. **Write tests** in `test/` for behaviour that can be measured: blank input, solid input, coverage, image corners and invalid options.
4. **Add the command line option** in `src/cli/main.ts`, including the help text, with a test in `test/cli.test.ts`.
5. **Add the browser control** in `src/web/index.html` and `src/web/main.ts`. If the effect makes a new kind of mark, update `src/web/preview.ts` so the preview matches the SVG. Add a test in `test/browser`.
6. **Check the result** with the `verify-output` skill.
7. **Update** the README options table and `CHANGELOG.md`.

Keep the core free of DOM and Node APIs, and do not add a dependency without asking.
