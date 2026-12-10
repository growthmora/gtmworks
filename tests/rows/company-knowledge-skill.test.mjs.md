file: `company-knowledge-skill.test.mjs`
promise: Saving a part of the Company knowledge writes the shared Skill company-knowledge in a fake Engine and the screen reads it back; the same text changes nothing, an empty one clears the part, two saves at once both land, a refused text or a Company with no shared space writes nothing, and each edit is logged.
promise: (#344)
promise: A save asks the Engine to refresh every Agent profile's open Conversations once the Skill holds the text and the edit is logged, and nothing for a save that changes nothing or is refused; a refresh that fails, or a plugin without the route, leaves the save standing and logged and answers the words that say open Conversations keep the old version, in both catalogues (#1923).
promise: A save the Engine refuses for the whole Skill's size answers the "all the pages together are too long" line, keeps the previous text and logs nothing, while one page over 20,000 characters still reads as before (#1925).
promise: The Skill's head says Administrators and Managers edit it in Settings › Company knowledge and hands the person the exact text to paste, naming no command or Desktop switch, and a Skill made before that head takes it once with every part as it was (#2060).
runtime: 0.3 s
also guarded by: company_knowledge.sql (who may save, in the database)
decision: new
