# The 20x experiment

Branch `lab/opus-5-6-20x`, cut from `main`. No pull request, by decision.

**What was missing.** gtmworks calls itself a marketing operating system, but it had no marketing in it: no post, no
calendar, no brand voice, no result. The app opened on a chat with Lead. Home said "Published this week: Not counted yet"
and "Bookings this week: Not counted yet". Numbers showed four dashes. You approved an Agent's work by reading its title.

**What this branch does.** It adds the loop marketing runs on, and gives people and Agents the same desk to work it from:

> **Brand** (how we sound) → **Plan** (what goes out, and when) → **Make** (the post itself) → **Approve** (seen whole)
> → **Publish** → **Learn** (what worked, back into the next plan)

| | Before | After |
|---|---|---|
| What the app opens on | [![](shots/before/landing-1440.png)](shots/before/landing-1440.png) | [![](shots/after/today-1440.png)](shots/after/today-1440.png) |
| Home, now Today | [![](shots/before/home-1440.png)](shots/before/home-1440.png) | the same page as above |
| Numbers | [![](shots/before/numbers-1440.png)](shots/before/numbers-1440.png) | [![](shots/after/numbers-1440.png)](shots/after/numbers-1440.png) |

Pictures of every page here at 1440x900 and 390x844 are in [`shots/before`](shots/before) and
[`shots/after`](shots/after); a few pages that did not change were taken only before.

## Start here

```bash
npm run cloud:up       # the app, the database and a fake Engine
npm run demo:seed      # the demo Company, Copperleaf Coffee, now with a Brand, two months of posts and its figures
```

Open <http://127.0.0.1:3000/c/copperleaf-coffee> as `maya.chen@example.com` (Administrator), password
`local-seed-password`. The first visit asks whether you work alone or with a team, as `main` does, and then opens a chat
with Lead: pick *With a team*, then press *Today* in the rail.

To see it with other rights: `jonah.reed@` (Manager), `layla.haddad@` (Contributor) and `theo.park@` (Viewer), all
`example.com`, same password. For the same pages empty, sign in as `omar@example.com` and open `/c/aleem`.

---

## The three I am proudest of

### 1. The Studio: a post is a real thing now, drawn as people will see it

![The month](shots/after/studio-1440.png)

**What a person sees.** A new place in the rail with four views of the same posts:

- **Calendar**: the month, each post a small picture on its day. Drag one to move it.
- **Feed**: the Instagram grid as it will look, before any of it is out. Drag two posts to swap their days.
- **Pipeline**: idea, draft, waiting for approval, approved, published.
- **Brand**: see below.

![The editor](shots/after/editor-1440.png)

Open a post and you write on one side while the other side shows it on Instagram, TikTok, Facebook, LinkedIn, X or in an
inbox. The preview is cut where that channel cuts it.

- **It designs itself.** Press *Design it* and the slides are drawn from the caption in the Company's colours,
  typeface and name. A list becomes a carousel, and a quote becomes a quote card. They are real pictures: *Publish* saves PNGs at
  the size the channel takes. No image model is used, and it costs nothing.
- **It checks itself while you type.** Words the Company avoids, promises it cannot keep ("we guarantee"), prices, too
  many hashtags, a link that will not work on Instagram, an opening line that gets cut. In the caption each finding is
  underlined where it is, and many are fixed with one press. It reads English and Arabic: a rule on "رخيص" also finds
  "الرخيص" and "ورخيصه". These are plain rules, not a model.
- **Nothing is lost.** Every version is kept and can be put back. If two people change one post, the second is told.

![The Brand](shots/after/brand-1440.png)

The **Brand** page is what all of this reads: tone, dialect, words to avoid and what to say instead, rules, colours,
typeface, pillars with their share of the month, offerings, key dates and rhythm. Each save is a version, and is also
written for the Agents as a shared Skill.

**Why it matters.** This is the noun the product was missing. Everything else on this branch stands on it.

**Try it.** Studio → open the post on the 27th, "Your January box, before anyone else sees it". It says "cheap", a word the Brand avoids, in the words and on the
picture. Press both *Change* buttons and watch the preview follow. Then press *Approve*.

**Unfinished or broken.**
- **Publishing is by hand.** *Publish* gives you the pictures and each channel's caption, ready to paste; you post them
  and paste the link back. No channel's API is called.
- Slides have a set of layouts and patterns, not a free canvas. Video can be put on a post but not edited.
- A picture taken off a post stays in storage; nothing cleans up unused files yet.
- A post's history is kept on the post. It is not in the Activity log.
- The check does not know tone. It catches words, promises, prices and limits; whether a line sounds like you is still read by a person.

### 2. Plan the month: one press, and the month is drawn

![Plan the month](shots/after/plan-1440.png)

**What a person sees.** Press *Plan the month* and the calendar's empty days fill with dashed ideas. They follow the
week's rhythm, share the month between the pillars as the Brand says, mark the key dates, and lean towards the time and
format the Company's own posts did best with. Nothing exists yet: rename one, move it, leave it out, shuffle the rest.
Then *Add* them, or give them to one of the Agents, which gets **one** Task naming every post.

**Why it matters.** "What do we post this month?" is the hour people dread. This turns it into five minutes of saying no
to things. ROADMAP had it as "Monthly plan: nothing built".

**Try it.** Studio → *Month after* → *Plan the month*. Drag an idea to another day. Pick *Copywriter writes them*, then
*Add*. The Work page now has one Task, "Write the January 2027 posts".

**Unfinished or broken.**
- The plan is arithmetic, not a model: it balances and places, and its titles are starting points from the pillar and
  the offering. The thinking is meant to be the Agent's you hand it to.
- It is not built from an approved monthly Diagnosis, as the glossary says it should be. That part does not exist yet.

### 3. Today: the app opens on what needs you

![Today](shots/after/today-1440.png)

**What a person sees.** A deck. The post as people will see it, an Agent's question, or a finished Task: one at a time,
the most pressing first. **A** approves, **C** asks for changes, **E** opens it, **L** puts it off. On a phone you swipe.
An approval can be undone. Beside it are the next seven days with their gaps, and below it the four figures and
what they say, the Agents, and the newest Tasks.

<img src="shots/after/today-390.png" width="260" alt="Today on a phone"> <img src="shots/after/studio-390.png" width="260" alt="The month on a phone"> <img src="shots/after/editor-390.png" width="260" alt="A post on a phone">

**Why it matters.** With Agents doing the work, a person's job is deciding. That used to be a list of titles that each
opened a page. Now it is a minute with a coffee.

**Try it.** Open Today as Maya. Press **L** to put off the post that is due. Press **A**, then *Undo*. Press **C** and say
why: the post goes back, and as the Copywriter wrote it, the Copywriter gets a Task with your words in it.

**Unfinished or broken.**
- *Undo* takes back an approval only. A finished Task you passed, or a post you sent back, is changed on its own page.
- *Later* lasts for this visit to the page only.
- The deck's keys work on the page, not inside a text box, and there is no way to change them.

---

## The rest

### 4. Agents write posts as themselves, and never approve one

**What a person sees.** Ask an Agent for a post and it appears in the calendar with the Agent's face on it, waiting for
you. Send it back with a reason and the Agent gets a Task holding your words.

**How.** Ten tools in gtmworks's Hermes plugin: read the Brand, list and read posts, save one, put a picture on it, send
it for review, note on it, keep its results, read the figures, and keep figures. Each save answers with the Brand
check's findings, and a post with something left to fix **is not sent**. Your own Claude or ChatGPT gets the same desk
over `/mcp`.

**Why it matters.** The Agent is held to the same rules as a person before anyone has to read its work. Approving and
publishing are always a person's, and the database is what says so.

**Unfinished or broken.** It was proved against the repo's fake Engine and by unit tests of the tools. **No real model has
used these tools yet**, so how well an Agent works with them is not known. That is the first thing to try next.

### 5. Numbers has numbers

![Add numbers](shots/after/add-numbers-1440.png)

**What a person sees.** Paste a sheet, or drop the CSV an ads manager exports, in English or Arabic: the columns, dates and
currency are read from it and shown for you to correct. Or type a day, or have an Agent keep them. Four figures choose
what the one chart shows, with the period before in grey and a mark on each day a post went out. Beside it, what the
figures say in plain sentences, and the month's goals against the days gone. Below: the channels, and **what works**, which pillar,
format and time do best in the Company's own posts.

**Why it matters.** It closes the loop. What worked is what the next month's plan leans on.

**Try it.** Numbers → *Add numbers* → paste a few rows from any spreadsheet. *Take back* undoes it.

**Unfinished or broken.**
- No ads account is read directly. An Agent with an ads connection can keep the figures, but nothing schedules that for you.
- Only the newest set of figures can be taken back from the page.
- One currency for each Company.

### 6. One line in the search box makes a post

![Search](shots/after/search-1440.png)

**What a person sees.** <kbd>Ctrl</kbd> <kbd>K</kbd>, then `reel friday 6pm tiktok: why we slurp`. It offers three things: the post opened and
drawn, the idea kept, or an Agent given a Task to write it. `بوست بكرة: ليه بنشم البن الأول` works the same way. Posts are found
by name there too.

**Why it matters.** Ideas come in the middle of something else.

**Unfinished or broken.** It reads a fixed list of words for days, times and channels, not free sentences.

### 7. The front door leads there

**What a person sees.** First run, a sign-in, an invite and a new password open on Today instead of Chats. A week with
nothing in it is one button, *Plan the month*. The page waits for one round of reads, not two.

**Why it matters.** The first thing a new person meets is their marketing, and one thing to press.

**Try it.** Sign in as `omar@example.com` and open `/c/aleem`: Today, empty.

**Unfinished or broken.** The question a new Company is asked first (alone or with a team) still ends in Lead's chat, not
on Today, because Lead introduces itself there. The two should become one welcome.

---

## What I broke, and why

| Decision | What it said | Why I broke it |
|---|---|---|
| **ADR 0033** | gtmworks stores only what is about people; Hermes keeps the work | The Engine has no post, calendar, brand or result, and a post is the Company's own: people edit it, approve it and publish it. It is stored in gtmworks: 99201 to 99206 in `supabase/migrations/`. This is the big one, and the one to argue about |
| **#3701** | The app opens on Chats; Home is in *More* | A chat with an Agent is a tool. What needs you is the work. Chats is one press away, third in the rail |
| **#35** | A figure is only ever read from a connected app | No connected app ever reported one, so the rule meant no figures at all. Each figure now says who kept it |
| **DESIGN.md, neutral canvas** | Colour only for meaning | The app's own chrome keeps to it. The *posts* carry the Company's colours, because that is what they are |
| **The phone's tab order** | Chats, Work, Inbox, Agents, More | Today, Studio, Chats, Work, More. Agents, Inbox and Numbers are first in *More*, and what waits on you is counted on Today |
| **One ticket, one pull request** | | It is an experiment. The migrations' names use 99201 to 99206 where a ticket number would be |

## What took the place of what

Nothing a person had is gone without something standing there:

| Was | Is now |
|---|---|
| Home, in *More* | Today, first in the rail, at the same address |
| Home's four figures ("Not counted yet" twice) | The count of what waits on you, four real figures, and the stopped Tasks' line |
| The app opening on a chat with the main Agent | The rail's *Chats* opens the same chat |
| Numbers' four tiles, its leads chart and channel table, all empty | Four figures from kept rows, one chart, a channel table |
| Numbers' "waiting for your approval" and "what the Agents did" | Still there, lower on the page. The page opens on 30 days, not 7 |

No table or column of `main`'s was dropped or rewritten, so an install that moves to this branch keeps its data.

## Taking one idea alone

Each idea is in its own commits. They build on each other in this order, so take one with those above it:

| Idea | Commits | Needs |
|---|---|---|
| The Brand | `b443811` | nothing |
| The Studio | `baf1fd9`, `fdd6de9`, `50f673a`, tests `ebe0a68` | the Brand |
| Plan the month | `b9fe21a`, `23624b1` | the Studio |
| Agents in the Studio | `d39b531` | the Studio |
| Numbers | `239e86d`, `2a24296` | the Brand and the Studio, for "what works" and the days posts went out |
| Today | `08f6e12`, `b80cb0b`, `d4b3d47`, `eb10a6c` | the Studio and Numbers |
| The search box | `9c36001` | the Studio |
| Tests of the whole loop, and of who may reach what | `4850a4d`, `5c488ff`, `7495f49` | all of it |

To start from nothing but the first: `git cherry-pick b443811`. `fdd6de9`, `2a24296`, `d4b3d47` and `eb10a6c`
mend what came before them, found by using the app and by the repo's own checks: take each with what it mends. Each of the main commits was checked out by itself: all type-check
and pass their tests but `fdd6de9`, which deletes a file Home still used until `08f6e12`, so take those two together. A database made from this branch before
`fdd6de9` has to be built again (`npm run cloud:up` does it).

## What was checked

On 2026-12-22. The first and the last ran on the final code; the two between ran before the last two small fixes (the
email's button, and the plan's bar on a phone):

| Check | Result |
|---|---|
| `./ci.sh fast`: types, lint, knip, the words' check, unit and component tests | all pass: 4,866 unit tests and 1 skipped; 1,899 component tests and 1 expected failure |
| `npm run test:db` | pass. It found that the new tables were missing from the test that proves one Company cannot reach another's rows; they are in it now, with 32 more cases that ask every new door |
| `./ci.sh budgets`, the measured page speeds | 6 of 6 |
| `npm run cloud:verify`, the journey CI walks | pass, with writing and approving a post in it |

**Browser tests: most, not all.** 167 of the 295 spec files were run, over the day and not in one go, and their
failures fixed. The other 128 are 49 of the Plan board's and 79 on the Conversation, Agent, Kanban, Settings, Provider
and Engine screens, left out because a search found nothing in them that this branch changes. After the last small fixes only the
journey above was walked again. The repo's full run in CI has not been started for this branch.

**One browser test fails, and it fails on `main` too.** `apps-add-outcomes.spec.ts` fails whenever `app-history.spec.ts`
runs just before it ("Checking…" expected, "Waits for a sign-in" shown). I ran the two on `main` by itself to be sure.
I have filed no issue, as asked.

**What no check here can say:** how a real model uses the Studio's tools, and how the slides read to a designer.

## Roadmap

What these lines of `ROADMAP.md` would become if this were merged (the file itself is not edited, as
`docs/agents/pull-requests.md` asks):

- **Monthly plan**: planned → partly built. Not built from a Diagnosis.
- **Company Voice**, **Content rules and Brand check**, **Content pillars**: planned → built.
- **Publishing page**: planned → partly built. The Studio is that page; sending to a channel is by hand.
- **The Numbers page**, **Numbers from connected apps**: the stub is replaced by figures people and Agents keep.
- **Results as records**: planned → built.
