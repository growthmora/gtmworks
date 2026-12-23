# Chats, Team chat and Agents: what breaks, and what was done

Tested on 2026-12-22 and 23 on the local app with the fake Engine, in a real browser, with the network cut, the Engine slow, refusing or restarting, two tabs, two people, a Role changed and an Agent hidden while it worked. Two suspicions about the Engine itself were settled on the pinned Engine image. Every fault marked fixed was reproduced first, and its pull request holds a test that fails without the fix.

## Faults, the costliest first

Cost runs as the request ordered it: work lost, then something untrue, then a person stuck, then something done twice.

| # | What a person met | Now |
|---|---|---|
| 1 | **A Skill saved to the wrong Agent.** After a refused save, the form's Agent went back to the first in the list without a word, and the corrected Skill was written to that Agent, over a Skill of the same name if it had one. The lead from the log is here too: the six `writeSkill` lines were not crashes but saves that did not go through, for causes the page told all in one vague line and the log did not name. Each cause now has its own words, "may be saved" is said when that is all that is known, and the log line names the Company. Which cause those six were can't be read from the old lines. | Fixed, #4190 |
| 2 | **A message on its way was lost when the page closed**, its files too: in no chat, in no box, nothing said. | Fixed, #4229 |
| 3 | **The first message of a new chat was lost** by a press on anything in the sidebar, a reload or a closed tab. It was the only box that kept nothing. | Fix ready, its pull request not open yet (#4239) |
| 4 | **An Agent's instructions were written over** when a second Administrator, or a second tab, saved from a page opened earlier. The first one's text was gone, with no copy. Its About was the same. | Fix ready, its pull request not open yet (#4292) |
| 5 | **A new webhook replaced a live one** of the same name: the form using it stopped working, and nobody was told. | Fixed, #4244 |
| 6 | **A command an Agent must never run was dropped** when a second Administrator, or a second tab, saved the list. The same for the sites it never opens. | Fix ready, its pull request not open yet (#4246) |
| 7 | **Stop did nothing before a reply had begun.** The Agent went on to do the whole job, tools included. Archiving a chat and stopping an Agent had the same hole. | Fixed, #4211 |
| 8 | **An Agent that could not start left "Thinking…" for good**, in every tab and after a reload, until the server restarted (its provider's sign-in was gone, for example). | Fixed, #4211 |
| 9 | **A reply waiting for a limit's reset was thrown away** by a later message the Engine refused. A deleted chat's reply was still sent at the reset. | Fixed, #4234 |
| 10 | **A queued message was stuck** after the network dropped as the reply before it ended: "1 queued" until a reload. | Fixed, #4212 |
| 11 | **"The message was not sent" when it was**, in a Team chat, while everyone could see it. A Team chat that could no longer be read said the Agent was writing for as long as the page stayed open. | Fixed, #4230 |
| 12 | **"Could not send the message" while the Agent was answering it**, in a private chat and a new one. | Fix ready, its pull request not open yet (#4240) |
| 13 | **An Agent's save that failed part way said nothing was saved.** Some of it was, and Cancel then showed text the Agent no longer had. Cancel also worked while Save was on its way. | Fixed, #4255 |
| 14 | **Delete, archive, restore and rename said nothing changed when it had**, and Delete pressed again was refused for good. One failed read emptied All conversations with nothing to press. A command in an archived chat left it archived. | Fix in review, #4254 |
| 15 | **A page left open after signing out said nothing**, and a message sent from it answered "Conversation or agent not found". Any single failed read of a person's Role told them their Role could not write, and stopped a Team chat following its Agent until a reload. | Fix ready, its pull request not open yet (#4225) |
| 16 | **The Agent got the same steer twice** when its answer was lost, and a queued message being steered was lost if the page closed. | Fix in review, #4286 |
| 17 | **Labels that could not be read looked like none**: a list filtered by one hid every chat, and a label whose answer was lost was made twice. A waiting list that could not be read counted as nothing waiting. | Fix in review, #4264 |
| 18 | **An Agent's tabs failed where nobody looked**: an upload that failed after its person opened another tab, a note that could never be saved after the Agent changed it, and Library, Routines and quick commands with nothing to press. A Routine whose answer was lost was made twice, and each run is paid. | Fixed, #4244 |

## Left, with the reason

- **A server restart forgets a reply waiting for a limit's reset.** The chat then shows the limit with Try again. It is written in the code as a known limit (`lib/engine/turns/retry.mjs`); keeping it across a restart is a feature.
- **An image sent while a reply waits for a reset cancels that reply**, even if the image's message is then refused. Decided so in #1501: the Engine would put the image on the wrong message.
- **A queued message behind one marked "Maybe sent" can go before it.** Written so in #1500.
- **An imported Agent may not have its file's model.** The import does not say when the Engine refuses the model (`lib/agent-copy.mjs`). The Engine's answer does not tell "this Company has no such Provider" from "try again", so failing the import would break good ones, and saying it needs a new line on the import.
- **An Agent's page keeps a settings part up to a minute old** when it is opened again, and its unsaved changes are not asked about when the tab closes. Neither lost anything when tried.
- **The Inbox's list does not follow its count** until the page is drawn again. Almost every kind of item in it is switched off today.
- **An open private chat does not follow a reply again** after its person signs in from another tab. The page says it stopped following, and Sign in or a reload brings it back.
- **Seen once, not reproduced: Try again after Stop started nothing** for 20 seconds, in one run where the fake Engine's answers came late and out of order. About 80 replays of the same test passed, 30 of them with the machine kept busy, so its cause is not known and nothing was changed.
- **Not proved: the Engine forgetting a chat's live session between two messages** (its code 4007). gtmworks answers "not sent" and does not open the session again. It never happened in a test, so nothing was changed.

## Questions for Omar

1. **Should a queued message go when its page is closed?** Today the browser keeps the queue, so messages queued before a long reply wait until the chat is opened again. Sending them without the page means keeping them on the server, which is a new feature and changes what gtmworks stores.
2. **Should a reply waiting for a limit's reset still go if its writer has since become a Viewer or left the Company?** Today it goes: the check is made when the message is sent.

## Tried and found sound

- **Sending:** two tabs or two people at once, the same key twice, a send during a reply, a double press, a message of 20,000 characters, long Arabic, English, links and unbroken words at 390 px, files with Arabic and repeated names, an empty file.
- **During a reply:** Stop racing the end, steer racing the end, steer from another tab, regenerate and edit while a retry waits, branching twice, reactions, the Engine's socket dropping and coming back, a page reloaded in the middle.
- **Questions and permission requests:** two people answering at once (the first counts, the other is told), an answer after the time ran out, a Viewer.
- **Roles, asked on the server's routes and not only the page:** the check in every route of a private chat and a Team chat was read, and a person made a Viewer in mid-reply, a Member whose Agent was hidden in mid-reply and a person asking for another's chat were tried. Nothing was let through.
- **Team chat:** drafts, files and their retry, Load earlier, two Members' names, the Engine down and back, the network off and back.
- **Agents:** drafts kept apart when moving between Agents, the order saves land in, a Routine pressed twice, deleting an Agent a second time after a failure, import of a broken file.
- **A Team chat after the Engine restarts in mid-reply** looked wedged on paper. On the real image it is not: the old Run reads as interrupted and the next message is answered.

## What the fake Engine cannot judge

Short steps for Hermes on the live install, with a test Agent and a test chat. Each says what should be seen.

1. **An Agent that cannot start.** Give a test Agent a provider whose sign-in is gone and send it a message. Within about 30 seconds the chat says why, and Stop is gone.
2. **Stop at once.** On an Agent with several Apps, send a message that needs a tool and press Stop within a second. The turn ends as stopped, and the tool never runs.
3. **A real limit.** When an account next hits its limit, check that the chat counts down to the reset, that a message sent and refused meanwhile leaves the countdown, and that the reply comes after the reset.
4. **A real network drop.** On a phone, send a message with a 20 MB file and turn on flight mode half way. Turn it off after 20 seconds: the message is in the chat once, or the box still holds it and says so.
5. **Steer on a phone network.** Steer a running reply while moving between Wi-Fi and mobile data. The words are in the thread once.
6. **An update during a reply.** Update gtmworks while a private chat and a Team chat are being answered. Both replies finish on the page without a reload.
7. **A long chat.** Open the longest real chat on a phone, load earlier messages to its start, and send. It stays smooth, and the reply lands at the end.
