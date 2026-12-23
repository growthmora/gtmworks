---
status: accepted
date: 2026-12-21
---

# The phone shell has one overlay owner

Recorded by #3984, from Omar's phone screenshot of 2026-12-21.

## Context

On a phone (below 768px) the shell draws two layers over the page: the drawer (the places, the Company switcher and
the person) and Lead's dock (#3701, #3808). `app/frame.tsx` kept them as two independent states, `open` and `dockOpen`,
and each layer sized itself without knowing what the other reserved. So a path that opened one while the other was open
stacked them. Omar's screenshot at 390px wide showed the drawer, the dock over it, and between them the dock frame's
own phone top bar and chat head: four heads in the top third of the screen, the chat's title cut to one letter beside
the import action, the third suggestion under the composer, and the dock's Private note under the composer, running
into the drawer's footer.

## Decision

1. **One owner.** The phone shell's overlay layer is one state in `app/frame.tsx`: `overlay: 'none' | 'drawer' | 'dock' | 'notes' | 'sheet'`
   (the `Overlay` type). Opening one closes the other; two never show at once. `setOpen` (the drawer) and `setDock`
   (the dock) stay the parts' ways in, and both write that one state.
2. **An open overlay covers the page.** While one is open on a phone, everything behind it is inert and the page does not
   scroll (`data-overlay` on the frame). The drawer slides in over its scrim; the dock covers the whole screen, inside
   the safe area, as a modal dialog with its one head (Lead, Private or Team, open as a full chat, close). The page's
   top bar and tab bar are under it, and the page it frames shows its chat alone, with no top bar or chat head of its
   own (`lib/early-frame.ts`). The dock's note is a line under its head, above the chat and its composer.
   Screen notes (`'notes'`, #4104, ADR 0077) are the one overlay that hides nothing: the person points at the page, so
   under them it is never inert, and the notes' layer keeps every press and swipe from it while picking; paused, the page
   is used and scrolls as ever, and the notes stay open over the next page, where Back closes them first (#4399).
   A Conversation row's sheet (`'sheet'`, #4435) is opened from the drawer's list: the drawer gives way to it, so one shows, and
   comes back when it closes, where the person left the list. It takes a second history entry, so Back closes the sheet to the
   drawer and the next Back closes the drawer.
3. **Back and Escape close the open one, and stay on the page.** Opening an overlay adds a history entry of the same
   address; the phone's Back closes it (`app/overlay-back.ts`). Closed by its own control, Escape or the scrim, it takes
   that entry back, so the next Back leaves the page as before. Closed for a new page (a link in the drawer, "N", the
   dock's Open as a full chat), the entry stays under the new page and Back passes over it.
4. **A new overlay joins the owner in the same pull request.** A layer the shell draws over the page on a phone (a sheet,
   a panel, a second dock) is a new value of `Overlay`, and its pull request adds it to `tests/phone-overlay.spec.ts`:
   opened after each other overlay, and each other overlay after it, exactly one shows, and no two of its head, its
   composer, its note and another layer's footer meet.

## Considered options

- **Let each overlay close the other.** Rejected: two states kept in step by each other's effects are the shape that
  stacked them; one state cannot hold two.
- **Stack them with z-index and sizes that leave room for each other.** Rejected: on a 390px screen two layers leave the
  person neither; Omar's rule is one layer at a time.
- **Keep the dock between the page's head and its tab bar** (#3808). Rejected for the phone: the page's head and tab
  bar then show over and under the dock, and the dock frame's own heads repeat them; the dock's own head is the one head.

## Consequences

- A dialog opened from inside an overlay (the apps sheet from the drawer, a file preview) is a dialog of that overlay,
  not a second overlay, and keeps its own Escape.
- A message shown while an overlay covers the page (`app/toast.tsx`) is placed inside that overlay, as it is inside an open
  dialog, so the keyboard and a screen reader reach its action there; closed, the message goes back to the page (#4324).
- Forward after an overlay was closed by its own control lands on that overlay's spent entry and is passed back over.
  Phones offer Forward rarely; the cost is one press that does nothing.
- Only a close gives a Back entry back, never a resize: a window widened past a phone's with an overlay open keeps its
  entry, whose Back still closes the overlay, since a `history.back()` then would undo the person's next page.
- The computer's layout is unchanged: the drawer is the side panel there, and the dock lies over the page's end.
