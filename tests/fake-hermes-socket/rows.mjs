import { hex } from './words.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: what is
// done to a session's rows: a reaction kept on one (#1492) and a branch of them (#1491, the probe's section 11).

/**
 * A reaction on a session's row and a branch of a session.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function rowCalls(ctx) {
 const {settings,state,at,store,infoOf,broadcast,history,liveChat}=ctx;
 return [
  // A reaction on one of the session's rows (docs/engine-probes/message-reactions.md, lines 1.2 to 1.8): kept in the row's
  // display_metadata.reactions, one per author; another emoji replaces, the same one or null takes it off.
  [['message.react'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const rowId=params.row_id;
   if(rowId===undefined||rowId===null) return fail(4023,'row_id or newest_role required'),true;
   let emoji=params.emoji;
   if(emoji!==undefined&&emoji!==null&&!(emoji=String(emoji).trim())) return fail(4024,'emoji must be a non-empty string or null'),true;
   const author=String(params.author||'user').trim();
   if(!['user','agent'].includes(author)) return fail(4025,"author must be 'user' or 'agent'"),true;
   const row=store(chat)?.messages.find(message=>message.id===Number(rowId));
   if(!row) return fail(4040,'message not found in this session'),true;
   const existing=Array.isArray(row.display_metadata?.reactions)?row.display_metadata.reactions:[];
   const previous=existing.find(each=>each.author===author);
   const reactions=existing.filter(each=>each.author!==author);
   if(emoji&&previous?.emoji!==emoji) reactions.push({emoji,author,at:at()});
   const rest={...row.display_metadata}; delete rest.reactions;
   if(reactions.length) row.display_metadata={...rest,reactions};
   else if(Object.keys(rest).length) row.display_metadata=rest;
   else delete row.display_metadata;
   return ok({row_id:Number(rowId),reactions}),true;
  }],
  // A branch (section 11): the first `count` rows a person reads (a person's or an Agent's row with words) copied into a
  // new stored session of the same profile, each keeping its time, named by `name`, its row naming its parent; the same
  // `idempotency_key` asked again answers the same session (11.7), and a session with nothing to copy is refused (11.10).
  // `session.branch_whole` is the same with no `count`, which its contract refuses, answered without the messages, a branch
  // `session.branch` made under the same key included (#5444, part 27 of the probe).
  [['session.branch','session.branch_whole'],({ws,method,params,ok,fail,chatOf})=>{
   const whole=method==='session.branch_whole';
   if(whole&&'count' in params) return fail(4000,'invalid params for session.branch_whole: count: Extra inputs are not permitted'),true;
   const chat=chatOf(); if(!chat) return true;
   const key=typeof params.idempotency_key==='string'&&params.idempotency_key?params.idempotency_key:null;
   const answer=(child,count)=>ok({session_id:child.live,stored_session_id:child.stored,title:settings.sessionTitles.get(`${child.profile}:${child.stored}`)??'',
    parent:chat.stored,message_count:count,info:infoOf(child),...(whole?{messages_omitted:true}:{messages:history(child)})});
   const before=key?state.branches.get(key):undefined;
   if(before) return answer(before,history(before).length),true;
   const rows=(store(chat)?.messages??[]).filter(message=>['user','assistant'].includes(message.role)&&typeof message.content==='string'&&message.content.trim());
   if(!rows.length) return fail(4008,'nothing to branch — send a message first'),true;
   const count=Number.isInteger(params.count)&&params.count>0?Math.min(params.count,rows.length):rows.length;
   // A title another session of the profile holds is refused (hermes_state_titles.py: set_session_title raises on a
   // conflict, and _branch_live answers 5008); read in code, not run by the probe.
   const name=typeof params.name==='string'?params.name:'';
   if(name&&[...settings.sessionTitles].some(([held,taken])=>taken===name&&held.startsWith(`${chat.profile}:`))) return fail(5008,`branch failed: Title '${name}' is already in use by another session.`),true;
   const stored=`${chat.stored.split('_').slice(0,2).join('_')}_${hex(6)}`;
   settings.sessions.set(stored,{profile:chat.profile,messages:[],started_at:at(),source:'tui',model:chat.model,parent_session_id:chat.stored,
    // The Engine's own branch mark (#1694): model_config._branched_from, lifted to the session row as its list gives it.
    branched_from:chat.stored});
   state.made.add(stored);
   // Each carried row keeps its own message id from the original, under its new row number (the probe's line 11.3): a
   // row of this fake that has none is named by its row number there.
   for(const {id:_id,row_id:_row,...row} of rows.slice(0,count)) { const rowId=++state.rows; settings.sessions.get(stored).messages.push({...row,message_uid:row.message_uid??_id,id:rowId,row_id:rowId}); }
   const parentTitle=settings.sessionTitles.get(`${chat.profile}:${chat.stored}`)??'branch';
   settings.sessionTitles.set(`${chat.profile}:${stored}`,name||`${parentTitle} (branch)`);
   const child=liveChat(stored,chat.profile); child.socket=ws; child.titled=true;
   if(key) state.branches.set(key,child);
   answer(child,count);
   broadcast('sessions.changed',{reason:'created',session_id:stored});
   return true;
  }],
 ];
}
