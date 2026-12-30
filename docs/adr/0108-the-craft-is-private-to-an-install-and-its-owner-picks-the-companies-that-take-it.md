---
status: accepted
date: 2026-12-30
---

# The craft is private to an install, and its owner picks the Companies that take it

A team that learned how to market one Company starts the next one from nothing. Its methods sit in that Company's Skills and files,
mixed with the Company's numbers and customers, and nothing carries a Skill from one Company to another. This records what may leave
a Company, whose it is and how it moves (Omar, 2026-12-30, #5536).

**Decided, not built yet.** A Company's shared Skills hold what they hold today until the spec that follows is built.

## Context

- Each Company has its own Engine, its own shared folder of Skills and its own Work sandbox
  ([ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)), so that no fact of one reaches another.
- gtmworks is public under the MIT licence. What ships in it is anyone's and cannot be taken back.
- gtmworks already writes three Skills into every Company's shared folder and locks them there: `company-knowledge`,
  `business-lines` and `task-drafts` (`lib/shared-skills.mjs`). A text it changed is written again at the next start.
- Hermes has its own ways to bring one Skill to several Engines (#5529). Its Skills hub reads one repository, updates only when it is
  asked and skips a copy that was edited. A Skill its plugin registers ships in the public repository. A second shared folder needs a
  mount in each Engine.
- Every Agent learns by itself in its own memory and Skills ([ADR 0062](0062-every-agent-learns-by-itself.md)), and the main Agent
  manages its team by itself
  ([ADR 0104](0104-the-main-agent-manages-its-team-by-itself-and-a-person-who-asks-it-has-their-own-roles-right.md)).

## Decision

1. **The craft is the way of doing a thing:** a method, a guide for a case, and what the install owner likes in any Company's work. A
   number, a name, a price, a customer, a product and a decision are a Company's and stay in it. Where a craft Skill needs such a
   value it leaves a blank with a name, and each Company keeps the value in its own pages
   ([ADR 0109](0109-a-companys-memory-is-its-pages-and-a-recall-server-of-its-own-and-what-is-saved-is-in-english.md)). Where a
   Company's own taste differs from the craft's, the Company's wins.
2. **It is the install owner's, kept once for the install** and outside every Company's Engine. No Company's Agent reaches the
   original, and removing a Company takes nothing from it. gtmworks ships the place and no craft. The roadmap's ready-made marketing
   team does not ship either: a team and its craft are an install's own.
3. **The install owner picks the Companies that take it.** A Company takes all of it or none, and a new one has none until it is
   picked.
4. **In a Company it stands among the shared Skills, locked.** gtmworks writes it there as it writes its own three, and again when it
   changes. Nobody changes it from inside a Company, and an Agent goes on writing what it learns of its Company in its own memory and
   Skills. A way for a Company to change a method is postponed, to keep the first version simple.
5. **It grows only when the install owner asks.** They tell the main Agent what should reach the other Companies. It shows them the
   text in its final words, without the Company's facts, and gtmworks checks that text for what it knows to be private, as it checks a
   report to its own public repository ([ADR 0083](0083-an-app-is-connected-in-the-chat-and-an-agent-reports-a-fault-itself.md)).
   They read it and press. No Agent proposes a lesson, and any other Member who asks is told whose the craft is. The gates on
   publishing and spending open in time and this one does not: what has reached another Company cannot be called back.
6. **A lesson says in its own text what it is worth:** an observation, a hypothesis, a test or proven knowledge, with the conditions
   it holds in and the number of Companies it held in. A grade rises when a separate test gives the same result, and none is skipped.
   What an Agent read outside starts as a hypothesis. A platform's own statement stands with its source and the day it was read.
7. **Every change has a record** of who made it and when, and one press puts the former text back in every Company that takes the
   craft.

## Considered options

- **Ship the craft, or its basics, with gtmworks.** Rejected for now (Omar): whoever owns an install decides whom to share it with.
  What is private can be published later, and what is published cannot be withdrawn.
- **A Company's team writes its own way beside the original.** Postponed (Omar): one more thing to build and to read.
- **A Company's team edits its copy.** Rejected: an edited copy stops taking what is improved, and ten Companies would end with ten
  crafts.
- **The main Agent proposes a lesson once a second test confirmed it.** Rejected (Omar): on request is better.
- **A lesson goes up as soon as it is written, with its grade on it.** Rejected: a team writes dozens in a week and nearly all were
  seen once, so every Company would act on them and one person would read them all.
- **Hermes's Skills hub over a private repository.** Rejected as the way down: each Engine would hold a token, somebody would have to
  ask for each update, and a copy could be edited.

## Consequences

- Where the install keeps the original, in files or in its database, is the spec's to choose.
  [ADR 0017](0017-hermes-keeps-skills-knowledge-rules-steps-and-usage.md) keeps Skills in the Engine alone, and no Engine stands above
  the Companies, so either one is an exception to it.
- An Agent's own Skill of the same name would hide a shared one. The craft's names begin with `craft-` and are held as a Business
  line's `line-` names are.
- The write that exists carries one SKILL.md and no file beside it. A craft Skill with a script needs more.
- Private means not published. A Member who talks to an Agent can ask it to say what it follows, and nothing holds that back today.
  Who may, in a Company run for someone else, is decided in #5548.
- The check knows the names of the Company and its Members, addresses, phone numbers and keys. It does not know a customer's name or a
  product, which is why a person reads every text.
- The first craft is taken from the Company whose files hold it today, and the install owner reads it once before any Company takes
  it.
- The answers of an exam stay out of what a Company takes, because its Agents could read them there. The rest is the exams spec's.
- If an Agency comes to stand above Companies (#5547), that decision says whether the craft is the Agency's.
