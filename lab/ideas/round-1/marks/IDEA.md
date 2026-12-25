# Marks

**The problem.** Reviewing is the step only a person can do, and it is done through a keyhole. The work an Agent hands in is read in one place and corrected in another, in one box, in words that must first explain where: "in the second paragraph, the part about…". When the work comes back, the person reads all of it again to see whether it was done. It is baseline tasks 3 and 6, and the same correction is written again next month.

**Today.** Open the Task, open its file, read, close it, press Send back, describe each place and its change from memory, send. Later open both again and compare by eye.

**With it.** The work opens large. Select the words, or press a spot on a picture, and say what should change; Enter keeps the mark. **Send back** sends them all together. The next version shows every mark with what the Agent did about it, and the changed words in place. A correction you have made before is offered once as a lasting rule for that Agent. In the prototype: two presses and a few words for each mark, one press to send, one to approve.

**What it stands on in the Engine (v1.1.0).**
- Both versions are really there. I handed the same file in twice in the pinned image: the Task's attachments then held `page.html` with version 1 and `page_1.html` with version 2, because `request_review` copies the files named in a hand-in (`hermes_cli/kanban_db.py`, `_persist_scratch_completion_artifacts`). The script is `probe/hand-in-twice.py`.
- The marks go back as the reason of the send-back gtmworks already makes (a comment under the person's name, then ready again: `lib/company-card-review.mjs`), one numbered line for each mark with the words it is on. The next worker reads it: `build_worker_context` puts comments and earlier attempts in its first prompt.
- The Agent's answer to each mark is the numbered summary of its next hand-in.
- The lasting rule is asked of the Agent itself, which writes it into its own memory (its `memory` toolset), as it does with a correction in a chat today.

**What it costs.** No extra model use beyond the send-back that happens today, and probably fewer rounds. A middle-sized build: a review view for text, web pages and pictures, and the comparison between two versions. A marked spot on an Agent's page in a chat exists already (ADR 0086) and would be used again here. Risk: an Agent that does not answer by number; then the marks show without an answer, and the comparison still works.

**What people data it keeps.** Who sent it back: the name on the comment, in the Engine as today. gtmworks stores nothing new. Marks not sent yet stay in the person's browser, as the send-back reason does now.

**Left out.** Editing the work itself, a conversation under each mark, marks by several people at once, video and PDF pages.

**Not proved.** A file an Agent keeps outside the Task's own work folder is not copied at hand-in, so for that one there is no earlier version to compare (seen in the same probe: no attachment). How often our Agents do that I could not see here. The test Engine has no model, so whether Agents answer mark by mark is not shown.

**It failed if, two weeks later,** fewer than half of the send-backs carry a mark, or the number of rounds until approval has not gone down.
