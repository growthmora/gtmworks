# What the changes of 20 to 24 December did to each other

Asked by Omar on 24 December 2026: 462 changes went into `main` in five days, each passing its own tests. This is what they
broke, slowed or undid between them, and what was done about it. It is kept current while the work goes on.

**Compared:** `main` of 19 December (`b5d2d3d5`) and of 24 December (`f115fec6`), both as production builds with the same demo
Company, the same people and an Engine that takes 350 ms an answer.

**State:** in progress. First version, 24 December, 05:15 UTC.

## Faults, by what they cost a team

| # | What a person met | Brought by | State |
|---|---|---|---|
| 1 | An Administrator wrote in a Member's Conversation with the main Agent while a reply ran, and the Member's reply went on with the Administrator's right to make Agents. The other way round, an Administrator's reply lost its right half way. | #3940 (an Administrator writes in any Conversation) on the mark that belongs to the session, not the reply | Fixed: #4678 |
| 2 | An install with one Settings › Members page left open never updated itself, and that page said "Something went wrong" every five seconds while the network was away or after an update. | #4001 (asks who joined every five seconds, as a person's press) on #2889 (an update waits for an hour with no press) | Fixed: #4680 |
| 3 | The Skills page showed its first Skill 0.7 s later: it asked for each Agent's Skills twice. | No single change: the bundle now runs one module more than once, and one half of it kept its store privately | Fixed: #4688 |

Read in the code and still to be reproduced, each before it is fixed or listed:

- "Always allow" pressed by an Administrator in another person's Conversation leaves the Agent's permissions held for a minute.
- "Link a conversation" offers other people's Conversations under "Your conversations", and the message is then refused.
- Connect in an Agent's Tools list opens an empty window.
- Another board chosen with a Task open keeps the Task open and says it is not on the board.
- A Guest of a board has no place left to choose their notification emails.
- A Guest who shares a board reads "No one found" for every address.
- A Routine that a person stopped is told as failed after the next quiet look.
- A copied Agent brings the other Company's archive settings with it.

## The shapes, and the check for each

| Shape | Seen in | The check |
|---|---|---|
| A right kept on something two people share | 1 | `tests/conversation-admin-marks.test.mjs`: two people write at one time (added, #4678) |
| A page that asks by itself, in the way a person's press asks | 2 | `tests/person-use.test.mjs`: no page calls a server action on a timer (added, #4680) |
| A store private to a module that the bundle copies | 3 | `tests/plugin-profile-reads.test.mjs`: no such store in `lib/` (added, #4688) |

## Compared and found equal or better

Being filled in from the walk of every screen, at 1440 and 390 pixels, as Administrator, Manager, Member and Viewer. So far:
every screen asks the server for fewer things than on 19 December, and no screen has a new page error.

## Questions for Omar

1. The Conversation says "This chat is just between you and {Agent}" and "Only you and {Agent} read this". Since #3919 every
   Administrator may read it (ADR 0072). Should these lines say so?
2. An Administrator who presses Regenerate or Try again in another person's Conversation sends that person's words again, and
   the message then shows the Administrator as its writer (#3940, #4543). Should it keep the first writer's name?

## What could not be judged here

To be filled in as short steps for Hermes on the live install.
