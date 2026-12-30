---
status: accepted
date: 2026-12-21
---

# An Administrator reads every Conversation in their Company

Omar's decisions of 2026-12-21, recorded on spec #3901 and built by #3902.

## Context

A private Conversation has been readable only by the person who started it: the server checks that the Conversation is
the reader's own, and the database's `conversations_read` policy and the read policies of its child tables require
`person_id = auth.uid()`. An Administrator therefore could not see what the Members they added ask the Agents in their
private Conversations, nor step in when one goes wrong.

## Decision

1. **A Conversation is its owner's, or any Administrator's of its Company.** The Role is Administrator
   (`members.role = 'owner'`, the database's `public.is_company_owner`); a Manager is not one. It amends item 6 of
   [ADR 0046](0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md): "checks ... that
   the Conversation is theirs" now passes for its owner or a Company Administrator.
2. **One gate on the server.** Every read that checked "the Conversation is the reader's own" passes through
   `lib/conversation-access.ts`: the Conversation's owner or an Administrator of its Company, read from
   `public.is_company_owner`. A Manager, a Contributor and a Viewer who are not the owner get the same 404 as a
   Conversation that is not theirs today. The read policies of `conversations`, its child tables and the Conversation's
   files in storage carry the same clause, so a row-level read gives the same answer.
3. **Reading changes nothing of the owner's.** Another reader never writes the owner's `read_at` or `pinned_at`, and
   another person's Conversation never counts in the reader's unread count. The page reads' own Conversations list stays
   the reader's own (`public.company_page_reads`).
4. **Reading comes before acting.** In #3902 an Administrator lists every Conversation of the Company in All
   conversations (People: Me, Everyone, or chosen people) and reads one whole at its own address: first messages, older
   pages, the live Turn, Steps, files and sub-agents. The composer and the acts on another person's Conversation stay
   hidden until #3903 opens them, and nothing tells the owner: no banner, no notice, no Activity log line.

## Considered options

- **Give Managers the same read.** Rejected by Omar (spec #3901): the Role that reads others' Conversations is the
  Administrator, never the Manager.
- **A separate administrator-only read path beside the owner's.** Rejected: two gates and two answers for the same
  Conversation. One check and one database clause serve both.

## Consequences

- All conversations gains a People choice for an Administrator and a row of someone else's Conversation shows its
  owner's name and photo.
- The ordinary own-Conversation reads that relied on row-level security being own-only (the sidebar, the Engine's role
  marks, projects, file previews and the Outside assistant) name the reader or their owner explicitly so their lists
  stay theirs.
- The Activity log follows the same rule (#4454): a row marked private that holds the title or the words of a
  Conversation is read by the person it is kept for and the Company's Administrators, not by a Manager, the ones written
  before this decision included. A rule an Agent was told stays with Managers too, who read the rule itself.
  The rows the old board's releases wrote on a Conversation's Card carried no such mark; they carry it since #4478, a
  handover's since #5044.
- Reading another's Conversation remains read-only until #3903, which opens every act through the same gate.
- An Agent recalls by the same rule: its recall tool (`session_search`) answers in a private Conversation from the sessions
  that Conversation's person may read, and anywhere several people read the answer (a Team chat, a Routine, a Task) from the
  ones they read together. The plugin holds it to that inside the Engine (`gtmworks-plugin/recall.py`) and asks gtmworks
  which sessions those are (`public.agent_recall`, `docs/engine-probes/session-recall.md`). What an Agent keeps in its own
  memory is shared by the people who talk to it, as ADR 0016 says.
