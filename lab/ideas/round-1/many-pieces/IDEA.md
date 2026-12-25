# One brief, many pieces

**The problem.** Marketing work comes in sets: a text for each of 12 products, a caption for each branch, a headline for each audience. In a chat an Agent answers with one long message. Correcting piece 31 means describing which one it is, and taking the set out means copying it piece by piece. It repeats baseline tasks 1 (10 presses) and 9 (8 presses) once for every piece, and task 3 when a Task is used instead.

**Today, for 12 products and 4 texts each.** Ask, wait for one long reply, read it, write "in number 7 the title is too long", get the whole reply again, look for what else changed, then select, copy, find the place and paste, 48 times.

**With it.** Attach the list, say what each row needs. The Agent writes the first row as a sample, you correct that one, and the others follow it, filling a sheet as they are written. Enter approves and moves on, N says what to change in this piece or in its whole column. A piece that breaks its own column's rule is marked and is left out of "Approve the rest". The approved sheet is downloaded, put on a Plan board as one card per row, or handed to another Agent. In the prototype: 6 presses and one sentence from an empty chat to 48 pieces being written.

**What it stands on in the Engine (v1.1.0).**
- A Run for each row: `POST /v1/runs` (`gateway/platforms/api_server_runs.py`), which gtmworks starts already (`lib/engine/runs.mjs`, `startRun`). Every Run is the chosen Agent itself, with its instructions, Skills and memory.
- The sheet is one CSV file in that Agent's own folder, written by our plugin (`library.py`, `POST /library-files`, which refuses an overwrite of a file that has changed since it was read). It therefore shows in the Library, and any Agent can read it.
- The conversation the sheet came from keeps the brief and the corrections.

**What it costs.** One Run for each row, so 12 for this example, and one for each correction. The Engine allows 10 Runs at once for the whole Company (measured: `docs/engine-probes/conversation-read.md`, the 11th is refused with 429), so a sheet takes 4 at most and waits its turn. New code: a grid, a queue of Runs that survives a restart (in the plugin), one file format. The largest of the three to build. Risk: pieces of one set sounding alike, since the Runs do not see each other; the sample row, and the approved rows sent with each Run, are the answer to that.

**What people data it keeps.** Who approved a piece: gtmworks, one row for each approved piece (company, file, row, column, member, time). The words stay in the Agent's folder.

**Left out.** Formulas, several sheets, pictures as pieces, publishing anywhere, a schedule for posts. It is not a place where posts live: it is a file with a way to fill and check it.

**Not proved.** The test Engine here is a stand-in with no model, so I have not measured how long 12 real Runs take, what they cost, or how alike the pieces sound.

**It failed if, two weeks later,** fewer than half of the sheets started have most of their pieces approved, or people still ask for sets in plain chat and copy them out.
