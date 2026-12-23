# Work done with nobody at the screen: what breaks, and what was done

Tested on 2026-12-23: Routines, webhooks, the Apps and Providers an Agent depends on, notifications and Numbers. The local app was driven in a real browser with its fake Engine. Whatever depends on the Engine's own behaviour was run on the pinned Engine image (Hermes v0.23.0) with a fake model, and those rows say so. Every fault marked fixed was reproduced first, and its pull request holds a test that fails without the fix.

## Faults, the costliest first

Cost runs as the request ordered it: work that did not happen and nobody was told, then work done twice or wrongly, then something untrue, then a lost setting, then a person stuck.

| # | What a team met | Now |
|---|---|---|
| 1 | **New orders and leads were dropped when a Run failed.** A Routine that runs only when something is new counted what it had been told as seen, even when its Run failed or a restart cut it off. The next look said nothing was new. They are now told once more, with a line that the Run before did not finish. *(Pinned Engine)* | Fixed, #4348 |
| 2 | **A one-time Routine set for the night was dropped without a word** if the Engine was off at that moment for more than two minutes. It never ran and was gone from the list. It now runs as soon as the Engine is back. *(Pinned Engine)* | Fixed, #4385 |
| 3 | **An Agent did not get all of a form's answers.** An event was cut after 4,000 characters, and Arabic was sent as codes that took six characters a letter, so a form in Arabic ended after some 600 letters. Nothing said so. It now arrives whole, in its own letters, up to 50,000 characters. *(Pinned Engine)* | Fixed, #4351 |
| 4 | **A Run that failed or was cut off read "Finished"** in a Routine's history, on its own page and in the week on Numbers. *(Pinned Engine)* | Fixed, #4346 |
| 5 | **A ChatGPT account that was switched off was still used** once the others had run out. *(Pinned Engine)* | Fixed, #4369 |
| 6 | **A large ad account's campaigns could never be read.** Each try started from nothing and ran out of time, and it held up the figures above it meanwhile. | Fixed, #4371 |
| 7 | **An account whose sign-in had ended read "Working".** Every Agent on it was stopped, and the page said all of them were answering. | Fixed and tested on its branch, #4360. It changes a screen #4290 is rewriting, so it goes out after that one |
| 8 | **Numbers left open overnight told the evening as today**: "Read Today · 5:11 PM" at 8:53 in the morning. Its week left out every Routine that ran in the night, a failed one too. | Fixed, #4381 |
| 9 | **Numbers said "Nothing waiting on you", or showed a short week, when it had failed to read them.** | Fixed, #4376 |
| 10 | **Two Administrators changing what counts as a sale, or the ad accounts, lost one of the two changes.** | Fixed, #4370 |
| 11 | **An Inbox left open did not show what came in**, though the bell beside it counted it. | Fixed, #4377 |
| 12 | **A Routine an Agent made in a chat showed its times in UTC.** One that runs at 9:00 in Cairo said 7:00. *(Pinned Engine)* | Fixed, #ZONE |
| 13 | **A phone or computer whose browser was given a new push address went quiet**, with nothing said. | Fixed, #4384 |
| 14 | **The times a Routine missed were counted as a run.** After the Engine was off, one that ran twice "ran 3 times" on Numbers, and "Last result" could say that the last run wrote nothing. *(Pinned Engine)* | Fixed, #MISSED |
| 15 | **A Routine that had made all its runs read "Paused"**, with a switch that could not work, and what a failed run wrote before it failed read as its result. | Fixed and tested on its branch, #4382. It waits for #4290, as 7 does |

## Questions for Omar

The first two are the ones that keep a team from leaving it overnight.

1. **Who should be told when work fails in the night, and how?** A failed Routine, a failed Run an event started, a Provider whose sign-in ended and an App that was disconnected reach no bell, no push and no email. A failed Routine is told in the Agent's team chat, and only if its result goes there. Everything else waits until somebody opens the right page. This needs a new kind of notification.
2. **Where should the answer of a Run an event started be read?** gtmworks shows it nowhere. The Activity log says that a Run started, and only an Administrator can find its words, in the Engine's own dashboard. A webhook made on an Agent's page also cannot use the Agent's Apps or the board (ADR 0078), so today its work is seen by nobody.
3. **Should such a Run be able to ask a question?** ADR 0078 gives it the question tool. With nobody there, the Run stops and waits: nearly three minutes were watched on the pinned Engine, and its setting is an hour. Taking the tool out is one word in `scripts/engine-managed.yml`.
4. **What should happen to events that come too fast?** Over 30 a minute on one webhook are refused, and a second event for a Routine that is still running is lost (ADR 0078 says so). Neither leaves a line in gtmworks. A campaign that brings 50 leads in a minute would meet the first.
5. **Should a one-time job an Agent sets for itself also run late?** Fault 2 is fixed for Routines set in gtmworks. One an Agent makes in a chat keeps the Engine's rule and is still dropped, because Hermes holds that a late reminder is worse than none.
6. **Should an Agent's own change in Odoo wake its Routine again?** By the code, a Routine that watches a kind of record counts any change, its Agent's own included. So each lead it edits costs one more Run, and an Agent told to write on every Run would wake itself at every look. A filter on the record's stage avoids it. Odoo cannot tell the Agent's change from a person's when both use one account, so leaving them out could miss real work.
7. **Should a move to the Fallback model in the night be written down?** It is for a chat, not for a Routine, a Task or an event's Run.
8. **Should an account whose sign-in ended stay in the list?** The Engine deletes one added beside the first after 24 hours, and nothing says that it was there.

## Left, with the reason

- **Change time opens at "Every day, 9:00"** for a schedule it cannot show, such as every 15 minutes on weekdays. The row above says the real one. The screen is #4290's.
- **Two Managers editing one Routine's text**: the last one saved wins, and the other is not told. The same screen.
- **An App that stays down wakes the Agent at every look**, and each costs a Run. Decided in ADR 0079, so that a look never guesses "nothing new".
- **Changing the time of a Routine that is done is refused** with a vague line. The Engine re-arms one only by its own command. It can be deleted and made again.
- **A Routine cut off by a restart is not run late for the times the Engine was then off.** Any other is. Seen once on the pinned Engine: the cut-off Run read Failed, no missed row was written, and the next Run came at the Routine's next time. It is the Engine's own rule, which gtmworks does not patch.
- **Not proved: a second email for one notification**, if the database fails in the moment between sending it and writing that it was sent. It could not be made to happen, so nothing was changed.
- **Filed for another session:** a test of the Numbers tiles that threw good pull requests out of the merge queue, #4361.

## Tried and found sound

- **Routines:** a repeating one missed while the Engine was off runs once when it is back; a look whose App is down, slow or answers in part; records saved in the same second; a Provider that cannot be reached at all, where the Engine tries again and nothing counts as seen; a restart in the middle of a Run; Run now pressed while it runs.
- **Webhooks:** the same event twice, also after a restart; a wrong signature, an old time, a webhook switched off or deleted and an Agent deleted, which all get the same answer; two webhooks of one name; a lost answer when making one.
- **Numbers:** each app failing, answering in part, answering in 12 seconds and answering nonsense, in the browser; no sales or no leads to divide by; campaigns and days adding up to the total to the cent; the days on which clocks change; 7 against 30 days.
- **Apps and Providers:** accounts tried in their order, one switched off or moved while another is changed, a key out of usage, an image model's fallback. Mostly read in the code, with the likely ones run; no fault beyond 5 and 7.
- **Notifications:** who is told and who no longer may be, a browser that is gone, marks and counts, an email service that refuses. Mostly read in the code, with the likely ones run; no fault beyond 11 and 13.
- **The worker's loops:** each was read for what it does when the Engine is down or answers in part. None deletes a Conversation or a Task's row unless the Engine itself says it is gone.
- **A short night on the pinned Engine**, with all of this together: a look each minute, a slow Routine cut off by a stop of six minutes, a one-time Routine due in that time, and two events, one of them sent while the Engine was off and sent again. Every order was told once, each event started one Run, the one-time Routine ran once, and what gtmworks listed was what the model had been asked. It is how 14 was found.
- **Pages left open overnight:** Home, the Activity log and the Inbox read in the morning as they do after a reload, with 8 and 11 fixed.

## What the fake Engine cannot judge

Short steps for Hermes on the live install, with a test Agent. Each says what should be seen.

1. **A night of looks.** Give a test Agent a Routine every 15 minutes, only when something is new in Odoo, and leave it a night with no change. The row counts the looks that woke nobody, and its history shows no run for them. Add one test lead: one Run, told of that lead.
2. **A Run that fails.** Switch the test Agent's Provider off as its Routine is working on that lead, then on again. The run says Failed in the history and on Numbers, and the next look tells the lead again.
3. **An Arabic form.** Send a long Arabic form through a real webhook (n8n or the form itself). In the Engine's dashboard, the Run's first message holds every answer in Arabic letters.
4. **A one-time Routine over a restart.** Set one for five minutes ahead, stop the Engine for four minutes over that moment, and start it. It runs within a minute or two, once.
5. **A switched-off account.** With two ChatGPT accounts, switch the first off and run a Routine. The provider's own usage page shows nothing on the first.
6. **The real ad account.** Open Numbers for 30 days on the largest account. The campaigns come, after a few tries if they must, and add up to the spend above them.
7. **An ended sign-in.** Sign a test account out at its provider and run a Routine on it. After #4360 is in, Settings › Providers says "Signed out · sign in again".
8. **A phone overnight.** Leave Numbers and the Inbox open on a phone and look in the morning. Every time says Yesterday, and the night's Routines and mentions are there.
