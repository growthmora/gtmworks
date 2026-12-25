---
name: gtmworks screen-notes part
components:
  screen-notes-bar:
    backgroundColor: '{colors.gw-bg-pop}'
    textColor: '{colors.gw-text-1}'
    rounded: '{rounded.gw-r-lg}'
    padding: 4px 6px 4px 12px
    shadow: '{shadows.gw-shadow-popover}'
---
# Screen notes part

The Screen notes layer's bar, box, list, pins and pick outline (#4104, ADR 0077, ADR 0054). It reads the shared tokens
of DESIGN.md; the layer sits over the page in the shell's one dark look, its bar at the top, its box by what was picked
and at the bottom on a phone, and its list of notes under the bar. On a phone, while picking, the bar folds to its Pick
button, at the end edge under the page's own head row, so nothing in that row is behind it; the whole bar is back once
picking ends (#4419). Send held by an edit that is off the screen opens the list at that edit, with one line there that
says why it waits. The bar's values are its one named component.
