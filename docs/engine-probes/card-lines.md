# Does every Card get its Business line on the pinned Engine? (#1163, spec #1050)

**Yes.** A Card Lead makes from a Conversation carries the line's slug it names as its tenant, and no tenant when it names
none; a turn in which Lead asks the person first makes no Card. The dispatcher starts a Card's worker with the Card's
tenant, and a Card the worker makes takes that tenant unless it names another, also with two workers of two lines
running side by side. The business-lines Skill, with every line and the picking rule, is in every session of Lead, of
another Agent and of a Card's worker, with nobody naming it. Lead's own starting text needs no change (section 2). The
count behind the 90% measure is a script over the Engine's board (section 3).
Measured on 2026-12-02 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and
gtmworks's plugin mounted as an install mounts them.

Run it again with `sh docs/engine-probes/card-lines/run.sh` (about a minute and a half, no Work sandbox). The shared
space, the business-lines Skill with two lines (`pq-learning`, `live-courses`), each line's own Skill, Lead's profile
with this release's starting text and an Agent's profile are made by gtmworks's own code (`lib/engine/skills.mjs`,
`lib/business-lines-skill.mjs`, `lib/engine/agents.mjs`, `lib/company-profiles.mjs`); the three Cards a person gives the
Agent are made by `lib/engine/board.mjs` `makeCard`, as New card makes them, and the corrections by the plugin's line
route (`lib/engine/plugin.mjs` `changeCardLine`, #1156). A step that gets another answer than the one below exits
non-zero. **Run it again at each Engine pin bump**, with `locked-skills/run.sh` and `plugin-tool/run.sh`.

**What a fake model proves.** The model is the stack's fake model (`engine-stack/fake-model.mjs`): what it calls, the
probe's request says. So the probe proves what the Engine does with each choice a model makes (a tenant named, none
named, a question asked first) and that the rule and the lines are in front of the model in every session. How well a
real model follows the rule is what Omar's count after two weeks measures (section 3).

| Question | Answer |
| --- | --- |
| 1. Is the business-lines Skill in every session, with nobody naming it? | **Yes.** A Run of Lead and a Run of another Agent each carry the Skill's picking rule and its lines, and so does each Card's worker. Lead's request also carries its own starting text, and `kanban_create`'s `tenant` field ("Optional namespace for multi-project isolation. Defaults to HERMES_TENANT env if set."). This is the check of #1155 (`locked-skills.md`) made again with the Skill holding two real lines. |
| 2. Does a Card Lead makes from a Conversation sit under the line it picks? | **Yes, for the line the model names.** The choice itself is the probe's (the fake model), so this shows the Engine keeps it, not that a model picks well. A line-specific request whose `kanban_create` names `tenant: pq-learning` makes one Card with that tenant, made by Lead's profile (`created_by: co-…`). Whole-Company work (the Odoo sync) with no tenant named makes a Card with none. An unclear request answered with one question makes no Card; the person's answer in the same Conversation makes it under `live-courses`. A Diagnosis's weak point of `pq-learning` makes its Card under `pq-learning`. |
| 3. Does a Card made by a worker take its Card's line? | **Yes.** The worker of an `pq-learning` Card makes a Card that names no tenant: it carries `pq-learning`. One that names `live-courses` keeps `live-courses`. The worker of a `live-courses` Card, its Run open at the same time, makes `live-courses` Cards. The worker of a whole-Company Card makes whole-Company Cards. **An empty tenant is no tenant**: a Card the `pq-learning` worker makes with `tenant: ""` carries `pq-learning`, so a worker on a line's Card cannot put a Card under Whole Company; a person moves it with the line change (#1162), which is counted (#1232). |
| 4. Is the 90% measure a count? | **Yes** (section 3). On the probe's board: 12 Cards, 9 made by an Agent and 3 by gtmworks for a person (`created_by: dashboard`); one Agent-made Card corrected twice counts once; the 2 Agent-made Cards left under Whole Company and never corrected are the sample, drawn the same again with the same seed. |

# 1. The Engine's behaviour, and where it is in its source

- **A Card's line is set when it is made.** `tools/kanban_tools.py` `_handle_create` makes the task with
  `tenant=args.get("tenant") or os.environ.get("HERMES_TENANT")`: a tenant named wins, and a missing or empty one falls to
  the environment's.
- **A Conversation names none by itself.** The gateway strips `HERMES_TENANT` from its own environment at its start
  (`hermes_cli/gateway_runtime_start.py` `DAEMON_STRIPPED_ENV`), so a Card Lead makes in a Run API session has the tenant
  Lead names, or none.
- **A worker carries its Card's.** The dispatcher puts the Card's tenant in the worker's environment
  (`hermes_cli/kanban_db_dispatch.py`, `env["HERMES_TENANT"] = task.tenant`), and the worker's own interpreter takes it
  from the Card's context before its tools load (`gateway/session_kanban.py` `bind_worker_context`). Each worker is its
  own process, so two workers never share one tenant.
- **The Skill reaches every session** through the managed `skills.auto_load` (`scripts/engine-managed.yml`), which a
  worker's session reads too (`locked-skills.md`).

ADR 0038's reading, "a task the worker makes takes it when none is given", holds; this probe adds that an empty
tenant counts as none given.

# 2. Lead's own starting text

No change. The rule for picking a line lives in the business-lines Skill (`lib/business-lines-skill.mjs`
`businessLinesSkill`), which every Agent loads in every session (question 1) and which gtmworks rewrites whole whenever a
line is made, so Lead always reads the Company's lines as they stand. Lead's starting text (`lib/company-profiles.mjs`
`leadSoul`) names neither Cards nor lines: in a person's Conversation it does the job itself, and it makes a Card when
the person asks for one (#1128, decision 0098). When it does, the Skill's rule is what it reads, so nothing in the
starting text contradicts it, and putting the rule there too would be a second copy that a Company with no line would
read as well. The Skill already holds each part of the ticket's rule: name the slug when no Card hands a line down; name none for
whole-Company work; a Card made on another Card takes its line; ask the person one question when unsure; read the line's
own Skill first; a weak point's Card takes the weak point's line (`tests/business-lines.test.mjs`).

# 3. Counting the measure after two weeks

The measure (decision 0092, question 8): two weeks after Business lines reach the install, at least 90% of the Cards any Agent
made sit under their right line; right means no line-change comment, and not left under Whole Company while the work
belongs to a line; Omar checks 20 random Whole Company Cards.

`docs/engine-probes/card-lines/count.mjs` counts it from the Company's Engine board, over the Kanban plugin's own routes
(`GET /board?include_archived=true`, `GET /tasks/<id>`) with the Engine's key, and changes nothing:

```
ENGINE_MANAGE=http://<the Company's Engine>:9119 ENGINE_KEY=<its key> \
  node docs/engine-probes/card-lines/count.mjs --from <the day lines arrived> --to <two weeks later> [--seed <text>]
```

From a machine that reaches the management listener but holds no copy of the repository (an install's `web` container
reaches its Engines; ADR 0018), pipe it: `node --input-type=module - --from … --to … < count.mjs`. It prints:

1. **made**: the Cards whose maker (`created_by`) is an Agent's profile, `co-<company id>` (Lead) or `ag-<agent id>`,
   made in the window, archived ones included. A person's Card, made through gtmworks, has the maker `dashboard`.
2. **corrected**: those with at least one comment in the line route's fixed form, author `gtmworks`, body
   `Line changed: <old> -> <new>, by <person>` (#1156, the comment #1162's change leaves). A Card corrected twice counts
   once.
3. **whole company**: those not corrected that still carry no tenant, and a sample of 20 of them (all of them when there
   are fewer), drawn by a seeded shuffle so the same seed draws the same Cards. Omar reads each and counts the ones whose
   work belongs to a line: `wrong`.
4. **share right** = (made − corrected − wrong / sampled × whole company) / made; at least 0.90 passes. When every Whole
   Company Card was read, it is exact.

`tests/card-line-count.test.mjs` holds the count to this record.

# 4. The run

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
managed configuration: this release's scripts/engine-managed.yml (skills.auto_load [company-knowledge, business-lines], the kanban toolset on every Agent); gtmworks's plugin mounted read-only
the Company: cs-11111111111111111111111111111111 holds business-lines with pq-learning and live-courses, and line-pq-learning, line-live-courses; Lead co-111… with this release's starting text (lib/company-profiles.mjs leadSoul) and ag-aaa…, made by lib/engine/agents.mjs
question 1: Lead's Run completed: its request carries the picking rule true, the lines true, its starting text true, and kanban_create's tenant field true
question 1: ag-aaa…'s Run completed: its request carries the picking rule true, the lines true, Lead's starting text false
YES question 1: the business-lines Skill, with every line and the picking rule, is in the session of Lead and of another Agent without anyone telling them; Lead's tools take a tenant
question 2: a line-specific request: Run completed; Cards made 1, tenant "pq-learning", made by co-111…
question 2: whole-Company work: Run completed; Cards made 1, tenant null
question 2: an unclear request: Run completed, Lead answers "Which line is this video for: PQ Learning (the platform) or the live courses?"; Cards made 0
question 2: the person's answer in the same Conversation: Run completed; Cards made 1, tenant "live-courses"
question 2: a Diagnosis's weak point of a line: Run completed; Cards made 1, tenant "pq-learning"
YES question 2: a Card Lead makes from a Conversation carries the slug it names as its tenant, and none when it names none (whole-Company work); a turn that asks the person first makes no Card, and the answer's turn makes it under the line; a weak point's Card carries the weak point's line
question 3: three Cards made by gtmworks's own call, given to ag-aaa…: tenants "pq-learning", "live-courses", null; made by "dashboard"
question 3: the parents' workers ended ["done","done","done"]; their sessions carried the picking rule true; the pq-learning and live-courses workers' Runs were open at the same time true ([1796187003,1796187022] and [1796187003,1796187023], in seconds)
  a Card made on the pq-learning Card, naming no tenant: tenant "pq-learning", made by ag-aaa…
  a Card made on the pq-learning Card, naming live-courses: tenant "live-courses", made by ag-aaa…
  a Card made on the pq-learning Card, naming an empty tenant: tenant "pq-learning", made by ag-aaa…
  a Card made on the live-courses Card, naming no tenant, beside the first: tenant "live-courses", made by ag-aaa…
  a Card made on the whole-Company Card, naming no tenant: tenant null, made by ag-aaa…
YES question 3: the worker is started with its Card's tenant, and a Card it makes takes that tenant unless it names another; two workers side by side keep their own; a worker on a whole-Company Card makes whole-Company Cards. An empty tenant is no tenant, so a worker on a line's Card cannot put a Card under Whole Company
question 4: the board holds 12 Cards, 9 made by an Agent (Lead's and the worker's), 3 made by gtmworks for a person (["dashboard"])
question 4: count.mjs from 2026-12-02 to 2026-12-03: made 9, corrected 1 (t_31edd6c2), whole company 2, sample 2: Fix the Odoo invoice sync ec54cf | Shared page post ec54cf; the same seed draws the same sample true
question 4: with none of the sample found wrong, the share right is 0.889
YES question 4: the Cards an Agent made are told apart from a person's by their maker; a Card corrected twice counts once; the Whole Company sample is every Agent-made Card left with no line and not corrected, drawn again the same with the same seed
```
