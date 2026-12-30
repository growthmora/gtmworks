---
name: gtmworks Look
description: Paperclip's neutral, monochrome control-room UI at a pinned commit, ported to gtmworks' existing screens, in English and dark only (ADR 0070).
colors:
  canvas: oklch(0.185 0 0)
  ink: oklch(0.96 0 0)
  surface: oklch(0.235 0 0)
  sidebar-grey: oklch(0.215 0 0)
  sidebar-hover: oklch(0.32 0 0)
  sidebar-hover-ink: oklch(0.985 0 0)
  hairline: oklch(1 0 0 / 11%)
  muted-fill: oklch(0.29 0 0)
  muted-ink: oklch(0.74 0 0)
  hover-fill: oklch(0.29 0 0)
  primary: oklch(0.922 0 0)
  primary-foreground: oklch(0.205 0 0)
  portal-surface: oklch(0.235 0 0)
  portal-ink: oklch(0.985 0 0)
  portal-muted-ink: oklch(0.74 0 0)
  portal-muted-fill: oklch(0.29 0 0)
  portal-hairline: oklch(1 0 0 / 12%)
  focus-ring: oklch(0.556 0 0)
  destructive: oklch(0.704 0.191 22.216)
  scrollbar-thumb: oklch(0.4 0 0)
  agent-indigo: '#5A58DE'
  agent-violet: '#8443D0'
  agent-sky: '#2A6AD8'
  agent-teal: '#117A80'
  agent-jade: '#1B8253'
  agent-rose: '#C23C86'
  agent-dusk: '#8F52DC'
  agent-slate: '#4D586B'
  stage-amber: oklch(55.5% 0.163 48.998)
  stage-blue: oklch(48.8% 0.243 264.376)
  stage-violet: oklch(49.1% 0.27 292.581)
  stage-green: oklch(52.7% 0.154 150.069)
  gw-bg-chrome: '#121212'
  gw-bg-sidebar: '#0E0E0E'
  gw-bg-pane: '#161616'
  gw-bg-hover: '#F5F5F50F'
  gw-bg-active: '#F5F5F514'
  gw-bg-tertiary: '#F5F5F50F'
  gw-bg-secondary-hover: '#F5F5F51A'
  gw-bg-subtle: '#F5F5F505'
  gw-bg-elevated-hover: '#2C2C2C'
  gw-bg-active-solid: '#262626'
  # A pressed control's fill: a toggle that is on, as Ask Lead while Lead's dock is open (design-reference-layout: --fill-selected).
  gw-bg-selected: '#F5F5F51A'
  # What opens over the page to be chosen from, the search box first (design-reference-layout: --bg-pop, menus and popovers).
  gw-bg-pop: '#262626'
  gw-bg-scrim: '#000000B2'
  gw-text-1: '#F5F5F5'
  gw-text-2: '#F5F5F5B8'
  gw-text-3: '#F5F5F599'
  gw-text-4: '#F5F5F58A'
  gw-border-1: '#F5F5F538'
  gw-border-2: '#F5F5F51A'
  gw-border-3: '#F5F5F50F'
  gw-primary: '#F5F5F5'
  gw-primary-hover: '#DBDBDB'
  gw-on-primary: '#121212'
  gw-primary-disabled: '#F5F5F521'
  gw-btn2-bg: '#F5F5F524'
  gw-btn2-ring: '#F5F5F55C'
  gw-btn2-hover: '#F5F5F533'
  gw-bubble-agent: '#F5F5F50F'
  gw-bubble-user: '#F5F5F52E'
  gw-on-bubble-user: '#FFFFFF'
  gw-accent: '#2CC3AE'
  gw-chart: '#5A58DE'
  gw-focus: '#5EE0CC'
  gw-wait-text: '#F0A443'
  gw-wait-bg: '#F694121F'
  gw-danger-text: '#FF6463'
  gw-idle-dot: '#5C5C5C'
  gw-wait: '#E8962A'
  gw-on-wait: '#1D1204'
  gw-ok: '#4BCE97'
  gw-bg-sunken: '#131313'
  gw-bg-list: '#1B1B1B'
  gw-bg-card: '#242424'
  gw-bg-raise: '#1E1E1E'
  gw-bg-soft: '#F5F5F50A'
  gw-text-control: '#F5F5F5CC'
  gw-text-muted: '#F5F5F59E'
  gw-bg-input: '#1A1A1A'
  gw-line-1: '#F5F5F512'
  gw-line-2: '#F5F5F51F'
typography:
  body:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  page-title:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.025em
  section-title:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
  subsection-title:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
  nav-item:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
  nav-group-label:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.6
  column-title:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
  toolbar-action:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 600
  caption:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
  identifier:
    fontFamily: '"Paper Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  stat-figure:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 30px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.025em
  brand:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 600
    letterSpacing: -1px
  page-title-mobile:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.025em
  stat-figure-mobile:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 24px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.025em
  stat-figure-unavailable:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.025em
  stat-figure-unavailable-mobile:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 18px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.025em
  acceptance-figure:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 36px
    fontWeight: 600
  micro:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 11px
    fontWeight: 400
  gw-font:
    fontFamily: 'InterVariable, Inter, "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  gw-font-mono:
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
  gw-fs-2xs:
    fontSize: 11px
  gw-fs-xs:
    fontSize: 12px
  gw-fs-sm:
    fontSize: 13px
  gw-fs-base:
    fontSize: 14px
  gw-fs-msg:
    fontSize: 14px
  gw-fs-lg:
    fontSize: 16px
  gw-fs-xl:
    fontSize: 20px
  gw-fw-regular:
    fontWeight: 400
  gw-fw-medium:
    fontWeight: 500
  gw-fw-semibold:
    fontWeight: 600
rounded:
  sm: 4.8px
  md: 6.4px
  lg: 8px
  xl: 11.2px
  2xl: 14.4px
  3xl: 17.6px
  4xl: 20.8px
  full: 999px
  circle: 50%
  gw-r-xs: 6px
  gw-r-sm: 8px
  gw-r-md: 12px
  gw-r-lg: 16px
  gw-r-bubble: 18px
  gw-r-composer: 12px
  gw-r-card: 24px
  gw-r-full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  control: 36px
  touch-target: 44px
  toolbar: 44px
  sidebar: 240px
  topbar: 60px
  board-column: 260px
  card-aside: 320px
  gw-sidebar-w: 300px
  gw-details-w: 320px
  gw-details-least-w: 264px
  gw-details-most-w: 480px
  gw-beside-least-w: 360px
  gw-chat-col: 720px
  gw-head-h: 44px
  gw-strip-w: 48px
  gw-rail-w: 64px
  gw-panel-w: 248px
  gw-panel-wide-w: 300px
  gw-panel-most-w: 420px
  gw-drawer-w: 344px
  gw-top-h: 40px
  gw-dock-w: 360px
  gw-dock-least-w: 320px
  gw-dock-most-w: 640px
  gw-peek-w: 600px
  gw-row: 28px
  gw-row-lg: 32px
  gw-row-touch: 44px
  gw-tabbar-h: 56px
  gw-tabs-h: 36px
  gw-tab-most-w: 200px
  gw-switch-travel: 12px
shadows:
  hint: 0 1px 2px 0 rgb(0 0 0 / 0.05)
  card-hover: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)
  lift: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)
  overlay: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)
  gw-shadow-pill: '#F5F5F51A 0 0 0 0.5px'
  gw-shadow-composer: '#F5F5F51A 0 0 0 0.5px'
  gw-shadow-popover: '#000000 0 10px 20px -3px, #F5F5F51A 0 0 0 0.5px'
  gw-shadow-modal: '#000000 0 20px 32px -5px, #F5F5F51A 0 0 0 0.5px'
  gw-bubble-ring: '#F5F5F50F 0 0 0 0.5px inset'
  gw-block-ring: '#F5F5F51A 0 0 0 0.5px inset'
  gw-ring-control: '#F5F5F51A 0 0 0 1px inset'
  gw-btn2-shadow: '#F5F5F55C 0 0 0 1px inset'
  gw-ring-hairline: '#F5F5F50F 0 0 0 0.5px inset'
  gw-ring-strong: '#F5F5F538 0 0 0 1px inset'
  gw-shadow-card: '#F5F5F51A 0 0 0 0.5px'
motion:
  gw-dur-fast: 120ms
  gw-dur: 180ms
  gw-dur-slow: 260ms
  gw-dur-fast-out: 80ms
  gw-dur-out: 120ms
  gw-dur-slow-out: 170ms
  gw-stagger: 30ms
  gw-switch-dur: 320ms
  gw-ease-out: cubic-bezier(0.16, 1, 0.3, 1)
  gw-ease-in: cubic-bezier(0.4, 0, 1, 1)
  gw-ease-spring: cubic-bezier(0.34, 1.45, 0.64, 1)
components:
  button:
    backgroundColor: '{colors.canvas}'
    rounded: '{rounded.md}'
    padding: 7px 12px
  button-hover:
    backgroundColor: '{colors.hover-fill}'
  button-toolbar-primary:
    backgroundColor: '{colors.gw-primary}'
    textColor: '{colors.gw-on-primary}'
    typography: '{typography.toolbar-action}'
    rounded: '{rounded.gw-r-xs}'
    padding: 0px 10px
    height: 28px
  input:
    backgroundColor: transparent
    rounded: '{rounded.md}'
    padding: 6px 12px
  panel:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.lg}'
    padding: '{spacing.xl}'
  board-card:
    backgroundColor: '{colors.gw-bg-card}'
    textColor: '{colors.gw-text-1}'
    rounded: '{rounded.gw-r-sm}'
    padding: 8px 8px 8px 10px
  nav-item:
    textColor: '{colors.gw-text-1}'
    typography: '{typography.nav-item}'
    rounded: '{rounded.gw-r-sm}'
    padding: 0px 8px
    height: 28px
  nav-item-hover:
    backgroundColor: '{colors.gw-bg-hover}'
    textColor: '{colors.gw-text-1}'
  nav-group-label:
    textColor: '{colors.gw-text-3}'
    typography: '{typography.nav-group-label}'
    padding: 0px
  column-title:
    textColor: '{colors.gw-text-1}'
    typography: '{typography.column-title}'
    padding: 0px
  stat:
    typography: '{typography.stat-figure}'
    rounded: '{rounded.lg}'
  dialog:
    backgroundColor: '{colors.gw-bg-chrome}'
    textColor: '{colors.gw-text-1}'
    rounded: '{rounded.gw-r-lg}'
    padding: 0px
    shadow: '{shadows.gw-shadow-modal}'
---

# Design System: gtmworks Look

## Overview

**Creative North Star: "The Quiet Control Room"**

gtmworks is an Operate-mode product: people direct agents, approve their work and read the numbers (`PRODUCT.md`). The look serves that job and gets out of the way. It is Paperclip's UI, a neutral monochrome workspace where white cards sit on an off-white canvas, colour is rare and always means something (a board stage, an agent's role, a label, an error). Existing screens are refined inside this identity, never redesigned.

The look is Paperclip's UI at commit `dc1adb7209bf8077983fdde8c1e8ab18405403b7` (`ui/`). Copy its code, colours, spacing, radius, Inter and Paper Mono fonts, Tailwind stack, Radix/shadcn primitives, shell, controls, menus, dialogs and motion. The former prototype and its motion limits are retired. `components/paperclip/` contains the scoped copies; `THIRD_PARTY_NOTICES.md` identifies every file, its source, adaptations and licences. Keep the MIT notice until the last substantial copy is replaced.

Only existing screens are ported: sign-in, company shell, Home, Work board/list/calendar, card creation/detail, Inbox, Agents and settings (including language and members), company selection and existing empty routes. Do not add Paperclip's org chart, costs, budgets, terminal, AI execution or other products. The database, permission rules, API and runs remain governed by the ADRs.

**Key Characteristics:**

- Paperclip at the pinned commit is the stated source of the look: its code, colours, spacing, radius, fonts, Tailwind stack, Radix/shadcn primitives, shell, controls, menus, dialogs and motion are copied, not re-drawn.
- Neutral greys carry the whole interface; the only hues are the four board-stage tones, the eight colours of Agents' faces, the user-chosen label colours and the destructive red.
- One radius knob (8px) sets the corner ladder; Tailwind's 4px unit underlies the spacing, with a few product gaps between its steps (see Layout).
- English and dark only (ADR 0070): one interface language, left to right, and one theme; authored content keeps its own direction, Arabic included.
- Every interactive target is at least 44px on mobile, contrast meets WCAG AA, and reduced motion is respected.
- Every departure from Paperclip is listed with its reason in "Deviations and their reasons" below.

### Minimal and self-evident

Every screen is minimal and self-evident (Omar, 2026-12-22): few words, no clutter, and a person knows what each control does without an explanation under it. T3 Code is his example of the feeling; the look stays this document's. These are the words for it, in tickets, pull requests and reviews:

- **Self-evident:** a control is understood from its own name, place and shape. When it seems to need a line of explanation, change its name, place or shape first.
- **Concise microcopy:** microcopy is the interface's small text: buttons, labels, headings, hints, empty states and errors. Use the fewest words that are still exact ("Save", not "Save your changes now"), and say a thing once on a screen.
- **Low visual noise:** a border, colour, icon, badge or line of text that does not help the person act or decide is removed, so what matters stands out.
- **Progressive disclosure:** what most people need is on the screen; the rest waits one press away, behind an "i", "Advanced", a menu or the item's own page.
- **Familiar icons:** an icon stands alone only when people know it from other apps (a gear, a magnifier, a bin), and it still has its accessible name. A notion of gtmworks's own (Skills, Routines, Company knowledge) keeps its word beside its icon.

Fewer words never means fewer features, and never hides what a person must know before acting: what "Not help" lists under "Settings copy" stays visible on every screen, and so does what a deletion removes and what costs money.

## Parts

This file keeps the shared system: the colours, type, spacing, radii, shadows and motion every screen draws with, and the rules that hold everywhere. The rules and tokens that belong to one screen or Add-on live in a part of their own (a file, or a file per area where the screen has many), with its own front matter and its own generated output, so a ticket on that screen edits that part only and tickets on different screens never edit the same lines (ADR 0054, #2524):

- **The Plan board** (the Trello look, its `pb-` tokens and `plan-board-` components), a part per area: `addons/plan-board/DESIGN.md` (the board, lists, cards, bars, popovers and menus, and its rules), `addons/plan-board/design/card.md` (the open card and the quick card editor), `addons/plan-board/design/home.md` (the boards home, workspace pages, settings, shortcuts, Automation and Power-Ups) and `addons/plan-board/design/views.md` (the views and the labels). All four are written into `addons/plan-board/public/tokens.css` by `scripts/plan-board-tokens.mjs`.
- **Screen notes**: `design/screen-notes.md` keeps the layer's bar and its rules (`sn-` and `screen-notes-` names).
- **Whiteboards**: `design/whiteboard.md` keeps the map's colours, its sizes and its rules (`wb-` and `whiteboard-` names), written into `design/whiteboard.css` by `scripts/whiteboard-tokens.mjs`.

A new screen's part is a file beside the screen (an Add-on's folder, or `design/<screen>.md`) in the same shape: a front matter of the same sections and a body of its rules; add its line here and to `lib/design-parts.mjs`. A value two screens share belongs in this file, read by its `gw-` name.

## Colors

A neutral palette with no brand accent. The shell (the signed-in app layout) runs in Paperclip's Coordinator workspace scope; dialogs, drawers, menus and the standalone panels render in portals and keep the root scope. Token values are in the frontmatter above and are normative; this section says where each is used.

**Where the values live (#808).** The front matter is the one source of the design system's values. A name that starts with `gw-` is the custom property of the same name in `app/tokens.css`, with its one value (there is one theme, dark: ADR 0070): colours and shadows as values, `rounded` and `spacing` steps as lengths, and `typography` entries `gw-font`, `gw-font-mono` (code, paths and terminal output in a reply, #1474, PROPOSALS 19 of `design-reference-conversation/`), `gw-fs-*` and `gw-fw-*` each naming one property; `motion` entries are the durations and curves as values. The sizes, weights and radii sit on `:root`, the rest on `.gw`. An Agent face's four light factors are named under the Dark Theme Rule below. Every other name is Paperclip's: the shell's colours are the `.app-layout` scope of `components/paperclip/theme.css`, the portal colours its `:root`; the stage tones and the four Paperclip shadows are Tailwind's; an Agent face's colour is the second stop in `lib/agent-look.ts`. `tests/design-values.test.mjs` fails when any of them differs, and when a stylesheet under `app/` writes a colour, shadow, radius, font size, family or weight that is not a token; `tests/design-components.spec.ts` reads each component below from the drawn page. HTML the server writes itself, outside the app's stylesheets (the Engine dashboard's refusal page and its way back), reads these values from `lib/design-tokens.mjs` through `lib/design-css.mjs`; after a change to this front matter, `node scripts/design-tokens.mjs write` writes that file again, and `tests/design-values.test.mjs` fails until it does. That file holds this front matter only: a screen's part (see Parts) is read from its own file, and a change to it never rewrites this one.

### Primary

- **Graphite** (`primary`, with `primary-foreground` Near White): the primary button, the checkbox accent, the navigation progress bar and the acceptance meter. It is near-black, not a hue: emphasis comes from contrast, not colour.

### Neutral

- **Shell canvas** (`canvas`): the page behind everything in the shell. **Surface** (`surface`): white cards, panels and board cards that sit on it. **Ink** (`ink`): the shell's foreground token, painted as the text on cards and panels (`card-foreground`), as the 80% mix of navigation links and as the fill of the toolbar primary button; running text that sits directly on the canvas inherits the root's near-black (`portal-ink`) from the body, because the shell scope redefines the token but nothing applies it to the canvas itself. **Muted Ink** (`muted-ink`): secondary text, captions, column titles and placeholders. **Hairline** (`hairline`): every 1px border and divider. **Muted Fill** (`muted-fill`) and **Hover Fill** (`hover-fill`): table headers, avatars, chip backgrounds and hover states.
- **Sidebar Hover** (`sidebar-hover`) with its ink (`sidebar-hover-ink`): the hover, pressed and active state of a navigation item. The rail itself paints `--primary-sidebar-background`, which is declared once on `:root` as a 50% mix of `--border` over `--background` (srgb). Because it is declared on `:root`, the mix is resolved there from the root values (`oklch(0.922 0 0)` over `oklch(1 0 0)`, rendered `#f2f2f2`) and the inherited result is used unchanged inside `.app-layout`; the shell's own Hairline (`#dedede`) and Canvas (`#fafafa`) do not feed into it; the scope's `sidebar-grey` token is defined but the rail does not use it.
- **Portal scope** (`portal-surface`, `portal-ink`, `portal-muted-ink`, `portal-muted-fill`, `portal-hairline`): the same roles in the root tokens, for dialogs, drawers, menus and the standalone sign-in and no-company panels.
- **Focus Ring** (`focus-ring`): focus outline and the 3px halo around focused controls. **Scrollbar Thumb** (`scrollbar-thumb`): the 8px scrollbar.
- **Alarm Red** (`destructive`): destructive buttons, error notices and rejection reasons, on a 10% tint of itself (`.work-error`).

### Secondary

- **Agent face colours** (`agent-indigo`, `agent-violet`, `agent-sky`, `agent-teal`, `agent-jade`, `agent-rose`, `agent-dusk`, `agent-slate`; ADR 0027, #697): the eight fixed colours an Agent's face, the orb, is drawn in, each a gradient of four stops light to deep (`lib/agent-look.ts`, from `design-reference-orb/`); the token is its second stop. None is orange, which means "waiting on you", and each one's lightest stop keeps the white eyes at 3.4:1 or more. They colour Agents' faces only, never a message or a chip. The legacy role agents' pastel role colours went before them (spec #695 removed the agents): what they wrote shows its writer's first letter, as a person's does, and a Card's mode chip is ink.
- **Board stage tones** (`stage-amber`, `stage-blue`, `stage-violet`, `stage-green`): Paperclip's neutral, amber, blue, violet and green column recipes, mapped onto the company's nine stages in order (neutral, amber, blue, violet, violet, green, blue, green, neutral). The frontmatter lists each hue's text tone (Tailwind 4.3.3 palette, `-700`); the column body uses the same hue at 45% of its `-50` tint with a `-500` ring at 15% (`components/paperclip/KanbanBoard.tsx:11-22`).
- Label colours on cards are data chosen by each company in settings, not design tokens.

### Named Rules

**The Neutral Canvas Rule.** Chrome is grey. A hue appears only as a board-stage tone, a role identity, a user-chosen label colour or the destructive red of an error or destructive action; never as decoration or as a brand accent.

**The Two Scopes Rule.** Shell surfaces use the Coordinator tokens; anything rendered in a portal uses the root tokens, exactly as upstream does. Do not copy a shell colour into a portal or the reverse.

**The Dark Theme Rule (#186, ADR 0070).** gtmworks has one theme, dark, for everyone and every page, signed in or not; there is no light theme and no switch, and `color-scheme: dark` is set on `:root`. The approved #185 prototype supplies the shell: canvas `oklch(0.185 0 0)`, ink `oklch(0.96 0 0)`, cards `oklch(0.235 0 0)`, sidebar `oklch(0.215 0 0)`, muted/accent `oklch(0.29 0 0)` and muted ink `oklch(0.74 0 0)`. Portals use the prototype's `0.235` surface and `0.985` ink. A copied Paperclip component's `dark:` utilities always apply. An Agent's face keeps its colours; its glow carries the light, its rim is a bright hairline and a coloured pool sits under it instead of a shadow (`--gw-glow-k`, `--gw-rim-k`, `--gw-sh-l`, `--gw-sh-d` in `app/tokens.css`). The chart token `gw-chart` is the #3707 prototype's indigo (`agent-indigo`), for the bars of Settings › Usage's Insights and of Numbers' charts (#4201); other bars use foreground.

## Typography

**Sans Font:** The shell and Conversation share the bundled Inter variable face from the approved layout, then the bundled IBM Plex Sans Arabic (400, 500 and 700, limited to Arabic ranges) for Arabic text; the system font stack handles other scripts.
**Mono Font:** Paper Mono (variable, bundled) for identifiers and English navigation group labels.

**Character:** a quiet, dense product voice: small sizes (12 to 14px), a single semibold weight for emphasis and tight tracking only on the big numbers and the page title. Both font licences ship beside the copied fonts.

### Hierarchy

- **Page title** (600, 24px / 32px, tracking -0.025em; 20px / 28px below 768px): one per screen, `h1`.
- **Section title** (600, 16px / 24px): panel and group headings, `h2`.
- **Subsection title** (500, 14px): `h3`, including card-detail section headings.
- **Body** (400, 14px / 1.5): all running text and form fields.
- **Navigation item** (`nav-item`: the reference's face, 400, 13px / 1.5, a 28px row at the compact density, #3701): the side panel's links (`.sb-item`). **Navigation group label** (`nav-group-label`: the same face, 600, 12px / 1.6, `gw-text-3`): the side panel's group names (`.sb-label`). The copied `SidebarSection` and its mono, uppercase heading are no longer drawn.
- **Column title** (`column-title`: the reference's face, 600, 13px / 18px since the new layout (#3705), `gw-text-1`; "Waiting on you" in `gw-wait-text`): board column headers (`.col__name`).
- **Caption** (400, 12px): dates, channels, helper lines and chips. **Identifier** (Paper Mono, 12px / 16px): card ids.
- **Stat figure** (600, 30px / 36px, tracking -0.025em; 24px below 768px): the four Home work figures. A figure that is unavailable drops to 20px (18px below 768px) in muted ink; the acceptance meter's figure is 36px.
- **Brand** (600, 20px, tracking -1px): the wordmark. **Micro** (400, 11px): the author chip on a card conversation.

### Named Rules

**The Digits Rule.** The interface writes Western digits.

**The Mono Is For Identifiers Rule.** Paper Mono marks ids and navigation group labels, never body copy.

## Layout

A fixed shell: a 240px sidebar (a slide-in sheet below 768px, on the inline-start side in either direction), a 60px top bar carrying the breadcrumb, and a scrolling content area padded 24px (16px with 80px at the bottom on phones, which clears the mobile bottom bar). The page itself never scrolls; the shell does. Spacing is Tailwind's 4px unit (`spacing.unit`); the main steps are 4, 8, 12, 16 and 24, with a few smaller gaps between them (2, 3, 6 and 10px).

Work screens use fixed-width board columns (260px) that scroll sideways, a 7-column calendar grid (700px minimum), and a card detail page split into a main column and a 320px properties column that stacks on phones. Home is a grid of four role tiles, four stat tiles and three charts: the role tiles are four columns on desktop, two at 1100px and below and one below 768px; the stat tiles stay four until 767px and then two; the charts are three columns, one at 1100px and below. Tables keep a 650px minimum width on phones and scroll inside their panel, except Settings › Usage's, whose few figures stand beside each Agent's name on a narrow panel with its Company under the name, so none needs a sideways scroll (#3284). The Team table's names column and its header corner stay at the table's starting edge while it scrolls, opaque on the panel's surface, with a hairline at their edge only while scrolled; the column takes at most a third of the panel and cuts a long name with an ellipsis (#1457).

The layout reads left to right (ADR 0070), while authored titles and names keep automatic direction. Touch targets are at least 44px on mobile (`spacing.touch-target`).

### Named Rules

**The Logical Axis Rule.** Prefer inline-start and inline-end properties to left and right: the page is left to right, but a block of authored content may be right to left, and logical properties keep it right. Physical coordinates stay only where they are a centring idiom or the page's own edge: the copied dialog centres with `left: 50%` and a -50% translate (`components/paperclip/ui/dialog.tsx`), and the native select places its caret on the right (`components/paperclip/theme.css`). No rule is written for a right-to-left page. A screen's own part keeps the exceptions of that screen (the Plan board's map is in `addons/plan-board/DESIGN.md`).

## Elevation & Depth

Flat by default. Depth comes from tonal layering (white surface on an off-white canvas) and a 1px hairline border, not from shadow. Shadows are reserved for state or true overlay.

### Shadow Vocabulary

The front matter's `shadows` section holds every shadow token, each a value the code carries (#808). The copied Paperclip components draw Tailwind's four; the screens ported from the approved reference draw the `gw-` tokens of `app/tokens.css`, which are lighter rings in the dark theme (`-dark`).

- **Hint** (`hint`, Tailwind's `shadow-xs`): outline buttons and text inputs (`components/paperclip/ui/button.tsx`, `input.tsx`).
- **Card hover** (`card-hover`, `shadow-sm`): the live board card on hover (`KanbanCard`, `components/paperclip/KanbanBoard.tsx`, `hover:shadow-sm`). The stylesheet's own board-card hover (`app/globals.css`, `.card:hover`, `0 1px 3px #0002`) sits under it in the utilities layer and is a raw value on the exceptions list of `tests/design-values.test.mjs`.
- **Lift** (`lift`, `shadow-md`): an interactive Paperclip card on hover.
- **Overlay** (`overlay`, `shadow-lg`, over a `bg-black/50` scrim): the copied Paperclip dialog.
- **Card** (`gw-shadow-card`): the reference's resting cards: an Agent's card, a reply card, the board's cards (`--b-shadow-card`) and the All conversations search.
- **Pill** (`gw-shadow-pill`): the toast and the floating pill over the chat.
- **Composer** (`gw-shadow-composer`): the chat's composer.
- **Popover** (`gw-shadow-popover`): menus, the settings save bar and tips, and a board card on hover over a hairline ring.
- **Modal** (`gw-shadow-modal`): the reference's dialogs (`.gw.modal`, the file preview, the look window), the narrow-screen drawer and a board card while it is dragged.
- **Bubble ring** (`gw-bubble-ring`): the hairline inside an Agent's message bubble and a log note.
- **Block ring** (`gw-block-ring`): the hairline inside a reply's table, code or terminal frame (#1474; `design-reference-conversation/5-reading-a-reply.html`, `.mdblock`).
- **Secondary button ring** (`gw-btn2-shadow`): the ring of a secondary pill beside a solid one, Steer beside Send (#1499).
- **Control ring** (`gw-ring-control`): the 1px ring of a list tool, Filter and the order on All conversations (#1495).
- **Hairline ring** (`gw-ring-hairline`): the 0.5px ring of a filter chip and of a filter's empty result on All conversations (#1495).
- **Strong ring** (`gw-ring-strong`): the 1px ring, in the strongest border, of the person's own reaction and of the reaction pressed in the picker (#1492).
- **Focus** (`outline: 2px solid var(--ring); outline-offset: 2px` on `:focus-visible`; the copied `Button` and `Input` replace the outline with a 3px ring at 50% of the ring colour, `focus-visible:ring-ring/50`; the destructive `Button` variant instead uses a 3px ring at 20% of the destructive colour, `focus-visible:ring-destructive/20`): never removed. The root also defines a 3px halo at 20% of the ring colour (`--focus-ring-halo`, `components/paperclip/theme.css`); the copied controls do not apply it.

The reference's hairline rings (`var(--gw-border-2) 0 0 0 0.5px inset` and the like) are written in place with a colour token; they are on the exceptions list until they become tokens.

### Named Rules

**The Flat-By-Default Rule.** A surface is flat at rest. A shadow answers a state (hover, pickup, overlay), with one standing exception: the copied outline button and text input carry the Hint shadow at rest.

## Shapes

One radius knob, `--radius: 0.5rem` (8px), drives a multiplicative ladder: `sm` 0.6, `md` 0.8, `lg` 1.0, `xl` 1.4, `2xl` 1.8, `3xl` 2.2 and `4xl` 2.6 times the knob. Retune the whole corner language by editing the knob alone (`components/paperclip/theme.css`, comment above the ladder).

- **Panels and Paperclip cards:** `lg` (8px). The reference's board cards take `gw-r-md` (12px), its navigation items `gw-r-sm` (8px) and its dialogs `gw-r-lg` (16px).
- **Buttons, inputs, selects, table-adjacent controls and column bodies:** `md` (6.4px).
- **Chips, calendar entries and bar tracks:** `sm` (4.8px).
- **Avatars, dots, label bars and badges:** fully round. An Agent's face takes its own shape: a circle, a squircle or a soft blob.
- Borders are 1px hairlines. A board column body is a tinted rounded area with an inset ring, not a bordered box.

## Components

### Buttons

- **Shape:** `md` radius (6.4px), 36px minimum height (a multi-line label grows it; `spacing.control`), 7px 12px padding, 14px medium text.
- **Default:** canvas fill, hairline border, text inherited from its parent (ink inside cards and panels); hover fills with hover fill. **Toolbar primary** (Kanban's New task in the Work page's head, `.bt-new` in `app/kanban-look.css`, #3705): `gw-primary` fill, `gw-on-primary` text, the layout's small corner (`gw-r-xs`), 28px high (44px on a touch screen below 768px), 10px inline padding, the reference's face at 13px semibold.
- **Paperclip `Button`** (the copied component, `data-slot="button"`): variants default, cta, destructive, outline, secondary, ghost and link, sizes xs to lg and icon; used for the shell's controls.
- **Disabled:** 50% opacity, default cursor.

### Inputs / Fields

- **Style:** transparent fill, 1px `input` border, `md` radius, 36px minimum height (`spacing.control`), 6px 12px padding; a text area has a 96px minimum height and the card caption field grows with its text and keeps its line breaks.
- **Focus:** the 2px ring outline; Paperclip's `Input` replaces it with a ring-coloured border and a 3px ring at 50%. **Placeholder:** muted ink at full opacity (contrast reasons recorded in the stylesheet). **Autofill:** repainted in the app's own muted fill so it never goes blue.
- **Error:** destructive border and a 20% destructive ring on `aria-invalid`.

### Navigation

- **Side panel's width** (#4436; `app/shell/frame.css`, `app/panel-edge.tsx`): `gw-panel-wide-w` (300px) from a 1280px window up and `gw-panel-w` (248px) below. Its edge, a named separator, drags it from 248px to `gw-panel-most-w` (420px), moves it 8px with an arrow key (32px with Shift) and to an end with Home and End; a double-click returns it. The width is kept on the device and drawn by the server, so a reload does not move it. A narrower window shows the panel narrower than it was dragged, never under 248px, so the chat keeps 320px. The Agent's details beside a chat take what is left between `gw-details-least-w` (264px) and `gw-details-w` (320px), so at 1440px the chat keeps its 720px column. On a phone the panel is a drawer, the smaller of `gw-drawer-w` (344px) and 88% of the screen.
- **What stands at the end of a page is dragged too** (#5146; `app/panel-edge.tsx`, `lib/panel-cookies.ts`): the same edge, with the same look, keys and double-click, at the panel's start, so it grows as the edge goes left. The Agent's details go from `gw-details-least-w` (264px) to `gw-details-most-w` (480px) and leave the chat 320px. A whiteboard or a made page beside the chat takes three parts of five until it is dragged, with at least `gw-beside-least-w` (360px) for it and for the chat; a board keeps its zoom and what is in its middle. Lead's dock goes from `gw-dock-least-w` (320px) to `gw-dock-most-w` (640px), 360px (`gw-dock-w`) until dragged, over the page, which does not move. Each keeps its own width on the device. Where a panel covers the chat, and on a phone, it has no edge.
- **Work's list** (#5147; `app/work-list.tsx`, `app/shell/frame.css`): the pointer resting 400ms on the rail's Work opens a 260px menu beside the rail, level with Work: Plan, Kanban and Whiteboards, then under a line up to five boards the person opened last, Plan boards and whiteboards together, each with its kind's icon and its name on one line, cut with an ellipsis, the whole name in its tooltip. The places show at once and never move as the boards arrive. It covers neither Work nor its number, takes no focus by itself, and closes on leaving, a press, Escape and scrolling; the right arrow on Work opens it for the keyboard. A touch screen has none.
- **The top bar's room** (#5111; `app/shell/frame.css`): the search box is never narrower than its words and its key. A long name on the main Agent's button gives way first, cut with an ellipsis, the whole name in its tooltip and in the button's accessible name.
- **The Agent's details, shown and hidden** (#4548; `app/shell-top.tsx`, `app/details-panel.tsx`): one button, the last in the top bar, 16px from its end, on every chat whose Agent has details and on no other page. It mirrors the button that folds the side panel: 28px, the same icon turned round, lit while the panel is open, and the same press on the same point hides it and brings it back. The face of the Agent whose chat is open, marked as the current one in the strip, does the same, and so does the chat's title; any other face opens that Agent's card. From 1024px up the panel stands beside the chat and has no X; from 768px to 1023px it covers the chat and closes with its X, Escape or a press outside. A phone has no top bar: the button is the last in the chat's head, and the panel keeps its X, 44px each. The panel's own head holds the Agent's settings, its page and, for a writer where the chat gives no other way, a new private chat.
- **Side panel's Agents** (#4436; `app/shell/agents.css`, `app/sidebar-chats.tsx`): an Agent is one 28px line (44px on a phone): its face at 20px (24px on a phone), its name, and `Main` where it is so. Its state is the mark on the face, the tooltip and the accessible name, never a line of its own. The pen shows under the pointer and the focus, and always on a touch screen. `New agent` is the head's +, for the Owner. The head's chevron turns the names into one line of faces, 24px, and back; a phone starts with the faces, 40px with the name under each, in a line that swipes, and each of a computer and a phone keeps the person's choice. Of more than 8 Agents 6 show, with every one that waits, works or has something new and the 3 whose chats the person used last (#5248), then the number more; which ones show holds still while the pointer or the keyboard is on the list.
- **Side panel's heads:** Agents, Projects and Conversations have one 28px head (44px on a phone) with no air under it. With no project, Projects is its head and its +. On a phone `Leave a note` is an icon button beside Settings in the drawer's foot, 44px.
- **Sidebar:** the reference's (`app/shell.css`), on `gw-bg-sidebar`; where no Company is chosen it is `gw-sidebar-w` wide (264px below 1280px, 248px below 1024px); items are 13px, 28px high at the compact density and 32px at the comfortable one (44px on a touch screen; #3701, the layout's `--gw-row`), `gw-r-sm` radius, 0 8px padding, `gw-text-1`; hover fills with `gw-bg-hover`. Group labels are 12px, 600, in `gw-text-3`.
- **Conversations list** (#4434; `app/shell/rows.css`, `app/conversation-row.tsx`): it opens by status, in this order: Waiting on you, Pinned, Finished, Working, Recent (the last 7 days), Older, Snoozed; every other grouping keeps Pinned on top. A group's head is a 28px button (44px on a phone) with its name, its count and a chevron that folds it; Older and Snoozed start folded, and Recent and Older show five rows, then ten more a press of Show more.
- **Conversation row:** two lines, 44px high (56px on a phone). The title has the first line alone, 13px, semibold while something in it is unread. The second, 12px in `gw-text-3`, is the Agent's own still face at 16px (18px on a phone), with no state dot and silent for a screen reader, 6px before its name; then how it stands, whole, while the name gives way with an ellipsis. Standing is an icon and a word (Waiting on you, No reply, Finished, Working), or an icon and how long under the head that has said the word. Orange (`gw-wait-text`) is for Waiting on you only and what stands under it, `gw-accent` for Finished. **No reply** (#5385, the `alert` icon) is an unopened chat whose last answer failed: it stands under Waiting on you with its own word, since nothing goes on there until its person sends again; another person's question reads `Waiting on <name>` in `gw-text-3`. Nothing is said twice: under its Agent's head a row shows the last words in place of the face and the name. One line, the title and the standing, is a choice in the view menu.
- **Rows hold still:** while the pointer, the keyboard or an open menu is on the list its rows keep their places and only their words change; they settle when it leaves. What the person did themselves (a pin, a snooze) shows at once.
- **The whole of a row** (#4435; `app/shell/row-facts.css`, `app/conversation-card.tsx`): its whole title (14px, semibold), the Agent's still face at 20px with its name, how it stands and since when, and the Agent's last words on at most three lines. Beside a computer's panel it is a 320px card on `gw-bg-pane`, 8px from the panel and level with the row: it opens once the pointer has rested 400ms, at once for the row in keyboard focus, never covers the list or takes the pointer or the focus, and closes on leaving, a press, scrolling and Escape. On a phone the row's ⋯ opens it as a sheet over the row's acts, Done first, each at least 44px high.
- **Undo after Done and Snooze:** one toast, 6 seconds, which waits while the pointer or the focus is on it. The row goes back as it was, its pin and unread mark included. An act whose answer was lost says so and offers no Undo. Another person's row has no Done.
- **Phone's menu button:** the number waiting in `gw-wait-text`, else an 8px `gw-accent` dot while something finished is unopened; its name says the same in words.
- **Chat tabs** (#5035, #5171; `app/shell/chat-tabs.css`, `app/chat-tabs.tsx`): on a computer (from 768px) a strip `gw-tabs-h` (36px) high stands above the head of every page, with a tab for each chat, private, Team or new, and each Plan board, Kanban board and whiteboard the person opened. Agents, Inbox, Numbers, Settings and the lists of boards have no tab of their own: the strip stands above them with none marked, and is not drawn there while no tab is open. A phone, a narrower window, Lead's dock, a Guest's page and a public board have none. It keeps its height from the page's first frame while its tabs and their names are read, so nothing under it moves, and Lead's dock and an Agent's details start under it. A tab is 28px high and as wide as its title, up to `gw-tab-most-w` (200px), then cut with an ellipsis, the whole title in its tooltip: the Agent's still face at 16px, the title at 13px, how the chat stands as the Conversation row's own icon in the row's colours with its word for a screen reader, and an ×, shown on the open tab and under the pointer or the focus. A board's tab has its kind's icon at 16px in the face's place, the one Work's list has for it, `calendar` for a Plan board, `board` for a Kanban board and `branch` for a whiteboard, with the kind said to a screen reader after the name; until its name is read it goes by its kind. The open tab is filled with `gw-bg-active`, any other under the pointer with `gw-bg-hover`. More tabs than fit scroll sideways with no scroll bar, the open one kept in view, while the + and the ⋯ stay at the strip's end. A tab carried by the mouse shows a 2px `gw-focus` line where it would go. The ⋯ holds the open tab's acts, and a right-click on any tab the same ones for that tab.
- **Two pages** (#5172, [ADR 0094](docs/adr/0094-two-pages-stand-beside-each-other-the-second-in-a-frame.md); `app/shell/beside.css`, `app/beside.tsx`, `lib/beside.mjs`): a chat or a board opens beside the page that is open, on a computer with 1100px for the two; a phone has none of it. Each side is at least 360px wide and laid out for its own width, as a page in a window that narrow is. A head `gw-tabs-h` (36px) high stands over each, under the strip of tabs: the Agent's face or the board's icon at 16px, the name at 13px cut with an ellipsis, then Swap, Open alone and Close, each 28px. The side in use has its name in `gw-text-1` and medium, the other's is `gw-text-3`. The edge between them is the panels' own (#5146). A row or a tab carried over the pages marks the half it would take: `gw-focus` at 14% with a 2px `gw-focus` line inside it, and in its middle a `gw-bg-pop` label that says what the drop does ("Open on the right", "Open here instead of …", "Swap the two sides"); where the drop changes nothing, a 1px `gw-line-2` line alone. When the two need the room the Agents' strip steps aside, then the side panel gives way down to `gw-panel-w` (248px). An Agent's details cover the chat in its own side. The other of the two on the strip of tabs has a 1px `gw-line-2` line. A page that could not be loaded says so in its side, with Try again.
- **Mobile:** a bottom bar (Home, Work, New card when permitted, Agents, Inbox) that slides away on scroll down and back on scroll up, and the sidebar as a sheet.
- **Breadcrumb:** in the top bar, Work › card title and company › Settings › page; the last crumb truncates. The Settings dialog carries its own in its bar (#612): Settings › group › page, the group left out for a page named as its group (Company, Agents) and on a phone, where only Settings and the page show.
- **Tabs:** pill links on a transparent row; the active one takes `accent`.

### A link in running text

- **A web link in an Agent's reply** (#5479; `app/conversation/reply.css`), wherever a reply or a Markdown file is drawn: underlined at rest, as a phone has no hover, in `gw-text-1` with a 1px line in `gw-text-3`, 3px under the words, so the line keeps at least 3:1 on what is behind it. A hover brings the line to `gw-text-1`; the keyboard's focus is the shell's ring.

### Cites

Words a person selects in an Agent's reply and answers (#5034; `app/conversation/cites.css`), the same in a private Conversation and in a Team chat:

- **The bar:** `Cite` with its quote icon, in a popover (`gw-bg-pane`, `gw-r-md`, `gw-shadow-popover`), 8px over the selected words and centred on them; under them where there is no room, and 28px under them on a touch screen, whose own menu is over them. Its button is 28px high, 44px on a touch screen. Too long a selection shows it off with one line beside it saying why. Tab leads to it from the words; Escape closes it and leaves the words selected.
- **The tile:** in the message box, above the words, first in the row of what the message carries, in the attachments' own tile: the quote on one line and the comment under it. A press opens the comment in the strip over the box, where a file's preview opens: the quote (120px at most, then it scrolls), the field, then Remove cite, Cancel and Save.
- **The card:** over the sent message's bubble, on the message's own side, one under the other: `gw-bg-subtle`, `gw-r-md`, the quote in `gw-text-2` on three lines at most, the comment whole under it in `gw-text-1`. A press goes to the words, which stand on `gw-accent` for 2.4 seconds; a reply that is gone or changed is said in one line under the card.
- **A message opened from the search box** (#5082; `app/conversation/arrive.tsx`): gone to and lit the same way, the words searched for on `gw-accent` and the message outlined, for the same 2.4 seconds. While it is looked for one line over the message box says so; one that is gone is said in a toast.

### The boards a message carries

A board open beside a chat, and the Tasks and nodes of it a person puts into a message (#5173; `app/conversation/box-menus.css`), the same in a private Conversation and in a Team chat:

- **The chip in the box:** above the words, in the box's own chip: the board's kind as an icon, `Sees` in `gw-text-3`, the board's name, and an x that takes it off. Off, there is no chip, and the + menu puts it back. Where nothing may be said of the board there is no chip either.
- **A Plan board the Agent is not on:** the same place, never `Sees`: the alert icon, "<Agent> is not on <board>", then `Add <Agent>` for a person who may, or who to ask, in `gw-text-3`. The chip wraps in a narrow box.
- **A Task or a node:** after the board, the Task's or the node's icon, its words and an x; five at the most, and the sixth is refused in a notice.
- **A drop:** while one is held over the box, the box is covered as for a file, and says `Add to the message` and the words. Let go there, the Task or the node is back in its place on the board; Escape, or anywhere else of the chat, changes nothing. `Add to the message` in its own menu does the same.
- **Under the sent message:** a reference chip each, as a file's, with the names they had. A press opens the board at that Task or node, or says in a notice that it is gone.
- **A long name** gives way in one line with an ellipsis, its own direction kept, the whole of it in the tooltip.

### A Team chat's message in the search box

Under "In messages", after the person's own Conversations (#5082; `app/command-search.css`): the Agent's still face, the Agent's name with "Team chat" beside it in `gw-text-3`, and under them who said it in `gw-text-2`, then the words round the match. The time stands at the row's end, the day in its place for an earlier one. The Agent's name and the words are cut with an ellipsis; "Team chat" and the time never are, and who said it takes 30% of the line at most, so a phone still shows the word found.

### Mentioning a Member in a Team chat

A Member picked from the box's "@" list (#5084; `app/conversation/mentions.tsx`, `app/shell-mentions.tsx`):

- **The list:** the box's own menu, "Members" first and the Agents after them: the person's photo or initial at 24px, as large as an Agent's face, and their name; two Members of one name each carry their username. A row is 44px on a phone.
- **In the box:** plain words, `@` and the name. A command with a mention waits with the line inside the box, whose press keeps the names and mentions nobody.
- **In a sent message:** `@` and the name in `gw-accent` at `gw-fw-semibold`, held apart in its own direction and wrapping with the words round it. The reader's own stands on `gw-accent` at 20% with `gw-r-xs` corners, and a screen reader hears "(you)" after it.
- **In the bell:** a line of the bell's own among the Plan board's groups by its time, under "All" and "Mentions": the face of who mentioned them, "Omar mentioned you in Lead's team chat" and the time, with the bell's own mark of an unread line and its press to mark it read or unread. None of the message's words. A press opens the chat at the message, lit as a message opened from the search box is.

### Answering and reacting in a Team chat

One message answered, and any message but one's own reacted to (#5083; `app/conversation/answers.tsx`, `app/conversation/team-reactions.tsx`):

- **The row under a message:** `Copy`, then `Reply`, then `React`, on a Member's message as on the Agent's; a Viewer has Copy alone, and a Member's own message no React. A message of files alone keeps its row on a phone, where there are no words to tap.
- **The tile:** in the message box, first in the row of what the message carries, in the attachments' own tile: the reply icon, who wrote the message, and its first line under the name. One at a time; its X takes it off.
- **The line over the sent message:** under the sender and over the message's cites and words, in a cite's card: the reply icon, the name in `gw-text-1` (half the line at most) and the first line in `gw-text-2`, each on one line that gives way; 28px high, 44px on a phone or a touch screen, 560px wide at most. A press goes to the message, which is outlined in `gw-accent` for 2.4 seconds; one that is gone is said in one line under it, and the line stays.
- **The reactions:** under the words and files and over the row: a chip for each of the six that was put, its icon, its word and how many put it, the reader's own with the stronger ring, then the Agent's own chip with its face. Who put one is a line in a popover (`gw-bg-pane`, `gw-shadow-popover`, 360px and the message's width at most) over the chips, or under them near the top of the chat, while the pointer or the keyboard is on the chip, or once it is pressed. Chips are pressed over 44px on a touch screen. The picker is the private Conversation's.

### Panels / Containers

- **Panel:** `surface` fill, 1px hairline, `lg` radius, 24px padding (16px for the Home role tiles). Title 16px semibold, body in muted ink.
- **Table:** full-width panel, header cells on `muted-fill` with muted-ink 500 text, 10px 12px cell padding, row hover on `accent`.

### Switch

The product's one on/off switch (#3160), drawn once by `app/switch.css` and used by Settings (the overlay and the Team dialog), an Agent's details and its card, the Apps sheet and the Skills page. A page may widen the tap area around it; it never restyles the track or the thumb.

- **Track:** 32 by 20px, `gw-r-full` radius, 2px padding, `gw-border-1` fill; 16px round thumb, white with the small shadow beside it. Checked fills `gw-primary`, the thumb follows `gw-on-primary`.
- **Travel:** the thumb moves the way the language reads, `gw-switch-travel` (12px) to the inline end, on `gw-ease-spring` in `gw-switch-dur` (320ms); the track's colour fades on `gw-dur-fast`. A switch that cannot be used is at 55% and does not take the pointer; one that waits is at 60%. Under reduced motion neither moves.

### Section boxes

A part of a Settings section or of an Agent's page tab is one box (#3805, #3806, `design-reference-layout`: `.ag-sec`), drawn once in `app/settings.css` for both: `--gw-bg-raise` with a 1px `--gw-line-1` edge, `--gw-r-sm` corners, 12px by 16px inside (12px on a phone), 12px apart. Its name is on top, inside the box, 13px semibold; its rows, fields and tables sit on the box and never on a second card. A Settings section's boxes are at most 760px wide.

### Settings copy

Settings shows names and controls, not a manual above each one (#614, spec #610). This is how Settings applies "Minimal and self-evident".

- **Headings:** a page or a section has its name and nothing under it: no subtitle, no banner, no hint paragraph. One short muted fact may sit beside a page's name when it is new information, such as Recurring tasks' "2 on out of 2 · across 2 agents".
- **Rows:** the name and its control face one another. A row carries at most one short grey line, and only for new information: the current state, a value, a consequence (Connected, In use, "Follows the default · gpt-5.5"). A line that explains what the setting is, or how it works, is help.
- **Lists:** what every row of a list would say is said once above it, or only on the row where it differs. A row shows its name, its state and the action people come for; the rest waits in the row, which opens in place by its own button (`app/row-opener.tsx`, #4465), and stays drawn while it is closed so an edit is kept. What went wrong is never left inside a closed row: an error that arrives there opens it.
- **Help:** a longer explanation goes behind an "i" after the name it explains, drawn at 24px and pressed over 44px on a touch screen, (`InfoTip`, `app/settings-info.tsx`; `Head`'s and `Label`'s `info`). A mouse resting on it or on its text, the keyboard landing on it, or a tap shows it in a small popover that stays inside the window's 16px gutter; moving away, a press outside, a second press or Escape hides it, and that Escape does not close Settings. Its button is named "More about <name>" and says whether it is open; its text stays in the page while hidden, so a field may still name it in `aria-describedby`. It never holds the only way to do something: a link it explains (Talk to an Agent) stays on the page.
- **Not help:** what changes what a person can do stays visible: read-only notices, "Only the Administrator…" lines, waiting and failure states, live results, errors, a warning before something leaves the install (Microsoft's voice sample), and a limit a command depends on (a restore needs an empty install).
- **Advanced:** controls few people change are kept under "Advanced" (`Advanced`, a native disclosure), closed when the page opens. On an Agent's page that group is "More", as the page's own Advanced settings tab is its one "Advanced" (#1211).
- **An Agent's Advanced settings (#1211):** each row is one Engine setting as Hermes describes it, so its description, Hermes's own words in English and left to right, is the row's grey line and not help; a held key's reason and "can't edit yet" are notices beside it, and its choices wait behind a disclosure. A text, number, yes/no or choice row is changed in place at the row's end (#1212): a field saved on Enter or leaving it, a switch, or a select of Hermes's choices; the row says "Saving" under it while the Engine writes, then shows the value the Engine kept, and a refusal or a change the Engine did not keep is the row's red line under the control.

### Board

- **Column:** the board column (`app/board.css`; 256px wide on `gw-bg-list` with a `gw-line-1` border in the new layout, `app/kanban-look.css`, #3705); a column header (`column-title`, count at the inline end, tabular figures) over the column's cards. An empty column says so in muted caption text and keeps its Add card action.
- **Card:** the board card (`.kcard`), in the new layout's task tile since #3705 (`app/kanban-look.css`): `gw-bg-card`, `gw-r-sm` radius, 8px 8px 8px 10px padding, a `gw-line-1` border and no shadow at rest (a stronger border on hover, Modal while dragged), a pointer cursor, label bars (24 by 4px, fully round) above the title, then channel and date, mode chip, checklist progress and assignee avatars at the inline end. Titles clamp to two lines.
- **Dragging:** Paperclip's pointer sensor and overlay, with localized announcements.

### Chips, Avatars and Stats

- **Mode chip:** 1px border, `sm` radius, 1px 8px padding, 12px text and an 8px dot in the assigned role's colour. **Author chip:** muted 11px text with a role dot.
- **Avatar:** people keep a 24px circle on `muted-fill` with the first letter of their name. A Company's Agent wears its face, the approved orb (`design-reference-orb/`, decision 0067, ADR 0027): one component, `components/agent-face.tsx`, draws it in the Agent's own look, the shape, colour and temperament kept on the Agent (`public.agent_looks`), asked for by the Agent's id from the Company's looks read once per page; it never changes unless the Administrator changes it, in its look window (`app/agent-look-window.tsx`, `agent-look.html`), opened from the pencil on the details' face, "Change its look" on a made Agent's card and the Look row in Settings, where every press saves at once and a save that fails goes back with a toast. Sizes: the side panel 20px (24px on a phone, and as a line of faces 24px and on a phone 40px), the chat head 32px, an empty chat 96px, the @ list 24px, the reply being worked on 24px, past replies 20px, the board 18 to 22px, the details head 72px with a 12px dot; elsewhere as before. Its expression follows its state (idle, listening, thinking, working, waiting on a usage limit, done, waiting, stuck, asleep), and the state dot beside it keeps one look per state; waiting on a usage limit (#3194) is awake and still, its core low and nothing turning, with a muted ink dot. The face is hidden from assistive technology: the Agent's name and its state in words beside it say who and how.
- **Stat:** the figure (30px semibold) above its 14px muted label; an unavailable figure is shown at 20px in muted ink.

### Dialog

- The reference's dialog (`.gw.modal`, `app/shell.css`): the copied Radix dialog carrying the gw tokens, `gw-bg-chrome` fill, `gw-text-1` text, `gw-r-lg` radius, no padding of its own (its head, body and foot pad themselves), `gw-shadow-modal` over the copied dialog's 50% black scrim. The card-detail route renders its form as a page (`section.modal.card-detail`), with a 44px close link at the inline end of the heading.

### Motion

The type, the rows and the motion are the layout design's (#3701, `design-reference-layout/system/tokens.css` and `motion.css`), written into `app/tokens.css` and, through `node scripts/plan-board-tokens.mjs write`, into the Plan board's `pb-` tokens (`--pb-dur-fast`, `--pb-row`, `--pb-bg-chrome`…), so the board and every other page sit in one frame and move alike. The type scale is 11, 12, 13, 14, 16 and 20px (`gw-fs-2xs` to `gw-fs-xl`), every size on a 4px grid of line heights. A row is `gw-row` (28px) on a computer in the compact density, `gw-row-lg` (32px) in the comfortable one, and `gw-row-touch` (44px) on a phone, where every target is 44px; the density is the person's choice in Settings › Your account, compact by default on a computer and comfortable on a phone, kept per browser (`gw-density`) and set on `<html data-density>`. The frame's sizes are `gw-rail-w` (64px), `gw-top-h` (40px), `gw-panel-w` (248px), `gw-head-h` (44px, every page's head), `gw-dock-w` (360px, Lead's dock), `gw-peek-w` (600px, a side peek) and `gw-tabbar-h` (56px, the phone's tab bar). Orange (`gw-wait`) means "waiting on you" and nothing else.

What moves animates `transform` and `opacity` only, and under reduced motion it fades instead of travelling. The screens move on these tokens, set on `.gw` in `app/tokens.css` (the switch's own `gw-switch-dur` is apart, above). The durations: `--gw-dur-fast` 120ms for hover, press and colour, `--gw-dur` 180ms for panes, menus and fades, and `--gw-dur-slow` 260ms for what rises into view (a dialog, the dock); what leaves takes `--gw-dur-fast-out` 80ms, `--gw-dur-out` 120ms or `--gw-dur-slow-out` 170ms, and a list's rows arrive `--gw-stagger` (30ms) apart. Three are curves: `--gw-ease-out` `cubic-bezier(0.16, 1, 0.3, 1)` for what arrives, `--gw-ease-in` `cubic-bezier(0.4, 0, 1, 1)` for what leaves, and `--gw-ease-spring` `cubic-bezier(0.34, 1.45, 0.64, 1)` for a small overshoot. These screens are the shell (sidebar, drawer and frame), the Conversation and its details panel, the settings overlay, first run, the dialog (the ready-made gallery), the board, the toast, and the Activity log and Numbers pages. The reference's shared keyframes are written once in `app/shell.css`, as `gw-fade-in`, `gw-rise`, `gw-breathe` and `gw-modal-out`. Each part's match with the reference was checked once, when it was delivered (`design/DELIVERY.md`); no standing test compares with the reference (#271). `tests/motion-table.mjs` lists every part that moves. `tests/components/motion.test.tsx` draws each one inside the app's stylesheets and checks that it moves and that it stops under reduced motion, `tests/design-values.test.mjs` holds each of its motion tokens to the front matter's `motion` entries, and `tests/motion-tokens.test.mjs` keeps each keyframe written once.

**The Listed Transition Rule.** A transition names the properties it moves. No stylesheet under `app/` gives a part `transition: all`, a `transition` shorthand with no property, or `transition-property: all`, and our own components do not use Tailwind's `transition-all`; `transition: none` is allowed. A broad transition would fade whatever a later rule changes on every part it reaches under `.gw`. The scoped Paperclip copies in `components/paperclip/` keep their upstream classes (the sidebar section caret's `transition-all`). `tests/motion-tokens.test.mjs` holds the rule (#566).

Paperclip's own motion stays on the screens the reference does not have. The work list and calendar, the older section pages and the global button and card fallbacks in `app/globals.css` use its 160ms. Its tokens in `components/paperclip/theme.css` also hold 80ms, 240ms, 360ms and 520ms: the mobile bar enters in 360ms on an ease-out-expo curve and leaves in 240ms on a standard ease. The sign-in screen's ASCII animation (`components/paperclip/AsciiArtAnimation.tsx`) runs continuously and shows a static frame under reduced motion. The reference's values are the front matter's `motion` entries; Paperclip's stay in `components/paperclip/theme.css`.

An Agent's face lives by itself from 24px (`components/face-life.ts`, one module for the page; `app/face.css`): it breathes as its temperament does, it blinks and glances, its eyes and highlight lean toward the pointer (never for a touch), a pressed face hops and the same Agent's face on the page the press opened hops once too, and its states and moments play as short Web Animations. Only transform and opacity move. A face drawn under 24px (the side panel's, made at 24px and shown at 20px, is not), off screen or in a hidden tab moves nothing. While a page a person pressed for is on its way the faces hold still, but for a pressed one's hop, and go on as it lands. While the person's hand is at work (a key, the pointer moving, a press, a scroll) an idle face under 48px holds still where it is, its eyes on the pointer only from within 120px, and goes on within a second of the hand's rest (#5396); under a wheel's or a finger's scroll an idle large one holds still too (#5441). Its endless motion (its breath, which is a script's, and `gw-face-glow`, `gw-face-gaze`, `gw-face-swirl`, `gw-face-nudge`, `gw-dot-ping`) is left out of the measured navigation by name (`tests/navigation-measure.ts`). With 16 faces moving in the side panel, two working, on a CPU slowed four times, the page keeps 50 frames a second or more (`tests/face-frames.spec.ts`); to keep it, the colour inside the orb is held still instead of turning, the spec's first fallback, each temperament's breath is written out as keyframes of plain numbers, since keyframes that read custom properties do not run on the compositor (#697), and what faces do by themselves starts and ends together, on one beat of 400ms (#5396).

Under `prefers-reduced-motion` every transition and animation is cut to zero and runs once, and nothing scrolls smoothly (`app/globals.css`). The reference cuts them to 1ms. Scripts ask one helper, `lib/motion.ts`: `prefersReducedMotion()` picks a scroll's behaviour, and `later()` waits at most 120ms when the person wants less motion. Navigation feedback is a 3px bar at the top of the page.

## Do's and Don'ts

### Do:

- **Do** read a value from `components/paperclip/theme.css` or the copied component before inventing one; the pinned Paperclip commit is the source.
- **Do** keep chrome grey and use a hue only for stage, role, label or error meaning.
- **Do** use logical properties, so authored content in either direction reads right; add every interface string in English, in its area's file (`lib/messages/areas/<area>.en.json`). **Don't** add another interface language, a right-to-left rule or a light theme (ADR 0070).
- **Do** keep targets at 44px or more on mobile and text at WCAG AA contrast.
- **Do** put a new Paperclip-less screen (conversation, agent face, agent page) on the same tokens and radius ladder, with design freedom inside them (`PRODUCT.md`).
- **Do** record any new departure from Paperclip under "Deviations and their reasons" with its reason.
- **Do** keep a Settings row to its name, its control and at most one short line of new information; put the explanation behind its "i" (see "Settings copy").

### Don't:

- **Don't** add Paperclip's org chart, costs, budgets, terminal, AI execution or other products; only existing screens are ported.
- **Don't** add an upstream feature to manufacture parity with Paperclip.
- **Don't** introduce a brand accent colour: the identity is Paperclip's (`PRODUCT.md`, Brand Commitments).
- **Don't** hard-code a radius or colour that a token already carries.
- **Don't** load at first paint what only appears after a click or a drag; load it on demand (see "JavaScript budget").
- **Don't** explain a control with a line under it when a better name, place or shape would do (see "Minimal and self-evident").
- **Don't** present a redrawn picture as Paperclip reference evidence; reference screenshots come from the local upstream run.

## Deviations and their reasons

- **Agent faces (#188, #697):** every Company Agent wears the approved orb (`design-reference-orb/`) in the sidebar, Home, work, threads, pickers, Settings and activity, in place of Paperclip's glyphs; the generated faces of #188 and the role colours are gone, and people show their initials (the four legacy role agents went with spec #695; what they wrote shows its writer's initial, as a person's does). Pickers use the copied Paperclip menu so each option can show a face; native select options cannot render one.
- **English and dark only (ADR 0070):** the interface is English, left to right, in Paperclip's dark values; Paperclip's light values and any Arabic catalogue are not shipped. Authored titles, company/person names and other content keep automatic direction; digits retain Western order.
- **Nine stages:** retain the company's existing stage names and order. Paperclip's neutral, amber, blue, violet and green column recipes map onto these stages; no Paperclip status is added to the database.
- **Sidebar items:** retain gtmworks navigation groups, item order, the Company's Agents and recent cards. Agents' faces and member avatars identify the same Agents and people across navigation, Home and cards. The mobile bar uses Home, Work, New card (when permitted), Agents and Inbox. The company chooser uses existing memberships and routes. Search is the sidebar's own chat search. An old section's address with a newer place leads there (Activity log, Settings › Apps, Settings › Recurring tasks), and one with no place is not found (#1335); no route draws a placeholder screen, Paperclip's route-specific illustrations, search or create controls whose operations are unavailable here. No out-of-scope navigation is added.
- **Fonts:** Paperclip's bundled Inter, with Paper Mono for identifiers and navigation group labels; both font licences ship beside the copied fonts.
- **Product identity and authentication:** gtmworks wordmark and catalogue copy replace Paperclip's identity. Supabase email-link sign-in replaces its email/password inputs; its split form/animation layout remains. Its theme-toggle slot is left empty: the page is English and dark only (ADR 0070). Existing invitations and MFA stay functional.
- **Home content:** each Agent's tile with the Card it works on now, the figures (what waits on you, then Unavailable for the figures gtmworks no longer counts) and Recent cards, read from the Engine's board after the page has drawn (ADR 0030); the old board's charts left with it (#846). They use the copied neutral card and metric surfaces.
- **Work controls:** the Kanban board's own tools: search by id, title or description, the Assignee and Business line filters, Show archived, Running by Agent, Refresh, Start ready tasks, Select several tasks, New task and the column pager, with the attention strip above the columns (#2156). A Task's face carries its warning badge, priority, Business line when it has one, children's progress, Agent outside that Agent's own lane, counts and age (what is the same on every tile is not drawn: the id is in the Task's window, #4457), with an amber or red outline when it sat too long (`app/board.css`, `.kt-*`, `data-stale`). These replace column, page-size and task-filter controls whose data and operations are outside this ticket; the Board/Calendar/List switch, the month filter and the publishing date left with #2155 (ADR 0050 items 4 and 5). Card dragging uses Paperclip's pointer sensor and overlay with localized announcements.
- **Card content:** a Card opens in its window on the Engine's board (`app/board-card.tsx`, spec #831): its summary and files, and the tabs Comments, Activity and Runs. The old board's Card page, labels, checklist, approvals and versions left with it (#846).
- **Palette and motion follow the running upstream shell.** Paperclip's shell at the pinned commit applies its Coordinator workspace tokens (`ui/src/index.css`, `.coordinator-workspace`); gtmworks keeps their dark values only (ADR 0070): the `oklch(0.185 0 0)` canvas, `oklch(0.235 0 0)` cards, `oklch(0.215 0 0)` sidebar and the neutral greys. `components/paperclip/theme.css` copies that scope onto `.app-layout`; portal surfaces (dialogs, drawers, menus) keep the root tokens, as upstream does. Dialog, drawer and menu classes such as `animate-in` and `zoom-in-[0.97]` are copied with their files but are inert upstream too, because the `tw-animate-css` plugin is not installed there (the pinned `ui/src/index.css` records this next to its dialog and alert-dialog allowances), so those surfaces appear without entrance motion in both products. On the screens the reference does not have, the motion we ship is Paperclip's own transitions and tokens (see Motion).
- **Breadcrumbs:** card detail shows Work › card title and the settings pages show company › Settings › page, as Paperclip's top bar does. The company name keeps its own spelling instead of Paperclip's uppercase, and card detail starts from the Work stage instead of Paperclip's "TASKS" because our sections are named by the sidebar catalogue.
- **Touch access:** retain the existing minimum 44px targets for member/invitation controls, stage selectors and checklist boxes on mobile. These preserve existing accessibility contracts.
- **Settings and other existing content:** language, memberships, agent API keys/webhooks, approval steps and the calendar retain their data and operations inside the copied controls and neutral surfaces. Settings keeps the existing General/Members/Work/Agents tabs instead of Paperclip's organization-settings sidebar because only those settings exist here. Inbox keeps its approval queue and review actions; Paperclip's search and unread/filter toolbar are omitted because this product has no corresponding operations. No-company and not-found retain standalone neutral panels instead of a company shell, since a person without membership or access cannot enter that company. Language remains an account preference across sessions and devices. No Paperclip settings or integrations are added.
- **Product-only states are reversible interpretations:** the pinned UI has no native marketing calendar, nine-stage editor, company-scoped legacy agent API-key/webhook settings, Supabase email-link confirmation, Supabase invitation acceptance or gtmworks MFA screen. These retain existing behavior using the copied controls and neutral surfaces. Compare the calendar with upstream Tasks list, stage settings with organization settings, API/webhook settings with Connectors, authentication states with upstream authentication, and the no-company panel with upstream organization selection. These are explicitly nearest-surface comparisons, never exact matches or evidence of a native counterpart. Revisit the interpretation when the product gains its own approved screen design; do not add an upstream feature to manufacture parity.

## JavaScript budget

Route JS budget removed by Omar's decision (vault gtmworks decision 0024); page weight moves to the speed work in #55. The 230 KiB per-route ceiling and its browser test (`every company route loads at most 230 KiB gzip of JavaScript`) are gone; parts that appear only after a click or in one settings section still load on demand. Navigation feedback, prefetch, cache invalidation and reduced-motion tests remain enforced.

## Visual evidence and review

Capture the local Paperclip UI from the pinned checkout and gtmworks from the committed implementation at 1440×900 and 390×900, in English and in the dark theme. Include sign-in, Home/shell, board, list, card detail, Agents and Settings, plus other existing routes. Record fixture setup, source commits, viewport and capture hashes with the side-by-side pairs. Reference screenshots must come from the local upstream run, never a redrawn reference.

Label every pair with its actual upstream route and whether it is a corresponding screen or a nearest surface for a product-only state. Record redirects, errors and unavailable states as limitations instead of presenting their captures as settled corresponding screens.

The merge reviewer must inspect every pair against the deviations above. An unexplained difference is a failed visual review and must be fixed or explicitly approved as a deviation before merge. Passing functional CI alone does not establish visual parity. PR publication and the remote merge gate are separate delivery steps; local evidence is prepared before publication.
