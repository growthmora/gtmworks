# Bundled UI Fonts

Paperclip bundles Inter for the board UI so screenshots and packaged installs use
the same sans-serif text stack without relying on host font packages.

## Inter

- Upstream project: https://github.com/rsms/inter
- Version: v4.1
- Source files:
  - https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable.woff2
  - https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable-Italic.woff2
- License: SIL Open Font License 1.1
- License text: https://github.com/rsms/inter/blob/v4.1/LICENSE.txt

Redistribution note: Inter is redistributed under the SIL Open Font License 1.1, which names no reserved font name for it.

gtmworks cuts each upstream file in two (#4510), so a page downloads about a third of it: `-Latin` holds the characters
`../theme.css` lists for it, `-More` every other character of the upstream file. The outlines, both axes and every
OpenType feature are unchanged. Each part is made from the upstream file with fontTools 4.69.1, the characters the ones its
`unicode-range` names:

```sh
pyftsubset InterVariable.woff2 --unicodes=<the part's unicode-range> --flavor=woff2 --layout-features='*' \
 --name-IDs='*' --name-languages='*' --notdef-outline --drop-tables= --output-file=InterVariable-Latin.woff2
```

## IBM Plex Sans Arabic

- Upstream project: https://github.com/IBM/plex
- Copyright © 2017 IBM Corp. with Reserved Font Name "Plex".
- Source files: `IBM-Plex-Sans-Arabic-400.woff2`, `IBM-Plex-Sans-Arabic-500.woff2`, `IBM-Plex-Sans-Arabic-700.woff2`, copied unchanged from `design-reference-layout/system/fonts/`.
- License: SIL Open Font License 1.1; included in `IBM-Plex-Sans-Arabic-OFL.txt`.

Arabic text falls back to this face from the shared sans stack.

## Paper Mono

- Upstream project: https://github.com/paper-design/paper-mono
- Version: v1.000
- Release archive: https://github.com/paper-design/paper-mono/releases/download/v1.000/paper-mono-v1.000.zip
- Archive SHA-256: `8642652985dc87bf4cfd07c89942899e611c3c774fc25284c0dd4fe86a993a13`
- Source file: `fonts/webfonts/PaperMono[wght].woff2`, bundled without modification as `PaperMono-Variable.woff2`
- License: SIL Open Font License 1.1; included in `PaperMono-OFL.txt`

The refreshed task-row specimen uses this variable webfont for task identifiers.
It supports upright weights 100–800. Existing uses of the system monospace stack
remain unchanged until their design is reviewed.
