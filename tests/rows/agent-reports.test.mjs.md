file: `agent-reports.test.mjs`
promise: What gtmworks's server says is private in an Agent's report (#4561): a Member's name or a part of it, in Arabic with a joined letter or a mark too, the Company's name, the install's own address, an email address, a phone number and a key; an ordinary report with dates, versions, ids and this repository's links holds none.
promise: Only a Company's own Engine is answered: no key, another Company's key and a profile of nobody are refused, and so is a list that is none or too long; a database that is down answers 503, never "nothing found".
runtime: 0.2 s
also guarded by: plugin-reports.test.mjs (what the plugin does with the answer)
decision: new (#4561)
