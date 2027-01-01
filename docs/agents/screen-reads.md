# A screen's read

A screen runs on the person's own device only when what it shows can be asked for (ADR 0115, #5780). So what a page of a
Company reads before it draws is one function, its **screen read**, with two doors: the page calls it and draws, and
`GET /api/screens/<screen>` answers it. All conversations is the example in each step below (#5781).

A new screen writes its own files and its area's, and none that every screen writes: this file is not edited for one either
(#5848). The examples below are enough.

In this order:

1. **Move the page's reads into one function**, in `screen-read.ts` beside the page, or a `<screen>-read.ts` for each
   screen where one page draws several. It takes the values of the page's
   address and returns a `ScreenRead` (`lib/screen-read.ts`). The page's checks move with the reads, in the order they
   stood: each `redirect(to)` becomes `{kind:'go',to}`, each `notFound()` becomes `{kind:'missing'}`, and a signed-out
   reader gets `go` to the sign-in page with the way back. `screenReader` (`lib/screen-reader.ts`) makes the checks most
   pages share.
   A page that draws its head first and the rest as it arrives keeps doing so: its read is a `ScreenInParts`, `data` for the
   head and `rest` a promise of the rest. One that draws more than one part
   as each arrives is a `ScreenInPieces`, a promise in `parts` for each. The route of either gives `screenAnswer` the request too. Asked as
   any read is, it answers all of it as one; the Device app asks for a page it opens in lines (`linesType`, `lib/page-read.mjs`), the
   screen first and each part as it lands, so a slow part holds back nothing but itself (#5791, #5792)
   (`conversationScreen` in `app/c/[slug]/conversations/[id]/screen-read.ts`).
   A screen of sections has one read for its frame, which stays while a person moves between them, and one for the section
   the address opens, which asks for no other's; the page asks the two together, and each has its route.
   Example: `conversationsScreen` in `app/c/[slug]/conversations/screen-read.ts`; in parts, `logScreen` in
   `app/c/[slug]/log/screen-read.ts`; of sections, `settingsFrame` and `settingsSection` in
   `app/c/[slug]/settings/screen-read.ts` (#5786).
2. **Return plain data.** `person` is the signed-in person's id; `data` holds only what JSON carries: `null` and never
   `undefined`, no `Date`, `Map` or `Set`, no element, no function, no server action. A choice only some Roles have is `null`
   for the others, so the answer never tells them more than their page shows: a row that holds more than its line says is
   answered as the line (`entryOf`, `lib/activity-log-read.ts`). Words of the interface stay in the page, save one that stands
   for a name in a row ("Someone", a name withheld); what the page
   drew and handed to a client component is drawn by a client component from the data.
   Example: `ConversationsScreen` in the same file; `LogBoard` in `app/c/[slug]/log/log-board.tsx`.
3. **Let a failed read throw** (`mustRead`, `lib/read-failed.ts`): the page shows its error page and the route answers 503;
   a `rest` that failed after its head went out is a last line that says `screenUnread`, and the Device app shows the same error page.
   A part the screen itself says it could not read stays in `data` as `null`.
   Example: `first` in the same file, which the list says in its own place, with Try again.
4. **Draw the page from it.** `drawnFrom` (`lib/screen-read.ts`) turns `go` and `missing` into Next's own redirect and "not
   found", and gives the page the rest. The page keeps no read of its own. The server actions are given to the component in a client
   module beside the page, which both doors draw.
   Example: `app/c/[slug]/conversations/page.tsx`, and `ConversationsView` in `screen.tsx` beside it.
5. **Add the route**, one `GET` that passes the address's values, each read with `givenOnce` (or all of them as Next gives them to a page, with `pageParams`), to the same function through `screenAnswer`
   (`lib/screen-answer.ts`, which no page loads), which answers it as one request (`lib/one-request.mjs`), never cached. The read writes
   nothing of its own but what opening the page writes (Lead's opening, `lib/lead-opening.mjs`); `companyReader` notes the Member as active, as opening the page does (`lib/member-activity.mjs`). One thing is made by
   being opened: an Agent's Team chat, on the Engine, the first time either door reads it (`teamChatScreen`, #5785).
   Example: `app/api/screens/conversations/route.ts`.
6. **Name the route in the permission table**, among the `routes` of its area's file in `lib/route-permissions/`
   (`lib/route-permissions.mjs` joins them into the one table), as `{ GET: 'public' }`: the read decides who is answered what, as the page
   does, and the table's test fails a screen's route that does not answer through `screenAnswer`.
   A new area is a new file, with its line in `lib/route-permissions/areas.mjs` in the order of the names.
   Example: `app/api/screens/conversations/route.ts` in `lib/route-permissions/all-conversations.mjs`.
7. **Prove it at the route**, over the helper that asks it as each person (`tests/screen-asked.mjs`): each Role, a Guest
   where the screen has one, a person of another Company (`missing`), a signed-out reader and every other redirect (`go`), a
   read that failed (503), and every value equal after `JSON.parse(JSON.stringify(...))`. `provesScreen` of that helper proves
   what every screen owes; what is the screen's own is proved beside it. The rows, tables and functions the helper's
   database lacks are given in the screen's own test, never in the helper: `rows.<table>=[…]` and `functions.<name>=…` of what
   `companyAsked` returns.
   Example: `tests/screen-numbers-log.test.mjs`.
8. **Run the browser specs that cover the screen, unchanged.** The screen looks and behaves as it did.
   Example: `tests/all-conversations.spec.ts`.

## Opening it in the Device app

A screen whose read is there opens from the device with four additions (#5783), and no component of it changes. The first, second
and fourth go in the file of the screen's area, named as in `lib/route-permissions/`, so two tickets on different areas never edit one file
(#5865). An area's first screen starts that file, with its line under the area's name in `areas` beside it:

1. **Its address**, in `lib/device-screens/` (`lib/device-screens.mjs` joins them): the path under `/c/<slug>/` and the values of the address its read asks for. A part of
   the path that names something is `:name`, with a `?` when it may be left out (`agents/:agent/:tab?`, #5793), and `*name` is whatever is
   left of it; each is asked for by that name. A screen of sections names the read of its frame as `around`, which is asked for beside the section's. This one
   list decides, in `proxy.ts` and in the app's own router, which door an address goes through. An address that only sends the
   person on (Work) is on the list too: its read says `go`, and the app opens that screen itself (#5792).
2. **What draws it**, in `device/screens/` (`device/screens.tsx` joins them): the component the page draws, given the same read. A screen's code comes
   apart (`device/apart.ts`, #5793): it is asked for as the screen's read is, so the app's first load keeps to its budget
   (`scripts/device-size.mjs`) and the screen waits for no second round. What it shares with the first load stays there
   (`startTogether` in `device/vite.config.mts`). A read in parts comes in parts, each a promise in its `data`, as
   the page has them (`restOf` and `useLanded` in `device/landed.ts`). A screen its page draws with no Company's frame around it says so in its read (`alone`, a Guest's Plan board).
3. **Its server actions**, in their area's file in `lib/device-actions/`, if one is among the `actions` of `tests/server-drawn.json`: its line there is removed.
4. **Its specs**, in `tests/fixtures/doors/` (`throughBothDoors` of `tests/doors.ts` joins them): they run unchanged through both doors. The Device app's
   document is one start page at every address, so `tests/device-opened.ts` has `goto` and its like wait for what it draws, and say 404
   where the screen's read says there is no such page. What only the server's page has (its status, its HTML before any script) is
   checked through that door alone (`doorOf`, `opensNotFound`).

The app leaves for a page of the server's once nothing on its own is unsaved (`device/leaving.ts`).

A component that hands something to the page it opens through a module's own memory (words for a message box, the page that stands beside, a notice)
hands it on by name with `handsOn` (`lib/quiet-moment.ts`, #5791): while some pages open from the device and some from the server, the
next page may be another document, whose memory is its own.

What Next answers a component (`next/navigation`, `next/link`) the Device app answers by the same names (`device/next-navigation.ts`,
`device/next-link.tsx`). A module of Next, of Node or of the server alone that a component reaches fails the build by its name.

## A new server action

An exported server action is one the Device app can call (`POST /api/actions/<name>`), so it is made in this order:

1. **Its gate**, as every action has it: its line among the `actions` of its area's file in `lib/route-permissions/`, which it asks first.
2. **Arguments and an answer JSON carries**: no form, no element, no `Date`. A part it draws is drawn by a client component from its answer.
3. **Its name** in its area's file in `lib/device-actions/` (a new area's file has its line in `areas.ts` there), and its arguments in
   the area's file in `tests/fixtures/device-actions/`, with which `tests/device-actions.test.mjs` proves its gate for every Role. An action of the person's own (`signedIn`) is not of a Company: its case goes in that file's test of those.

## What CI refuses

`./ci.sh tree` holds what has not moved to `tests/server-drawn.json`, and its two lists only shrink (`scripts/server-drawn.mjs`, #5794):

- `pages`: the pages that read for themselves. A page passes when it draws from `drawnFrom`, loads no module of the database and
  awaits no call but Next's own and those of a `screen-read.ts` or `<screen>-read.ts`, or when it only redirects.
- `actions`: the exported server actions the API does not answer, each with the screen that has it.

A page that reads for itself and an action the API does not answer are refused outside them, and so is a line whose page or action has moved: the pull request that moves it removes
the line. `stays` names the pages a link opens (sign-in, first run, invitations, passwords, consent), which stay drawn by the server,
each with its reason; a page under `app/c/` is never one of them.
