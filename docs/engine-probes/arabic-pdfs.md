# Does an Agent read an Arabic PDF as it is written? (2026-12-24)

**With Hermes's own reader, no: its numbers come backwards, or its letters, and nothing says so. With
`lib/engine/gtmworks-plugin/arabic_pdfs.py`, yes.** Measured on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, with its work sandbox and gtmworks's plugin, through the `read_file` tool of a real chat
turn. The PDFs were printed in the sandbox from one Arabic page, by its Chromium and by its LibreOffice.

Run it again, on any Engine that is up and holds an Agent, with `scripts/check-engine-commands.py` (its head says how).

# 1. What the Agent was given

| In the file | Printed by Chromium, before | Printed by LibreOffice, before | Both, now |
| --- | --- | --- | --- |
| الإجمالي 1,250.75 جنيه بتاريخ 24/12/2026 رقم INV-2039 | `اإلجم الي 57.052,1 جنيه بتاريخ 6202/21/42 رقم 9302-INV` | | as written |
| a table's row: قهوة, 12, 315.50 | `3 1 5. 5 0`, `1 2`, `ة و ه ق` | `315.50`, `12`, `ةوهق` | `قهوة   12   315.50` |
| ملف 40-5512-78 وحساب EG380019000500000000263180002 | `ملف 87-2155-04 وحساب 200081362000000005000910083EG` | `فلم40-5512-78 باسحو 380019000500000000263180002EG` | as written |
| خصم 15% على الطلب رقم 4821 | `خصم 51% على الطلب رقم 1284` | `مصخ15% مقر بلطلا ىلع 4821` | `خصم %15 على الطلب رقم 4821` |
| the title كشف حساب 2026 | `كشف حساب 6` | `باسح فشك2026` | as written |

The table is of one font, Noto Naskh Arabic. The same page in eight fonts from both programs, sixteen files:

| | Hermes's reader | Now |
| --- | --- | --- |
| Files with every figure right | 5 | 16 |
| Files with every word right | 0 | 2 |
| Files whose only wrong words hold a `لا` that one sign of the font draws (`خالل` for خلال) | 0 | 12 |
| Files whose words come in pieces | 16, the table's words or all of them backwards | 2, both in Noto Nastaliq Urdu |

Every wrong answer came with `"extracted_document": true` and no word of doubt. An Arabic Word file, sheet and presentation
were read right by the same tool, and so was an English PDF.

# 2. Why, and what the plugin does

`tools/read_extract.py` turns the PDF into Markdown in the Engine's own process, with a library that has no setting for the
direction of a line. `pdftotext` of poppler 25.03, in the work sandbox, keeps the reading order of every run of words, and
marks it. The plugin's `transform_tool_result` hook asks it when `read_file` answered for a PDF. It takes that text only when the
text holds right-to-left letters and Hermes's answer does not agree with it, in its figures and nearly all its words, and it
gives a line's columns from the right. `اإلجمالي`, as `pdftotext` has الإجمالي in many fonts, is put right, since no word is
written so. PDFium and pypdf were tried on the same files: both lost figures.

What is left is in the table above, and letters with their short vowels may come apart (`ُم َح َّم د` for مُحَمَّد). A scanned PDF still has no text; Hermes
says so and names `pdftoppm`, which draws its pages for `vision_analyze`.

# 3. What it leans on

`tools.file_tools_paths._resolve_path_for_task`, `tools.terminal_tool_lifecycle.get_active_env` and its `execute`,
`agent.redact.redact_sensitive_text`, and the answer's fields `extracted_document`, `content`, `total_lines`, `truncated`,
`hint` and `next_offset`.
