---
status: accepted
date: 2026-12-30
---

# A figure of the Numbers page is read by gtmworks and handed to the Agents, and an Agent reaches every other source whole

A Company's team can be fed from outside gtmworks: scheduled programs that write figures into its shared folder, a program that
takes names out before an Agent reads, a help desk its Agents send requests to. This records where each of those goes once the
Company does it itself, and what is counted to say that its ordinary day runs with nobody outside in the path (Omar, 2026-12-30,
#5533; the inventory is #5526).

**Built with #5940:** the tool of item 1, `gtmworks_figures`, which hands the Agents the page's own figures and the Company's Saved
figures. **Decided, not built yet:** the Inbox does not say a request's kind, and no proof has run.

> Amended by #5940 (2027-01-01): item 1 also covers a **Saved figure**, a question to one of a Company's own Apps that an Agent
> proposed, another checked and an Administrator switched on. gtmworks asks it again by itself, so from then on it is a figure of
> the page and no Agent's own reading (item 2).

## Context

- Hermes has a job that is only a script and wakes no model. gtmworks refuses it on a Routine, because the script runs where the
  Company's model sign-in and its Members' private Conversations are
  ([ADR 0079](0079-a-routine-that-runs-only-when-something-is-new-looks-with-gtmworkss-own-fixed-code.md)). So a read that writes a
  file for the team is, inside gtmworks, an Agent's Routine with a model Run, or gtmworks's own reading with no model.
- gtmworks already reads spend, visits, leads, sales and revenue with no model for the Numbers page
  (`lib/engine/gtmworks-plugin/app_read.py`), and no tool hands them to an Agent. The same figure read by each Agent through an App
  costs a Run each, and two Agents can come out with two numbers.
- An App gives an Agent what its source gives. The programs outside gave less on purpose: comments with no names, counts in place
  of private chats.
- A ready App can give less than its source has. The catalogue's Meta Ads App gives what an ad account spent, and neither its
  balance nor its limit.
- A measure chosen before was found already met before anything was built. Each count of item 9 was taken first.

## Decision

1. **A figure a person sees on the Numbers page is read by gtmworks itself, with no model, and handed to the Agents** by a tool of
   gtmworks's plugin ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)). A person and an Agent read one number. An
   Agent does not take such a figure from its own reading.
2. **Every other figure is an Agent's own read through its Apps.** The Agent in charge of numbers brings it, in a Routine where it
   must be kept or shared, and writes it for the team in the Company's shared folder. What a source forgets after some days is kept
   there by the Agent that reads it.
3. **A script of a person's or an Agent's stays refused in the Engine** (ADR 0079). The feeds are no reason to let one in.
4. **gtmworks takes nothing out of what an App gives.** Agents reach all of a source's data and its details, names and private
   messages included ([ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md)). Which Apps a Company's Administrator
   connects decides what its Agents read.
5. **A source is reached by an App or an API, with every detail. An Agent's Screen is what is left when a source has neither.** A
   detail that a ready App leaves out is a reason for another connection, not for a job outside. Reaching everything is no right to
   act: publishing and spending keep their own rule
   ([ADR 0101](0101-the-main-agent-agrees-to-a-decision-under-a-strategy-a-person-handed-over.md), item 5).
6. **The main Agent holds the same reads as its team,** so that it can check behind it.
7. **Making sure of a figure is the Agents' craft, not code.** Every figure is written with its source and the time it was read. A
   figure that a decision or a verdict leans on is matched from a second source before it reaches a person, and when two sources
   differ the Agent says the difference and picks neither silently.
8. **There is no help desk.** An Agent that is stuck asks in the Inbox like any request, and the request says its kind: a person's
   decision, or something of the server. Whoever runs the server, a person or their Outside assistant
   ([ADR 0051](0051-an-outside-assistant-acts-as-the-person-through-gtmworkss-gate.md)), answers there.
9. **A Company's ordinary day runs by itself when, for 14 days in a row:** no scheduled job outside gtmworks feeds its team or acts
   for it; no Agent sends a request to anyone outside gtmworks; nobody writes into the team's files or settings by hand from
   outside; two or more whole cycles, from a finding to a decision to work to a judged result, were started by no person's message;
   Routines started no fewer Tasks than before; and nothing was done outside a permission. Each is counted against a count taken
   before anything moved. Two things are excepted: the server's own upkeep, and checks that judge the team from outside, until the
   exams say who examines. Sales and leads are no part of it: results are judged against targets.

## Considered options

- **Each Agent reads every figure itself.** Rejected for the figures people are held to: a Run for each reading, and two Agents
  with two numbers.
- **gtmworks reads every figure with no model.** Rejected: a module for each source before any Company can use it, where an
  Agent's Routine works the day its App is connected.
- **Public comments read as they are, private chats never read, counts only.** It was the recommendation put to Omar. He chose
  that Agents reach everything: they are to build the ads and check every figure themselves, and the end he wants is Agents that
  talk to customers.
- **A layer in gtmworks that takes names out before an Agent reads.** Rejected: a build for every source, and a limit with no real
  problem behind it (ADR 0020).
- **The Screen for what an App leaves out.** Rejected: a Run of many steps for one figure, and a site can stop it at the sign-in.
- **A second Agent reads every figure again before a verdict.** Rejected: two sources catch a wrong figure with no extra Run.
- **A desk of its own for requests to whoever runs the server.** Rejected: a second place for a person to look, when the Inbox is
  the one place (ADR 0101, item 7).
- **Seven days, or thirty.** Seven pass a weekly Routine once. Thirty show nothing that two weekly rounds do not.

## Consequences

- An Agent's Routine that brings a figure costs a Run each time, which a script outside did not.
- Customers' names and private messages can sit in an Agent's files and sessions. A Company that must not have that connects no
  App that gives them.
- A Company's proof cannot start while a figure its team needs is still read outside: for an ad account, its balance.
- The guard on an ad account becomes a Routine with a look (ADR 0079), which then needs more than one source and more than one
  comparison. The money limit it watches belongs to the mandate.
- gtmworks publishes an approved Post at its time, as the roadmap says, with the conditions held by code. Which hand makes the call
  is not decided here.
