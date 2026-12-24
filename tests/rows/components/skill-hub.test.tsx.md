file: `components/skill-hub.test.tsx`
promise: The hub's install check never says it found nothing above a finding it lists (#2539): a `safe` verdict with findings says "Nothing serious found" with the count of findings and lists them under it, a `safe` verdict with none says the check found nothing and shows no count, the community explainer no longer says "only when nothing was found", and the Arabic page counts in its own forms.
promise: A search cut at the hub's best matches says how many are shown and how to find others; one that is not says nothing.
runtime: 3 s
also guarded by: skill-hub.spec.ts (the page through the server)
also guarded by, skills.test.mjs (every word in both languages)
decision: new
