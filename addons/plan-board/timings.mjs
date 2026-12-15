// The board's timing lines (#3419, spec #3412): the page times each act a person waits for and reports it, and the Add-on
// writes one JSON line per act to its log, in the shape of `chat_opened` (lib/diagnostics.mjs): `event`, `at`, `company`,
// the `board`, and `ms`, each step's whole milliseconds. Hermes reads them from the Add-on's log to judge the four speed
// targets from real use (docs/production-logs.md). Only ids, a few known words and whole numbers reach a line.
//   plan_opened  a board opened, to its first Plan card drawn: `open` cold (the page's files came over the network) or
//                warm (from the browser's cache); ms.firstCard from the page's navigation, ms.read the board's read's
//                end; `requests`, how many the page made until then.
//   card_opened  a Plan card opened, to its description drawn: ms.description from the press.
//   plan_wrote   a drag (`move`), a comment or a checklist tick: ms.drawn, from the act to the page showing it, and
//                ms.saved, to its answer; `outcome` saved or failed.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=value=>typeof value==='string'&&uuid.test(value)?value.toLowerCase():null;
const whole=value=>Number.isFinite(value)&&value>=0&&value<3_600_000?Math.round(value):null;
const steps={plan_opened:['firstCard','read'],card_opened:['description'],plan_wrote:['drawn','saved']};
const acts=['move','comment','tick'];
/** The most one report carries: a page reports its acts a few at a time. */
export const mostActs=50;

/**
 * One act's line, or null for one that is not an act the page times.
 * @param {{company:string}} by @param {any} act @param {{now?:Date}} [options]
 */
export function timingLine(by,act,{now=new Date()}={}) {
 const event=act?.event;
 if(!Object.hasOwn(steps,event)) return null;
 const ms=Object.fromEntries(steps[event].flatMap(step=>whole(act.ms?.[step])===null?[]:[[step,whole(act.ms[step])]]));
 if(!Object.keys(ms).length) return null;
 const extra=event==='plan_opened'?{open:act.open==='cold'?'cold':'warm',requests:whole(act.requests)}
  :event==='plan_wrote'?{act:acts.includes(act.act)?act.act:null,outcome:act.outcome==='failed'?'failed':'saved'}:{};
 if(event==='plan_wrote'&&!extra.act) return null;
 return JSON.stringify({event,at:now.toISOString(),company:id(by.company),board:id(act.board),...extra,ms});
}
