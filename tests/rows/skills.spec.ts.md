file: `skills.spec.ts`
promise: The skills screen lists the main Agent's Hermes profile skills and writes one; an Agent's own switches are on its page in Settings (#180).
promise: It lists every Agent's Skills by plain name in their groups and switches one for one Agent at once, with Saved, a toast, Undo and one log row each; writing one is behind Add a skill (#2039).
promise: (#343)
runtime: 17.3 s
also guarded by: company-skills.test.mjs (the service)
decision: keep (#218, case by case above)
decision, extended (#2039)

## Cases

| `skills.spec.ts` "the skills screen lists and changes the skills in the agent's Hermes profile" | stays | A real save through the server into a fake Engine (#343, #2039): the list comes first with each Skill by its plain name in its group; behind Add a skill a SKILL.md with no header is refused and nothing is written, a written and an uploaded one reach the profile, and a shared skill is never rewritten; back on the list, Lead's switch turns the written Skill off and Undo on in the Engine, with Saved and a toast, the shared one has no switch and says why, and each change is a line of the Company log. The pictures at 390 and 1440, English and Arabic, light and dark, come with it. |
| `skills.spec.ts` "a Skill is switched off for one Agent from the Skills page in at most 3 presses at 390" | stays | Karim's case on the local stack: the Lead chip, then the switch, and the Engine holds it off (#2039). |
| `skills.spec.ts` "a Viewer reads an agent's skills and is offered no change" | stays | Permissions on the real screen: a Viewer reads the main Agent's skills and is offered no Add a skill, write, upload or switch, even at Add a skill's own address; `check_skill_write` refuses the change on the server (`supabase/tests/skill_writes_checked.sql`). |
| `skills.spec.ts` "a Skill switched off is still off when the person comes back to the Skills page from another one" | stays | Only the whole app has the router's kept pages (`staleTimes`), where the list as it was before the switch came back for up to five minutes. |
