file: `html-words.test.mjs`
promise: The words a person reads from a link card or an artifact title have their tags taken out, their named, decimal and hex character references read, and their &nbsp; and runs of whitespace made one space, with an unknown entity left as written and an empty string kept empty (#4062).
runtime: 0.1 s
also guarded by: link-card.test.mjs (a page's Open Graph words), reply-embeds.test.mjs (an artifact's title)
decision: new (#4062)
