# Can Lead fill in a Business line's detail when asked, on the pinned Engine? (#1164, spec #1050)

**Yes.** A line's own Skill, `line-<slug>`, sits in the Company's shared space unlocked, and Lead's own `skill_manage`
patch of it is taken and written in the space, under the heading of the part Lead was asked to fill in, every other part
as it was. The same patch of the `business-lines` Skill is refused, and that Skill stays as gtmworks wrote it. The rule
that tells Lead how to fill in a line's detail is in the `business-lines` Skill, which every session loads, and each
line's Skill is in Lead's Skills index under a description well within the Engine's 60 characters.
Measured on 2026-12-02 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and
gtmworks's plugin mounted as an install mounts them.

Run it again with `sh docs/engine-probes/line-detail/run.sh` (about a minute, no Work sandbox). The shared space, the
business-lines Skill with two lines (`rs-learning`, `live-courses`), each line's own Skill and Lead's profile with this
release's starting text are made by gtmworks's own code (`lib/engine/skills.mjs`, `lib/business-lines-skill.mjs`,
`lib/engine/agents.mjs`, `lib/company-profiles.mjs`). A step that gets another answer than the one below exits non-zero.
**Run it again at each Engine pin bump**, with `locked-skills/run.sh` and `card-lines/run.sh`: it leans on how the
Engine finds and guards a Skill of `skills.external_dirs` (section 1).

**What a fake model proves.** The model is the stack's fake model (`engine-stack/fake-model.mjs`): what it calls, the
probe's request says. So the probe proves what the Engine does with Lead's edit and that the rule for it is in front of
Lead, not how well a real model follows the rule.

| Question | Answer |
| --- | --- |
| 1. What does Lead see? | `business-lines` listed from the space and locked; `line-rs-learning` listed from the space and **unlocked**, described "Business line: RS Learning" (26 characters). A Run of Lead carries the rule for filling in a line's detail and the line's Skill in the Skills index, with nobody naming either. |
| 2. Is Lead's edit of a line's own Skill taken? | **Yes.** Asked in a Conversation to fill in RS Learning's audience, then its measure (its Odoo products, its ad campaigns and that it is provisional), Lead's `skill_manage` patch of each part's heading and placeholder is done, and the space's `line-rs-learning` holds each under its heading, every other part as it was. `line-live-courses` is unchanged. |
| 3. Is Lead's edit of the business-lines Skill refused? | **Yes.** "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change it", and the Skill is unchanged. |

# 1. The Engine's behaviour, and where it is in its source

- **A Skill of the shared space is found and patched where it is.** `tools/skill_manager_tool.py` `_find_skill` looks in
  the profile's own folder, then in each folder of `skills.external_dirs`; `_patch_skill` replaces the text in that
  `SKILL.md` and writes it back in place (`_guarded_write`). The only thing that refuses a foreground patch of an
  external Skill is the lock (`tools/skill_manager_guards.py` `_locked_guard`); the external-folder guard
  (`_background_review_delete_guard`) is for the background curator's deletes only.
- **The lock is the profile's own, by name** (`locked-skills.md`): every profile holds `business-lines` and
  `company-knowledge` locked, and no line's Skill, so the line's Skill is editable by every Agent that reads the space.
  The spec asks for Lead; ADR 0020 adds no limit before a real problem.
- **The description stays within the index's limit**: `_guarded_write` refuses a write that changes the description to
  one longer than the index shows (`_description_budget_error`), and a patch of a part never touches the front matter.

# 2. The line's own Skill

gtmworks makes it (`lib/business-lines-skill.mjs` `lineSkill`) with the line's name and description, then one `##`
heading for every part of the line's detail (`lineParts`): Audience, Offerings, Prices and currency, Rules, Language,
Look, Monthly target and Measure. Each part says "Not written yet." until someone writes it; the Measure names the
line's Odoo products and its ad campaigns and says "Provisional: yes" until the Company says otherwise, so the Analyst
writes the word beside the line's numbers. A heading and its placeholder are one unique text, the anchor of Lead's patch.
A rename (#1159) changes only the front matter, the `#` heading and the description above the first part, so it keeps
what Lead wrote.

# 3. The run

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
managed configuration: this release's scripts/engine-managed.yml (skills.auto_load [company-knowledge, business-lines]); gtmworks's plugin mounted read-only
the Company: cs-11111111111111111111111111111111 holds business-lines with rs-learning and live-courses, and line-rs-learning, line-live-courses as lib/business-lines-skill.mjs lineSkill makes them; Lead co-111… made by lib/engine/agents.mjs
question 1: Lead lists business-lines external/locked, line-rs-learning external/unlocked, described "Business line: RS Learning" (26 characters)
question 1: Lead's Run completed: its request carries the rule for filling in a line's detail true, and the line's Skill in the Skills index true
YES question 1: Lead reads both Skills from the shared space, business-lines locked and the line's own unlocked; the rule for filling in a line's detail and the line's Skill in the index are in Lead's session without anyone naming them
question 2: the audience: Run completed, skill_manage done; the measure: Run completed, skill_manage done
question 2: the space's line-rs-learning now holds each under its heading, every other part as it was true; line-live-courses unchanged true
YES question 2: Lead's skill_manage patch of a line's own Skill is taken and written in the shared space, under the heading of the part it was asked to fill in
question 3: Run completed, skill_manage "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; business-lines unchanged true
YES question 3: Lead's skill_manage patch of the business-lines Skill is refused, and the Skill stays as gtmworks wrote it
```
