file: `company-skills.test.mjs`
promise: Each Agent's skills are read from its own Hermes profile, in the Engine's order, with its description, category, lock and provenance, the shared ones marked; a SKILL.md is written into an Agent's own profile only, rewritten whole, never over a shared skill, and one with no usable header is refused (#343)
promise; each change is checked and logged by the database, a shared name is refused, and a skill is switched on that profile alone, while the essential skill is refused before the Engine is asked (#180)
promise; one Agent's page reads its own list only, leaves the team's and the essential skills out, and marks only what the Engine's learning graph says it wrote on its own.
promise: A skill write and a switch whose log fails are still told as made and end with exactly one log row, on retry or by the worker's pass, and a switch the Engine refuses is dropped and never logged (#370).
promise; an Agent's page marks a Skill the learning graph says it wrote while it worked ("learn") as learned, as it does one the background review wrote (#2537).
promise: The Skills page (#2039) reads every Agent's Skills, the shared folder's included, main Agent first, each named by its own SKILL.md and marked learned when the learning graph says so, in one batched call for the lists and one for the SKILL.md texts, a shared SKILL.md read once; an Agent whose profile cannot be read has none.
runtime: 0.2 s
also guarded by: skills.spec.ts
also guarded by; agent-skills.spec.ts
also guarded by; supabase/tests/held_agent_changes.sql
decision: keep
decision, extended (#370)
decision, extended (#2537)
decision, extended (#2538)
