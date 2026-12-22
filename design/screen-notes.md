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

The Screen notes layer's bar, box, list, pins and pick outline (#4104, ADR 0077, ADR 0054). It reads the shared
tokens of DESIGN.md; the layer sits over the page in the shell's one dark look, its bar at the top, its box by what was
picked and at the bottom on a phone, and its list of notes under the bar. The bar's values are its one named component.
