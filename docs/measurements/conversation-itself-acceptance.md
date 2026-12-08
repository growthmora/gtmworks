# The Conversation itself: the seven tasks at the spec's acceptance (#1510)

**7 of 7 tasks pass** on the fake Engine, each with a page reload while its Turn runs. Task 4's last step, hearing the
reply, passes as far as gtmworks's part goes: the reply's words are sent to the Engine's speech route and the page asks
its player to play (the test does not check what that sound is). Hearing real speech needs a real Engine and the Company's voice provider,
which this run does not have, so it stays unverified here (see "What is not proved here"). Measured on 2026-12-07 on the app built
from `main` at `82470b6ec702871371095083283927c4e19a1161`; #1510's pull request adds only the test and these notes, so
its commit builds the same app. This
is the second of spec #1460's three measurements. The first, the baseline, is `conversation-itself.md` beside this file:
0 of 7 on `c978a8eda98313837d6c5ec158a4bc519011c3ee`. The third is run 30 days after the first production release that
carries the spec, the date written on #1460.

## How it was measured

- **Who and where.** `manager@example.com` (Nour), a Manager of RS Learning, the seeded test Company (whose
  Conversations run on the socket, as every Company's have since #1511), each task in one new private Conversation of theirs with Lead.
  Chromium is driven by Playwright and clicks, types, pastes and presses keys as a person does.
- **The walk is a test.** The seven tasks are the seven tests of `tests/conversation-seven-tasks.spec.ts`, which runs in
  the browser suite whenever that suite runs (`docs/testing.md`: on a pull request that changes the journeys' area, in the
  merge queue and on `main`), so a change that breaks a task is red. Run it
  alone on a local lane with `npx playwright test --project=functional --no-deps tests/conversation-seven-tasks.spec.ts`
  once the lane's stack is up and the app built (`docs/testing.md`).
- **The Engine.** The Hermes wire fake (`tests/fake-hermes-socket.mjs`), which speaks the pinned Engine's socket as the
  probe recorded it (`docs/engine-probes/conversation-socket.md`). A Turn runs its Step, then holds until the test lets
  it go, so the reload falls inside the Turn and no step waits a fixed time.
- **When a task passes.** As the spec says: every step is done inside gtmworks, and the request, the live progress and
  the reply are all there after a reload in the middle of the Turn. After each reload the test finds the person's
  message, the Steps so far and Lead still working, and checks on the fake Engine that the Turn never stopped. Six of
  the reloaded Turns then end in their reply. Task 3's reloaded Turn is stopped on purpose, as the task asks: after the
  reload it checks the request, the landed steer and the queue, then Stop and Resume, and the reply it reads is the
  queued message's own Turn.

## The seven tasks

| # | Task | Baseline (#1461) | At acceptance | What the page did | The reload mid-Turn |
|---|---|---|---|---|---|
| 1 | Writing | failed at "paste an image" | **passed** | A 3,220-character message, an image copied to the system clipboard and pasted with the keyboard, and a PDF chosen from "+" → "Attach a file", go in the box. The page is closed; a new page on the Conversation brings back the words and both files with "Restored your unsent message". Sent, the Engine is handed a file named brief.pdf of the PDF's size (the fake Engine keeps no copy of the bytes to compare) and both files show under the message. | The message with its PDF and image, one Step done, Lead working; the reply after. |
| 2 | Commands and Skills | failed at "type / and see the list" | **passed** | "/" lists the Agent's Skills in their own group; "/laun" narrows to `/launch-report`, picked as a chip; "for the March launch" is added and sent; the Engine runs it as the Skill's own command, and the reply comes. | `/launch-report for the March launch` as the person's message, its Step, Lead working. |
| 3 | Queue and steering | failed at "steer" | **passed** | While Lead works, Steer sends "Make it shorter" into the Turn: it waits, then lands after the Step as the person's own message. A message sent meanwhile waits above the box, "1 queued". Stop ends the Turn at once; the queue says Paused and its message has not reached the Engine. Resume runs it as its own Turn. | The request, the landed steer, "1 queued" and the live Step; then Stop. |
| 4 | Voice | failed at "hear the reply read aloud" | **passed, up to the sound** | The Agent's profile listens in Arabic (`stt.language: ar`, read by the box as recording starts). Ctrl+Shift+Space starts and stops dictation and the Arabic words land in the box; sent, the reply comes; Read aloud asks the Engine's speech route to speak the reply's words, asks the page's player to play and shows "Reading aloud". | The Arabic message, its Step, Lead working. |
| 5 | Reading a reply | failed at "follow the Steps under Hermes's labels" | **passed** | The Steps read "Google Sheets · read rows" and "Notion · search pages", live and once the Turn ends; one Step opens to what it was called with; the reply draws its "Pricing summary" heading, its table (Plan, Price; Basic 10; Pro 20) and its list. | The two labelled Steps read again, and one opened to its detail mid-Turn. |
| 6 | Acting on a message | failed at "copy a reply" | **passed** | Copy puts the reply's words on the clipboard. The first message is edited and rerun: what came after leaves the Conversation and the new reply comes. ⋯ → "Branch into a new Conversation" opens a new Conversation of Nour's with Lead, ending at that reply. | The edited message, its Step, Lead working. |
| 7 | The list | failed at "pin it" | **passed** | From the sidebar, while Lead works, the Conversation is renamed "Webinar invite" and pinned. Ctrl+K "webinar" finds it and opens it on its live Turn. Once read, the row is marked unread, stays so after a reload, and Ctrl+K finds it again and opening it reads it. | The renamed, pinned row after a reload of the list; then, opened from search, the Conversation reloaded on its request and live Step. |

## What is not proved here

- **A message of the person's words alone.** The fake Engine is told what to do by lines in the message (`CALL`, `HOLD`,
  `REPLY`), so each sent message carries them beside the person's words; in task 4 the dictated Arabic is added after
  them.
- **Hearing the reply.** The test replaces the browser's `Audio` with a stand-in that records what it was given and
  whether it was told to play, so it proves the Engine was asked for the reply's words and the page asked a player to
  play; it does not check that sound's source, nor that a sound came out. The fake Engine's sound is a fixed clip, not speech. Audible speech needs its own
  check on a real Engine with the Company's voice provider; rerunning this test does not give it.
- **The Arabic transcript.** The words are the Engine's speech route's answer on the fake Engine. A real transcript needs
  the Company's speech-to-text provider, which a local install does not call (as the baseline said). The box reads the
  profile's listening language as Hermes Desktop does, and sends the recording to the Engine; the words are the Engine's.
- **A finished Step's label, called directly.** The pinned Engine labels a call to a connected app on its live event, but
  its session read labels only the calls its tool bridge carries (`tool_call_labels`, read in `lib/engine/sessions.mjs`).
  So a direct call reads under Hermes's label while it runs and under the tool's name once the Turn has ended, as the
  spec accepts. Task 5's Steps go through the bridge, as Hermes calls a connected app when its tools are searched.
- **The 100 behaviours** are not counted again here: each was built by its own ticket of the spec, and the tickets still
  open (#1508, #1509, #1511) are named on #1460.
