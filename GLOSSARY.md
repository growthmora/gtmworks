# gtmworks

A self-hosted marketing operating system that the person who installs it runs for one or many companies: monthly strategy, content calendar, captions, designs, publishing, metrics and comments, each company kept apart from the others.

## Language

The interface has one language, English, and one theme, dark (ADR 0070); nobody chooses either. Authored content keeps its own direction, Arabic included. Every new interface string is added to the English catalogue.

Rail labels: Chats; Agents; Work (Plan, Kanban, Whiteboards); Inbox; Numbers; More (Members, Activity log, Routines, Company knowledge, Home, Skills, Library, Usage, Connect apps, Customize); Help; Settings; You.

Permission roles: Administrator; Manager; Contributor; Viewer.

### Who

**Company**:
One client business served by the product, with its own data, connected accounts and voice.
_Avoid_: tenant, brand, client, account, workspace

**Person**:
Someone who signs in to the product. A person on their own has access to nothing.
_Avoid_: user, account

**Member**:
A person's place in one company, carrying the role they hold there. One person can be a member of many companies with a different role in each.
_Avoid_: user, seat, staff

**Account removal**:
A Person's own removal of themselves, from Settings › Your account › Delete account, behind a confirmation (#2583, #3420). It is a Member's removal run for every Company the Person is in, in one go: each place is kept as removed, their username and bio are let go, every session of theirs ends and their sign-in is closed for good. What they wrote stays with its Company under their name. It is refused, with the Companies named, while the Person is the only Administrator of any of them. Log out of all devices, beside it, signs them out of every device.
_Avoid_: deleting a user

**Your profile**:
A Person's own name, photo, username and bio, on Settings › Your profile, which the sidebar's person row opens (#3418). Only that Person changes them: no Role changes another Person's, an Administrator's included. The photo shows wherever the Person's initial was drawn, the initial staying while there is none, and a changed name is the one every screen shows from then on. What a name and a photo may be is the migration's (`supabase/migrations/20270712034180_your_profile.sql`).
_Avoid_: profile page, user settings, avatar

**Agent**:
A named worker running in Hermes, attached to a Company with a free name; its About is the description of its Engine profile, which the Engine keeps. On the bundled Engine an Agent is one Engine profile, with its own memory, Skills and settings (ADR 0016); the people who talk to the same Agent share its memory. Each Company has one default Agent for new conversations, its main Agent. A profile serves one Company only, inside that Company's own Engine (ADR 0018); the bundled Hermes is the only kind of Engine (ADR 0017). It gets the Engine's full power: it may publish and spend, through its apps or on its Screen, when a Member asks, with no sign-off first (ADR 0020). Removing an Agent removes it for good: an Owner confirms it, its profile is deleted in the Engine with its memory, Skills, Routines and keys, and every Conversation with it goes; the Activity log keeps the entry, and the Activity log and its Tasks keep drawing its name and face. Its Tasks stay on the Kanban board with no Agent working them.

**Main Agent**:
The Company's default Agent, the one people talk to first, and the manager of the Company's team: it gives a job to the Agent that does it (in its Team chat it messages that Agent; in a person's private Conversation it does the job itself, with sub-agents if it needs them), makes a Task on the Kanban board only when a person asks for one, offers to make an Agent for recurring or specialist work no Agent does, and does small one-off jobs itself. It makes an Agent itself, in a Conversation with an Administrator who says yes, with one tool that gtmworks's plugin gives it inside the Company's Engine, which the Engine calls natively: the tool makes the new Agent's profile with its name, its speciality and its first instructions, and the Agent appears in the sidebar and the Agents list with an automatic Look, ready to talk to. In that same private Conversation it changes another Agent's model, Fallback model, thinking effort or instructions with the plugin's second tool, removes another Agent with its third, only after saying what goes for good and the Administrator's answer in their next message, gives another Agent the Apps it has with the fourth, and makes, tests, changes and deletes its own and any Agent's Webhooks with one of their own (#5330); an Agent it makes starts with every App it has, those signed in with a key working at once and those with a browser sign-in waiting for the Administrator's sign-in. Each act is in the Activity log under the Administrator's name (spec #1124). Anyone else who asks is refused, and the main Agent tells them only an Administrator manages the team; nothing waits on anyone (spec #865). On a new Company it opens the first Conversation, with a few questions about the Company and the first Agents it proposes to make (Omar, 2026-11-20). The bundled Engine names it Lead; it is the Company's own Agent, the one on the Company's own profile `co-<company id>`, and it cannot be changed or removed: no other Agent can be made main, and an update puts a moved mark back on it. The Agent that was main when its Company moved to a profile per Agent keeps that profile with everything in it; every other Agent gets `ag-<agent id>`. Decided and not built yet (ADR 0104): in work no person asked for, it manages the team by itself with an Administrator's right and tells them after; a person who asks it for something has the right of their own Role, and what is more waits in the Administrators' Inbox. In a Company that takes the Craft it builds the team itself, from the Team recipe (ADR 0110).
_Avoid_: default bot, assistant, orchestrator

**Look**:
An Agent's shape, colour and temperament, the same for everyone in its Company. It is given when the Agent is made and stays its own, after the Agent is removed too. Each of the three is automatic until an Administrator picks it, and may be reset to automatic. Only an Administrator changes it.
_Avoid_: avatar, theme, skin, picture

**Temperament**:
The character an Agent's face carries: calm, energetic, warm, dreamy, neat or caring, shown by its eyes, its breath and the way it looks around. It changes nothing in how the Agent works or writes.
_Avoid_: personality, mood, tone, soul

**Expression**:
What an Agent's face shows of its state, as far as the reader may know it: idle, listening (the reader is typing to it), thinking, working, waiting on a usage limit (the open chat's Turn waits out the Engine's retry of a provider's usage limit), done, waiting on the reader, stuck (its last Run the reader can see failed; a person stopping it is not being stuck) or asleep (no work for 7 days).
_Avoid_: emotion, mood, status icon

**Run**:
One attempt by an Agent to do a piece of work, started on and kept by its Company's Engine: a Task's work is a Run on that Task, and a Routine's is a Run too. A message in a private Conversation is no Run: it is a Turn on the Engine's own chat socket, in every Company (ADR 0046, #1511). A Run's record reads its state, its reply, the model that served it and the usage it reported, and may name a question or a request to act it waits on; gtmworks starts no Run of a Conversation and answers none through a Run (#1916). Execution happens outside gtmworks.

**Conversation**:
One person's exchange with one Agent, started from New. It stays with that Agent for its whole life and is one session in the Agent's Engine (a Hermes session today), and that session is its only record: its messages, the Agent's replies, their Steps and the files either side sent are read from the Engine each time it is opened, fifty messages at a time. gtmworks keeps one row for it: whose it is, in which Company, with which Agent, and the session's id. Each message is a Turn on the Engine's own chat socket, which gtmworks's web server holds, not the person's page (ADR 0046, every Company's since #1511): the Turn goes on, with its Steps followed, when the page is closed, a page opened again or in another tab reads the Steps so far and the rest live, and the person can steer it while it runs. The Engine names the session when its first Turn makes it, and the row keeps that id. Its title is the session's title and its archived mark the session's own. It runs on its Agent's model and thinking level, or on those its person picked for it alone, as a Manager or an Administrator (#5604, ADR 0111). A file a person sends in one is copied into the Agent's work folder (`attachments/`), where its tools open it, and is one of the Agent's files from then on: whoever sees that Agent's files sees it, and the Company's other Agents can read it (#3612, #4633). A conversation is private to the person who started it, from other Members, not from Administrators: an Administrator of its Company reads every Conversation of every Member, other Administrators' included, without changing its owner's unread mark or pins (ADR 0072). What is written in the Agent's Team chat is read by the whole team, and a private word takes one more press, on the pen (in the Team chat's header, on the Agent's face in the sidebar, or at the top of the sidebar for the main Agent). Only these Conversations are in the sidebar's recent chats and in All conversations; a Team chat is in neither. Any Member except a Viewer may start or write in one, with an Agent they may talk to. The record gtmworks kept of a Conversation before this (its stored messages, waiting turns and Run notes) is not read any more and is not carried over.
_Avoid_: chat, thread, session

**Team chat**:
The one chat every Member who may talk to an Agent reads and writes in. Pressing the Agent opens it: its face in the sidebar, its row in the Agents list, and "Chats", which opens the main Agent's (ADR 0041, #2080); it has no section of its own in the sidebar, and a dot on the Agent's face says something new arrived in it since the person last opened it. A pen in its header, beside the Agent's name, and the pen on the Agent's face under the pointer open a new private Conversation with that Agent; a Viewer reads the chat and has no pen. The chat says at its top that everyone who works with the Agent reads it. It is that Agent's profile's Bot Chat in the Engine, and gtmworks keeps none of its messages: the Engine holds them, and each time a Member opens the chat they are read from the Agent's session. The Member's name is written over every message they send, and at the head of the text the Agent is given, because the Engine keeps no person's name (a message an Outside assistant wrote carries that assistant's name too, and the screen draws it as the mark "from Claude" under the message, #2137); gtmworks keeps one row for it, the Engine's delivery id and the Member, and nothing of the words. While a turn runs the screen says the Agent is writing and draws its Steps live (#2081), which stay above the reply once it lands and open as they did live (#4530); any Member who may write can stop it, and the chat says who stopped it beside the Engine's own line for the stopped turn (ADR 0041, #2082). A Viewer sees the turn and has no Stop. Agents message each other from their team chats with the Engine's own tool: the message and the reply show in both Agents' chats, the other Agent with its face and name, and a message to or from a profile that is no Agent of the Company as a plain line naming it; when the reply lands, the asking Agent carries on by itself. A file an Agent names in any of its messages there, a Routine's result included, is handed over as in a private Conversation (a chip, an image or a player, never a path), and everyone who reads the chat can open it (ADR 0028, #4445).
_Avoid_: group chat, bot chat (that is the Engine's own name for it)

**Voice note**:
A sound an Agent sends in its reply when a person asks for one or its instructions say so, spoken by Hermes in the voice saved for that Agent, with its words under it.
_Avoid_: audio message, recording, voice (the Company's own way of writing, under "How a company sounds")

**Step**:
One tool call an Agent's Turn or Run made, a row of the card that the line over the reply opens to, among the Agent's thoughts in the order they happened (#5660). The row says what was done: Hermes's own label of the call where Hermes gives one (a connected app's call, a call through its tool bridge), in Hermes's own words; otherwise gtmworks's words for the tool ("Ran a command", "Read a page"), or the tool's name for one it has no words for. After it stands the call's subject, from its arguments (left out when it holds a key or the Engine's name; a path only of a command or a file, and never one on the Engine's own disk), and "Failed" when the call failed, the only state said. The line itself counts the Steps by kind ("Ran 3 commands, read 2 files, 1 failed"), and while the Agent works says the one it makes now. While a Conversation's Turn works its Steps arrive live from the Engine's socket gtmworks holds; a Task's or a Routine's Run does not stream them to gtmworks, and afterwards they are the tool calls the session holds beside that reply. In a person's own Conversation and in a Team chat a Step opens to what the Engine holds of it: the parts that matter for its kind (its query and the links it found, its command, path, link or code, and its output), each with Copy, the error a failed one answered, and its arguments and raw answer one more press away; a key, a password and the Engine's name are left out of them as they are of its line. On a Turn on the Engine's socket the Step it runs now is in the card too, and opens to its arguments until its answer fills in. gtmworks writes no step of its own and stores none (ADR 0017, ADR 0030).
_Avoid_: action, task, activity

**Turn**:
One message a person sends in a chat and everything the Agent does until its reply ends: its Steps, its question or Permission request, and the reply. A person can stop it or steer it while it runs.
_Avoid_: round, exchange

**Steer**:
A message a person sends into a Turn that is still running, to change its direction without stopping it: the Agent reads it after its current Step and carries on.
_Avoid_: redirect, interrupt, nudge

**Queued message**:
A message a person sends while a Turn runs, shown above the box, that waits for its own Turn in the order sent. Its person can edit it, remove it, send it next, or steer the running Turn with it; Stop pauses the messages that wait then until Resume, while one written after it goes in its turn, and a message sent while a reply waits to be continued is held until that reply ends. The queue is kept in the person's own browser (ADR 0049): it is sent only while a page of that Conversation is open, and another device does not see it. A message the page lost track of on its way, which the server can no longer say it took, is marked Maybe sent, for its person to send again or delete.
_Avoid_: pending message, waiting turn

**Cite**:
Words a person selects in one of an Agent's replies and carries in their next message, with a comment of their own on them or none, so the Agent answers exactly those words. It is part of the message: the Engine keeps it, and until it is sent it waits in the person's own browser (#5034).
_Avoid_: quote (the words alone), reply-to, annotation

**Carried board**:
What a message carries of the boards beside its chat (#5173): the board that is open there as it is sent, shown in the message box as "Sees" with its name, and up to five Tasks and nodes its person put into the message, by a drop on the box or "Add to the message". The Agent is given their kind, id and name, and the words of a Task or a node as quoted text; what is on the board it reads with its own tools. It is part of the message, which the Engine keeps. The server names only what the sender may see, in a Team chat only what everyone there may see, and a Plan board only while the Agent is on it.
_Avoid_: attached board, context, mention (a Member's), linked board, reference

**Answered message**:
The one message of a Team chat a Member's message answers, a Member's or an Agent's, chosen with the button named Reply. The Agent and everyone who reads the chat see who wrote it and its first line. It is part of the message that answers it, which the Engine keeps, and the server reads its writer and its words in the chat itself (#5083). A Reply, with nothing more said, stays the Agent's.
_Avoid_: thread, parent message, quoted message, reply-to

**Mention (in a Team chat)**:
A Member named in a Team chat's message by picking them from the list that "@" opens, so they are told of it (#5084). Only a Member who may read that chat can be mentioned, a Viewer too; a name typed without picking it mentions nobody. The person mentioned has one line in the bell, with or without the Plan board, and one notification on each browser they turned on; both say who mentioned them and in which Agent's Team chat, never what was said, and open the chat at the message, whose opening marks the mention read. The Agent is told which Members a message mentions, so one that asks it nothing brings no reply. A mention on the Plan board is the Plan board's own. Decided and not built yet (ADR 0113): either waits in that person's Inbox until they open it, and reaches a phone only once they turn that on.
_Avoid_: tag, ping, @-reply

**Reaction**:
One of six short answers a person or an Agent puts on a message in place of words: Good, Not right, Love it, Done, Looking, Idea. One for each person on a message. In a private Conversation the Engine keeps them; in a Team chat gtmworks keeps the Members', each with who put it, and the Agent is told of those on its own messages with the next message sent there (#5083). It starts no Turn.
_Avoid_: emoji, like, vote

**Engine**:
The agent program that runs a Conversation's replies and a Task's work, today the Hermes that ships inside the install (ADR 0010). gtmworks reaches a Company's Engine through one handle (`lib/engine/handle.mjs`, ADR 0031), by capability: a Conversation's Turns on its chat socket (ADR 0046), a Task's and a Routine's Runs through the engine contract (read a Run's state, usage and the model it served; gtmworks starts one with its own start under an idempotency key), and the Agent's profile, skills, memory, apps, providers and the rest each as their own capability; a driver is the code that speaks to one engine behind it. gtmworks writes no model loop of its own. Each Company has its own Engine, kept apart from every other Company's.
_Avoid_: model, provider, backend

**Provider**:
One way a Company's Engine reaches models: a subscription the Company signed in to, such as Claude or ChatGPT, or an API key, with the name an Administrator gives it, such as "Claude · Said". A Company may hold several, of one kind or of different kinds. They belong to the whole Company, never to one Agent: an Agent chooses a model, and the Engine chooses the Provider it reaches that model through, moving to the next one of the same kind, in the Administrators' order, when one runs out. Only an Administrator adds, orders or switches off a Provider. Each Provider lists the models it offers, and while it is switched on every one of them is offered when a model is chosen; a model has no switch of its own. Settings › Providers shows each one to a person as an account, as its approved design words it (#2705): Connected accounts, Add an account, Remove the account; issues, code and docs still say Provider.
_Avoid_: account (outside that screen's words), subscription, key, connection

**Fallback model**:
The model an Agent moves to when every Provider of the model it chose has run out. Each Agent holds its own in its Engine profile, and gtmworks keeps none: an Administrator applies one to every Agent of the Company at once, as soon as it is picked (#2705), and an Agent changed alone stays as it is until the next pick. A new Agent starts with the main Agent's. There is none until one is applied, and with none an Agent never moves to another kind of Provider.
_Avoid_: backup model, failover

**Side job**:
A small job the Engine runs beside an Agent's work, on a model of its own: a Conversation's title, a summary when a Conversation is compressed, reading a picture, and the others the Engine's description of settings names. Each Agent holds each side job's model in its Engine profile, and gtmworks keeps none: an Administrator applies one model, or the Engine's own choice, to every Agent of the Company at once, from the Models screen. Left to the Engine, a side job runs on the Agent's own model. A new Agent starts with the main Agent's.
_Avoid_: auxiliary task, background model

**Default model**:
The model an Agent runs on, on its work and in every Conversation nobody picked another for: a Manager or an Administrator may pick a model and a thinking level for one Conversation of their own, which the Engine's session keeps and no other work takes (#5604, ADR 0111). Each Agent holds its own in its Engine profile, and gtmworks keeps none: an Administrator changes one Agent's on its page, or applies one to every Agent of the Company at once, as soon as it is picked (#2705). It is applied to every Agent, never kept for an Agent to take later: an Agent changed alone stays as it is until the next pick. A new Agent starts with the main Agent's.
_Avoid_: company model, inherited model, follows the company

**Learning mode**:
Removed (#1483, ADR 0062). Every Agent saves what it learns, its notes and its Skills, by itself, and every save is in the Activity log; no Agent asks first, and no one chooses how an Agent learns. It returns only if the Engine lets a person see and approve what an Agent held back.
_Avoid_: approval mode, learning setting

**Key**:
A value an Administrator gives a command MCP server on the apps sheet so it can start: its name is the environment variable the server reads, and its value is hidden while typed and never shown again. A key may be given **as a file**, for a server that wants a path: the server's variable then holds the path of a file with the value, kept in the sandbox's memory only while the server runs. The value is kept in the Engine, in each Agent profile's own secrets, and reaches the server by name, never on a command line or the work disk; the card lists the names only. A key belongs to one command server on one Agent's profile, and removing the server removes its keys (ADR 0061).
_Avoid_: token, secret (a token is a remote server's sign-in, ADR 0021)

**Project**:
A folder of one Agent's own folder of the Work sandbox, opened as one of the Engine's own projects of that Agent: it has a name, one of the faces' eight colours and an idea, IDEA.md in the folder, and a Conversation started in it works in that folder. It is the Agent's, kept by the Engine, never by gtmworks: every Member who writes to that Agent sees it and may rename, colour, hide or delete it, and each sees only their own Conversations under it. Deleting it leaves the folder's files. It is not a Business line: a Project is where an Agent works, never a part of the Company's business.
_Avoid_: workspace, folder (for the project itself), Business line

**Work sandbox**:
A Company's own machine for its Agents' work: commands, files, code, a Screen with a browser, and video rendering. Every Agent of the Company works in the same one, so anything in it can be seen by any Member who talks to any of the Company's Agents. It holds no key of gtmworks's own; a command server that has keys keeps them in its memory under the names the server reads, for as long as it runs (ADR 0061), and a Skill's own key goes with its Agent's commands (ADR 0114). From inside it nothing of another Company, of the Engine or of the install can be reached; it reaches the internet only.
_Avoid_: container, VM, workspace, environment

**Screen**:
The desktop and browser an Agent works on, inside its Company's Work sandbox. A Company has one, shared by its Agents: one display and one browser profile, so one Screen is awake per Company at a time, whichever Agent is using it (vault decision 0068). A Member can watch it and take it over, for example to sign in to an account. Whatever a person signs in to on the Screen, every Agent of the Company can use, within that account's own permissions.
_Avoid_: bot screen, remote desktop, browser session

**Waiting**:
The planned run status `waiting`: the run delivered its work or asked a question and is waiting for a person. An open interrupt blocks progress until answered or abandoned; no answer is never yes.

**Cancelled**:
The planned run status `cancelled`: a person or gtmworks stopped the run.

**Role**:
The named set of permissions a member holds in one company: Administrator, Manager, Contributor, or Viewer. Administrators and Managers pass a Review or send it back; Contributors and Viewers never do.
_Avoid_: group, user type, access level

**Permission**:
One thing a role allows in a company, such as approving a post, sending a comment reply, or connecting accounts.
_Avoid_: right, privilege, scope

**Administrator**:
The role that can do everything in its company; only an Administrator can make another member an Administrator, and only an Administrator changes or removes an Administrator. The first person through first-run is the first company's Administrator; a Company made later gets its first Administrator through a first-Administrator link from the install owner, which works once. A company always has at least one, and may have several. The code and the database call this Role `owner` (`members.role = 'owner'`).
_Avoid_: Owner (old name until 2026-11-26), super admin

**Install owner**:
The person who runs the install from its server: installs and updates it, makes Companies, and sets how people reach it. An install owner enters a Company only as one of its Members. Their account in the app is the one first-run made with the server's setup code, or the Administrator it was handed to with `gtmworks install-owner --email` on the server (#2685): only they press Update now and open Settings › Backup (#917), and only they open a Company's Engine dashboard, in a Company they are an Administrator of (#915). Decided and not built yet: the install's Craft is theirs, and they pick the Companies that take it (ADR 0108); and they alone make a Company on a page inside gtmworks, where the server's command does it today (ADR 0110).
_Avoid_: admin, super admin, agency, instance admin

**Updater**:
The small timer the install puts on its server, run as the install owner, that carries out Update now and automatic updates by running `gtmworks update` itself, finishes an update that did not finish (#3411), has each Company's Agents take the version the pages run once they have finished (#4492), and, where it is turned on, moves the pages while people and Agents work (#4495, ADR 0088). The app only asks it; it chooses the version (ADR 0058).
_Avoid_: auto-updater service, update daemon

**Backup store**:
The place outside its server an install names for its full backups: an S3-compatible bucket, or a folder on another disk (`gtmworks backup-store`, ADR 0116). It belongs to one install, keeps every backup encrypted with a password of its own, and takes only what it does not hold. Without one, a full backup is an archive on the server.
_Avoid_: repository, remote backup, backup target

**Device app** (ADR 0115; All conversations and the frame around it since #5783, the Agents, the Skills, the Library and Settings since #5793, a Conversation, a new chat and the Team chat since #5791, and Work, the Inbox, Home, Numbers and the Activity log since #5792):
gtmworks's own screens running from files kept on the person's device, asking the install only for data. It looks and works as the pages the server draws, because both draw the same components, and it opens in a browser or in the Desktop program. Each install serves its own, so the screens and the server are always of one release. While the install does not answer, its screens open as they were last read, and say so.
_Avoid_: client, frontend, SPA, native app

**Desktop program** (ADR 0115):
The program a person installs on their computer to use gtmworks in a window of its own. It holds one install or several, each with its own sign-in and its own storage, and holds no gtmworks screen itself: each install brings its own. It shows what waits on the person in all of them, in one list.
_Avoid_: client, desktop client, launcher, Hermes Desktop

**Invite link**:
A link an Administrator makes to bring one new Person into a Company, with the Role they will hold and the Agents they will see. It works once, ends after 7 days, and can be cancelled before it is used. It never gives the Administrator role: an Administrator makes an existing Member an Administrator.
_Avoid_: invitation email, magic link

**Password link**:
A link an Administrator or a Manager makes for a Member of their Company who forgot their password. It works once, ends after 24 hours, and ends every other session of the Member when it is used. A Manager never makes one for an Administrator. A password opens every Company the Member is in, so its maker needs that authority in each of them; a Company's last Administrator, and the install owner, get theirs from `gtmworks company password-link` on the server. For an account with an authenticator it asks for its code before it sets the password. A newer password link for the same Member ends the earlier one.
_Avoid_: reset email, recovery link

**Connection**:
A company's link to an outside account or tool, such as Facebook, Google Ads, Odoo or an MCP tool. It belongs to one company and is made by a member allowed to connect accounts. Keys are encrypted and never shown to agents; model credentials stay outside gtmworks.
_Avoid_: integration, account, credential, token

**Outside assistant**:
Claude, Hermes, ChatGPT or any other MCP client that a person signs in to gtmworks so it acts as them. It is the other direction from a Connection. It does what that person's Role does in the browser, in every Company they are a Member of, and nothing more. What it sends carries a small mark with its name, and the Activity log names it on every act. It can leave that person a Left question and never answer one (ADR 0107). The person sees and revokes their Outside assistants on their account page (#2584); an Administrator sees and revokes those of their Company's Members (ADR 0051). "MCP server" is the docs' word for the door it uses and never appears on a screen.
_Avoid_: client, integration, API key, connection

**Screen note**:
What a Member says about one spot of gtmworks itself: the element, area or page they pointed at, with its picture, and their words about it. It is about the product, never about a Task, a Plan card or an Agent's answer. An Administrator's goes on by itself once sent; anyone else's waits for an Administrator's yes. The notes a person takes one after another and sends together are a **notes session**. Vault decision 0227, ADR 0077.
_Avoid_: feedback, annotation, comment, report, bug, ticket

### What a company sells, and to whom

**Business line**:
A lasting part of one Company's business with its own audience, Offerings, prices and currency, rules, language, look, monthly target and way of being measured, under the same Company and the same accounts. It has no end. An Administrator makes one; what it is, is written as one of the Company's shared Skills. Decided and not built yet (ADR 0112): its monthly target leaves that Skill and is a Target, and which products and campaigns are counted as the line's own is picked, not written. Every Task belongs to at most one, given when the Task is made as the Engine's `tenant` of the Task (its slug, made once from the line's first name and never changed), by which the Kanban board filters: a Task an Agent makes while working on another Task belongs to the same line, and a Task that belongs to none is work for the whole Company; a person who may change the Task may change its line, which leaves a comment on it. Work with a start and an end inside a line is a Task with Tasks under it. A Company that teaches may have two, its online platform and its live courses; an event or a workshop is an Offering inside a line, never a line.
_Avoid_: Project (a folder an Agent works in), brand, sub-company, division, event

**Offering**:
The thing a company's content promotes, named the way its marketing names it: a course, a service, a collection. Each company's team writes its own list, and an offering may be linked to one or more of the company's Odoo products so its sales and dates can be read.
_Avoid_: product, offer, workshop, service, SKU

**Segment**:
A group of people a company's content speaks to, with a name, a description and the problem they have. Each company keeps its own list; one offering can target many segments, and one segment can be shown many offerings.
_Avoid_: audience, persona, target (a Target is a number a figure is to reach)

**Key date**:
A date a company's content is built around: the start of a run of an offering, a season, a deadline. It belongs either to one offering or to the whole company. It is written by the team, or read from the company's Odoo events for a linked offering.
_Avoid_: event, cohort, run, season event

### How content is organised

**Kanban board**:
A Company's board of Tasks: its Engine's own Kanban board, drawn in gtmworks exactly as Hermes draws it, with the Engine's eight columns in its order (Triage, Todo, Scheduled, Ready, In progress, Blocked, Review, Done) and Hermes's own rules. It is the Agents' board: only Agents work its Tasks, and nothing about publishing is on it; people's work and the content calendar are elsewhere (vault decisions 0146, 0152). A Company may have more than one, as the Engine allows.
_Avoid_: Marketing board, board of Cards, Plan board, content board

**Task**:
One item of work on a Kanban board: a Hermes Kanban task, given to one Agent or to none yet, with a title, a description, a priority, a status (the column it is in), comments everyone who sees it reads, files, Runs and, once done, the summary its Agent finished with, all kept by the Engine. A person or an Agent makes it; gtmworks keeps beside it only the person who made it. A Task is archived and restored as Hermes does it; an Administrator or a Manager may also delete one for good, which takes its comments, files and Runs with it.
_Avoid_: Card, ticket, job

**Assignee**:
The one Agent whose Task it is. A Task has at most one, never a person: given to an Agent, the Engine's dispatcher starts it on the Task when the Task is ready; with nobody, the Engine's dispatcher may pick one, as Hermes does.
_Avoid_: next actor, owner, Member Assignee, assigned to several

**Plan board**:
A board where people organise the content plan and their own work, in lists of Plan cards, built from the Plan board Add-on. A board Admin may add a Company Agent to it as a Member or an Observer, as they add a person; that Agent then works the board as itself, with a board Member's acts as its tools, and its reach ends with its member row (ADR 0068). An Agent that is not a member is only mentioned in a Plan card and answers there with comments. A Company may have many, each with its own members and visibility. It is not the Kanban board, which is the Agents' (vault decision 0121).
_Avoid_: Trello, people board, content board, second board

**Plan card**:
One item on a Plan board, made, moved and worked by its board's members: people, and the Agents added to the board as Members, who make, change, move and comment on it as themselves (ADR 0068). An Agent mentioned in its comments that is not a member of the board reads it and answers with comments alone. It is not a Task.
_Avoid_: Task, Card, ticket

**Content section**:
What a Plan card holds now for each marketing channel of its content: its name, its platform when it names one, its text and its own pictures and videos in order (#5840). Members of the board, people and member Agents, write it there, one marketing channel at a time, before a Content submission and after it; the description stays for the brief. Submitting takes the section as it is, and what is written afterwards leaves that submission as it was. A card with none shows only where to start one, and only on a board whose Admin named the person who answers its content.
_Avoid_: Content submission (what was sent), draft, description, post

**Content submission**:
A Plan card's finished content as a member of its Plan board (a person or a member Agent) submitted it to be answered: for each marketing channel its name, its platform when it names one (#5837), its exact text and its pictures and videos in order, and who checked it (#5555). Each time is a version of its own, kept as submitted and opened whole from the card's Content section. Only a card's newest one waits, until it is answered or taken back, or its description, its Content section or a submitted attachment changed, or the card was archived; then it is submitted again. A rule or a button of the board can submit it too (#5841): the section as it stands, once for the same content, and never an answer. A member of the board can put one that waits On hold.
_Avoid_: Review (a Task's), draft, request, post, version on its own

**Content answer**:
What the one person a Plan board's Admin named for it said of a Content submission: Accepted, Changes requested or Idea rejected, with any of the board's own reasons, a note and comments on exact parts of it (some words, a point on a picture, a second of a video), or none of them, and their name and the time. The reasons are the board's list, which its Admin and that person change (#5838); an answer keeps their words as they were. That person is an Admin or a Member of the board, never an Agent, an Observer or a Guest, and being named is no Role: it lets them answer that board's content, one piece at a time in "Review content", and nothing more. An answer is about the content alone: it moves, schedules and publishes nothing. A card whose idea was rejected is submitted again only once that person allows it.
_Avoid_: Approval (a Permission request's), Agreement (a Whiteboard's), Review (a Task's), verdict, sign-off

**On hold**:
What a Content submission is while the team keeps it from the person who answers it: a member of the board, a person or a member Agent, put it there with a reason, kept with their name and the time (#5556). It leaves that person's feed and is not submitted over until a member takes it off hold, and then it waits as it did. It is no Content answer: nobody decided about the content.
_Avoid_: Blocked (a Task's), paused, parked, changes requested

**Focus**:
A view of a Plan board whose Admin named the person who answers its content: its cards by whom they wait for (#5556). Your Review (Waiting for someone, to everyone else), Changes requested, On hold and Rejected are read from the board's Content submissions and answers, never from a list, a title, a tick or a vote; Scheduled and No date from its Schedule list. It moves no card and answers nothing: an answer is given in Review content.
_Avoid_: dashboard, My work, inbox, review list

**Schedule list**:
The one open list a Plan board's Admin named as where the board keeps what is ready to go out (#5556). Its cards with a due date are Scheduled in Focus, and its cards without one stand under No date there and over the days of the Calendar. It is kept by its id, so renaming or moving the list changes nothing; archived, the board has none. Being on it publishes nothing.
_Avoid_: publishing queue, calendar list, Scheduled list by its name

**Joined card**:
A Plan card said by a member of its board to be the same piece of content as another card of that board, on another marketing channel (#5556). Each stays a card of its own, with its own dates and submissions. The Calendar shows the ones due at the same minute as one entry, which moves whole or not at all. Nothing joins two cards by a title or a text they share.
_Avoid_: linked card, mirror, duplicate, campaign

**List**:
A column of a Plan board, named and ordered by the people who use it; a Plan card is in exactly one. Lists are not statuses: what each means is the team's own.
_Avoid_: column, status, stage

**Whiteboard**:
A place in Work where people of a Company build a mind map together: one central topic, and nodes branching out from it. Whoever makes one is its maker; it is private to them until they share it with the Company, and then every Member reads it and whoever may make a Task changes it. It belongs to gtmworks itself, not to an Add-on (ADR 0091). An Agent draws and changes one by the right of the person whose message it answers, and writes over no words it has not been given as they are now (ADR 0092). Its version is the number of its last change: what is new on it is told since one. Nothing on it is work: a Task is on a Kanban board, a Plan card on a Plan board, and a node may be joined to either. A person puts what a reply settles on one from the reply's menu ("Put on a whiteboard"): the Agent that wrote it is asked to, by a message in the person's name (#5242).
_Avoid_: Plan board, Kanban board, canvas, diagram, a board on its own where two kinds could be meant

**Node**:
One idea on a Whiteboard: a title, optional details (its note, written in Markdown, to-dos included), an optional link and a colour, hanging under another node or under the central topic, which is the one node with nothing above it. A node with everything under it is a branch; the nodes right under the central topic are the main branches. A choice, a step or a part is a node of its own; its reason, explanation, example, number or source goes in its details, read and written in the panel that opens beside the map. It may say its Level.
_Avoid_: Card, Task, item, bubble, topic (except the central topic, and `topic`, the word its kind is stored as)

**Level**:
What a Node is for: Goal, Strategy, Decision or Work, or none. It is set by hand or by an Agent, any level may stand under any other, and nothing is refused for its place. A node with one is drawn as a card, with its level, its title and its summary, which is the first paragraph of its details. Each level has parts, such as Why and Evidence, that are headings in the details; one that is not there, or has nothing under it, is still missing, which is told and never required. Goal, Strategy and Decision are read for good; Work is what one person or Agent can hand in, and in a branch that holds Work the Work alone is ticked to become Tasks. The level Goal is a node a person reads on a Whiteboard; it is not the goal an Agent is given in a chat, which is the Engine's own and makes the Agent keep working until it is met. Decided and not built yet (ADR 0112): a Goal names a Target and shows it as the Numbers page reads it, and keeps no number of its own for it.
_Avoid_: Type, Kind (a Placed thing's), Stage, Status

**Agreement**:
Whether a Goal, a Strategy or a Decision on a Whiteboard is Proposed, Agreed, Needs a look or Stopped. Work, and a Node with no Level, has none. Only a person agrees, keeps or stops, and each time is kept with their name, the time and the words as they were. Agreed means those words: once they change it is Proposed again, and once they are back it is Agreed again. It has an owner, a person of the Company, which gives no right (a page says who it is Looked after by, for Owner was the Administrator Role's name), and a day to look at it again; from that day it Needs a look, and a Decision does from the moment work Came back to it. What was Stopped stays where it is, with why, until somebody agrees to it (ADR 0095). What an Agent puts there is Proposed, also when a person put its reply on the Whiteboard with "Put on a whiteboard" and had said yes in the chat. Decided and not built yet (ADR 0101): the main Agent agrees to, keeps and stops a Decision by itself when the Goal or the Strategy above it was agreed to by a person and handed over to it (a Standing permission), and the Decision says the number it expects (words of the Decision, never a Target), the day it is judged, which Agent looks after it and how it is undone; a Goal and a Strategy stay a person's. Everywhere else an Agent asks: the asking waits in the person's Inbox, a Strategy's Decisions together in one Request (ADR 0113), and their yes counts on the board, in the Inbox, or in their own message in a chat, which the Agent then records as theirs. What a person stopped, only a person agrees to again.
_Avoid_: Approval (a Permission request's), status, vote, sign-off, review date

**What came back**:
What finished work brought to a Whiteboard: a done Task's result, or its latest summary where it has none, and a complete Plan card. It is shown on the Node joined to the work and in the nearest Decision over it, which then Needs a look until a person keeps it, changes it or stops it. It is read live, by the reader's own right, and nothing of it is kept with the Whiteboard (ADR 0096). A Task that failed, is blocked or was archived did not come back.
_Avoid_: Result (a number about marketing), outcome, feedback, report

**Walk through**:
A Whiteboard read from its Goals down to its Strategies, a page at a time, by a person who did not build it. It is the board as it is now, by the reader's own right, and nothing of it is prepared or kept.
_Avoid_: presentation, slides, slideshow, tour, report

**Loose thing**:
Whatever is placed on a Whiteboard outside its mind map: a sticky note, a shape, plain text, a frame, an image. It stays where it was put, and Tidy up never moves it. A frame is a titled area; what stands in it moves with it and stays when it is deleted. An arrow joins any two things, nodes included, and goes when either does.
_Avoid_: object, element, widget, card

**Joined**:
A node of a Whiteboard that became a Task or a Plan card, or was given the address of one. An Agent joins a node to a Task by the right of the person it answers, and never takes one off (ADR 0092). The node keeps only which one it is; its title, status and people are read live, by the reader's own right. Deleting either leaves the other. A branch turned into Tasks joins each of its ends to one, and the order between them is the Tasks' own (ADR 0093).
_Avoid_: linked (a node's link is an address on the web), synced, converted

**Add-on**:
A package that a gtmworks user installs or not, with its own version, adding a whole feature for people to gtmworks, such as the Plan board. An Administrator installs it from gtmworks's official catalogue on the Add-ons page and turns it on for their Company; people reach it inside gtmworks, signed in as they already are (ADR 0045). It is not gtmworks's plugin (ADR 0039), and not a Skill from the Skills hub.
_Avoid_: plugin, Power-Up, extension, app, module

**Guest**:
A person outside the Company invited to one or more Plan boards: a gtmworks account with no Role in the Company and a Guest standing there. A Guest is a Member or an Observer of the boards they are on, never an Admin, and reaches nothing of the Company but those boards. A Company Administrator ends a Guest's standing; becoming a Member ends it too.
_Avoid_: external member, client account, Viewer

**Board role**:
What a person, or an Agent added to the board, may do on one Plan board: an Admin changes the board's settings and its people, a Member changes its lists and Plan cards, an Observer only reads it. An added Agent works the board as a Member or an Observer, never an Admin (ADR 0068). A board Admin can let one Member Agent manage the board ("Manage this board", ADR 0106): it then also makes, renames and moves the board's lists, makes rules and buttons and changes the ones it made, and changes the board's name, its description and how its cards show. That is a permission on the Agent's member row, not a Board role: it stays a Member, it changes no member, setting of who reads or comments, or anyone else's rule, and it ends when an Admin takes it back or the Agent leaves the board, which stops every rule it made. A Board role is not a Role in the Company, which it never raises: a Company Administrator acts as Admin on every board of the Company, and a Company Viewer is at most an Observer. A board Member is not a Company Member; say "board member" where the two could be confused.
_Avoid_: board permission, Power-Up role; board Admin for an Agent that manages the board

**Board visibility**:
Who reads a Plan board without being on it: nobody (private), every Member of the Company (Company), or anyone with its address, signed in or not, read only (public). Someone who reads a public board without being a Member of the Company is a visitor to it, never a Guest.
_Avoid_: Workspace visibility, sharing setting

**Board invite link**:
A link a board Admin makes for one Plan board, with the Board role it gives (Member or Observer, never Admin). Any Member of the Company who opens it joins the board; it works until the Admin deletes it. It is not an Invite link, which brings a new Person into the Company.
_Avoid_: Invite link (the Company's), share link

**Board setting**:
A choice a board Admin makes for one Plan board about what it lets people do and what it shows: who may comment, who may add and remove its members, Company editing, the complete status on card fronts, card covers, card counts and card aging. It is not a Board feature, which turns a part of the board on or off.
_Avoid_: board preference, Power-Up setting

**Company editing**:
A Board setting: every Member of the Company who reads a Plan board that is not private may change it as a board Member does, and join it without asking. A Company Viewer stays an Observer.
_Avoid_: Workspace editing, open board

**Closed board**:
A Plan board its Admin closed: everyone who read it still reads it, nobody changes it, and it leaves the list of boards for the closed ones. Its Admin reopens it or, only once it is closed, deletes it for good.
_Avoid_: archived board, deleted board

**Board feature**:
A built-in part of a Plan board that its Admin turns on or off for that board, such as Custom Fields, Voting or the Map.
_Avoid_: Power-Up, Add-on, plugin

**Plan board Home**:
A person's first page of the Plan board: the boards they opened lately and those they starred, with the Company's boards (a Guest's: the boards they are a guest on) (#1395).
_Avoid_: dashboard, start page

**View**:
How a Plan board's cards are read, chosen from the views switcher after the board's tools: the Board's lists, the Table, the Calendar, the Timeline (each card a bar from its start to its due date, grouped by list, member or label) or the Dashboard (tiles that count the board's cards per list, due date, member or label). The view a person leaves a board in is theirs alone (#1387); a Dashboard's tiles are the board's, the same for everyone who reads it (#1388).
_Avoid_: layout, mode, page

**Sidebar view**:
A person's own arrangement of the sidebar in one Company: how their Conversations are sorted, grouped and filtered, how their projects are sorted (by hand too) and filtered, and which sections show, in which order, folded or not. The same for that person on every device (#3426). Not a Plan board's View.
_Avoid_: layout, preferences, sidebar settings

**Your cards**:
Every open Plan card a person is a member of, on the open boards they read. Theirs alone (#1395).
_Avoid_: my tasks, assignments, to-do

**Your activity**:
What a person did across the Plan boards they still read (#1395). Not the Activity log, which is gtmworks's record of what Agents and people did.
_Avoid_: history, log

**Archived**:
Out of the board, the lists and the counts, with everything in it kept, until a person restores it. Said of a Task (the Engine's own archived status, which stops its open Run first, after one confirmation) or a Conversation; archiving deletes neither.
_Avoid_: deleted, removed, hidden, closed

**Attachment**:
A file on a Task. A person's is a Kanban attachment on the company's Engine, which the Agent working the Task opens from the company's work sandbox, where the Engine's attachments folder is mounted read-only; a file an Agent made is named by a MEDIA line in its summary or one of its comments and stays in its own work folder. gtmworks keeps no copy of either: every member who can see the Task reads and downloads them through gtmworks, and nobody outside the company reaches them.
_Avoid_: upload, evidence file

**Review**:
An Agent's work on a Task handed in for someone to check: the Task waits under Waiting on you with the review symbol. A reviewing Agent the Engine starts, or a Member who may write (an Administrator, a Manager or a Contributor; ADR 0050 item 6), passes it, which makes the Task done with its Agent's summary, or sends it back with a reason, written as a comment, and the Task's Agent goes on with its next Run. The Task names who passed it or sent it back: an Agent, or the person by name. It is the team's record, not a gate an Agent's tools wait on (ADR 0020).
_Avoid_: approval, sign-off, version

**Permission request**:
The engine's own stop inside a run before an action: the agent waits until the conversation's person answers "Allow once", "Always allow" or "Don't allow", or the engine stops waiting, which counts as not allowed. It is not a Review of a Task. "Always allow" stays with Administrators and Managers, and only on an agent's own engine profile. One that starts a build on GitHub, or changes what one is built from, is allowed by an Administrator only, and only once (ADR 0089).

**Saved sign-in**:
A name and a password for one site, saved once for the Company and used by all its Agents on that site alone, filled on the Agent's Screen by the Engine itself (ADR 0098). An Administrator saves one in the box an Agent puts in the chat, or adds, changes and removes one in Settings › Saved sign-ins, which lists each one's site and name and never its password (#5403); it is kept in the Company's one vault on its Engine and in no part of gtmworks, whose Activity log says only who saved, changed or removed one and for which site. A one-time code is not one: it is given for one Turn and never kept.
_Avoid_: credential, vault item, account, password (for the pair), login

**Standing permission**:
What an Agent may do without a person asking each time. There are two. One is an action a person answered with "Always allow", which the Engine keeps in the Agent's own profile. The other lets the Routines an Administrator picked use one Whiteboard, to read or to change, by that Administrator's right (ADR 0100): it holds in those Routines alone, while each still runs what it ran when it was allowed, and until it is taken back. Only an Administrator gives one, never an Agent. A third is decided and not built yet (ADR 0101): an Administrator hands a Goal or a Strategy of a Whiteboard over, and the main Agent then agrees to the Decisions under it by itself and tells the person after. It is given by a press, never by a count of what the person agreed to before, and it holds while the node's words are the ones agreed to.
_Avoid_: Access, sharing (a board given to a Routine stays as private as it was), auto approval

**Routine**:
Work an Agent does again on a schedule: what to do, in a few words or a sentence, and when (every hour, every day, every week on one day, the first of every month, or any schedule the Agent set itself). It is one cron job of its Agent's own Engine profile (ADR 0016): the Engine keeps it, schedules it and runs it, each time as a Run of that Agent with no person in it and no Conversation (one set to run "Only when something is new" is looked for first, with no model, and has no Run when nothing is, ADR 0079; one an Administrator set to **start after** other Agents' Routines, in its settings or by asking the main Agent, starts when the last of them has finished that day, at its own time at the latest, and is handed what each one answered or told which is missing and why, ADR 0099), and gtmworks keeps no copy of the job, of a run or of a result. An Agent makes one in chat when a person asks for something to repeat; an Administrator or a Manager also adds one in Settings' Routines section or on the Agent's details, and turns it off or on, changes its time, its words, its model or its Skills, runs it now or deletes it, each change checked on the server and written in the Activity log; a change the Engine kept whose log entry could not be written stays, and the failure is said in the server's own log. While one runs its Agent shows as working. A run makes no Task and nothing counts the runs nobody looked at. Its result stays in the Engine, and every Routine's row opens its last result, read from the Engine when asked for (#1029). It goes further only when an Administrator or a Manager turns on "send the result to the team chat", the Engine's own delivery setting on the job, off unless turned on: the result then arrives in the Agent's Team chat by itself under the Routine's name and the Agent answers it, one more reply for each run; a run that chose to stay silent leaves nothing there, and a failed one leaves one line saying so. Good morning is a Routine of the main Agent with that switch on, listed and managed among its Routines like any other (#1030). Every screen says Routine, never Recurring task, so that "task" means only a Task (vault decision 0152); the Engine calls it a cron job, which is no word for people.
_Avoid_: Recurring task, cron job

**Webhook**:
A public address of one Agent that an outside system sends signed events to, each starting that Agent's work at once (ADR 0078). It either starts a Run itself or hands its events to a Routine of the same Agent, and it is Hermes's own: the Engine keeps it, its secret and its Runs. An Administrator makes one on the Agent's page or by asking the main Agent, which also tests and changes it. Its **power** is what those Runs may do: **full**, all a Routine of that Agent has, its Apps included, or **read and answer**, the web, pages and images alone, which every Webhook has that was given no other. An event is never a person's request, whatever the power.
_Avoid_: hook, trigger, integration

**Loop**:
A task an Agent does again and again inside one chat, set there with `/loop`: every so often or at the Agent's own pace, until it is stopped, its condition is met or its runs are used up. Each run begins by itself. In a Team chat it is everyone's: every reader sees it, and whoever may write there pauses or stops it (ADR 0097). It is not a Routine, which is its Agent's, on a schedule, and outside any chat.
_Avoid_: Heartbeat, recurring task

**Pause**:
What holds a Company's Agents, or one Agent, from all work no person started, and ends what is running of it, until it is lifted; people's chats with them still answer. A Manager, an Administrator or the main Agent presses and lifts it, and what a person paused the main Agent lifts only when told to. Every screen says who paused, since when and why while it stands (ADR 0105).
_Avoid_: stop (that ends one Turn), emergency stop, kill switch, freeze

**Skill**:
Instructions in SKILL.md, kept only in the Engine (ADR 0017): in an Agent's own profile, or in the Company's shared Skills. An Administrator or a Manager writes one into an Agent's own profile or switches it off or on for that Agent (all but `sdlc-review`, which the Engine loads into every reviewing Agent and which stays on, #5018); each change is checked on the server and written in the company's log. An Agent also learns, improves and removes its own Skills by itself (ADR 0062); each of those saves is in the Activity log under the Agent's name (#1568). A shared Skill's name (`company-knowledge`, `business-lines`, `task-drafts`, or any Business line's own `line-<slug>`) is never taken by an Agent's own skill written there, or it would hide the shared one from that Agent (#1206).

**Skills hub**:
The Engine's catalogue of Skills other people wrote: its own official ones and the online sources it searches. An Administrator alone searches it on the Skills screen, reads a Skill and the Engine's install check of it before installing, installs it for one Agent or for the Company (into the Company's shared Skills, so every Agent has it), takes its updates and removes it; each change is in the Activity log. An Agent searches it too and offers a Skill it is missing by a box in the chat, which every reader sees with what the Skill does and what the install check found, and only an Administrator's press installs (#4563, ADR 0083). A hub Skill, or the hub's update of one, that takes a shared Skill's name is refused before the Engine installs it, for one Agent and for the Company (#1301). An installed hub Skill is the Engine's: gtmworks keeps no list of them (#1259, docs/engine-probes/skills-hub.md).
_Avoid_: marketplace, store

**Plugin**:
Other people's code that gives one Agent a tool, from Hermes's own catalogue, which pins each to a commit a person reviewed. It is kept only in the Engine, in that Agent's own profile. An Agent offers one it needs by a box in the chat; an Administrator alone installs it, switches it off or on and removes it, each a row of the Activity log. Its code runs in a process of its own beside the Company's sign-ins, and one that does not run is switched off again by itself. One for Hermes's Desktop screen, a messaging platform, another terminal or paying for things is never offered (#4564, ADR 0087). gtmworks's own plugin of every Agent is not one of these.
_Avoid_: extension; Add-on (a gtmworks part of its own, as the Plan board is)

**Company's shared Skills**:
One folder of Skills per Company, kept in the Company's shared space (`cs-<company id>`), which every Agent of that Company reads. The Company knowledge is kept there: what the whole team shares. No Run ever starts on the shared space. Decided and not built yet: in a Company picked for it the Craft stands there too, for reading only (ADR 0108), and the Company knowledge goes once the Company memory is there (ADR 0109).
_Avoid_: team skills, global skills

**Craft**:
The way of doing a thing, written as Skills that hold no fact of a Company: methods, guides for a case, and what the install owner likes in any Company's work. It is the install owner's own, kept once for the install, and gtmworks ships with none. They pick the Companies that take it, and it grows only when they ask for it and have read the text. Decided and not built yet (ADR 0108).
_Avoid_: playbook, know-how, best practices, templates; Company memory (what is true of one Company)

**Team recipe**:
The page of the Craft that writes a whole team: which Agents a Company's marketing needs and when each is worth having, what each reads, decides and hands over, their Routines and the order they run in, the Apps they need by the job each App does, and the approval rules. Each Agent's job has a page of its own beside it. They hold no fact of a Company, and a Company's main Agent builds its own team from them, so two Companies' teams may differ. Decided and not built yet (ADR 0110).
_Avoid_: team file, team template, blueprint, ready-made team; Team page (the page of the app that lists a Company's Members and Agents)

**Company memory**:
What a Company's Agents know about it together: the pages they write and read (its customers, numbers, taste, strategy and decisions) and the recall that finds the page a question needs. It never leaves the Company, and each Agent's own memory is apart from it. Decided and not built yet (ADR 0109).
_Avoid_: wiki, knowledge base, memory bank

**Install-wide**:
A setting the install holds once for every Company, such as the address people reach it at. Changing it changes it for every Company. A model sign-in is never install-wide: each Company signs in on its own Engine.
_Avoid_: global, system-wide, default

**Inbox**:
What waits for one person: the Tasks of the Kanban board that wait on them (a question, a Review they may decide), agents' questions and requests, and what they were mentioned in. Includes notifications and My work. Under it, apart from what waits and never in its count, one closed line leads to the person's own chats that ended on a question nobody answered (#5560). Decided and not built yet (ADR 0113): it is the person's command centre, which gtmworks opens on and the bell opens in small, with the same count. One page holds the figures of today and of the month against its Target, the Requests that wait on this person, what is stuck and on whom it waits, who is working, and what was done without them. That last part tells what reached people outside or spent money, a Decision the main Agent agreed to, kept or stopped (ADR 0101), a change in the team (ADR 0104), and what came of a Decision, a figure that fell behind its Target or a month's verdict (ADR 0112). The rest is in the Activity log.
_Avoid_: command centre (what it is for, not its name), feed, digest

**Request (in the Inbox)**:
One thing asked of a person, which waits in their Inbox until somebody who may answer it does. It says who asks, what is wanted in one sentence, up to three facts, and its answers. A Left question is one. So are a Goal, a Strategy or a Decision to agree to (a Strategy's Decisions come inside its own); publishing, spending, a price or an offer, or a message to a named person, of a kind nobody handed over; a change to a Target; a Task's question or Review; Content submissions; a sign-in; a Routine that Hermes proposes; what a Member asked for beyond their Role; an Alert its reader can end; a Permission request; and a colleague's mention. Decided and not built yet (ADR 0113).
_Avoid_: approval, notification, to-do

**Left question**:
A decision an Agent needs from one person, left with its tool so that it waits in that person's Inbox until they answer, the Agent withdraws it, or the day it named passes with nothing done (ADR 0103). It holds the question, its facts, two to four answers and the Agent's pick, and an answer from the Inbox is that person's own message in the chat it came from. The Engine's own question (`clarify`) is another thing: it is asked of a person who is in the chat, holds the Turn open and ends with it. A Task that waits on a person is a third, and is a Card's. An Outside assistant leaves its person one too, with its name: it came from no chat, so its answer stays with it for the assistant to read, and nobody but the person can answer it (ADR 0107).
_Avoid_: clarify, approval, Request (whatever is asked in the Inbox; this is one kind), notification

**Activity log**:
The one list of what was done in a Company, by a Member, an Agent or gtmworks, with who and when. gtmworks keeps its rows for good. Under a filter of its own, "Changed outside", it also shows what Agents did in Apps (ADR 0113): each call that may have changed something outside, whether it ended, failed, got no answer or was refused, with what it was done to, the values before and after where the App shows them, the amount, whose yes it had, and the chat, Task or Routine it was done in. Those lines are the Engine's, kept there by gtmworks's plugin for 13 months. What an Agent does on its Screen or by a script is in neither.
_Avoid_: audit log, history, outside acts (as a name on the screen)

**Alert**:
What gtmworks tells every Administrator of a Company, and nobody else, when something stopped its Agents and needs a person, such as an account out of quota with no other to take over, an App that lost its connection, a Routine that failed, or a request from an outside system that an Agent did not finish. It stands in the bell, with or without the Plan board, until its fault is over, then goes by itself; reading it does not end it, and the same fault later is a new Alert. A request may never be sent again, so an Administrator can also mark its Alert handled. That a Routine used a Whiteboard by a Standing permission, or changed since it was allowed, is told to the one Administrator who gave it. When a stopped account is the cause, only the account's Alert is raised. What is wrong is read from the Engine: gtmworks keeps only that the Administrators were told. It is also sent once, when it is raised, to each computer or phone an Administrator turned notifications on in. Decided and not built yet (ADR 0105): one comes early too, when a subscription has used 80% of its longest window, and names the Agents that used it. Decided and not built yet (ADR 0113): it stands in the Inbox, which the bell opens; an App's is raised after an hour without its connection; and a phone rings for three things only, which are money being spent wrongly, every Agent stopped, and customers who cannot pay. A computer is sent every one.
_Avoid_: notification (the word for what one person is told: a Plan board's, and that an Agent answered them), warning, incident

**Pillar**:
A kind of content a company publishes, with a target share of its posts (promotional, educational and interactive, for example). Each company keeps its own list.
_Avoid_: content type, category

**Diagnosis**:
The monthly read of a Company's business and marketing, from its connected sources and what the team entered, written by an Agent and naming its Weak points; approved inside the company before the monthly plan is made.
_Avoid_: POV, audit, report

**Weak point**:
One problem a Diagnosis names: the number that shows it, the fix proposed, and the number the fix should move. Each becomes a Task for the Agent whose job it is.
_Avoid_: finding, issue, insight, problem

**Monthly plan**:
A company's posts for one month, each with a date, pillar, offering, segment and hook, built from the approved diagnosis and shown as the calendar.
_Avoid_: strategy, content plan, campaign

**Post**:
One piece of content in the monthly plan: a caption and its media (an image, a carousel or a video), approved inside the company, then published on its own at its scheduled time.
_Avoid_: content, creative, publication

**Ad campaign**:
A campaign as Meta or Google Ads define it, with its own budget. The product has no campaign of its own.
_Avoid_: campaign, for any grouping of posts

### How a company sounds

**Voice**:
How a company's posts sound: its base tone, its dialect, examples of posts that worked, its fixed calls to action and hashtags, and an optional tone note per platform and per pillar. Each company keeps its own, and every change makes a new version.
_Avoid_: brand book, tone of voice guide, persona

**Content rule**:
One thing a company's posts must not say or must follow, such as a banned word, a ban on prices, or "never promise a medical result". Each company writes its own; the AI is told every rule before writing, and every rule is checked after.
_Avoid_: guideline, policy, compliance rule, anti-pattern

**Brand check**:
The check of a post against its company's voice and content rules, run after the caption is written and on every edit. It marks problems on the post; the member who approves decides.
_Avoid_: quality gate, compliance check, review

### How results are measured

**Result**:
A number about a company's marketing for a period (leads by source, sales per offering, ad spend, clicks), read from one of its connections or typed in by the team. Money results (ad spend, sales amounts) are shown only to members whose role allows it.
_Avoid_: KPI, metric, report, analytics

**Saved figure**:
A Result of a Company's own, kept as one question to one of its Apps, which gtmworks asks again by itself, with no model, for each week or each month. Its answer is one complete number, a fraction included; anything else is "not read", never zero. An Agent proposes it with a sentence of what it counts, the main Agent checks it by its own way, and an Administrator switches it on, on the Numbers page. An Agent whose own value differs marks it doubtful; a new question is a correction, which waits for the Administrator too. Every reading is kept with the version of the question it was read by (ADR 0102, ADR 0112).
_Avoid_: custom metric, KPI, saved query, report

**Target**:
The number a person wants one Result to reach in one window, a week from Monday or a calendar month, for the whole Company or for one Business line, with the way it must go: at least, or at most. Only a figure that gtmworks reads itself for the Numbers page takes one: one of the page's own, spend left out, or a Saved figure that another Agent checked and an Administrator switched on. An Administrator sets it there, for one window or for every window from one on; no Agent sets or changes one. One Agent looks after it. At the window's close its verdict is kept: what the figure came to as it was read then, and whether it was reached; a later correction does not change it. The number a Decision expects is not one. Decided and not built yet: a Business line's own, and waking the Agent when the figure falls behind (ADR 0112).
_Avoid_: goal (a Level of a Whiteboard, and the Engine's own in a chat), KPI, quota, objective, budget (a limit on what is spent)
