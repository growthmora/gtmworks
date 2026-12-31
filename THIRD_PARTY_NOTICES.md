# Third-party notices

## Paperclip UI

Source: https://github.com/paperclipai/paperclip/tree/dc1adb7209bf8077983fdde8c1e8ab18405403b7/ui

Pinned commit: `dc1adb7209bf8077983fdde8c1e8ab18405403b7`. Copied UI stays in `components/paperclip/`. Keep this notice while any substantial copied code remains. Remove individual rows only when the corresponding copy is removed or fully replaced.

MIT License

Copyright (c) 2025 Paperclip AI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## File inventory

Adaptations bind gtmworks data, routing and both message catalogues, preserve authored text direction, and omit out-of-scope product features. Font binaries use SIL OFL 1.1, not MIT.

| Local file | Classification | Upstream source (under ui/) |
| --- | --- | --- |
| `components/paperclip/AsciiArtAnimation.tsx` | Copied and adapted | `src/components/AsciiArtAnimation.tsx` |
| `components/paperclip/Auth.tsx` | Copied and adapted | `src/pages/Auth.tsx` |
| `components/paperclip/ChartCard.tsx` | Copied and adapted | `src/components/ActivityCharts.tsx (ChartCard only)` |
| `components/paperclip/EmptyState.tsx` | Copied and adapted | `src/components/EmptyState.tsx` |
| `components/paperclip/IssueDetail.tsx` | Copied and adapted | `src/pages/IssueDetail.tsx` |
| `components/paperclip/KanbanBoard.tsx` | Copied and adapted | `src/components/KanbanBoard.tsx` |
| `components/paperclip/Layout.tsx` | Copied and adapted | `src/components/Layout.tsx; src/components/BreadcrumbBar.tsx` |
| `components/paperclip/MetricCard.tsx` | Copied and adapted | `src/components/MetricCard.tsx` |
| `components/paperclip/MobileBottomNav.tsx` | Copied and adapted | `src/components/MobileBottomNav.tsx` |
| `components/paperclip/SidebarCompanyMenu.tsx` | Copied and adapted | `src/components/SidebarCompanyMenu.tsx` |
| `components/paperclip/SidebarNavItem.tsx` | Copied and adapted | `src/components/SidebarNavItem.tsx` |
| `components/paperclip/SidebarSection.tsx` | Copied and adapted | `src/components/SidebarSection.tsx` |
| `components/paperclip/TaskList.tsx` | Copied and adapted | `src/components/TaskListColumns.tsx; src/components/IssueRow.tsx (viewport and row recipes)` |
| `components/paperclip/fonts/IBM-Plex-Sans-Arabic-400.woff2` | Copied unchanged | `design-reference-layout/system/fonts/IBM-Plex-Sans-Arabic-400.woff2` |
| `components/paperclip/fonts/IBM-Plex-Sans-Arabic-500.woff2` | Copied unchanged | `design-reference-layout/system/fonts/IBM-Plex-Sans-Arabic-500.woff2` |
| `components/paperclip/fonts/IBM-Plex-Sans-Arabic-700.woff2` | Copied unchanged | `design-reference-layout/system/fonts/IBM-Plex-Sans-Arabic-700.woff2` |
| `components/paperclip/fonts/IBM-Plex-Sans-Arabic-OFL.txt` | Copied unchanged | `https://github.com/IBM/plex (see font notice)` |
| `components/paperclip/fonts/Inter-OFL.txt` | Copied unchanged | `Inter v4.1 LICENSE.txt (see font notice)` |
| `components/paperclip/fonts/InterVariable-Italic-Latin.woff2` | Copied and adapted | `public/fonts/InterVariable-Italic.woff2 (part of its characters)` |
| `components/paperclip/fonts/InterVariable-Italic-More.woff2` | Copied and adapted | `public/fonts/InterVariable-Italic.woff2 (part of its characters)` |
| `components/paperclip/fonts/InterVariable-Latin.woff2` | Copied and adapted | `public/fonts/InterVariable.woff2 (part of its characters)` |
| `components/paperclip/fonts/InterVariable-More.woff2` | Copied and adapted | `public/fonts/InterVariable.woff2 (part of its characters)` |
| `components/paperclip/fonts/NOTICE.md` | Copied and adapted | `public/fonts/NOTICE.md` |
| `components/paperclip/fonts/PaperMono-OFL.txt` | Copied unchanged | `public/fonts/PaperMono-OFL.txt` |
| `components/paperclip/fonts/PaperMono-Variable.woff2` | Copied unchanged | `public/fonts/PaperMono-Variable.woff2` |
| `components/paperclip/mobile-nav-scroll.ts` | Copied unchanged | `src/lib/mobile-nav-scroll.ts` |
| `components/paperclip/theme.css` | Copied and adapted | `src/index.css; src/motion-tokens.css (scoped tokens and base recipes)` |
| `components/paperclip/ui/badge.tsx` | Copied and adapted | `src/components/ui/badge.tsx` |
| `components/paperclip/ui/breadcrumb.tsx` | Copied and adapted | `src/components/ui/breadcrumb.tsx` |
| `components/paperclip/ui/button.tsx` | Copied and adapted | `src/components/ui/button.tsx` |
| `components/paperclip/ui/collapsible.tsx` | Copied and adapted | `src/components/ui/collapsible.tsx` |
| `components/paperclip/ui/card.tsx` | Copied and adapted | `src/components/ui/card.tsx` |
| `components/paperclip/ui/dialog.tsx` | Copied and adapted | `src/components/ui/dialog.tsx` |
| `components/paperclip/ui/dropdown-menu.tsx` | Copied and adapted | `src/components/ui/dropdown-menu.tsx` |
| `components/paperclip/ui/flyout-appearance.tsx` | Copied and adapted | `src/components/ui/flyout-appearance.tsx` |
| `components/paperclip/ui/input.tsx` | Copied and adapted | `src/components/ui/input.tsx` |
| `components/paperclip/ui/sheet.tsx` | Copied and adapted | `src/components/ui/sheet.tsx` |
| `components/paperclip/useMobileNavVisibility.ts` | Copied and adapted | `src/hooks/useMobileNavVisibility.ts` |
| `components/paperclip/utils.ts` | Copied and adapted | `src/lib/utils.ts` |

## Fonts bundled at build time

None: `app/layout.tsx` loads no face through `next/font/google`, and no build downloads a font. Inter and IBM Plex Sans Arabic are bundled under `components/paperclip/fonts/`, with their licences (`Inter-OFL.txt`, `IBM-Plex-Sans-Arabic-OFL.txt`) and `NOTICE.md` beside them. IBM Plex Sans Arabic is limited to Arabic Unicode ranges and is used only when Arabic text cannot be drawn by Inter.

## Hermes Agent (hermes-agent)

Source: https://hub.docker.com/r/nousresearch/hermes-agent (Nous Research's official release image)

The install runs Hermes's official release image, `nousresearch/hermes-agent`, as its agent engine (ADR 0010), pinned by tag and digest in `docker-compose.install.yml`. gtmworks copies no Hermes code; the image is pulled unchanged at install time. Keep this notice while the install ships Hermes.

MIT License

Copyright (c) 2025 Nous Research

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Open Design

Source: https://github.com/nexu-io/open-design, commit `b83646f4afb9b21b415d98c4d073477d077d7943` (the `open-design-v0.27.1` tag).

gtmworks ships none of Open Design's code: an Owner installs it themselves and connects it as a command server
(ADR 0035, `docs/open-design.md`), and the work sandbox image no longer carries it (#911). Only its mark is here: the
apps sheet's Open Design card shows `public/logos/brand/open-design.svg`, its own `apps/web/public/brand-icon.svg` from
that commit, unchanged. Open Design is licensed under the Apache License, Version 2.0
(https://www.apache.org/licenses/LICENSE-2.0). Keep this notice while the card shows its mark.

## noVNC

Source: https://github.com/novnc/noVNC (npm `@novnc/novnc` 1.7.0). The large view of an Agent's Screen draws its live
stream with noVNC's RFB client, unchanged, from the package's own files (ADR 0060, `app/screen-live.ts`). noVNC is
licensed under the Mozilla Public License 2.0 (https://www.mozilla.org/MPL/2.0/); its licence and its notices are the
package's `LICENSE.txt`, which names the licences of the files it vendors. Its source is the release above. Keep this
notice while the app ships noVNC.

## Lobe Icons

Source: https://github.com/lobehub/lobe-icons (npm `@lobehub/icons-static-svg` 1.104.0). The AI providers' logos in
`public/logos/lobe/` are copied unchanged; the MIT licence is `public/logos/lobe/LICENSE`. The logos remain their owners'
trademarks.

## Simple Icons

Source: https://github.com/simple-icons/simple-icons (npm `simple-icons` 16.38.0). The apps' logos in `public/logos/simple/`
are copied with each brand's colour from the set's data set as their fill; a mark whose colour is too pale to read on a
white tile (Intercom, Mailchimp, Robinhood) is drawn in black on a rounded plate of that colour, as the brand's own app
icon is. CC0 1.0, `public/logos/simple/LICENSE.md`. The logos remain their owners' trademarks.

The Plan board's logos of the platforms a channel may name, `addons/plan-board/public/platforms/`, come from the same set
(npm `simple-icons` 13.21.0), each on a square plate of its brand's colour: Facebook, Instagram, TikTok, YouTube, LinkedIn,
X, Threads, WhatsApp, Telegram and Snapchat. Email, Website and Other there are drawn for gtmworks.

## Company logos

The apps' logos in `public/logos/brand/` are each company's own logo file, taken from its brand, press or official site
page and cut to the mark where the file held a wordmark too (#577); `public/logos/brand/SOURCES.md` names the page of each
file. They are shown only to name the app they belong to and remain their owners' trademarks.

## Matt Pocock skills

Source: https://github.com/mattpocock/skills

Pinned commit: `abeeaf95660ba9e8b7c753eb38f441ca707a8823`. Copied unchanged into `.claude/skills/` by
`scripts/vendor-matt-skills.sh`, which lists the skills it copies; refresh steps are in `docs/agents/matt-pocock-skills.md`
(#473). Keep this notice while any copied skill remains.

MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
