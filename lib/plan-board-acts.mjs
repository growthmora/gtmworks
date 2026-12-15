import { keepPlanBoardRuns } from './plan-board-mentions.mjs';

// The AI acts on a Plan card (#1385, spec #1365, ADR 0045 item 5): summarise it, suggest a checklist, make a cover image,
// make a card from an image. Each is done by the Company's main Agent, in a Run this pass starts as it starts a
// mentioned Agent's (lib/plan-board-mentions.mjs): through the Company's one way to the Engine, on the main Agent's own
// profile and with the Engine's own sign-in (no key or cost of gtmworks's), in a session gtmworks names for the act, with
// a grant its tools carry for the act's board and card (or list) while the Run lasts. The Agent hands its result with its
// suggestion tool (lib/engine/gtmworks-plugin/plan.py), and the Plan board offers it to the person who asked, who adds it
// or not: the Agent itself changes no card. A Run the Engine could not answer for want of a model sign-in closes as
// `noModel`, so the act says what is missing and where an Administrator adds it. Nothing of the Run is kept here.

/** @typedef {'summary'|'checklist'|'cover'|'card'|'board'} Act */

/** The session an act's Run works in: named by gtmworks for the act. @param {string} id */
export const actSession=id=>`plan-act-${id}`;

/** What the Agent is asked to make for each act, and how it hands it. */
const asked={
 summary:['to summarise a Plan card for them',
  'Read the card with the gtmworks_plan_card tool (its description, checklists, comments and dates), then hand a short summary of where it stands with the gtmworks_plan_suggest tool as `summary`, in the language the card is written in.'],
 checklist:['to suggest a checklist for a Plan card',
  'Read the card with the gtmworks_plan_card tool, then hand one checklist of the steps that would finish it with the gtmworks_plan_suggest tool as `checklist` (its name and its items, at most 30), in the language the card is written in.'],
 cover:['to make a cover image for a Plan card',
  'Read the card with the gtmworks_plan_card tool, make one image for its cover with your image tool, then hand that image file with the gtmworks_plan_suggest tool as `image` (its path).'],
 board:['to propose a new Plan board (#2451)',
  'Nothing is made yet, so there is no card or board to read. Hand the board you propose with the gtmworks_plan_suggest tool as `plan`: its name and its lists in order (at most 12), each with its cards (at most 20 in a list and 100 in all, each a name and, if it helps, a short description), in the language they wrote in.'],
 card:['to make a Plan card from an image they sent',
  'Read the list and the image with the gtmworks_plan_card tool: it gives the image\'s path, which you can look at with your vision tool. Then hand the card\'s name and description with the gtmworks_plan_suggest tool as `card`, in the language the list and board are written in.'],
};

/**
 * What the main Agent is asked for an act, with what the person described for a checklist or a cover, if they did.
 * @param {{name:string}} person @param {Act} act @param {string|null} [prompt]
 */
export function actInput(person,act,prompt=null) {
 const [what,how]=asked[act];
 return [
  `A Member, ${person.name}, asked you ${what}. What you hand is offered to them as a suggestion: they add it or not, and you change nothing on the board yourself.`,
  ...(prompt?[`They described what they want: ${prompt}`]:[]),
  how,
  act==='board'?'The Plan tools hand this proposal only, and only while this Run lasts.':'Plan card tools reach this card (or list) and its board only, and only while this Run lasts.',
 ].join('\n\n');
}

/** An act's Run, as the worker drives it. @type {import('./plan-board-mentions.mjs').RunKind} */
const actRuns={
 name:'act',work:'plan_board_act_work',granted:'plan_board_act_granted',table:'plan_board_acts',session:actSession,
 key:id=>`plan-act:${id}`,
 input:async(db,row)=>{
  const {data:person}=await db.from('people').select('name').eq('id',row.person_id).maybeSingle();
  return actInput({name:person?.name?.trim()||'A Member'},row.act,row.prompt);
 },
 // The main Agent it started with, kept with the grant: the act is done by that Agent until its Run ends.
 kept:row=>({agent_id:row.agent_id}),
 // The plugin holds a card, or for a card made from an image the list it is made in: the place its tools reach.
 // A board act (#2451) has no card or list, and names no board (#3420): the plugin's grant, which keeps a board's and a
 // card's place, keeps the act's own id in both, which the Add-on takes as that act's board (store/acts.mjs sameBoard).
 handed:row=>({board:row.board_id??row.id,card:row.card_id??row.list_id??row.board_id??row.id,mention:row.id}),
 outcome:end=>end.end==='ended'&&!end.outcome?'completed':end.end==='ended'&&end.cause==='noModel'?'noModel':'failed',
};

/**
 * One pass: each open act started, followed or closed.
 * @param {any} db the worker's database @param {Parameters<typeof keepPlanBoardRuns>[2]} [options]
 */
export const keepPlanBoardActs=(db,options)=>keepPlanBoardRuns(db,actRuns,options);
