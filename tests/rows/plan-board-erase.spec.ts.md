file: `plan-board-erase.spec.ts`
promise: A Plan board write let through before the Add-on was turned off can no longer land after the Company's data is erased (#1628, addons/plan-board/db.mjs `erase`)
promise, on each lane's database with the Add-on's own role: a new board and a colour-blind setting asked by the Add-on's store while the Plan board was on, held on their way to the database until the Company was turned off and its erasure acknowledged, are refused (404) and leave no board, setting or activity row of the Company, and so are the same writes held until the Plan board was installed again (they were let through under the turn-on before)
promise; a colour-blind setting under way (held on its row) when the Administrator asks for the data to be deleted is waited for, the request recorded only once it is done, and is erased with the rest; a board and a colour-blind setting made while one transaction turns the Plan board off and then asks for its data to be deleted are erased too (public.delete_addon_data dates its request once every write under way is done).
promise: When the Plan board is installed again while the request to delete waits for a write under way, the request is refused (addonStillOn)
promise, none is recorded, and a board made under the new turn-on, waiting behind the request, is made and stays.
promise: A search the Administrator saved goes with the rest (#1865).
promise: A mention of an Agent made before the request is erased even when its board was deleted before, and one dated after the request stays (#1384).
promise: A person's choices made before the request are erased one by one, each back to its default, and one made after it stays with its row (#2893).
promise: After each, the Plan board installed again starts empty: no board, colour-blind mode off and keyboard shortcuts on.
promise: An abuse report sent from a board's menu and a card a person opened go with the rest (#2450, #2451).
runtime: 30 s
also guarded by: supabase/migrations/20270617016280_plan_board_on.verify.sql (only the Add-on's role asks whether the Plan board is still on, only a signed-in person when it was turned on)
also guarded by, plan-board-addon.test.mjs (the gate's turn-on read from its header)
also guarded by, addons.spec.ts (the erasure's cutoff and the reinstall from the Add-ons page)
decision: new (#1628)
decision, extended (#2450, #2451)
decision, extended (#2893)

## Cases
| `plan-board-erase.spec.ts` "writes the gate let through before the Plan board was turned off, reaching the database after its data was erased, are refused and leave nothing, even once it is installed again; a reinstall starts empty" | stays | The race is between the Add-on's transactions and its erase loop on the real database, each as its own role and under the Company's lock: only the database and the running Add-on show who waits for whom. |
| `plan-board-erase.spec.ts` "a write already under way when its data is asked to be deleted is waited for, and erased with the rest; a reinstall starts empty" | stays | A write held on a row of the real database while the Administrator's request to delete waits on the Company's lock: only the database and the running Add-on show who waits for whom and what is left once it is done. |
| `plan-board-erase.spec.ts` "turned off and its data asked to be deleted in one transaction, writes made in between are erased too" | stays | The writes go through the gate while another transaction holds the turn-off uncommitted: only the running app and the real database show what each sees and when the request is dated. |
| `plan-board-erase.spec.ts` "installed again while its data's deletion waits for a write under way, the request is refused and the new turn-on's writes stay" | stays | The reinstall commits while the request waits on the Company's lock in the real database and a write through the gate waits behind it: only the database shows which snapshot the request reads and who goes first. |
| `plan-board-erase.spec.ts` "a mention of an Agent whose board was deleted before is erased with the rest, and one made after the request stays (#1384)" | stays | The erase loop runs in the running Add-on against the real database, cutting off by the request's own date: only they show which mentions it reaches when no board is left to join them. |
| `plan-board-erase.spec.ts` "a person's choices made before the request are erased one by one, and one made after it stays with its row (#2893)" | stays | The erase loop runs in the running Add-on against the real database, cutting off each choice by its own time against the request's date: only they show what is left of a row changed after the request. |
