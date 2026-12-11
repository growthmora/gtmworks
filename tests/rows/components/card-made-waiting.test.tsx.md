file: `components/card-made-waiting.test.tsx`
promise: A Card its Agent made already waiting (kanban_create with initial_status="blocked", #1822) is no empty question: with its Agent's comment the callout shows that comment above the answer box; with none it shows no question line, only the answer box, labelled "Waiting on you"; its Activity reads "Card made" then "Made waiting on you", and «البطاقة اتعملت» then «اتعملت ومستنياك» in Arabic, never "Stopped on a question"; a Card stopped on a real question still shows its question under "Has a question" and "Stopped on a question".
runtime: 1 s
also guarded by: company-card-talk.test.mjs (the Card read and the answer on the wire fake)
decision: new (#1822)
