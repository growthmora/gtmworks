# Reading what production reports

A symptom that appears only on the live site is read from its container log, not guessed. Every line below is one JSON object
in `docker compose --env-file .env.install -f docker-compose.install.yml logs web`, run from the install directory. Secret-looking values (the exact value of any setting named like a key, secret, token or
password, anything shaped like a token, and short digit runs such as authenticator codes) are replaced by `[redacted]`.

Docker keeps the newest 100 MB of each container's log (five files of 20 MB, `x-logs` in `docker-compose.install.yml` and
`scripts/engine-template.yml`) and drops what is older, so a line is there for as long as that takes to fill: on the
gateway, which logs every request, about a day.

When the install sets `SENTRY_DSN` in its `.env.install` (the web app and the worker both read it, ADR 0052), the
failures below also become Sentry events: every `server_action_failed` that threw (`outcome":"threw"`), every
`client_error` the browser reported through `POST /api/client-errors` within its limit, each request Next could not
answer (`request_error`) and the first failure of each failing run of a worker loop (`worker_error`, one event until a
pass succeeds). Only errors are sent: no tracing, no release-health sessions, no session replay, no browser SDK, no
source maps. The message, each exception value and each stack frame's variables go through the same redaction as the
log; no request body, cookie, header, query string or breadcrumb is sent, and tags carry only the event's kind, the
action or path (no query), the Company's slug when the line already had it, and the install's version. An install that
never sets `SENTRY_DSN` imports nothing for it and sends nothing.

- `"event":"server_action_failed"`: a server action threw (`"outcome":"threw"`) or handled a failure and showed a message
  (`"outcome":"returned"`). Fields: `action`, `company` and `slug` (from the action's own form, so a company's failures carry the company; empty for actions that belong to no company), `status`, `errorClass`, `code`, `message`. Redirects are not failures.
- `"event":"client_error"`: the browser reported an error from one of our pages to `POST /api/client-errors` (at most 20 a
  minute from one sender and 300 from all). Fields: `source` (`page`, `promise`, `error-page`, `server-action`), `path` (no query), `stage`, `status`, `code`, `message`, `stack`. Never input values.
- `"event":"chat_opened"`: one line per chat opened (`/c/<slug>/conversations/<id>`), written once its response has gone.
  Fields: `company`, `conversation`, and `ms`, each step's elapsed milliseconds from the page's start: `frame` (sign-in,
  Companies and the Conversation), `reads` (the page's other reads), `details` (the Agent's details), `sidebar` (the
  Shell's reads), `firstByte` (the frame is drawn and its first bytes leave) and `done`. The Hermes
  session is no step of an open since #766: a Conversation's messages and their steps are their own request after the page is drawn (#875), and nothing of the old record is read since #883. A step that did not run is left out. Never a body or a key. `render` (#762) says
  what the render was: `open` (a person opened the page), `prefetch` (a link pointed at, focused or touched read it
  ahead of a press, whole or in short; a press that follows uses the page read and writes no line of its own, #5459) or
  `refresh` (the page the browser already showed, drawn again); only `open` lines measure, from start to end, what a person waited for. A press made
  before its `prefetch` has landed waits for the rest of that one request, and no line says that it did. A chat opened in the Device app
  asks for what it shows (`GET /api/screens/conversation`, `new-chat`) and opens no page of the server's, so it writes neither this
  line nor the next (#5791).
- `"event":"new_chat_opened"`: one line per new chat opened (`/c/<slug>/chat`, an Agent's or the main Agent's), written once
  its response has gone (#4909), in the shape of `chat_opened` with no `conversation`, since none is made yet. Fields:
  `company`, `render` (as for `chat_opened`) and `ms`: `frame` (sign-in, the Company and its Agents), `opening` (an Owner's
  visit to the main Agent only: whether Lead's opening takes it, #434), `reads` (the page's own database reads), `details`
  (the Agent's details, which the page does not wait for), `sidebar`, `firstByte` and `done`. `opening` is the one step that
  may ask the Engine, for a model, and only while nothing was ever written in the Company; a visit it takes to the opened
  Conversation has no `reads` and no `firstByte`. The provider's limit and the no-model line are the browser's own requests
  afterwards (`settings_part_read`, parts `providerLimits` and `hasModel`, ADR 0030).
- `"event":"plan_opened"`, `"event":"card_opened"` and `"event":"plan_wrote"` (#3419): the Plan board's speed, measured in
  the person's browser and written by the Add-on, so they are read with `docker compose --env-file .env.install -f
  docker-compose.install.yml logs plan-board`, not `logs web`. The page sends what it measured to the Add-on's `POST
  /api/timings` (at most 50 acts a send, after 5 seconds or when the page is hidden) and the Add-on writes one line a
  measured act, in the shape of `chat_opened`. Each carries `at` (when the Add-on wrote it), `company` and `board`, and
  `ms`, whole milliseconds. `plan_opened`: one line a board opened, `open` (`cold`, the first open with nothing of the
  page kept by the browser, or `warm`, every later open from its cache), `requests` (how many requests the browser made
  until the first card was drawn) and `ms.read` (the board's read answered) and `ms.firstCard` (its first card drawn),
  both from the page's start. `card_opened`: one line a card opened, `ms.description` (from the press to its
  description drawn). `plan_wrote`: one line a card moved (`act":"move"`), a comment sent (`comment`) or a checklist
  item ticked (`tick`), `outcome` (`saved` or `failed`, a failed one drawn back as it was), `ms.drawn` (from the act to
  the board showing it) and `ms.saved` (to the Add-on's answer). The targets, on the production install at p95: a warm
  open under 1 s and a cold one under 3 s, a card under 0.5 s, a write drawn under 0.1 s and saved under 1 s;
  `node scripts/plan-board-open-measure.mjs` measures the four on a fixture board. Never a card's name, text or a key.
- `"event":"settings_opened"`: one line per Settings page opened (`/c/<slug>/settings`, any section), written once its
  response has gone (#898), in the shape of `chat_opened`. Fields: `company`, `section` (the page's key: `agents`,
  `models` and so on), `render` (`open`, `prefetch` or `refresh`, as for `chat_opened`; moving to another section or
  Agent is an `open`) and `ms`, each step's elapsed milliseconds from the page's start: `frame` (sign-in, the Company,
  the reader's Role and its Agents' looks), `reads` (the section's own database reads too, asked beside the frame's), `firstByte` (the page is drawn and its first bytes
  leave) and `done`. No step reads the Engine: each part it backs is its own request from the browser afterwards, at
  most four at once (ADR 0030). The target is `firstByte` under 500 ms at p95 on the production install. The Device app
  asks for what Settings shows (`GET /api/screens/settings-section`) and opens no page of the server's, so it writes none (#5793).
- `"event":"reads_together"`: one line per request that carried several of a page's reads (`GET /api/reads`, #4510), written
  once its answer has gone. The reads the parts of a page ask within 10 ms of each other go as this one request
  (`lib/together.mjs` lists which); a read asked alone keeps its own route and writes no such line. Fields: `ms` (the whole
  request), `authMs` (who is signed in, before the first read was asked) and `reads`: each one's `route` (`projects`,
  `board/every`), `of` (the part or the intent it names, when it names one), `status` and its own `ms`. Each answer is sent as
  it lands, so a slow one holds up no other: the longest is what the page waited for. `conversation-options` reads run one after
  another, each timed from its own turn. A `settings_part_read` line is written for a part read here as for one read alone.
  Never an id, a body or a key.
- `"event":"settings_part_read"`: one line per read of a Settings part (`GET /api/settings-parts`, #2477), written once
  the answer has gone. Fields: `company`, `part` (the part's name: `models`, `keys`, `abouts` and so on), `ms` (from the
  request's start to its answer, whole milliseconds), `profiles` (how many Engine profiles the read opened; 0 for a part
  that opens none) and `source`: `engine` (the part was read from the Engine) or `kept` (the web process's last good
  read of it answered at once, with no Engine call; `profiles` is what that read opened). The web process keeps each
  part's last good read in memory per Company, reader, Role and the Agents the reader sees, until a write to the
  Company's Engine drops it (one of what Settings shows: a message, a Task, a file or speech drops nothing, #4248); the page draws a section's parts with it, read on the server before the page's first bytes
  leave (its `ms` is the time that took), and the browser reads the Engine again behind it, so one visit to a part
  read before writes a `kept` line and an `engine` line. A part drawn where the page has none to give asks the route for
  it first (`GET /api/settings-parts?…&kept=1`), which writes the same `kept` line. Never a body or a key. The target on the production install is
  `ms` under 500 at p95 for `engine` and under 50 for `kept`.
  An `engine` line of a Settings part also says where its time went, in the order the read spends it (#4215): `authMs` (the
  session, the reader's Role and the Agents they see, before the part's own read), `engineMs`, `callsMs` (the time at least
  one call of its own outside the plugin's was open, its wait for a turn on the listener included) and `queueMs` (a `keys`
  read's wait behind the Company's other key reads and changes); the rest of `ms` is the database and the server's own work.
  `engineMs` is its wait on gtmworks's plugin's answers (#3216), its own call or another read's it joined; the plugin answers
  every call's routes two at a time, so this holds the plugin's queue too, and `joinMs` of it is the time everything it asked
  itself had landed and it waited only for a route another read had asked. `last` is the route that landed last, its path
  alone, with `lastMs` from when the read asked for it: the route a slow part waited for. `lost` counts the routes the Engine gave no answer
  for in the plugin's time (8 s a route) or the call's (20 s): the part is read again by the browser. It also counts
  the routes: `asked` (routes the read asked itself), `joined` (routes another read was
  asking at the time) and `landed` (routes another part of the same page had asked of the Engine since the page was drawn,
  taken as answered). It names the call the read waited on (#3266): `calls`
  (its own calls of the Engine: the plugin's batch, and each route it read one by one), `slowest` (the route of the
  longest of them, its path alone: no profile, app, query or id, each put as `:name`) with `slowestMs` (from when it was
  asked, its wait for a turn on the Engine's listener included), written only when it made a call, and
  `dropped` (its batches a write to the Engine overlapped, whose answers were dropped and asked again; an app's
  connection test, a reveal and a board's ticket are no write; any write by this web process counts, another Company's
  too, so `dropped` is in the line alone, never in the answer's header). The answer carries the rest in its `Server-Timing`
  header (`auth`, `engine` with those counts, `read`), which a browser's resource timings show beside the time the part
  waited in the browser's own queue before it was asked.
  `usage` reads every Company the reader manages, so it is kept under what they see of all of them (#4237), and a page never
  draws with it: the part asks the route for the `kept` one first. `usage` and `agentUsage` ask three routes for each Agent in the
  plugin's one call, which counts an Agent's period again only when its store was written since.
  The Company's apps list (`GET /api/company-apps`, #2498) writes the same line with `part` `apps`: the web process keeps its
  last good read in memory per Company, Engine, reader, Role, the Agents the reader sees and the reader's language, until a write to
  the Company's Engine drops it; the browser's first ask for a list it holds nothing of (`GET /api/company-apps?…&kept=1`)
  is answered from it with no Engine call (a `kept` line, `profiles` as the read it keeps opened), the read of the Engine
  follows behind it (an `engine` line) and replaces it. No page is drawn with it. The Apps list's `engine` read opens one
  profile for each Agent the reader sees and the Company's own; it was 17 to 18 s on the production install before the
  `kept` line existed (#2477's measurement).
- `"event":"dictation_done"`: one line per dictation sent to `POST /api/dictation` (#3587), written once the Engine has
  answered. Fields: `company`, `agent`, `bytes` (the recording's size), `mimeType` (its type, such as `audio/webm`),
  `state` (`transcribed`, `unavailable`: the Agent's profile has no speech-to-text provider,
  `unreachable`: the Engine gave no answer, as while it restarts (#5357), or `failed`) and `ms`,
  whole milliseconds: `read` (the request's body read and parsed) and `engine` (the Engine's transcribe call). A
  recording refused before it reached the Engine (too large, not audio, an Agent the reader does not see) writes none.
  Never the words, the audio or the person.
- `"event":"fetch_body_failed"`: a server-side `fetch` answer's body stream failed while being read (#3893), written once
  per failed read by `lib/fetch-retry.mjs` (the web process and the worker). Fields: `address` (the fetch's origin and
  path alone, never its query, fragment or credentials), `errorClass`, `code` (its own or its cause's, null when it names
  none) and `message` (redacted, cut to 400 characters). The error is still passed to the body's reader. It names whether
  an Engine, plugin, Add-on, database or storage read was lost, so an uncaught failure seen only in the container log can
  be traced to its call.
- `"event":"engine_state"`: a listener of a Company's Engine changed its health (#772, #781), written by the one
  transport (`lib/engine/transport.mjs`) for every caller, the web and the worker: one line per change of state, never
  one per call. Fields: `engine` (its host and port), `listener` (`api`, `management` or `webhook`), `state` (`slow`: a call timed
  out; `down`: nothing could connect; `up`: it answers again) and `cause` (`timedOut`, `refused`, `nameNotFound`,
  `noNetwork` or `failed`; null when `up`). A slow listener is asked one call at a time, after a wait of 250 ms that
  doubles with each timeout in a row up to 8 s (the Run lifecycle's calls, a Run's start, record, events, answer, permission and stop, go at their turn without it); a down one is asked one call at a time with no wait. A slow Engine reads
  `timedOut`, never unreachable. The worker leaves an Engine whose write failed out of its upkeep after 2 s, then 4 s,
  and so on up to five minutes. It writes an Agent's rules and its Company's shared Skills only when they changed since
  its own last write, and reads every profile once every five minutes for drift.
- `"event":"app_sign_in_failed"`: the Engine could not start an app's sign-in (#914), one line per attempt. Fields:
  `company`, `agent`, `app` (the app's key, such as `meta-ads`), `reason` (`registration`: the vendor refuses OAuth
  dynamic client registration, so the install needs its own client: `docs/connect-meta-ads.md`; also a
  vendor that refuses both ways back and names the address in neither answer (#5888); `redirect`: the vendor
  registers an App, but neither with gtmworks's way back nor with one on the person's own computer (#4621,
  [ADR 0084](adr/0084-a-vendor-that-takes-no-public-way-back-gets-a-loopback-one.md)); `silent`: the
  vendor could not be reached or gave no sign-in page in time; `other`: the vendor answered otherwise; `engine`: the Engine's
  own failure) and `message` (Hermes's own words, redacted whole, then cut to
  400 characters; the failed state when Hermes gave none). The person sees the reason, never the message.
- `"event":"live_voice_held"`: a GPT-Live session was asked for while the Company's GPT-Live switch was being written
  (#1716): the open waited for the switch, then read the Company as the switch left it. One line per open held. Fields:
  `company`.
- `"event":"apps_unread"`: an Agent's apps that could not be listed for its Connected tools (#770), one line per failed
  read. Fields: `company`, `agent`, `cause` (`unreachable`, `timedOut`, `refused`, `noNetwork`, `errorAnswer`, `failed`,
  `noProfile`, `database`, `missing`). The page keeps the last good list it read in the last minute and reads again.
- `"event":"message_drawn"`: from a person pressing Send in a Conversation until their own message was drawn, measured
  by their browser and reported to `POST /api/waits` (#762). Fields: `company`, `conversation`, `ms`. At most 60 lines
  a minute from one sender and 600 from all; never a message's text.
- `"event":"message_sent"`: a person's message on its way to the Engine (#4379), one line per send, written by the server.
  Fields: `company`, `conversation`, `state` (`started`, or `refused`), `session` (`held`: open already; `resumed` or `made` for
  it), and from the send, `ms.checked` (until the database let it go to its Agent), `ms.session` (until its session was open on
  the Engine), `ms.open` (until that was marked too) and `ms.done` (until the Engine took the words). `ms.open` less
  `ms.session` is the mark, and the wait for the Engine's list of profiles where that ended later. The Agent's own work begins after it. The target
  is `ms.done` under 1 second at p95, whatever a provider's model list does. Never a message's text.
- `"event":"reply_drawn"`: from the moment a Conversation's live read (#876) said a Run ended until its reply was
  painted, measured on the person's browser's own clock and reported to `POST /api/waits` (#1066). Fields: `company`,
  `conversation`, `ms`. One line per reply whose Run that page saw working and followed to its end: a Run its person
  started there (a send, an answer, Try again, or the first message from the Agent's empty chat), or one whose steps or
  words the live read carried. The reply is the Agent's message in the turn of the person's message that Run carried, so
  no other Run's reply is timed against its end. No line is written when the tab was hidden at any moment between the
  Run's end and the paint, when the reply was already drawn as the end was read, or when no Run the page saw working came
  before the reply (a Conversation opened after it, a tab that came back, a reload). A Run that failed or was stopped,
  and the team chat, write none. Vault decision 0071's target: under
  1 second.
- `"event":"agent_setting_saved"`: one line per `POST /api/agent-settings` (an Agent's or the Company's model, a
  sub-agent setting or another Engine setting), written once its answer has gone. Fields: `company`, `setting` (the
  setting's name, or `settings` for several at once), `status` (the answer's HTTP status) and `ms`,
  each step's elapsed milliseconds from the request's start, so a step's own time is its mark less the one before it:
  `signIn`, `allowed` (the route's Role check), `queue` (the wait behind the Company's other setting writes), `owner`
  (the Administrator check, for one setting), then for a model only `reads` (the Providers, the Agents and the Engine's profile
  list, read side by side), `engineWrite` (every profile's write and read-back) and `record` (the choice and the Company
  log), and `done`. A step that is not marked is left out. Never a value, a body or a key.

New server actions are exported as `export const name=withActionLog('name',async function name(...){...})`; a unit test fails
for one that is not.
