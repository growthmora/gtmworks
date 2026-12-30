file: `reply-html.test.mjs`
promise: What Copy puts beside a reply's Markdown is the same words as HTML (#5307): headings, bold, links, a list in a list, a quote, a checklist and code as what they are; a table with its lines, a cell a spreadsheet would run kept as words; Arabic right to left; a Markdown file and a whole CSV the same, any other file its words alone.
promise, security: HTML in a reply stays words, a link leads to the web or an email address alone, and a file's path is not told.
runtime: 0.1 s
also guarded by: components/copied-words.test.tsx (what a selection puts on the clipboard, and Copy's two kinds)
decision: new (#5307)
