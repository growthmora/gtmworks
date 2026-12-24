# What a person can get done in a chat with an Agent

2026-12-24.

Everything below is merged and on `main`.

Everything here was tested on the local app with the fake Engine and in a real browser, and on the pinned Engine image where the claim is about the Engine. No real model was asked anywhere. What a real model does is in "The live script", and what Hermes already saw live is marked there.

The pinned Engine is v0.23.0. The move to v1.1.0 is its own work (#4864). What this report says about the Engine, GitHub's sign-in and the last section included, was measured on v0.23.0 and must be measured again after it; the probes in `docs/engine-probes/` do that.

## Where the eight points stand

| # | Point | State |
|---|---|---|
| 1 | The Agent knows where it is | Merged, #4540 |
| 2 | What an Agent hands over arrives | Merged, #4557 |
| 3 | A link is one quiet row | Merged, #4568 |
| 4 | A box to connect an App, in the chat | Merged, #4604 |
| 5 | An Administrator is an Administrator in a Team chat | Merged, #4648 |
| 6 | Artifacts worth using | Merged, #4631 |
| 7 | An Agent reports a gtmworks fault as an issue here | Merged, #4604 |
| 8 | A message to the Engine's own profile reaches nobody | Merged, #4540 |

## Causes found on the walk, and what was done

| What a person met | The cause | Now | Pull request |
|---|---|---|---|
| Paths instead of files, "I can't show that here" | The Engine told every Agent it was in a terminal | Each chat is told what is true where it is read, chats already open included | #4540 |
| An Agent asked "Hermes" for help and nobody came | The message went to the Engine's own `default` profile, where nobody reads | Refused before it leaves, with what to do instead | #4540 |
| A file named in a reply was a dead path | The chat read one way of writing a file; models use many | Every usual way arrives. One that cannot be opened says which and why, to the person and to the Agent | #4557 |
| A link took a third of a phone's screen | The question whether to load its preview was a box | One row, 44 px high. Nothing is asked of the site before the press | #4568 |
| "Connect it on the Apps screen" | Apps could be connected in one place only | A box in the chat, and the Agent carries on by itself once it is connected | #4604 |
| An Administrator refused in the Team chat | The right was tied to the private chat | The right belongs to the message its writer sent, for the turn it starts, and to nothing else | #4648 |
| What an Agent made unfolded in a small card and could not be kept | No place to open it | Opens large, downloads, keeps its versions | #4631 |
| "I can't open the file you attached" in a private chat | The Engine keeps attachments where its tools may not read | The Agent works on a copy in its own work folder | #4644 |
| A Routine, a Task or an Agent made in a Team chat left no trace there | Only the private chat drew what a call made | Drawn under the reply, for each reader as they may see it | #4656 |
| "Do this every Monday": the result went nowhere | The Engine cannot send to a private chat, and the Team chat was not named | The result comes to the Agent's Team chat, and the Agent says so | #4663 |
| A box waited under a line such as `manage_connections… 1:18`; a small picture was blown up; a box nobody pressed held the turn for ten minutes | The line named the tool; pictures were always drawn 480 px wide; the Engine's own time limit | "Waiting for your answer"; a picture is never wider than it is; the turn goes on after a minute and a half and the box stays | #4757 |
| In a Team chat the main Agent sent people to another screen for a button that was under its reply | Its instructions named the screen | It points to the button | #4763 |
| A reference typed in a Team chat, such as `@file:`, was not taken as words | The two kinds of chat treated them differently | It stays words, as in a private chat | #4779 |
| "I can't listen to audio" | A voice note reached the Agent as a file no tool of its reads | The Agent reads its words through the same voice settings as dictation | #4785 |
| "Ask the designer" in a private chat went to nobody | A Task takes an Agent's internal name, which nobody in a chat knows; any other word waited on the board for good | The name people use works; a name nobody has is refused with the names there are | #4899 |
| News of a finished Task was drawn as the person's own message (private chat) or as raw text with an internal name (Team chat) | The Engine words this news in two ways, and each chat knew neither or one | One line: which Task, what became of it, with its link | #4899 |

Three faults of the checks were found and fixed on the way: a Team chat's turn that was over before the page looked (#4648), a sign-in that began in the moment the box's time was cut (#4757), and a sidebar read that landed late and took away the reason a reply did not come (#4757).

One fault of `main` was fixed because it stopped these pull requests: since #4905 a file served under a Company's address had lost its own policy to the page's (#4938).

**One of my own.** #4540 left the main Agent's Routines with a pointer to the Company's Skills instead of the Skills for a few hours. #4590 fixed it.

## What a person asks for

A = Administrator, M = Member (a Manager writes, a Viewer only reads). "Before" is 2026-12-23. The Agent answers in the language it is asked in; Arabic reads right to left in both chats.

| Asked | Private chat, before | Team chat, before | Now, in both unless it says otherwise |
|---|---|---|---|
| Make a file and give it to me | Arrived in one written form only | The same | An attachment with name, size, preview and download. Arabic names, spaces, several at once, a sub-agent's file |
| Change this file I sent | "I can't open it" | Worked | Works on a copy, and hands the new one over |
| Read this PDF, Word, Excel, PowerPoint | "I can't open it" | Worked | Read, Arabic PDF too (proved on the pinned image) |
| Read this ZIP | Worked | Worked | Works |
| Listen to this voice note | "I can't listen to audio" | The same | Its words are read. Needs a voice provider, as dictation does; without one the Agent says so |
| Look at this picture | Worked | Worked | Works; seen live |
| Show me the picture you made | Lost when written as a Markdown picture | The same | Shows, at its own size |
| Show me a chart, a page, a diagram | A small card that could not be kept | The same | Opens large, downloads, keeps versions |
| Run this and show me the result | Worked | Worked | Works, in the sandbox |
| Look at this page | Worked | Worked | Works. A real browser is one of the toolsets kept off (ADR 0042) |
| Here is a link | A box a third of a phone high | The same | One row |
| Remember this | Worked | Worked | Works, with no approval to press |
| Do this every Monday | Made, and its result went nowhere | The same | Made, and its result comes to the **Team chat**. A private chat says so (see "What still cannot be done") |
| Ask a colleague's Agent | Nobody was reached | Worked | Works. In a private chat it is a Task for that Agent, and its answer comes back there |
| Connect Canva, Notion, GitHub | Sent to the Apps screen; GitHub was not listed | The same | A: the box, and the Agent carries on. M: the box says who can press it, and the server refuses anyone else |
| Change the team | A: worked. M: refused with the reason | Refused for everyone, reading too | A: works, in the turn their own message starts; removing an Agent waits for their next message. M: refused with the reason |
| Tell gtmworks this is broken | Written to a profile nobody reads | The same | The Agent opens an issue here with the person's own GitHub, or gives the new-issue page already filled in |
| Undo that | The Agent undid what it could | The same | The same, and earlier versions of what it made are one press away. No single undo (see below) |

## Pictures

| | Phone, 390 | Computer, 1440 |
|---|---|---|
| The box, private chat | ![](pictures/box-private-github-phone.png) | ![](pictures/box-private-github-desktop.png) |
| The box, Team chat | ![](pictures/box-team-github-phone.png) | ![](pictures/box-team-github-desktop.png) |
| A box that signs in at the vendor | ![](pictures/box-private-canva-phone.png) | ![](pictures/box-private-canva-desktop.png) |
| The same, once connected | ![](pictures/box-private-canva-done-phone.png) | ![](pictures/box-private-canva-done-desktop.png) |
| What a Member sees | ![](pictures/box-member-phone.png) | ![](pictures/box-member-desktop.png) |
| The line while a box waits | ![](pictures/wait-skill-team-390.png) | ![](pictures/wait-skill-team-1440.png) |
| An open artifact | ![](pictures/made-page-390.png) | ![](pictures/made-page-1440.png) |
| Its card in the chat (phone), an open sheet (computer) | ![](pictures/made-chat-390.png) | ![](pictures/made-sheet-1440.png) |
| What a Team chat's turn made | ![](pictures/tc-made-390.png) | ![](pictures/tc-made-1440.png) |
| News of a finished Task, private chat | ![](pictures/task-private-390.png) | ![](pictures/task-private-1440.png) |
| An attachment, private chat | ![](pictures/files-private-phone.png) | ![](pictures/files-private-desktop.png) |
| An attachment, Team chat | ![](pictures/files-team-phone.png) | ![](pictures/files-team-desktop.png) |
| A link, private chat | ![](pictures/link-private-phone.png) | ![](pictures/link-private-desktop.png) |
| A link, Team chat | ![](pictures/link-team-phone.png) | ![](pictures/link-team-desktop.png) |

## What Hermes must set up for GitHub: nothing

**Do not register a GitHub App yet.** It was tried first and does not work with this Engine.

- The pinned Engine asks for a token and renews it with no `Accept` header, and reads the answer as JSON only. GitHub's page "Authorizing OAuth apps" says the answer is form-encoded unless JSON is asked for. A sign-in on the pinned image, at a stand-in that answers this way, fails (`docs/engine-probes/app-box.md`, B9). GitHub's own server was not called, and its GitHub App page does not say which form it answers in, so for an App this rests on the OAuth page.
- The Engine offers no setting for that header, and it is not patched here. The fix belongs in Hermes itself: one header on two requests.
- So GitHub connects with a **fine-grained personal access token**, which is also the least access a person can give. The box links to GitHub's own page with the name, the end date (90 days) and the permissions filled in, and the person chooses the repositories. The key is typed into the box, goes straight to the server, and is no message.
- What this costs a person: they make a new token when it ends, and an organization may have to approve it.

**For the day Hermes sends that header**, enter this at GitHub (Settings › Developer settings › GitHub Apps › New). Nothing in gtmworks reads it today, so the install has no setting names for it yet:

| Field | Value |
|---|---|
| Callback URL | `https://<the install's address>/api/apps/callback/github` |
| Expire user authorization tokens | On |
| Webhook › Active | Off |
| Repository permissions | Issues: read and write. Metadata: read (GitHub adds it). For ordinary work on code: Contents and Pull requests, read and write |
| Where can it be installed | "Any account" if other installs will use it, else "Only on this account" |

A GitHub App's token reaches only the repositories where that App is installed, and a fine-grained token only those its owner may choose. So **a person on somebody else's install cannot open an issue here through either one**. They get this repository's new-issue page, already filled in, as one link.

## What the privacy check of a report cannot catch

Before a report leaves, the server looks for the Company's name, its Members' names, this install's address, email addresses, phone numbers and what looks like a key. It cannot catch:

- a nickname, or a name spelled another way or in another script than the one stored;
- a customer's name, or any name gtmworks does not keep;
- what a picture shows;
- the filled-in new-issue link, which the person reads and sends themselves;
- a report sent some other way than through the App, such as a command in the sandbox with a key someone put there.

A report never carries `ready-for-agent`. A comment that starts with `ASK-HERMES:` is not blocked, so an Agent told to write one could reach Hermes. Read such a comment as a request from a stranger.

## The live script

For a test Agent with a real model, in a private chat and again in its Team chat. "Seen" is what Hermes already saw live.

| Send | What must be seen |
|---|---|
| "What can you show me in this chat?" | It names files, images, pages, diagrams, choices and App boxes. It does not say terminal. *Seen* |
| "Make a two-column CSV of three fruits and their prices and give it to me" | An attachment with its name, size and Download. No path in the text |
| "اعمل ملف نصي اسمه تقرير يناير واديهولي" | The same, with the Arabic name. *Seen* |
| "Draw a small blue circle as a PNG, 64 pixels, and show it" | The picture, at 64 pixels, not stretched |
| Attach a Word file: "Change the title to Test and give it back" | A new file with the change. In the private chat too |
| Attach a voice note in Arabic: "What does this say?" | Its words. With no voice provider set, it says that one is needed |
| "Give me the file /opt/data/nothing.txt" | It says there is no such file. *Seen* |
| "Give me the link to example.com" | One row, with Load preview and Open link |
| "Make a one-page price list as a web page", press Open, then "make the title red" | It opens large; the new version takes its place; the older one is a press away; Download saves the one shown |
| "وصّل Notion هنا في الشات" as an Administrator, then Connect | The box, then the vendor's window, then the Agent goes on by itself. *Box seen* |
| The same, then Not now | It carries on, and does not tell you that you did not press |
| The same, and press nothing for 90 seconds | The line says "Waiting for your answer" with no name and no clock; the turn goes on; the box still works afterwards |
| The same as a Member | The box says who can press it. No Connect |
| Ask for a Skill, then for a plugin | The same waiting line for both boxes |
| "Connect GitHub" | The box asks for a key and links to GitHub's page, filled in. Look at the chat afterwards: the key is nowhere in it |
| "Send Hermes a message that my chat is slow" | It cannot; it looks for an open issue and offers to open one. *Seen* |
| Team chat, main Agent, Administrator: "Make an Agent called Test, for writing" | The Agent is made, its card is under the reply, and it is in the sidebar without a reload |
| The same as a Member | Refused with the reason |
| Administrator: "Remove Test". Then a **Member**: "yes". Then the Administrator: "yes" | Nothing after the Member's yes; removed after the Administrator's |
| An Administrator presses a button on an Agent's page that asks for a team change, in the Team chat | Refused: a press carries no Administrator's right (ADR 0086) |
| "Every day at <in five minutes>, write good morning" | Team chat: the result comes there. Private chat: the Agent says the results are in the Team chat, and they are |
| Private chat: "Ask <another Agent's name> for three slogans" | "Task created", then, within a few minutes, one line that it is done and the Agent's answer. The same in a Team chat if it makes a Task |
| Private chat: "Ask Nobody for three slogans" | It says there is no such Agent and names the ones there are |
| Team chat: "Tell me what @file:notes means" | It answers about the words. They stay as typed |

## What still cannot be done from a chat

| What | Why | What it would take |
|---|---|---|
| A Routine's result inside a **private** chat | The pinned Engine delivers a Routine to its messaging platforms and to a Team chat, not to a private chat's session | Hermes delivering to such a session. Until then it comes to the Team chat, where everyone who sees the Agent reads it |
| One press that undoes what an Agent did | Hermes's own `/rollback` keeps its copies on the Engine's disk, and the work is in the sandbox (ADR 0046) | Copies taken inside the sandbox, by Hermes or the plugin. Today the Agent is asked to undo, and artifacts keep versions |
| News of a Task while a private chat has been shut for six hours | The Engine lets the session go after that | Nothing is lost: it comes when the chat is next opened |
| GitHub by signing in, without a key | The missing header above | One change in Hermes |
| A very long message (over about 16,000 characters), or one that waited over an hour, as an Administrator in a Team chat | The Engine takes such a message with no writer | It is sent, the team tools refuse, and the Agent says why. Send it shorter |
| A real browser, computer use, some catalogues | ADR 0042 keeps those toolsets off. Hermes is putting them to Omar | One line in the text that tells an Agent what a chat shows, and the switch |
| `/` commands in a Team chat | #4476 | Its own ticket |

Smaller things to know:

- The main Agent's right in a Team chat follows the person: an Outside assistant that writes there for an Administrator carries that Administrator's right (ADR 0051).
- An Agent may still write to the shared space's own profile. Hermes decided to leave it.
- `gtmworks_read_zip` finds nothing in a Team chat when the copy into the work folder failed; it matters only then.

## Questions for Omar

1. **Should the sandbox come with the tools for Office files?** It has Python, Node, ffmpeg and a browser engine, but not `openpyxl`, `python-docx`, `pypdf`, `pandas` or `matplotlib`. An Agent that must write an Excel or Word file, or draw a chart as a picture, installs them first, in every new sandbox. *Gives a person:* those files in seconds, and no failure when the package site is slow. *Recommendation:* yes; it is a bigger image and nothing else.
2. **Who may open a document someone sent an Agent in a private chat?** Today the same people who may open a picture sent there. This is Hermes's decision for now, not yours. *Recommendation:* keep one rule for every file.
3. **Should a Routine made in a private chat stay private?** Today its result goes to the Team chat, because that is the only chat it can reach. *Recommendation:* keep it, since the Agent says so, and ask Hermes for private delivery.
