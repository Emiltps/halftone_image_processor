---
name: verify-output
description: Check halftone output visually and numerically against its source image. Use after changing colour separation, dots, SVG export or the preview, or when output looks wrong.
---

# Verify output

Passing tests do not prove the picture looks right. Look at it.

1. Run `npm run sample`. It writes `source.png`, `halftone.svg` and `comparison.png` to `out/sample`, and fails if average light differs by more than 4%.
2. Open `out/sample/comparison.png` and check that:
   - colours and shading match the source at a distance
   - the grey ramp goes smoothly from solid to bare paper
   - dots reach all four edges and corners
   - each ink has its own angle, without obvious stripes
3. Test the changed option at low, default and high values, writing to `out/`:
   `npm run halftone -- out/sample/source.png -o out/test.svg --cell 20`
4. If the browser app or SVG export changed, run `npm run dev`. Change the affected controls, download the SVG, and check in a browser that it matches the preview.
5. Report what you looked at and what you saw. If you could not view the image, say so.

Do not raise the 4% limit to make the check pass. Find the cause first.
