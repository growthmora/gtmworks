file: `motion-tokens.test.mjs`
promise: Every keyframe under `app/` is written once, under one name, and no two names hold the same frames; no stylesheet under `app/` gives a part `transition: all`, a `transition` with no property or `transition-property: all`, and no component of ours outside `components/paperclip/` uses Tailwind's `transition-all` (#566).
promise: Kept from the retired `motion-reference.test.mjs`, without the design reference (#271)
promise; the six motion tokens are held to `DESIGN.md`'s front matter by `design-values.test.mjs` (#1293).
runtime: 0.1 s
also guarded by: components/motion.test.tsx (each part's motion)
decision: new (#271, #566)
