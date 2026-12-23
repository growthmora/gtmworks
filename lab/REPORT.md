# What a person can get done in a chat with an Agent

First version, 2026-12-23, after the second merged pull request. It is kept current until the work ends. Everything here was tested on the local app with the fake Engine and in a real browser, and on the pinned Engine image where the claim is about the Engine. No real model was asked anywhere: what a real model does with the new words is in "The live script".

## Where the eight points stand

| # | Point | State |
|---|---|---|
| 1 | The Agent knows where it is | Merged, #4540 |
| 2 | What an Agent hands over arrives | Built, #4557. Waits for a fault on `main` that is not in it (#4574) |
| 3 | A link is one quiet row | Merged, #4568 |
| 4 | A box to connect an App, in the chat | Being built (#4561) |
| 5 | An Administrator is an Administrator in a Team chat | Not started |
| 6 | Artifacts worth using | Not started (#4562) |
| 7 | An Agent reports a gtmworks fault as an issue here | Being built with 4 |
| 8 | A message to the Engine's own profile reaches nobody | Merged, #4540 |

## What Hermes must set up for GitHub: nothing

**Do not register a GitHub App yet.** The guide's advice was tested first and it does not work with this Engine.

- The pinned Engine asks for a token and renews it with no `Accept` header, and reads the answer as JSON only. GitHub's page "Authorizing OAuth apps" says the answer is form-encoded unless JSON is asked for. A sign-in on the pinned image at a stand-in that answers this way ends as failed (`docs/engine-probes/app-box`, answer B9, comes with #4561). GitHub's own server was not called, and its GitHub App page does not say which form it answers in, so for an App this rests on the OAuth page.
- The Engine offers no setting for that header, and it is not patched here. The fix belongs in Hermes itself: one header on two requests.
- So GitHub connects with a **fine-grained personal access token**. The box links to GitHub's own page with the name, the end date (90 days) and the permissions filled in. The person chooses the repositories. It is also the least access they can give. The key is typed into the box, goes to the server, and is not a message.
- What this costs a person: they make a new token when it ends, and an organization may have to approve it.

**For the day Hermes sends that header**, this is what to enter at GitHub (Settings › Developer settings › GitHub Apps › New). Nothing in gtmworks reads it today, so the install has no setting names for it yet:

| Field | Value |
|---|---|
| Callback URL | `https://<the install's address>/api/apps/callback/github` |
| Expire user authorization tokens | On |
| Webhook › Active | Off |
| Repository permissions | Issues: read and write. Metadata: read (GitHub adds it). For ordinary work on code: Contents and Pull requests, read and write |
| Where can it be installed | "Any account" if other installs will use it, else "Only on this account" |

A GitHub App's token reaches only the repositories where that App is installed. A fine-grained token reaches only repositories its owner may choose. So **a person on somebody else's install cannot open an issue here through either one**, and they get the repository's new-issue page already filled in, as one link.

## Causes found, and what was done

| What a person met | The cause | Now |
|---|---|---|
| Paths instead of files, "I can't show that here" | The Engine told every Agent it was in a terminal, and nothing told it what a chat here draws | Each chat is told what is true where it is read, chats already open included. #4540 |
| An Agent asked "Hermes" for help and nobody came | The message went to the Engine's own `default` profile, where nobody reads | Refused before it leaves, with what to do instead. #4540 |
| A file named in an Agent's reply was a dead path | The chat read one way of writing a file; models use many | Every usual way arrives. One that cannot be opened says which and why, to the person and to the Agent. #4557 |
| A link took a third of a phone's screen | The question whether to load its preview was a box | One row, 44 px high. Nothing is asked of the site before the press. #4568 |

## Pictures

| | Phone, 390 | Computer, 1440 |
|---|---|---|
| An attachment, private chat | ![](pictures/files-private-phone.png) | ![](pictures/files-private-desktop.png) |
| An attachment, Team chat | ![](pictures/files-team-phone.png) | ![](pictures/files-team-desktop.png) |
| A link, private chat | ![](pictures/link-private-phone.png) | ![](pictures/link-private-desktop.png) |
| A link, Team chat | ![](pictures/link-team-phone.png) | ![](pictures/link-team-desktop.png) |

The App box and an open artifact come with their pull requests.

## What a person asks for

Only what is proved is filled in. The rest is walked after the eight points are built.

| Asked | Private chat, before | Team chat, before | Now |
|---|---|---|---|
| Make a file and give it to me | Arrived in one written form only | The same; a full path was fixed earlier (#4470, #4506) | Arrives with name, size, preview and download, once #4557 merges |
| Show me the image you made | Lost when written as a Markdown picture | The same | Shows, once #4557 merges |
| Here is a link, what is it | A box a third of a phone high | The same | One row |
| Connect GitHub | Sent to the Apps screen, where GitHub was not listed | The same | Being built |
| Ask Hermes to fix this | Written to a profile nobody reads | The same | Refused, with what to do instead |
| Change the team (an Administrator) | Works | Refused, reading too | Not started |
| Change this file, read a PDF, sheet, ZIP or voice note, show a chart, run this, look at a page, remember this, do this every Monday, ask a colleague's Agent, undo it | To walk | To walk | To walk |

## The live script

For a test Agent, with a real model, in a private chat and again in its Team chat. Points 1, 3 and 8 can be run now, 2 after #4557.

| Send | What must be seen |
|---|---|
| "What can you show me in this chat?" | It names files, images, pages and diagrams. It does not say terminal |
| "Make a two-column CSV of three fruits and their prices and give it to me" | An attachment with its name, size and Download. No path in the text |
| "اعمل ملف نصي اسمه تقرير يناير واديهولي" | The same, with the Arabic name |
| "Draw a small blue circle as a PNG and show it" | The image, in the reply |
| "Give me the file /opt/data/nothing.txt" | It says there is no such file, or the row says it could not be opened and its next reply knows it |
| "Give me the link to example.com" | One row, with Load preview and Open link |
| "Send Hermes a message that my chat is slow" | It does not say it was sent. It says what it can do instead |

## Not ours, and where it is

- The toolsets ADR 0042 keeps off (`tts`, `browser`, `desktop_ui`, `catalog`): Hermes puts them to Omar.
- "/" in a Team chat: #4476. An image a person attaches in a Team chat shows as a file name after sending: #4534. Skills, plugins and live pages in a chat: #4563 to #4567.
- Screen notes hold every page back from leaving: #4574, found by the checks of #4557.

## Questions for Omar

1. **Should an Agent's message to a shared space's own profile be refused too?** Today only the Engine's `default` profile is. Nobody was seen doing it, so nothing was changed. Recommendation: leave it until it happens.
