file: `components/settings-providers-status.test.tsx`
promise: Settings › Providers' status part (#2705): all answering says when it was last checked, each Agent on its model, and Check now reads again; on the Fallback model it says how many, on which model and until when, and Let them wait sets the Fallback model to None; stopped says how many, why and when the account is back, the stopped Agents first, Open the account opens its row, and Continue sets the Fallback model with Undo putting it back, offered only when every Agent held one Fallback model before, and a Continue that reached some Agents only names the others and tries them again; stopped Agents with a Fallback model on an account that is out too are not said to have none; an account switched off or removed says which, and a member gets no Continue; not sure names who and when the last answer came, with Try again, and an unread read says so; a long Agent name is cut inside the card on a phone.
runtime: 1 s
also guarded by: agents-answering.test.mjs (the states)
also guarded by; providers-answering.spec.ts (the part on the app)
decision: new
