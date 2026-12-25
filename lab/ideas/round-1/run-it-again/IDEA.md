# Run it again

**The problem.** A launch, a monthly report or a new branch is nearly the same set of Tasks every time. The second time a person writes them all again from memory, and the Agents make the same mistakes again, because what was sent back last time is buried in the old Tasks. It is baseline task 3 (12 presses, 131 letters retyped) once for every Task of the set.

**Today, for a launch of 9 Tasks.** Open last time's Tasks one by one, write each again with the new product, choose the Agent, set what waits for what, and remember what you corrected. Or ask the main Agent to plan it: it makes a new plan, without last time's corrections unless you tell it.

**With it.** Open the finished Task, press **Run it again**, and say what it is for this time in one sentence. The main Agent reads last time's Tasks, their order, what you sent back and what you were asked. It shows last time beside this time, line by line, with each lesson written in and removable. What stopped the work for an answer last time is asked now, at the start. One press makes the Tasks. In the prototype: 3 presses and one sentence, then the answers.

**What it stands on in the Engine (v1.1.0).** All of it is Kanban's own record, in `hermes_cli/kanban_db.py`:
- `create_task(parents=…)` for the order. Run in the pinned image: a Task with an unfinished parent stays in Todo, and becomes ready the moment the parent is done.
- `list_runs`, `list_events` and `list_comments` for what was sent back and why. Run in the pinned image: a send-back leaves an attempt with outcome `changes_requested` and its reason. A person's own send-back is a comment under their name (`lib/company-card-review.mjs`).
- `idempotency_key`, so a second press does not make the set twice.
- Hermes has no Task templates (the column `workflow_template_id` exists and nothing reads it), so nothing is copied: the finished Tasks are the template.

**What it costs.** One Run of the main Agent to rewrite the list, with last time's Tasks in it: some thousands of words for 9 Tasks. Then the Tasks themselves, as today. A smaller build than the sheet: one page, one Run with a fixed form of answer, and the create call that exists. Risk: a lesson read wrongly becomes a wrong instruction, which is why every one is shown and can be left out before anything starts.

**What people data it keeps.** Who started the set: the row gtmworks keeps today for every Task a person makes (`public.kanban_cards`: company, Task, who made it). Nothing new.

**Left out.** A library of templates, repeating by itself on a date (a Routine does that), and Plan boards, which can already be copied.

**Not proved.** The test Engine has no model, so how well the rewriting folds in real corrections is not shown. Tasks that were never linked to one parent have to be picked by hand; the prototype shows only a linked set.

**It failed if, two weeks later,** fewer than one finished set in five was run again, or people switch off or rewrite more than a third of the lines before starting.
