
// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the
// methods that answer the Engine's approval and clarify requests (#1484).

/**
 * The Engine's requests to the client (an approval, a clarify), answered by their methods.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function requestCalls(ctx) {
 const {state,findRequest}=ctx;
 return [
  [['approval.pending'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   // Each as the Engine's queue keeps it: the request's fields but its session and choices.
   const approvals=[...chat.pending.values()].filter(pending=>pending.frame.method==='approval').map(({frame})=>
    Object.fromEntries(Object.entries(frame.params).filter(([field])=>!['session_id','choices'].includes(field))));
   return ok({approvals}),true;
  }],
  [['approval.respond'],({ws,params,ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const waiting=[...chat.pending.values()].filter(pending=>pending.frame.method==='approval'&&(!params.request_id||pending.frame.params.request_id===params.request_id));
   const chosen=params.all===true?waiting:waiting.slice(0,1);
   if(state.dropOnAnswer) { state.dropOnAnswer=false; ws.terminate(); const settles=state.dropAnswerSettles; state.dropAnswerSettles=true; if(settles) for(const pending of chosen) pending.settle({choice:String(params.choice??'deny')},'resolved'); return true; }
   for(const pending of chosen) pending.settle({choice:String(params.choice??'deny')},'resolved');
   return ok({resolved:chosen.length}),true;
  }],
  // One question of a several-question clarify answered (null: skipped); the last one settles the request with every
  // answer (tui_gateway/methods_prompt.py clarify.lock, read in code, not run by the probe).
  [['clarify.lock'],({params,ok,fail})=>{
   const id=String(params.request_id??''); const qid=String(params.question_id??'');
   if(!id||!qid) return fail(4002,'request_id and question_id required'),true;
   const found=findRequest(id);
   if(!found?.qids) return ok({status:'expired'}),true;
   if(!found.qids.includes(qid)) return fail(4002,`unknown question_id '${qid}'`),true;
   const answer=params.answer===null||params.answer===undefined?null:typeof params.answer==='string'?params.answer:JSON.stringify(params.answer);
   found.locked[qid]=answer;
   const remaining=found.qids.filter(each=>!(each in found.locked));
   if(!remaining.length) found.settle({answers:{...found.locked},outcome:'submitted'},'resolved');
   return ok({status:'ok',remaining}),true;
  }],
  // A connection card's answer (tui_gateway/methods_connectors.py connection.respond, #1511): its session's owner and
  // the card's op_id; a Continue (`settled_by: "continue"`) settles it, and the tool waiting on it returns.
  [['connection.respond'],({params,ok,fail})=>{
   const owner=params.owner&&typeof params.owner==='object'?params.owner:{};
   const card=state.cards.get(String(params.op_id??''));
   if(!card||owner.type!=='session'||owner.session_id!==card.chat.live) return fail(4004,'No open connection operation for this session.'),true;
   const result=params.result&&typeof params.result==='object'?params.result:{};
   card.settle(result);
   return ok({status:'ok',settled:true}),true;
  }],
  // Read in code, not run: an open request answered by a client that did not receive its frame.
  [['request.answer'],({params,ok,fail})=>{
   const found=findRequest(String(params.id??''));
   if(!params.result||typeof params.result!=='object') return fail(4002,'id and an object result required'),true;
   if(!found) return ok({status:'expired'}),true;
   found.settle(params.result,'resolved');
   return ok({status:'ok'}),true;
  }],
 ];
}
