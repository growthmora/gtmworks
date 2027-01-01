---
status: accepted
date: 2026-12-30
---

# A Target is a number a person sets on a figure gtmworks reads, and a Decision's expected number stays words

A target is words today, in three places that nothing ties to a figure: a Business line's Skill
([ADR 0038](0038-a-cards-business-line-is-its-engine-tenant.md), item 3), the numbers of a Goal on a Whiteboard, and an Agent's own
instructions. This records what a target is as data, who sets it, where it is kept, what reads it, and what a figure that falls
behind starts (Omar, 2026-12-30, #5532).

> Amended by #5940 (2027-01-01): a Target may stand on a **Saved figure**, which an Agent proposed, another checked and an
> Administrator switched on (item 1), and its window may be a week (item 3). Why: a Company is held to numbers that are in none of
> the page's own figures, and whoever works to a weekly number cannot wait for the month. What item 1 guards against stays kept:
> gtmworks reads a Saved figure itself, with no model, and the Agent held to it is never the only one who checked it.

**Built with #5940:** items 1, 3 to 6 and 9 to 11 for the whole Company, on the Numbers page and in the Agents' tool. **Decided, not
built yet:** a Business line's own Target (item 2), waking an Agent whose figure falls behind (item 8), and a Target's words in the
Inbox and in a Goal (items 5 to 7 and 9), an Agent's proposal to change one among them.

## Context

- gtmworks reads spend, leads, sales and revenue with no model for the Numbers page, for the whole Company and its last 7 or 30
  days. What counts as a sale or a lead is a rule kept in the main profile's plugin data (`lib/engine/gtmworks-plugin/sales.py`).
  Those figures are to be handed to the Agents by a tool
  ([ADR 0102](0102-a-numbers-page-figure-is-read-by-gtmworks-and-an-agent-reaches-every-other-source-whole.md), item 1), which
  already says that results are judged against targets.
- Read in the pinned Engine (Hermes v1.1.0), nothing holds a number a figure is to reach: a goal given in a chat is one session's
  own, free text judged by a model (`hermes_cli/goals/manager.py`); a Kanban task's completion contract takes a repository or a
  pull request only (`hermes_cli/kanban_pr_acceptance.py`); a cron job's gate is the script gtmworks already uses for a look
  ([ADR 0079](0079-a-routine-that-runs-only-when-something-is-new-looks-with-gtmworkss-own-fixed-code.md)).
- An Agent that works out sales against the target in a Routine costs a Run each day, also on a day when nothing is behind, and
  reads the target from words that another place may state differently.
- [ADR 0101](0101-the-main-agent-agrees-to-a-decision-under-a-strategy-a-person-handed-over.md) asks a Decision that the main
  Agent agrees to by itself for the number it expects, and rejected "each Agent agrees for the number it owns" because a target
  was not data.
- The install owner wants each Agent to have a goal and what it is held to account for, so that the main Agent can hold it to
  account.

## Decision

1. **A Target is the number one figure is to reach in one calendar month, and only a figure gtmworks reads itself takes one**: a
   figure of the Numbers page, read with no model (ADR 0102, item 1), such as revenue, sales, leads, what a lead costs and what a
   sale costs; or a Saved figure, a question to a source that gtmworks asks again by itself, once an Agent other than the one that
   looks after it checked it and an Administrator switched it on. A figure typed in, or brought by an Agent's own read, takes none. Spend takes none: what may
   be spent is a limit and belongs to the mandate.
2. **It is for the whole Company or for one Business line.** A line's figure needs the line's own counting, so which products and
   which campaigns are a line's is picked and kept beside the Company's counting rule. It stops being words in the line's Skill,
   which ends the provisional split of ADR 0038, item 6.
3. **The period is a calendar month or a week, from Monday.** A Target holds for every window from one on, and a window may have its
   own. A Saved figure has one window, its own, and its Target the same. There is none for a quarter or a year.
4. **It says which way**: at least, for revenue, sales and leads; at most, for a cost.
5. **An Administrator sets it and changes it, on the Numbers page, beside its figure.** No Agent changes one, and none is handed
   over as a Goal or a Strategy is (ADR 0101, item 2). An Agent proposes a change with its evidence; the proposal waits in the
   person's Inbox, and a person answers.
6. **The number has one home** ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md), split by fact). The figure it is
   on, its Business line, its month, its number, its way and the Agent that looks after it are kept by gtmworks's plugin in the main
   profile's data, beside the counting rule they are counted by. Who set it, and when, is about a person and is gtmworks's own.
   Nothing else holds the number: a Goal on a Whiteboard names a Target and shows it as it is read then, by the reader's right, and
   keeps none of it (as [ADR 0096](0096-what-came-back-is-read-live-and-marks-the-decision-over-it.md) does for what came back); a
   Business line's Skill holds no monthly target; the Inbox shows the same number.
7. **What reads it**: the Numbers page; the tool of ADR 0102, which hands a figure with its Target, the month, the days left and
   the verdicts of the months before; a Routine's look (item 8); a Goal; the Inbox.
8. **A figure that falls behind wakes the Agent that looks after it, and a figure that keeps up wakes nobody.** gtmworks compares
   the month so far with the Target's pace, a straight line across the month's days, with no model. Behind it, the Agent is woken
   with the figures, in a Routine of its own whose look is this comparison (ADR 0079), once a week at the most while the figure
   stays behind. It finds why and proposes Decisions (ADR 0101), and the person is told in the Inbox.
9. **At the month's close the verdict is kept with the Target**: what the figure came to as it was read then, and whether the
   Target was reached and by how much it was missed. It is told in the Inbox and to the main Agent. A counting rule changed later
   does not work it out again.
10. **One Agent looks after each Target**: the main Agent, unless an Administrator names another. An Agent whose work has no figure
    that gtmworks reads gets no number made up for it. It is held to account by its work: the Decisions it looks after, judged on
    their day (ADR 0101, item 6), what it handed in, and the exams. The main Agent holds its team to account from both.
11. **The number a Decision expects stays words of the Decision** (ADR 0101, item 4), judged by the main Agent on its day. It is
    not a Target.

## Considered options

- **A Target on any number, one typed in or one an Agent reads included.** Rejected: the Agent held to the number would then say
  whether it was reached.
- **Weeks and quarters as well.** Rejected at first: more to set, and a question of which one the team is held to. The week was
  taken in with #5940; the quarter stays out.
- **An Agent sets a Target, or one is handed over like a Strategy.** Rejected: whoever is measured does not hold the measure. An
  Agent that finds one wrong proposes another.
- **Set on the Goal of a Whiteboard.** Rejected: a Whiteboard is optional and private until shared, so a Company with none would
  have no Target, and the number would again stand in two places.
- **A row in gtmworks's database, with a copy in the Engine for the look.** Rejected: it is the copy ADR 0039 removed, and the
  look, the tool and the counting rule are all in the Engine.
- **Every Agent has a number.** Rejected: a count made up for work that has no read figure is met by making more of the thing,
  not better.
- **A Decision's expected number as a Target.** Rejected: most are on what gtmworks does not read, so they would be refused or
  filled in for show. Filling in what came by code, when a Decision names a read figure, can be added later.
- **The tool keeps money figures from an Agent that answers a Member who may not see money.** Rejected: the Agent reads the same
  from its Apps (ADR 0102, item 4), so the limit would hold nothing
  ([ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md)). What a person sees on the page stays by their Role.
- **A pace learned from the months before.** Rejected for now: a straight line is understood at a glance, and the weekly limit
  bounds what a wrong wake costs.

## Consequences

- The Numbers page has to read a calendar month and one Business line, and a Business line has to say what is counted as its own.
- A figure whose sales come late in a month reads as behind early in it. The Agent is then woken once a week for nothing until a
  pace of its own exists.
- The Routine that works out sales against the target every day can go: its Agent is woken when a figure is behind.
- A Company whose sales are in no connected App has no Target until gtmworks reads them.
- Where a Business line's Skill, an Agent's instructions or a Goal's words state a target today, each Company's team puts them
  right when Targets are built. That is install work.
- How the main Agent holds an Agent to account by its work is not decided here: it waits for the exams and the mandate.
