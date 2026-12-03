# A fixed set of memory files for Agents

gtmworks does not ship a fixed set of per-Company memory files for Agents (such as `brand-voice.md`, `icp.md`, `offers.md`, `decisions.md` and `results.md`), each with its own write rules (people only, append only, one Agent only).

## Why this is out of scope

Each kind of knowledge in such a set already has a home in gtmworks, and these homes were chosen on purpose.

- **Voice, audience, offers and prices belong to a Business line.** A Company's business is split into Business lines. Each line has its own audience, Offerings, prices and currency, rules, language and look (see `GLOSSARY.md`). Each line is written as its own shared Skill, `line-<slug>`, in the Company's shared space, and every Agent is told to read it before working on one of that line's Cards. What the whole Company shares is the Company knowledge in the same shared space. A second set of files for the same facts would split one truth into two places.
- **Why work was passed or sent back is the Review's record.** A Card's Review names who passed the work or sent it back, an Agent or a person, and the reason is written as a comment on the Card (ADR 0020, `GLOSSARY.md` "Review"). Omar's decision 0074 (item 10) removed a separate rule record and its approval of lessons. What a person tells one Agent stays in that Agent's own Hermes memory. What is for the whole team goes in the Company wiki.
- **Company memory is a wiki the Agents edit freely.** Omar's decision 0061 made the Company wiki the single source of truth for a Company's memory: Agents edit it with no approval, every change is recorded and can be reverted, and Hindsight gives recall. Files whose write rules are enforced per Agent ("people only", "append only", "analyst Agent only") contradict that decision.
- **Agents' knowledge lives in the Engine.** By ADR 0033, gtmworks stores only what is about people. A new kind of Agent knowledge would be built in the Engine, as a plugin (ADR 0039), not as a convention that gtmworks seeds and polices.

One part of the proposal has no home today: a record of what happened after a piece of work went live, written so Agents learn from it. It is not rejected here. It is a new feature, and a new feature is opened only once the move onto Hermes ends (ADR 0036, item 4). It can come back then as a request of its own.

## Prior requests

- #1273: "Proposal: a five-file memory layer for Agents (brand voice, ICP, offers, decisions, results)"
