# Agents and the Engine: what gtmworks shows, and what Hermes can do that it does not

Read on 2026-12-17. Read-only, nothing changed.

- **gtmworks code:** the lab fork of gtmworks (branch `lab/plan-board-live`, at commit 444f1eb7). It is the same code as `main` plus the lab layer. Every `file:line` in Part 1 is relative to it.
- **Hermes:** the Engine image every Company runs, `nousresearch/hermes-agent:v0.23.0`. Its source is at `/opt/hermes` inside the container, and every Hermes path in Part 2 is relative to that.
- **Not examined:** Omar's own Hermes (the `hermes` container, `hermes-omar:v1.0.0-3`).

**Roles.** From lowest to highest: Viewer, Contributor ("writer"), Manager, Administrator (`owner` in code). The **install owner** is separate from a Company Role (`public.is_install_owner`). In the overlay: `owner=roleAtLeast(role,'owner')`, `canManage=…'manager'` and `canWrite=…'contributor'` (`app/settings-overlay.tsx:84`).

---

## Part 1: gtmworks, every Agent and Engine surface

### 1.0 Where Agents and the Engine show up
| Surface | Opened from | File |
|---|---|---|
| Sidebar Agents grid (faces, Main and New badges, unread dot, pen for a private chat, "New agent" for an Administrator) | the sidebar | FEATURES.md lines 31-42; `app/agent-grid.tsx:8-10` (a new tile flashes once) |
| Agent details panel (5 tabs) | the chat's title pill | `app/agent-details.tsx`, `app/agent-details-server.tsx`, `app/agent-details-tabs.tsx` |
| Agent look window | the big face in the panel, the Look row in Settings, "Change its look" on a made-Agent card | `app/agent-look-window.tsx` |
| Settings overlay, 20 sections | the gear; `/c/<slug>/settings?section=…` | `lib/settings-overlay.mjs:12-51`, `app/settings-overlay.tsx` |
| One Agent's page (Settings, Memory and Advanced settings tabs) | the panel's gear; `?agent=<id>&tab=…` | `app/settings-overlay.tsx:265-366`, `lib/settings-overlay.mjs:175` |
| Connected agents page `/c/<slug>/agents` | old address only | `app/c/[slug]/[[...section]]/company-hermes-agents.tsx` |
| Skills page `/c/<slug>/skills`, Skills hub | Apps › "reach" link; old address | `app/c/[slug]/[[...section]]/skills.tsx`, `skills-list.tsx`, `app/skill-hub.tsx` |
| Library (files the Agents made) | sidebar | `app/c/[slug]/[[...section]]/library.tsx` |
| Activity log | sidebar; the panel's Log tab | `app/c/[slug]/log/*` |
| Numbers (the Agents' work, usage) | sidebar | `app/c/[slug]/numbers/*` |
| A Routine's run page | Routines › "Open the run" | `app/c/[slug]/routines/[agent]/runs/[session]/*` |
| Raw Engine dashboard | Settings › "Engine logs and system (advanced)" | `app/c/[slug]/hermes/[[...path]]/route.ts` |
| Engine slash commands in the composer | `/` in a private Conversation | `lib/engine-commands.mjs` |
| Team chat, made-Agent card, empty chat | chat | `app/agent-card.tsx`, `app/agent-empty-chat.tsx` |

### 1.1 Agent details panel (`app/agent-details.tsx`)
**Frame**
- **Opening and closing.** The title pill shows and hides the panel ("Details: {Agent}", `agent-details.tsx:47`). From 1024 px wide it sits beside the chat and starts open; below that it slides over the chat with a scrim and starts closed (`:24-36`). Escape closes it (`:71`). "Close details" is the X (`:80`). The `N` shortcut closes it when it covers the chat (`:64`).
- **Settings gear** "Settings for {Agent}": opens the Agent's Settings page. Focus comes back to the gear on return (`agent-details.tsx:122`; `:105-110`). Every Role sees it.
- **Head.** The face at 72 px with its live state, the name, the "Main" badge, the About line, and the state in words. The state reads "Waiting on a usage limit" while a run is rate-limited (`:126-145`). The "Made …" line shows for an Agent made at someone's request (`app/agent-made.tsx:77`).
- **Big face.** For an Administrator it is a button with a pencil that opens the look window; for every other Role the face only hops when pressed (`agent-look-window.tsx:136-137`).
- **Tabs:** Activity · Tasks · Files · Memory · Log (`agent-details.tsx:51`). Left and right arrows move between tabs, mirrored in Arabic (`:113-121`). "See it in details" under a reply that made a Routine opens Activity (`:102`).

**Activity tab** (`agent-details-tabs.tsx:22`, in this order)
- **Agent's screen card** (`app/agent-screen.tsx`). Every Role sees the card.
  - **State chip:** Asleep / Waking up / Awake (`:155`). The picture refreshes at least every 2 s; the state is read every 10 s (`:36`).
  - **Wake it**, writers only (`canWake`, `agent-details-server.tsx:71`). Refusals say why: busy, missing parts, or failed (`agent-screen.tsx:38`). The toast "{0}'s screen is awake" (`:109`).
  - **Watch** opens the large viewer: a modal with the live stream (`:129`, `:232-234`).
  - **Take control** asks "Take control from {0}?" with "Allow for this session" (`:214-220`). "Done" gives control back (`:213`).
  - **Toasts:** "You have control for this session only" and "Gave control back…" (`:182-186`).
  - **Watching only:** shown when someone else has control, or when the reader is a Viewer (`:209-211`, `:217`). The picture is withheld while someone else is in control (`:165`).
  - **Sleep note:** "The screen goes to sleep after 30 idle minutes…" (`:238`).
- **Latest activity** (`app/agent-activity.tsx`).
  - A "Working now" row with a live dot and the start time, or "Waiting on a usage limit" (`:34-38`). "On a teammate's request" marks another person's run (`:37`).
  - Below it, this week's log lines for the Agent (`agent-details-server.tsx:54-58`).
  - Empty: "Nothing done this week yet…" (`agent-activity.tsx:32`).
- **Connected tools** (`app/connected-tools.tsx`).
  - Rows show the Agent's Apps with their state: Connected, Waits for a sign-in, Needs attention, Couldn't check, Checking…, Not connected, or Turned off for it (`:100-112`).
  - **Manage / Done** is Administrator only (`:121`). Managing turns each row into **Disconnect** (`:101`). A missing App gets **Connect** (`:99`); a waiting one gets **Sign in to {0}**, which hands off to the Apps sheet (`:109`).
  - Empty: "{0} only works on what you send it…" (`:114`).
- **Routines** (`app/agent-routines.tsx`).
  - Heading with a count (`:109`). **Add** is Manager and up (`:110`); it opens one line, e.g. "leads summary every day at 8 in the morning" (`:97-104`).
  - A sentence with no clear time asks "When should it run? Each run uses the Company's subscription" (`:103`).
  - Each row is the Settings row: switch, Run now, last result and edit (`:112`; see 1.4 Routines).
  - Empty: "No routines yet. Write what you want repeated in the chat…" (`:115`), with **Try writing**, which puts the example into the chat box (writers, `:116`).
- **Standing permissions** (`app/standing-permissions.tsx`).
  - Each permission shows "Allowed by {0} · {1}" (`:59`).
  - **Revoke** is Manager and up (`:47-48`; `agent-details-server.tsx:76`). Toast: "Permission revoked. The agent will ask you again" (`:38`).

**Tasks tab** (`app/agent-board-tasks.tsx`)
- The Agent's Cards on the Company's Engine Kanban board, column by column; each opens over the board (`:9-13`).
- "On the board" with **Open the board** (`:24`). Empty: "No tasks on the board for this agent yet." (`:23`). On a failed read: "The board couldn't be read. Trying again." (`:19`).

**Files tab**
- **Library of {Agent}** (`app/agent-library.tsx`), Manager and up (`agent-details-server.tsx:67`).
  - It holds three roots: the Agent's work folder, Generated images and Generated videos (`:76`).
  - **Add** uploads, "Up to {0} a file" (`:192-195`). **New folder** takes a folder name, then **Make folder** (`:194-206`).
  - **Download** (`:255`). **Delete** asks first: "Deleted from {1}'s Library for good" (`:132-139`). A folder that still holds files cannot be deleted (`:136`).
  - "Every agent of the company can read and change these files" (`:274`). A stopped sandbox says so (`:128`).
- **Files of this Conversation** (`app/agent-details-parts.tsx:83-96`): image or file rows, each opening the preview.
- **File preview** (`app/agent-file-preview.tsx`): "Read only. For edits, ask {0} in the chat" (`:35`), **Download** (`:88`), "This is the first part…" (`:90`), and the sandbox-down message (`:53`).

**Memory tab** (`app/agent-memory.tsx`)
- **Heading:** "What {0} remembers" (`:158`). The intro: notes it comes back to on every job; one Agent has one memory for everyone (`:156`).
- **Search memory**, with "Nothing in the {0} memory matches…" and Clear search (`:165-179`).
- **Edit** a note: textarea, Save, Cancel (`:184-194`). Manager and up (`canEdit`, `agent-details-server.tsx:80`). Errors: empty, too long, stale or failed (`:155`).
- **Forget this**, then the toast "{0} forgot this note" with **Undo**, then "Note restored" (`:142-148`, `:195`). Administrator only (`canForget`).
- **Reset memory**: "Reset the memory of {0}? Its notes are deleted and can't be brought back." (`:159-174`). Administrator only (`canReset`).
- **Company knowledge pointer:** "Brand voice, audience, prices… live in Company knowledge" with **Open company knowledge** (`:162-163`); the link shows only to Roles that may open it.
- **Main-Agent note:** its memory also holds what Agents remembered before each got its own (`:164`).
- **Empty:** "Nothing yet. What {0} learns from its work shows here." (`:199`).
- **Missing:** there is no Add button; the design-reference Add is not built (`agent-details-tabs.tsx:29-30`). USER.md and MEMORY.md are shown as one list.

**Log tab** (`agent-details-tabs.tsx:32-34`)
- "Log {count}" shows the Agent's last 50 log lines, grouped by day (`agent-details-server.tsx:26`, `:63`).
- **Open the activity log** goes to `/log?who=t:<agent>`. The tab adds: "Nothing in the log is ever deleted, not even by an Administrator."

### 1.2 Agent look window (`app/agent-look-window.tsx`). Administrator only (`:32`).
- **Title:** "Change {0}'s look". "Press {0}'s face" makes the big face hop (`:99-101`).
- **Shape:** Circle, Squircle, Soft blob (`lib/messages/areas/agent-look.en.json:4-6`).
- **Colour:** Indigo, Violet, Sky, Teal, Jade, Rose, Dusk, Slate (`:7-14`).
- **Temperament:** Calm, Energetic, Warm, Dreamy, Organised, Patient, each with a line on how the face moves (`:15-33`).
- Every press saves at once and shows in every face; a failed save goes back with "Couldn't save. Try again." (`:28-29`, `:53`). Arrow keys, Home and End move inside a group; Tab moves to the next group (`:71`).
- **Reset to automatic** (`:113`). **All of the Agent's settings** leads to its Settings page (`:91`). Close works by X, Escape or a click outside (`:100`).
- **Look row** on the Settings page reads "Automatic", or "Custom: colour · temperament". **Change** is Administrator only (`:155-158`). **Change its look** sits on a made-Agent card (`:146`).

### 1.3 Settings overlay frame
- **Sections, groups and who sees them:** `lib/settings-overlay.mjs:12-64`.
  - Groups: Company, Agents and Engine (`:54`).
  - A Viewer sees no Company page except Members and Business lines.
  - Usage and Voice are Manager and up (`:59`). Add-ons and Tools' keys are Administrator only.
  - "Engine logs and system (advanced)" needs an Administrator who is also the install owner. Backups is the install owner only, whatever their Role.
- **Find a setting**: matches section names, group names and search words; a page the Role may not open never appears (`settings-overlay.mjs:92-103`; `app/settings-nav.tsx:50-67`).
- **Read-only note** per section: "Administrators change this…" or "Administrators and Managers…" (`lib/settings-read-only.mjs`). The chrome shows a "Read only" chip (`settings-overlay-chrome.tsx:24`).
- **Refused section:** "{0} isn't open to your Role, so Settings opened this page instead." (`settings-overlay.tsx:166`).
- **Save guard:** "Save or discard your changes first" when leaving with unsaved edits (`settings-nav.tsx:46`, `settings-agent-tabs.tsx:25`).
- **Long lists** (Agents, Members, Routines, Lines, Skills) share one bar: Search, Sort, Filter, "{0} of {1} shown" and Clear (`app/settings-list-bar.tsx:57-81`).
- **Closing** returns to the page it opened from (`settings-overlay.mjs:187-192`).

### 1.4 Settings sections

**Company** (Contributor and up; `settings-overlay.tsx:198-218`)
- **Company name.** An Administrator edits it: "Shown to members, in settings and in the agents' messages" (1-80 characters), then Save and the toast "The company is now called {0}" (`:203-204`; `settings-company-name.tsx:21-29`). Other Roles read it.
- **Alone or with a team:** "Alone · just you and the agents" or the team count. Read only (`:208-210`).
- **What every agent can use:** a read-only sentence on the fixed tool set, plus the sandbox warning "This Company's work sandbox is not running…" (`:213-214`; `settings-section-parts.tsx:31-35`).

**Members** (every Role reads; Manager and up changes; `settings-overlay.tsx:220-240`)
- **Team table, "Members and the agents they work with"** (`app/team-table.tsx`). Manager and up.
  - **Role** select with Save. Administrator is offered only by an Administrator (`:42-47`, `:85-87`).
  - **Remove**: "Remove {0} from the team?…" (`:79-82`).
  - **A switch per Member × Agent** for who sees which Agent. The main Agent is shown to all (`:21-23`; `app/agent-switch.tsx`, toasts `:31-33`).
  - "The last Administrator cannot be removed…" (`:37`).
- Below Manager: a plain list with Search and Sort by Name or Role, and the "(you)" mark (`settings-members-list.tsx:17-31`).
- **Invite links** (Administrator).
  - **Make an invite link**: Person's name, Role, "Agents they'll see"; "The main agent is shown to everyone" (`invite-link-section.tsx:79-109`).
  - The link works once and ends in 7 days, and is shown once with **Copy the link** (`:84-87`).
  - Pending links show "Made by · Ends" with **Cancel link** (`team-table.tsx:103-123`). Old email invites read "Email invite ended" (`:132`).
- **Add someone from another company**: Person, Role, Agents they'll see, **Add member** (Administrator; `add-member-section.tsx:36-57`).
- **Members' assistants**: outside MCP assistants (Claude) per Member, "Granted {0}", "Last used", **Revoke {0} for {1}** (Administrator; `settings-assistants.tsx:55-71`).
- **Change log**: added, removed, role changed, agent access granted or revoked, shown or hidden. Every Role reads it in a team (`member-change-log.tsx:10-34`).

**Company knowledge** (Contributor and up; Manager and up edits; `app/company-knowledge.tsx`, `company-knowledge-client.tsx`)
- **Pages:** Brand voice, Audience, Products and prices, Banned claims, Decisions (`lib/company-knowledge.mjs:22-27`).
- Each page has **Edit "{0}"**: a textarea where "•" lines become bullets, then Save and Cancel (`company-knowledge-client.tsx:101-113`).
- **Conflict:** "Someone changed this page while you were editing…" (`:78`). Saved: "Every agent reads the new version from its next job" (`:15`).
- **Info:** "Last edited by", "Read by every agent", and the empty-state lines per Role (`settings-section-parts.tsx:125-132`).
- **"An agent's memory"** card with **Open the memory of {0}**, which opens that Agent's Memory tab (`company-knowledge.tsx:38-41`).

**Business lines** (every Role reads; Administrator edits; `app/settings-business-lines.tsx`)
- A list with Search and Sort (`:35-36`). Each line shows "Its tasks carry {slug}" (`:88`).
- **Edit**: Name and Short description; "Its tasks keep carrying {0} after a rename" (`:91-108`). Concurrent edits get "The line as it is now" (`:104`).
- **Remove**: it first counts the line's tasks, then "Remove the line" (`:137-145`).
- **New business line**: Name and Short description, then **Add a line** (`:162-172`).

**Add-ons** (Administrator; `app/settings-addons.tsx`)
- Per Add-on: Version, "On for this company" or "Not installed…" (`:105`).
- Actions: **Install**, **Update** and **Remove**, with the note that removing keeps the data (`:111-116`).
- **Delete its data**: type the name, then **Delete for good** (`:117-126`).
- Progress lines: requested, installing, updated, failed, or "runs from source" (`:94-107`).

**Plan board** (shown while the Add-on is on; board Admins change; `app/settings-plan-board.tsx`)
- **Board** picker (`:30`). Two groups: **Your preferences** and **Company tools** (`:38-39`).
- "Only a board Admin can change these settings." (`:82`). Each change saves and shows "Saved".

**Agents › list** (every Role; a Viewer sees only the Agents they work with; `settings-overlay.tsx:250-272`)
- **Ask {Main} for an agent**: Administrator only; it opens `chat?new=agent` (`:254`).
- **Talk to {Agent}** link for writers (`:248`). The read-only note for others (`:257`).
- **List:** Search agents; Sort Main agent first or Name (`settings-agents-list.tsx:17-19`).
- **Each row:** face with state dot, name, Main badge, the About line and the state in words. It reads "Missing" when the profile is gone from the Engine (`agent-missing.tsx:19-37`).

**Agents › one Agent › Settings tab** (`settings-overlay.tsx:284-366`)
- **Head:** "All agents" back link, face, Main badge, About prefix, state, and "Made …" (`:283-294`). The profile-missing note: "Restore the engine's backup, or remove the agent" (`agent-missing.tsx:37`).
- **Tabs:** Settings · Memory · Advanced settings (Advanced is Administrator only) (`settings-agent-tabs.tsx:14`; `settings-overlay.mjs:175`).
- **Identity**
  - **Name** with "Called in messages as @name". Manager and up edits it on the Agent's own profile (`settings-agent-form.tsx:42-53`; `settings-agent-parts.tsx:31-36`). It is checked for empty, over 64 characters, looking like a secret, or taken (`:53`).
  - **Look** row (see 1.2).
  - **Role**: read only (the Engine cannot write a profile's role) (`settings-overlay.tsx:312`).
  - **Main mark**: "{0} is the main agent… It can't be changed or removed" (`:280`).
  - **About** (`What {0} does`): Manager and up edits (`:316`; `settings-agent-form.tsx:31-32`).
- **How it works:** "Standing instructions {0} always follows", which is the profile's SOUL.md. Administrator only edits it, with a character limit; others read it (`:323-324`; `settings-agent-form.tsx:115`; `settings-agent-parts.tsx:47-55`).
- **Thinking**
  - **Model** picker from the models the profile may use. Administrator only on the Agent's own profile. States: "This agent runs on the company's shared profile…", "No model to choose yet…" and "No provider that is switched on…" (`settings-agent-parts.tsx:62-78`; `settings-models.tsx:40-51`).
  - **How much it thinks before replying**: 8 levels, none to ultra, default medium (`settings-agent-effort.tsx:20-33`; `lib/engine-effort.mjs:6-8`).
  - **Fallback model**: read only here; an Administrator applies it in Providers (`settings-models.tsx:311-313`).
- **Voice**
  - **Voice** picker with **Listen / Stop**; sample "Hi {0}, I finished the December campaign analysis…" (`settings-agent-voice.tsx:29`, `:84`). Manager and up edits.
  - States: the provider has no key or no voice list, the Engine is unreachable, there is no speech provider, and "Listen sends the sample to Microsoft" (`:66-88`).
- **Conversations** (Manager and up): **Archive idle conversations**, On or Off, "After N days without activity" (`settings-agent-archive.tsx:23-34`). The Agent must be on its own profile (`settings-agent-parts.tsx:102-103`).
- **Tools and skills** (`settings-overlay.tsx:340-349`)
  - **Apps**: "The Apps {0} has, and whether each one works." View only (`settings-agent-tools.tsx:30-40`).
  - **Tools**: "The tools the Engine gives {0}…", each On or Off, read only. The 19 toolsets every Agent gets are in `lib/agent-toolsets.mjs:43-44`; `browser`, `tts`, `project`, `desktop_ui`, `catalog` and `onboarding` are never offered (`:54`) (`settings-agent-tools.tsx:49-56`).
  - **Standing permissions**: Revoke is Manager and up (`settings-agent-parts.tsx:107-112`).
  - **Skills**: search; sort as the Agent lists them or by Name; per skill an On/Off switch, the "Learned on its own" mark and **See the steps**, which opens the Skill page with its "Steps" (`settings-agent-form.tsx:66-100`; `settings-skill-page.tsx:21-27`). Manager and up switches. Empty: "No skills yet. Tell {0} in the chat what it does…" (`:100`).
- **More** (a closed `<details>`)
  - **Voice speed**: "1× is normal speed…" (Manager and up; `settings-agent-voice.tsx:101-111`).
  - **Danger zone** (Administrator):
    - **Pause** is disabled and marked "Soon": "It won't start new work or routines until you resume it." (`settings-overlay.tsx:357-358`).
    - **Delete {Agent}**: type the name, then **Delete for good**. "Its memory, Skills, Routines and keys in the Engine, and every chat with it" go (`settings-delete-agent.tsx:25-33`).
    - The main Agent cannot be deleted (`:359`).
- **Save bar:** "You have unsaved changes", Cancel or Save. Then either "Saved. {0} will use the new settings from the next message" or the "conversations already open keep the old ones" variant. "Back to your saved settings" undoes. Manager and up (`settings-agent-form.tsx:162-227`; `settings-overlay.tsx:365`).

**Agents › one Agent › Memory tab**: the same memory component as the panel, with the same Role gates (`settings-overlay.tsx:299`).

**Agents › one Agent › Advanced settings tab** (Administrator only; `app/settings-agent-advanced.tsx`; `lib/agent-advanced-settings.mjs:6-22`)
- **What it shows:** every key in the Engine's `GET /api/config/schema` for the profile, in Hermes's categories, with Hermes's own English name, description, value and choices.
- **Search settings**: "A setting's name or description" (`:114-118`).
- **Editing:** text, number, yes/no and choice values are edited in place, showing "Saving…" and then "{0} is now {1}" (`:64`, `:96`).
- **Apply to every Agent:** offered after a kept change; it ends with "{0} is now {1} for every Agent" or "Not written to {0}…" (`:78`, `:99-101`).
- **Held for every Agent:** the row is read only, with the reason from `lib/messages/areas/agent-toolsets.en.json:2-9` (where commands run, tools, approvals, Screen auto-start, auto-loaded Skills, learning approvals, reactions, plugins) (`:127`; `lib/agent-toolsets.mjs:80-92`).
- **Lists and groups** are read only: "gtmworks can't edit a list or a group yet." (`:128`).
- **Left out (counted only):** "Settings for keys, sign-ins, Providers, apps' servers, approvals, security, the gateway and where commands run" (`:113`; `lib/engine-settings.mjs:57-61`).
- **Refusals:** not a choice, out of range, not kept, held, Administrator only, and a profile shared with another Agent (`:33-38`).

**Learning** (Contributor and up; Manager and up writes; `app/settings-learning.tsx`)
- "Agents learn by themselves: they save notes and write or improve their skills…" (`:31`).
- **What they learned recently**: Search skills; sort by agent or Name; rows marked "A skill it learned" or "Learned on its own", with **See the steps** opening the Skill page (`:33-66`).
- **What an agent changes about itself:**
  - Without asking, written in the log: its own memory notes, and Skills it learned or improved (`:37-40`).
  - Only with an Administrator's OK, as a card in the chat that reaches "Waiting on you": its model, its tools and connected apps, and its core instructions (`:41-42`).

**Routines** (Contributor and up; Manager and up changes; `app/settings-routines.tsx`). Also a sidebar entry (`lib/navigation.ts:12-13`).
- "A new routine is made with one sentence in the agent's chat…" (`:115`).
- **Add a routine** (`:97`, `:325-347`): Agent, "What to do", "Send the result to {0}'s team chat".
- **List:** search; sort as listed, Name or Next run (`:106-108`).
- **Each row** (`:246-274`):
  - On/Off switch.
  - "Next run: {0}" or "Paused · won't run until you turn it back on".
  - "· Last run {0}", or "· didn't finish" when it failed.
  - "Model:" and "Skills:" lines.
  - **Run now**: "Running…", then "'{0}' started".
  - **Last result**: shows or hides the last run's text (silent, empty or failed variants) with **Open the run** (`:151-160`).
  - **Edit**: Name, What to do, Model ("The agent's model ({0})"), and Skills ticks: "With none ticked it runs with the agent's own skills…" (`:392-456`).
  - **Change time**: When (Every hour, Every day, Every week, Every month), Day and Time, in the person's time zone (`:21`, `:260`, `:294-300`).
  - **Send the result to the team chat**, with its cost note (`:262-264`).
  - **Delete** (`:271`, `:305`).
- **Errors:** busy, unknown time zone, model not offered, skill unknown, not kept, and "Done, but it couldn't be written in the log" (`:140-143`).
- **Run page** (`app/c/[slug]/routines/[agent]/runs/[session]/*`): "'{0}' · a run", what it was asked, the steps and the final text. It reads again every 5 s while running, with "Back to Routines" (`page.tsx:13-17`, `:30-43`; `routine-run.tsx:35-40`).

**Apps** (Contributor and up reads; Administrator connects; `app/settings-apps-client.tsx`, 793 lines)
- **Intro and safety lines:** "For each app, you choose which agents use it. An agent publishes or spends… only when a member approves" (`:124-127`). Money and customers care lines (`:116`, `:507`).
- **Browsing:**
  - Search ("Search apps, e.g. Notion"), sort Connected first or Name, filter Connected or Not connected, and Categories (`:95-98`, `:132`).
  - Groups: Connected, Waiting for you, Available to connect (`:141`).
  - Counts: "{0} waiting for a sign-in" and "{0} needing attention" (`:80-81`).
- **App sheet** (`:495-574`):
  - State: Connected, Needs attention, Waits for a sign-in, Couldn't check or Checking… (`:498-510`).
  - "How it connects": Token, Sign in (OAuth), A command in the work sandbox, or No sign-in (`:515`).
  - "Who uses it" and "Who gets access" (pick Agents). **Sign in** or **Reconnect** for {Agent}. **Connect for {0}**. Disconnect or Remove, with confirmation (`:542-573`).
  - Sign-in history: "Added by", "Signed in by", and "had the main Agent give it to" (`:525-527`, `:232-234`).
  - "needs this install's own {0} app" with a guide (`:511-512`).
- **Token and key replacement:**
  - Token: **Replace for every agent**; "gtmworks never stores or shows this token" (`:535-538`).
  - Keys: **Replace values** (`:529-534`).
  - "Needed to connect" environment fields (`:539`).
- **Your own tool (MCP)** (`:598-790`):
  - "Add any tool that speaks MCP, by its address or as a command that runs in the work sandbox" (`:598`).
  - Fields: Name; How it connects; Address and Token; or Command, Arguments and Keys (each optionally "As a file").
  - Who gets access; **Test**, showing "Tools it lists"; **Add for {0}**; then per-Agent results (`:243-270`).
- **"Reach":** when nothing matches, it shows which Agent Skills may reach the app and offers "Add your own tool" (`:164-177`). A shared skill links to `/c/<slug>/skills`.

**Providers** (Contributor and up reads; Administrator changes; `app/settings-providers.tsx`, `settings-models*.tsx`, `settings-providers-status.tsx`)
- **Status banner:**
  - "All agents are answering", or "We're not sure {0} are answering", with the reasons: no model, account off, account removed, no fallback (`settings-providers-status.tsx:30-45`).
  - Actions: "Continue them on {0} until it's back", "Let them wait without a fallback", "Add a {0} account", **Check now** and **Try again** (`:53-60`).
  - Per Agent: Answering, Answering · {0} for now, Not sure, No model yet, Stopped until {0} (`:65-69`).
- **Connected accounts** (`settings-providers.tsx:103-187`):
  - Each account shows Kind (API key or Subscription), Status (Working, Switched off, Partly connected, Hit its limit · back at, Not sure of its state), Back at, and "Agents on it now" (`:44-49`, `:146-148`).
  - **Remove the account** names which Agents would stop answering (`:183-187`).
- **Add an account** (`:214-246`): search providers, API key or Subscription. A subscription sign-in uses a device code: "Open the sign-in page", "and enter this code" (`:462-468`). Claude signs in only from the terminal. "Add another" adds a second account (`:453-458`).
- **Advanced:** "Name in the agent engine" (`:244-246`).
- **Display name** per account: up to 60 characters, **Save name** (`:346-381`).
- **Order:** Move up, Move down, Place; **Use this account** or **Switched off** (`:278-323`). "When one subscription runs out, a request goes on with the next one…" (`:323`).
- **Models it offers ({0})**: the list the provider serves for this key (`:335-341`).
- **Key** per provider: "A key is set" / "No key yet" / "usage ran out", then **Change the key** or **Give a key**, paste, **Save key**. "Key saved. It won't be shown again." (`:501-516`).
- **Defaults** (`settings-models.tsx`):
  - **Default model**, applied to every agent (`:152-164`).
  - **Fallback model**, or None ("The agents wait until the account is back"), applied to every agent (`:182-199`).
  - **Images are made with**: the backend, including "ChatGPT sign-in" (`:215-243`).
  - **Side jobs**: a model per Engine side job ("The Engine chooses", "Different on some agents…") (`:262-302`).
  - **Thinking before answering**: the default level for new agents (`:323-327`).
- **Each agent:** its Model, **Sub-agent model**, **Sub-agent provider**, **How many sub-agents at once** (the Engine's default is 10), **Sub-agent effort** and **How deep sub-agents may go** (`:382-491`; `lib/messages/areas/settings-models.en.json:15-19`).
- **Speech-to-text** provider rows: "In use · a key is set", **Use this**, Replace key, Remove. Deepgram is recommended for Arabic. **Reading replies aloud** points to each Agent's voice (`:61`, `:99-123`).

**Voice** (Manager and up reads; Administrator changes; `app/settings-voice.tsx`)
- **Transcribe with** (a provider with a saved key), **Model**, **Language** (Automatic, Arabic (Egypt), Arabic, English), **Vocabulary** (sent to OpenAI and Groq only), and **Silence trim** On/Off (`:66-104`).
- **Live voice conversations:** the **GPT-Live** switch, billed by the minute. It needs speech-to-text and an OpenAI key. **Live voice engine** uses the Company's OpenAI key (`:111-118`).

**Tools' keys** (Administrator; `app/settings-tool-keys.tsx`)
- **Groups:** Web search, Browser, Images and video, Voice, Memory, Other, each with "{0} of {1} set" (`:24`, `:39`).
- **Each key:** "Used by:", "Where to get it", set or unset, **Give a key** or **Replace key**, Remove, and "Not on {0} yet" or "Still on {0}" (`:82-100`).
- "X search uses the xAI key, which you give in Providers." (`:47`).

**Usage** (Manager and up; `settings-section-parts.tsx:41-81`; `app/usage-tables.tsx`)
- **Period:** Last 7 or 30 days (`:45`).
- **Totals:** Tokens, Estimated cost (USD, the Engine's estimate), Runs and chats, and Heaviest agent; "The Engine also reports an actual cost" (`:65-71`).
- **Tables:** Per agent (input and output tokens, runs), Per day, and Per model, noting that the model table includes auxiliary work (`:72-81`).

**Engine logs and system (advanced)**
- A row that leaves Settings for `/c/<slug>/hermes`: the Engine's own dashboard, proxied (`lib/settings-overlay.mjs:34-38`; `app/c/[slug]/hermes/[[...path]]/route.ts:6-8`).
- Only an Administrator who is the install owner reaches it.
- The proxy refuses: revealing a key, downloading or importing a backup, updating Hermes, and making, renaming or deleting a profile (`lib/engine-dashboard-refusals.mjs:38-47`).

**Backups** (install owner only; `app/settings-backup.tsx`)
- **What a backup holds.** Included: the database, file storage, the install's keys, every Company's Engine (Agents, skills, knowledge, memory, sessions, usage) and every work folder. Not included: provider accounts, apps' own data, Docker images and tool caches (`lib/messages/areas/settings-backup.en.json:4-22`).
- **Commands** with **Copy** (`:25`; `settings-backup-copy.tsx:14-16`). "A restore goes into an empty install only." There is also a From a source checkout variant (`:33-36`).
- **Update now** (install owner) lives in the update-ready banner, not here (`app/install-update.tsx:74-79`; `app/update-ready.tsx:151`).

**Your profile** (everyone; `app/settings-profile.tsx`)
- Name, Username and Bio, then **Save profile** (`:143-154`).
- **Photo:** upload or change; crop with drag or arrows and Zoom; **Save photo**; **Remove photo** (`:100-136`).

**Your account** (everyone; `settings-overlay.tsx:368-385`)
- "Your role: {0}" with its description (`:377`).
- **Assistants with access:** outside MCP assistants, "Granted", "Last used", **Revoke** (`settings-assistants.tsx:20-34`).
- **Appearance:** Theme (Light, Dark, System) and Interface language (English or العربية); "Chats with your agents stay in Arabic in both." (`account-choices-view.tsx:18-46`).
- **Plan board** (while it is on):
  - Email notifications (as they happen, hourly or never), with events: Mentions, Comments, Due dates, Removed from a card, Attachments, Cards created, moved or archived (`settings-account-parts.tsx:14-80`).
  - Colour-blind friendly mode, Keyboard shortcuts, Use AI features, and the Agent your @ list offers first (`:83-88`).
- **Your note for the agents:** how you like to work, sent only with your own chats, with a size limit and secrets blocked (`app/member-note.tsx:24-37`).
- **Change password** (`password-settings.tsx:8`).
- **Signing out and deleting:**
  - **Log out of all devices** (`settings-account-parts.tsx:125-126`).
  - **Delete account**, refused for the last Administrator or the install owner (`:119-132`).

**Your voice** (Contributor and up; `app/settings-your-voice.tsx`)
- **Dictation:** the shortcut; the longest recording (30 s, 1, 2 or 5 min) (`:17`, `:72-77`).
- **Live voice:** end of your turn (each Agent's own pause, or a chosen one); thinking sound (None, Soft tick, Low hum) with Listen (`:80-92`).

**About** (everyone; `app/settings-about.tsx`): Version or "Built from source", What's new, Licenses (MIT) and Third-party notices (`:27-37`).

### 1.5 Other pages that touch Agents and the Engine
- **`/c/<slug>/agents`, "Connected agents"** (`company-hermes-agents.tsx:19-36`): main agent, "Team chat with {0}", **Remove agent** with confirmation (Delete for good). Reached only by its old address.
- **`/c/<slug>/skills`** (`skills.tsx`, `skills-list.tsx`):
  - **Skill groups:** Company knowledge, Installed by the team, Learned by the agent itself, Built into gtmworks (`skills-list.tsx:19`).
  - **Showing and finding:** "Show the skills of" (one Agent or All agents) and a search box (`:91-99`).
  - **Switching:** per-Agent switches with Undo; the reach shows as "On {0} of {1}", "On all agents" or "Off for everyone"; a shared skill is never switched for one Agent (`:64-130`).
  - **Writing a skill:** Upload a skill, or write one in SKILL.md for one Agent, then **Install skill** or **Save skill**; the Engine's refusal is shown in its own words (`skills.tsx:23-41`; `skill-write.tsx:24-33`).
  - **Skills hub** (Administrator; `app/skill-hub.tsx:83-136`):
    - **Search and read:** search; **Read** shows the files it brings and its SKILL.md text.
    - **The install check:** the Engine scans the skill for data sent out, hidden instructions and the like.
    - **Install** for one Agent or Every agent.
    - **Installed from the hub:** whether an update is available; it flags an edited skill; **Take the update** or **Remove**.
- **Library** (`[[...section]]/library.tsx:24-181`):
  - **What it lists:** every file Agents made in the reader's own Conversations and in Company tasks, read from the Engine (`app/c/[slug]/files/library/route.ts:7-10`).
  - **Kinds:** Post, Report, Review, Image, Table, Document, Code, Video script, File.
  - **Filters:** source (All, My conversations, Company tasks) and Agent, plus search.
  - **Each file:** Download, Copy, and Go to the task or conversation.
- **File routes:**
  - Agent Library files are Manager and up only (`app/c/[slug]/agent-files/[agent]/route.ts:7-14`).
  - Conversation files and board card files with a preview (`app/c/[slug]/files/*`).
- **Activity log** (`log/page.tsx`, `log-client.tsx:113-143`):
  - "Everything that changed at {0}". Filter Who: Everyone, People, Agents, "Everything about an agent", or gtmworks (automatic).
  - Filter Kind, and Period (All time, Today, 7 days, 30 days, or a chosen From/To range).
  - Older and Newest paging. Lines link to the App, Routine, Agent (Advanced tab for an Engine setting) or Member (`settings-overlay.mjs:161-169`).
- **Numbers** (`numbers/*`):
  - **Period:** 7 or 30 days.
  - **Waiting on you:** "Waiting for your approval" or "Waiting for the team's OK" (`numbers-board.tsx:34`).
  - **The Agents' work:** Tasks finished or stopped, Runs and chats, Tokens and Estimated cost, with **See usage** (Manager and up) (`:75-85`).
  - **What the agents did this week:** finished, gave up, blocked, "ran … at least N times", "Its last run failed" (`:91-150`).
  - Leads per day and By channel are placeholders: "Numbers does not read figures from connected apps yet" (`parts.tsx:34`; `page.tsx:83-88`).
- **All conversations** (`conversations/all-conversations.tsx:203-255`):
  - Current, Archived or Both; search; select several to Archive or Restore.
  - Per row: **Export the conversation** and **Delete the conversation**.
- **Channels:** switched off; old addresses redirect to Conversations (`channels/[[...rest]]/page.tsx:3-5`).

### 1.6 Engine slash commands in the composer (`lib/engine-commands.mjs`)
Each of the pinned Engine's commands has a Role (`:2-37`): `writer`, `manager`, `administrator`, `nobody` (with a reason), or `locked` (hidden until its group opens).
- **Writer (Contributor and up):** /history /retry /undo /title /bg /btw /agents /journey /queue /steer /goal /subgoal /refine /plan /moa /whoami /help /bundles /learn /suggestions /blueprint /reload-skills /skills (list).
- **Manager and up:** /stop /heartbeat /loop /cron /personality /memory /curator /journey edit|delete /skills install|approve.
- **Administrator:** /egress /config /profile /version /platforms /reload /logs /autoprune.
- **Locked:**
  - context: /compress /status /context /usage /insights
  - model: /model /reasoning /fast /codex-runtime
  - approvals: /yolo /approvals
  - tools: /tools /toolsets /plugins /reload-mcp
  - voice: /voice /wake
  - workSandbox: /save /worktree /rollback /review /diff /init
  - screen: /browser
  - acting on a message: /branch
  - gateway: /pause
  - learning: /memory approval
- **Nobody:**
  - session: /new /clear /resume /busy /quit
  - outside: /handoff /export /debug
  - install: /snapshot /import /update /restart
  - money: /subscription /login /topup /hatch
  - board: /kanban
  - others: /sessions
  - engine: /battery
  - terminal: /redraw /prompt /rewind /statusbar /timestamps /verbose /focus /footer /skin /indicator /palette /copy /paste /image /pet /density /mouse
- A quick command from the profile's own configuration is neither listed nor run (`:17-18`).

---

## Part 2: Hermes capabilities against what gtmworks shows

**Status:** **Shown** = a designed gtmworks screen. **Partly** = only part of it is designed, or it is reachable only through a slash command, a raw row in the Advanced settings tab, or the raw dashboard. **Not shown** = no designed surface. "By ADR" marks a deliberate choice.

Two catch-alls apply to many rows:
- **Advanced settings tab** (Administrator only): every Engine config key outside the families gtmworks keeps to itself appears as a raw row (`lib/agent-advanced-settings.mjs`; `lib/engine-settings.mjs:57-61`).
- **"Engine logs and system (advanced)"** (install owner only): it opens the raw Hermes dashboard. Its pages (`web/src/pages/` in the image): Analytics, Channels, Chat, Config, Cron, Docs, Env, Files, Logs, Mcp, Models, Pairing, Plugins, ProfileBuilder, Profiles, Sessions, Skills, System and Webhooks, plus Kanban. Four kinds of action are refused (`lib/engine-dashboard-refusals.mjs:38-47`).

| Hermes capability | Status | Evidence (Hermes source, `/opt/hermes`) | Where in gtmworks, or what a person loses |
|---|---|---|---|
| **Memory and learning** | | | |
| Built-in memory: MEMORY.md (notes) and USER.md (about people) | Shown | `tools/memory_tool.py`; `/api/memory/reset` | Panel and Settings Memory tab: search, edit (Manager and up), forget with undo and reset (Administrator) (`app/agent-memory.tsx`). The two files appear as one list, so "what it knows about you" is not separated out. There is no Add. |
| Memory switches and limits (`memory_enabled`, `memory_char_limit`, `user_char_limit`, `user_profile_enabled`, `nudge_interval`) | Partly | `hermes_cli/config_defaults.py:1296-1311` | Raw Advanced rows only. `lib/engine-settings.mjs:33-35` gives labels for on/off and size, but no screen draws them. |
| Memory and Skill write approval (`/memory pending/approve/reject`) | Not shown (by ADR) | `config_defaults.py:1300-1303`; `tools/write_approval.py` | Held off for every Agent (ADR 0062; `lib/agent-toolsets.mjs:89`). `/memory approval` is locked (`engine-commands.mjs:135`). |
| External memory providers (Honcho, Hindsight, mem0, Supermemory, RetainDB, ByteRover, OpenViking, Holographic) | Partly | `plugins/memory/{retaindb,byterover}`; `plugin-catalog/{honcho,hindsight,mem0,supermemory}.yaml`; `hermes_cli/web_routers/memory_providers.py` (`/api/memory/provider`, `/api/memory/providers/{name}/config`) | Only their keys, in Tools' keys › Memory. Choosing a provider is a raw Advanced key (`memory.provider`). The setup routes are unused, and catalogue providers need a plugin install, which is held. **Lost:** a long-term semantic memory like Omar's own Hindsight. |
| Background self-review that saves memory and Skills after a turn | Shown | `agent/background_review.py` | Settings › Learning ("What they learned recently"), the Activity log, and its side-job model in Providers. |
| `/refine`: review this chat now and save lessons | Partly | `hermes_cli/commands.py:158` | A writer slash command only (`engine-commands.mjs:77`). No button. |
| `/learn`: make a Skill from folders, URLs, this chat or notes | Partly | `commands.py:275` | A slash command only (`engine-commands.mjs:142`). |
| Learning journey and learning graph timeline (`/journey`) | Partly | `agent/learning_graph.py`; `commands.py:142` | It feeds the Memory and Learning lists, but the timeline is never drawn. `/journey` is open to writers (`engine-commands.mjs:72`). |
| Curator: background Skill upkeep (status, run, pause, pin, archive) | Partly | `agent/curator.py`; `/api/curator`, `/api/curator/run`, `/api/curator/paused` | `/curator` for Manager and up, and its model in Side jobs. No screen shows its state or what it archived. |
| **Skills** | | | |
| Skills per Agent: list, view, on/off | Shown | `tools/skills_tool.py`; `/api/skills`, `/api/skills/toggle` | Agent page › Skills, and `/skills` page. |
| Agent writes and improves its own Skills (`skill_manage`) | Shown | `tools/skill_manager_tool.py` | Learning, the Activity log, and the "Learned on its own" mark. |
| Skills Hub (official, GitHub, ClawHub, skills.sh): search, preview, scan, install, update, uninstall | Shown | `tools/skills_hub*.py`; `/api/skills/hub/*` | `app/skill-hub.tsx`, Administrator, on the `/skills` page. That page has no menu entry; Apps' "reach" links to it. |
| Skill bundles (`/bundles`) | Partly | `agent/skill_bundles.py`; `commands.py:269` | A slash command only (`engine-commands.mjs:136`). |
| Skill security scan before install | Shown | `tools/skills_guard.py`, `tools/skills_ast_audit.py` | Hub › "The install check". |
| Auto-loaded shared Skills | Shown (held) | `config_defaults.py` `skills.auto_load` | Company knowledge and Business lines load in every session (`lib/agent-toolsets.mjs:88`). |
| **Scheduled work (cron)** | | | |
| Jobs: make, edit, pause, resume, run now, run history | Shown | `cron/jobs.py`; `/api/cron/jobs*` | Settings › Routines, the panel's Routines, and the run page. |
| Model and Skills per job | Shown | `cron/job_definition.py:13-19` | Routine Edit › Model and Skills. |
| One-shot jobs, repeat N times, `grace_minutes`, `catch_up`, per-job `reasoning_effort`, per-job `enabled_toolsets` and `workdir` | Not shown | `cron/job_definition.py:15-31` | Only hourly, daily, weekly and monthly in the person's time zone. **Lost:** one-time reminders, run-N-times, catch-up after downtime, and a cheaper effort per job. |
| Where results go (`deliver` to any target, `failure_deliver`, `/api/cron/delivery-targets`) | Partly | `cron/scheduler_delivery.py`; `job_definition.py:16-17` | Only "Send the result to the team chat" (`settings-routines.tsx:262-264`). **Lost:** failure alerts, and delivery to email or messaging. |
| Script-only and watcher jobs (`script`, `no_agent`, `monitor_script`, `monitor_url`) and chained jobs (`context_from`) | Not shown | `cron/job_definition.py:15`; `cron/monitor.py` | **Lost:** cheap watchers that wake the Agent only when a URL or script output changes, and job chains. |
| Blueprints and suggested automations (`/blueprint`, `/suggestions`) | Partly | `cron/blueprint_catalog.py`, `cron/suggestions.py`; `/api/cron/blueprints` | Writer slash commands (`engine-commands.mjs:145-146`). No gallery in Routines. |
| In-chat recurring prompts (`/loop`, `/heartbeat`) | Partly | `hermes_cli/loops.py`; `commands.py:154,162` | Manager and up, slash commands only (`engine-commands.mjs:76,79`). |
| **Sessions and in-chat controls** | | | |
| Session store, list and archive | Shown | `hermes_state_sessions.py`; `/api/sessions` | Conversations and All conversations. |
| Full-text search across sessions | Shown | `hermes_state_search.py`; `/api/sessions/search` | `lib/conversation-search.mjs`; All conversations search. |
| `session_search` tool (the Agent recalls past chats) | Shown | `tools/session_search_tool.py` | On for every Agent (`lib/agent-toolsets.mjs:43`). |
| Retry, undo, title, queue, steer, background run (`/bg`), side question (`/btw`) | Shown | `commands.py:100-149`; `agent/side_question.py` | Composer commands plus Queue and Steer controls (`app/conversation/*`). |
| Branch a session | Shown | `commands.py:110` | The message action (`app/conversation-branch.tsx`). `/branch` itself is locked. |
| Goals (`/goal`, `/subgoal`, the goal judge) | Shown | `hermes_cli/goals.py` | The goal on the conversation shelf, and Goal mode on a new Kanban card. |
| Todo list | Shown | `tools/todo_tool.py` | Conversation shelf. |
| Plan mode (`/plan`) | Partly | `commands.py:166` | A writer slash command only (`engine-commands.mjs:80`). |
| Mixture of Agents (`/moa`, presets, `/api/model/moa`) | Partly | `agent/moa_loop.py`; `config_defaults.py:1404` | `/moa` for writers and its models in Side jobs. The presets are never shown. |
| Context compression (automatic, `/compress`, thresholds) | Partly | `agent/context_compressor.py`; `config_defaults.py:564` | It runs by itself, with its model in Side jobs and its thresholds as raw Advanced rows. `/compress` is locked (`engine-commands.mjs:65`). |
| Context, status and token gauge per chat (`/context`, `/status`, `/usage`) | Not shown | `commands.py:172,177,324` | Locked (`engine-commands.mjs:83,85,119`). **Lost:** how full the context is and what a chat costs. |
| Export a session (md or html), hand it to a messaging platform | Partly | `hermes_cli/session_export_{md,html}.py`; `commands.py:108,122` | gtmworks has its own "Export the conversation" (`all-conversations.tsx:221`). `/export` and `/handoff` are refused (`engine-commands.mjs:62,89`). |
| File checkpoints and rollback | Not shown | `tools/checkpoint_manager.py`; `/api/ops/checkpoints`; `hermes_cli/subcommands/checkpoints.py` | `/rollback` is locked (`engine-commands.mjs:66`). **Lost:** undoing an Agent's file edits. |
| State snapshots (`/snapshot`) | Not shown | `commands.py:119` | Refused (install). |
| Auto-archive idle sessions | Shown | `hermes_state_maintenance.py`; `config_defaults.py:2269-2271` | Agent page › Conversations › Archive idle conversations (Manager and up). |
| Import sessions from Claude Code or Codex | Shown | `hermes_cli/foreign_sessions.py` | `app/conversation-import.tsx`. |
| Emergency stop of all work (`/pause`, estop) | Not shown | `agent/estop.py`; `subcommands/pause.py` | Locked (gateway only). The Agent page's "Pause" is a disabled "Soon" button (`settings-overlay.tsx:357-358`). **Lost:** a stop button for a runaway Agent. `/stop` (Manager and up) only stops the current runs. |
| **Models and providers** | | | |
| 30+ providers, by key or subscription sign-in | Shown | `plugins/model-providers/*` | Settings › Providers. |
| Several accounts per provider, order and rotation (credential pool) | Shown | `agent/credential_pool.py`; `/api/credentials/pool*` | Providers: Add another, Order, Use or Switched off. |
| Fallback model | Shown | `config_defaults.py:24-28`; `subcommands/fallback.py` | Providers › Fallback model, applied to every Agent. |
| Model and thinking effort per Agent | Shown | `agent/reasoning_effort.py` | Agent page › Thinking; Providers › Each agent. |
| Models for the side jobs (vision, compression, titles, curator, kanban decomposer, goal judge, MoA…) | Shown | `agent/auxiliary_client.py`; `config_defaults.py:725` | Providers › Side jobs (`settings-models.tsx:262-302`; `lib/side-job-names.mjs`). |
| Custom OpenAI-compatible endpoints and local models (Ollama, LM Studio, downloads) | Not shown | `/api/providers/custom-endpoints*`, `/api/local-models/*`; `hermes_cli/local_runtime.py` | No gtmworks route reaches them. **Lost:** a self-hosted or private model. |
| Switch model inside one chat, fast mode, show reasoning (`/model`, `/fast`, `/reasoning`) | Not shown | `agent/fast_mode.py`; `commands.py:191,224,227` | Locked (`engine-commands.mjs:92`, …). The model is per Agent only. |
| SOUL.md (standing instructions) | Shown | `hermes_cli/default_soul.py` | Agent page › How it works (Administrator edits). |
| Personality presets (`display.personality`, `/personality`) | Partly | `hermes_cli/personality.py`; `config_defaults.py:805` | A raw Advanced row, and `/personality` for Manager and up (`engine-commands.mjs:94`). No designed picker. |
| Time zone per profile | Partly | `config_defaults.py:1512` | A raw Advanced row only. Routines use the person's browser zone (`settings-routines.tsx:21`). |
| Prompt caching, tool-output limits, tool-loop guardrails | Partly | `config_defaults.py:542-564, 689` | Raw Advanced rows only. |
| **Tools** | | | |
| Web search and extract | Shown | `tools/web_tools.py` | On for every Agent; keys in Tools' keys › Web search. |
| Choice of web backend (12 vendors, cache) | Partly | `config_defaults.py:380-409`; `plugins/web/*` | Keys are designed; choosing the backend is a raw Advanced row. |
| X search | Shown | `tools/x_search_tool.py` | On; uses the xAI key in Providers (`settings-tool-keys.tsx:47`). |
| Image and video analysis (vision) | Shown | `tools/vision_tools.py` | On, with the vision side-job model. |
| Image generation and its backend (8) | Shown | `tools/image_generation_tool.py`; `plugins/image_gen/*` | Providers › "Images are made with". |
| Video generation (fal, OpenRouter, xAI, DeepInfra) | Partly | `tools/video_generation_tool.py`; `plugins/video_gen/*` | The tool is on and its keys are in Tools' keys › Images and video. No backend or model choice. |
| Terminal, background processes, code execution, files | Shown | `tools/terminal_tool.py`, `process_registry*.py`, `code_execution_tool.py`, `file_tools.py` | On, in the Company's work sandbox; steps in the chat; `/agents` lists processes. |
| Where commands run (local, Docker, SSH, Modal…) | Not shown (held) | `tools/terminal_tool_backends.py`; `/api/tools/terminal/backends` | Held to the sandbox over SSH (`lib/agent-toolsets.mjs:81-82`). |
| Ask the person (`clarify`) | Shown | `tools/clarify_tool.py` | `app/question-card.tsx`. |
| Computer use and the Agent's desktop | Shown | `tools/computer_use_tool.py`; `tools/bot_desktop/` | Agent's screen: Wake, Watch, Take control (`app/agent-screen.tsx`). It shows no step list (`:22-23`). |
| Browser toolset (CDP, Browserbase, browser-use) | Not shown (by ADR 0042) | `toolsets.py` `browser`; `tools/browser_*.py` | Off for every Agent (`lib/agent-toolsets.mjs:54`). The Screen's browser stands in. |
| Connect a live Chrome (`/browser`) | Not shown | `commands.py:307`; `subcommands/browser.py` | Locked (`engine-commands.mjs:152`). |
| Browser login vault and 1Password secrets | Not shown | `tools/browser_vault_tool.py`; `hermes_cli/vault.py`, `subcommands/{vault,secrets}.py` | The `vault` and `secrets` families are never drawn. **Lost:** saved site logins for Agents. |
| Sub-agents: model, provider, how many at once, depth, effort | Shown | `tools/delegate_tool*.py`; `config_defaults.py:1313-1366` | Providers › Each agent (`settings-models.tsx:454-491`). |
| Sub-agent backends and routing (profile routes, model map) | Not shown | `agent/delegation_backends.py`; `/api/delegation/*` | `delegation.backends` is owned and never drawn (`engine-settings.mjs:59`). **Lost:** routing sub-tasks to another Agent profile. |
| Live list of running sub-agents and processes | Shown | `tools/delegate_tool_progress.py` | `/agents` output in the chat. |
| Code-work commands: `/review`, `/init`, `/diff`, worktrees, git and PR routes | Not shown | `commands.py:112,160,207,277`; `/api/git/*`; `subcommands/worktree.py` | Locked (workSandbox). |
| MCP client (66-entry catalogue, any remote server, OAuth, command servers) | Shown | `optional-mcps/` (66 entries); `tools/mcp_tool*.py`, `mcp_oauth*.py` | Settings › Apps, including "Your own tool (MCP)" (ADR 0021). |
| MCP per-server tool filters and sampling | Not shown (by ADR 0021) | `tools/mcp_tool_config.py`, `mcp_tool_sampling.py` | Every tool is given; there is no filter. |
| Connections tool (starts an App sign-in from chat) | Partly | toolset `connections` | On, but the plugin refuses it except in an Administrator's chat (`lib/agent-toolsets.mjs:39-42`). |
| Kanban: boards, tasks, dependencies, comments, worker log, orchestration, decomposition, goal mode | Shown | `plugins/kanban/dashboard/plugin_api.py`; `hermes_cli/kanban_*.py` | Kanban board, card window, orchestration settings, and the panel's Tasks tab. |
| Kanban swarm and PR acceptance | Not shown | `hermes_cli/kanban_swarm.py`, `kanban_pr_acceptance.py` | No gtmworks reference. |
| Kanban alerts to messaging platforms | Not shown | `hermes_cli/kanban_db_notify.py` | gtmworks has no messaging platforms. |
| Bot Chat and Agents messaging each other (`message_agent`) | Shown | `tools/bot_mode_dm.py` | Team chat (ADR 0037, 0041). |
| Bot Room (group chat of Agents) | Not shown (by ADR 0042) | `toolsets.py` `bot_room` | Not offered. |
| Dangerous-command approval (once, this chat, always) and standing permissions | Shown | `tools/approval*.py` | `app/permission-card.tsx`; standing permissions with Revoke. |
| Approval policy (smart guardian, `smart_policy`, deny lists, yolo, `cron_mode`, denial breaker) | Not shown | `config_defaults.py:1650-1686`; `tools/approval_smart.py`, `approval_yolo.py`; `subcommands/approvals.py` | `approvals.*` is never drawn, and `unattended_mode` is held (`lib/agent-toolsets.mjs:86`). `/yolo` and `/approvals` are locked. **Lost:** a rule like "always ask before X" or "never run Y". |
| Egress and network policy (`/egress`) | Partly | `subcommands/egress.py` | `/egress` for an Administrator only (`engine-commands.mjs:84`). No screen. |
| **Voice** | | | |
| Speech-to-text: provider, model, language, vocabulary, silence trim | Shown | `tools/transcription_*.py`; `config_defaults.py:1141-1148` | Settings › Voice, Providers › Speech-to-text, and Your voice. |
| Agent reads replies aloud (Edge, ElevenLabs, OpenAI, xAI, NeuTTS) | Shown | `tools/tts_tool_providers.py`; `/api/audio/speak` | Agent page › Voice (Listen) and Voice speed. |
| `text_to_speech` tool (the Agent makes an audio file) | Not shown (by ADR 0042) | `toolsets.py` `tts` | Off. **Lost:** voice-overs as deliverables. |
| Live voice and the "Hey Hermes" wake word | Shown | `tools/voice_live.py`, `voice_mode.py`, `wake_word.py` | GPT-Live switch (Voice) and `app/live-voice.tsx`, `app/wake-word.tsx`. `/voice` and `/wake` are locked. |
| **Surfaces and operations** | | | |
| Messaging gateways (27 platforms: Telegram, WhatsApp, WhatsApp Cloud, Slack, Discord, Email, SMS, Signal, Teams, Google Chat, Matrix, Mattermost, LINE, WeCom, Weixin, Feishu, DingTalk, iMessage via BlueBubbles, ntfy, IRC, A2A…) | Not shown (by ADR 0036 for Channels) | `plugins/platforms/` (27 folders, listed by `ls`); `subcommands/{gateway,whatsapp,slack}.py` | Reachable only on the raw dashboard's Channels page (install owner). **Lost:** reaching an Agent from WhatsApp, Telegram or email. |
| Incoming webhooks that start an Agent | Not shown | `hermes_cli/webhook.py`; `subcommands/webhook.py`; `/api/webhooks` | Raw dashboard Webhooks page only. **Lost:** a form, CRM or n8n event waking an Agent. |
| DM pairing and phone relay | Not shown | `hermes_cli/pairing.py`; `/api/pairing*`, `/api/messaging/relay*` | Raw dashboard only. |
| Editor integration (ACP) and the OpenAI-compatible API server | Not shown | `acp_adapter/`; `gateway/platforms/api_server.py`; `subcommands/acp.py` | gtmworks uses the API server internally. Outside MCP assistants reach gtmworks's own `/mcp`, not the Engine. |
| Desktop surfaces (projects, panes, catalogue, onboarding) | Not shown (by ADR 0042) | `toolsets.py` `project`, `desktop_ui`, `catalog`, `onboarding` | Off. gtmworks has its own Projects. |
| Plugins (1,052 catalogue entries, install and enable) | Not shown (held) | `plugin-catalog/` (1,052 files, counted by `ls`); `subcommands/plugins.py` | `plugins.enabled` is held to `[gtmworks]` (`lib/agent-toolsets.mjs:89`); `/plugins` is locked. **Lost:** Home Assistant, Google Meet, Gmail, meeting overlay and others. |
| Google Meet bot and Teams meeting pipeline | Not shown | `plugins/google_meet/`, `plugins/teams_pipeline/` | Plugins are held. **Lost:** an Agent that joins a meeting and turns it into tasks. |
| Hooks (shell and plugin hooks) | Not shown | `agent/shell_hooks.py`; `subcommands/hooks.py`; `/api/ops/hooks` | No gtmworks route or key. |
| User quick commands | Not shown | `config_defaults.py:1688` (`quick_commands`) | Neither listed nor run (`engine-commands.mjs:17-18`). |
| Profiles: create, clone, export, import, alias, distributions | Partly | `subcommands/profile.py`; dashboard `ProfilesPage`, `ProfileBuilderPage` | Agents are made through the main Agent ("Ask {Main} for an agent") and deleted on the Agent page. The dashboard refuses make, rename and delete (`engine-dashboard-refusals.mjs:45-47`). **Lost:** copying an Agent or a team to another Company, and a profile builder. |
| Insights and analytics (`hermes insights`, `/api/analytics/models`) | Partly | `agent/insights.py`; `subcommands/insights.py`; dashboard `AnalyticsPage` | Usage shows tokens, cost, per day, per model and the heaviest Agent. `/insights` is locked. **Lost:** tool-use and activity patterns. |
| Provider account limits and resets (`account_usage`) | Partly | `agent/account_usage.py` | Shown only as "Hit its limit · back at …" in Providers and as the limited state. No meter. |
| Logs (agent, errors, gateway) | Partly | `hermes_cli/logs.py`; dashboard `LogsPage` | Raw dashboard (install owner) and `/logs` (Administrator). |
| Doctor, security audit, system stats, prompt size | Not shown | `subcommands/{doctor,security,prompt_size}.py`; `/api/ops/doctor`, `/api/system/stats` | Raw dashboard System page only. |
| Backup and update | Shown (gtmworks's own) | `hermes_cli/backup.py`, `update_cmd.py` | Settings › Backups and Update now (install owner). Hermes's own import, update and backup download are refused. |
| Config editor and env editor | Partly | dashboard `ConfigPage`, `EnvPage`; `subcommands/config.py` | The designed parts plus the Advanced settings tab. Owned families are hidden, and revealing a key is refused. |
| URL safety, redaction, website policy | Not shown | `tools/url_safety.py`, `website_policy.py`; `agent/redact.py` | The `security` family is never drawn. |
| Monitoring export (OTel), LSP, typing delay, display and streaming | Partly | `config_defaults.py:2064, 2375, 1280, 803, 2239`; `subcommands/monitoring.py` | Raw Advanced rows only. |
| Pets, achievements, skins | Not shown | `hermes_cli/pets.py`; `plugins/hermes-achievements` | `/pet` and `/skin` are refused; cosmetic. |
| Training data: trajectories, batch runner, RL | Not shown | `batch_runner.py`, `trajectory_compressor.py` | A developer feature. |

### Decisions that set what is exposed (gtmworks `docs/adr/`)
- **0020 Full power first:** "An Agent gets every tool and every app the pinned Engine gives a person who runs Hermes alone… A limit is added only after a real problem, which Omar names."
- **0033 Interface and gatekeeper:** every Hermes setting is drawn in gtmworks and saved straight into Hermes. As amended by 0036, Channels leave the product (0036 item 5: "Channels leave the product. The screen goes and its code is deleted.").
- **0039 Three homes:** a new feature is built as a setting, plugin, skill or API call in the Engine's own plugin, never in gtmworks's database.
- **0040:** tools, approvals, Screen and auto-loaded Skills are held once for every Agent (`scripts/engine-managed.yml`).
- **0042:** every toolset has its state and reason. `browser`, `tts`, `project`, `desktop_ui`, `catalog` and `onboarding` are off; `bot_room`, `discord`, `feishu`, `yuanbao` and the rest are not offered (ADR lines 51-56, 97-105).
- **0021:** any remote MCP server, and every App with all its tools, with no filter.
- **0044:** Hermes is never patched.
- **0046:** chat runs on the Engine's socket, gated by `lib/engine-commands.mjs`.
- **0062:** every Agent learns by itself; write approvals are held off.
- **Vault decision 0099 / #1211:** the Advanced settings tab exists "so nothing Hermes can do for an Agent is hidden from an Administrator" (`lib/agent-advanced-settings.mjs:6-7`).

### Counts
- **Part 1 (gtmworks inventory):**
  - **Screens:**
    - the details panel's 5 tabs
    - the look window
    - 20 Settings rows: 19 sections plus the dashboard link
    - 3 Agent-page tabs
    - 9 other pages: agents, skills, library, log, numbers, conversations, routine run, files, channels
  - **Slash commands mapped:** about 110.
- **Part 2:** 102 Hermes capabilities.
  - Shown: 41 (2 of them held or replaced by gtmworks's own)
  - Partly: 27
  - Not shown: 34 (9 of them deliberate: 7 by ADR, 2 held)
