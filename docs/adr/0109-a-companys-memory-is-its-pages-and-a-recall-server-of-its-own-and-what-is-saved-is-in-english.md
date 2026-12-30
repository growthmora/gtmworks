---
status: accepted
date: 2026-12-30
---

# A Company's memory is its pages and a recall server of its own, and what is saved is in English

What a Company's Agents know together has no home. The shared Skill `company-knowledge` is a short text that people edit, an Agent's
own notes hold 2,200 characters that no other Agent reads, and the rest lies in files of the Work sandbox, found only by the word an
Agent looks for. Omar decided the shape of a Company's memory on 2026-11-22 (vault decision 0061), before Hermes moved its memory
providers out to a catalogue. This records what stands of it after a reading of Hermes v1.1.0, and the language it is written in
(Omar, 2026-12-30, #5536).

**Decided, not built yet.** Nothing in gtmworks installs a memory provider until the spec that follows is built.

## Context

- Hermes v1.1.0 ships no memory provider. Hindsight, the one chosen in November, is a plugin of its catalogue, installed into one
  Agent's profile at a time (#5528).
- Hindsight runs as a server. One server has one sign-in for its own model calls and one key, and takes 1 to 1.5 GB of memory.
- Its memory bank keeps facts that a model wrote from a text, and its newer knowledge bank keeps the text's own words. What is recalled
  is shown to an Agent as reference data to trust.
- Its automatic recall looks up the person's message as it was written, and its default models know English only.

## Decision

1. **The pages and the recall are built together, from the start.** The pages are the Company's own Markdown files and the one place a
   fact of it is written: its customers, numbers, taste, strategy and decisions. Hindsight finds the page that answers a question. A
   fact stands in a page first, and the recall is fed from there.
2. **Agents write the pages freely, with no approval.** Among people, an Administrator or a Manager edits them. Every change keeps who
   made it and can be put back. The Company knowledge of today goes once the pages are there.
3. **Each Company has a recall server of its own.** With one server for the install, every Company would stand behind the same sign-in
   and the same key, and only a name in a request would keep one Company's memory from another.
4. **What is saved is in English:** the pages, the Skills, the rules, an Agent's notes. An answer is in the language of the person it
   is for, and so is what they ask for in it, such as a PDF or a design. A person's or a customer's own words are quoted as they were
   said, and text written for readers keeps their language.
5. **The craft is not kept in it.** It stays in Skills
   ([ADR 0108](0108-the-craft-is-private-to-an-install-and-its-owner-picks-the-companies-that-take-it.md)): a provider would write it
   again as facts and mix it with the Company's chats.
6. **An Agent's own memory and Skills stay as they are** ([ADR 0062](0062-every-agent-learns-by-itself.md)).

## Considered options

- **The pages first for every Company, and the recall after a test on one.** Recommended for its cost and not taken (Omar): both from
  the start.
- **One recall server for the install, with a bank for each Company.** Rejected for item 3, though it would cost the memory once.
- **Pages in the language of the Company's people.** Rejected (Omar). Every server would also need other models than its defaults.

## Consequences

- Ten Companies need 10 to 15 GB of memory for the recall alone. The spec says what an install does on a server that cannot hold one
  more.
- A question asked in Arabic has to find a page written in English. Either the server's model knows both languages, or the question is
  put into English first, which Hermes has ready (`plugins/memory/query_rewrite.py`) and Hindsight's plugin does not use. A test
  decides: 30 real questions in Egyptian Arabic, with the right page among the first three for at least 27.
- The probes named in November come first in the spec. Two of them need a run on a test Company: that test, and how a page written in
  the Work sandbox reaches the Engine with nothing planted in it.
- In a Routine's Run Hindsight neither recalls nor saves by itself unless two settings are on. The spec says which.
- A lesson's grade is written in the page, because the recall carries none.
