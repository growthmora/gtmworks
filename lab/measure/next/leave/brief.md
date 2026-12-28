# The twenty-fifth ten: somebody goes on leave, and somebody else takes over

Read `/tmp/claude-0/s/494025692338/scratchpad/walk-common.md` first: it holds the common part. Your folder is `$S/walk-leave/`. Name all data you make with the prefix "Hl". Another walker may work in the same app at the same time with data of its own: take the lock `$S/measure.lock` for every measured run, and never restart anything.

**The people.** Layla Haddad (Contributor) goes on leave for two weeks from tomorrow. Maya Chen (Administrator, maya.chen@example.com) sees to it that nothing stops; Jonah Reed (Manager) takes the work over. Company `copperleaf-coffee`, a year of work. All at 1440x900. Find the other people's addresses in the database (seed password as for Maya: `signIn` in `walk.mjs`).
Make beforehand, for Layla: six Plan cards on two boards that are hers with dates in the coming weeks, one of them with an open question to her in its comments; two Tasks that wait for a review and one with an Agent's question, all three made by her; one Routine that is hers or that sends its result to her; a private chat with an Agent in which a text is half done; and one thing she wrote in the Team chat that says what is still open.

**The ten** (numbers are the report's; the person takes the shortest way the product offers):
- 241 Maya sees everything that is on Layla's plate: her cards, her Tasks, what waits on her, her Routines.
- 242 Maya gives Layla's six cards to Jonah.
- 243 Maya gives the two reviews and the Agent's question to Jonah, so that they wait on him and not on Layla.
- 244 Maya sees that Jonah can reach every board and every Agent the work needs, and gives what is missing.
- 245 Layla hands over the half-done text of her private chat before she goes, so that Jonah can go on with the same Agent from where it stands.
- 246 Jonah, the next morning: finds what has come to him, and learns where one of the pieces stands (its card, its Task, what was said).
- 247 Jonah goes on with the half-done text with the Agent and puts the result where the team finds it.
- 248 Jonah answers the question that was put to Layla on her card, and the person who asked sees it.
- 249 Layla is back after two weeks: sees what was done with her work while she was away, and takes two cards back.
- 250 Somebody leaves for good: Maya takes a Member out of the Company. What does she have to know and do before, what does the app say will happen to that person's cards, Tasks, Routines and private chats, and does all of it happen? (Do this with a Member you make, never one of the seed's; look at how other scripts in `lab/measure/` make one.)

**Look above all for:** work that goes on being addressed to somebody who is not there; a list that cannot be narrowed to one person, or narrows on one screen and not on its neighbour; the same act done six times over (is there a way to choose several?); a hand-over that says nothing to the one who takes over; something of the person who left that nobody can reach any more; a page that says something will happen which does not. For everything that is per Role, look at what the Role may do in `docs/adr/` and the code before you call it a fault.
