---
status: accepted
date: 2026-12-30
---

# An Outside assistant leaves its person a question that only the person answers

A person's Claude or ChatGPT works for them outside gtmworks and stops at a decision that is theirs. The question then stood in that
app's own chat, while what the Agents ask waited in the Inbox (#5561, one part of #5541). This records how such a question joins the
Inbox, and who may answer it. It extends [ADR 0103](0103-a-question-an-agent-leaves-for-a-person-is-kept-by-gtmworks-until-it-ends.md) and
[ADR 0051](0051-an-outside-assistant-acts-as-the-person-through-gtmworkss-gate.md).

## Decision

1. **One list and one table.** An assistant's question has the parts an Agent's has and is held to the same rules, in `agent_questions`:
   a row is an Agent's or an Outside assistant's, never both. The assistant's row holds its sign-in's client and its name as it was.
2. **It is for the person who signed the assistant in, and nobody else.** The database reads both from the token itself. One assistant
   reads, changes and withdraws only its own, so another that the same person signed in finds none of them.
3. **Only the person answers.** An Outside assistant acts as the person everywhere else (ADR 0051), and this is the one act it does not
   have: what waits on a person would mean nothing if the asker could say yes for them. No tool of `/mcp` answers a question in the Inbox, and
   the database refuses an answer that comes with an assistant's sign-in, and a put-off too, which would hide the question from the person. An Agent may not close its question as answered on
   words an assistant wrote in the person's name either: gtmworks's plugin knows such a message by the mark the server puts on it, and the
   server knows of the words an assistant put into a Turn that was running.
4. **The answer stays with the question.** It came from no chat, so no message is sent and no Turn begins: the assistant reads the
   answer when it next lists its questions. A Viewer answers their own assistant too, for nothing is written in the Company.
5. **Its key makes it one.** Each question carries an id the assistant made; the same id leaves nothing more and answers with the question that stands.
6. **When the assistant's access is revoked, by the person or by an Administrator, its open questions close**, and Done says why.
   Signing the same assistant in again brings none back.
7. **The Activity log names the assistant** on each question it left, changed or withdrew, in a row only that person reads and with none of the
   question's words.

The rule is for a question left for a person's decision. A request about the server, which whoever runs it may answer, their Outside assistant
included, is another thing and is decided with #5541.

## Consequences

- The Engine's own question (`clarify`), which holds a running Turn open for whoever is in the chat, is still answered through
  `answer_question` (#2136). It is never in the Inbox and ends with its Turn.
- Which running Turns an assistant put words into is kept in the web server's memory, as another person's words are (`lib/agent-turn.mjs`), so a
  restart in the middle of such a Turn forgets it. A message the assistant sent is known by its own mark and forgets nothing.
- Agents are not told of an assistant's questions, which came from no chat of theirs.
- Nothing of Hermes changes: no patch and no fork.

## Considered and refused

- **A table of its own.** The Inbox, Done, the put-off, the version and the closing day would each be written twice.
- **Sending the answer out to the assistant.** MCP gives a server no way to begin work in a client that is closed; the assistant asks.
- **An answer from the assistant, marked as its own.** The person would find a decision made that they never saw.
