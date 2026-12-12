file: `components/settings-lazy-revealed.test.tsx`
promise: A lazy part of Settings whose server copy was moved into place before the interface language changed hydrates in the language it was drawn in, with no mismatch (React #418), then follows the new one (#2869).
runtime: 1 s
also guarded by: first-run.spec.ts "alone or with a team" (the language switched on Settings in the whole app)
decision: new (#2869)
