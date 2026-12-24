// What the app-life probe's parts share: gtmworks's own driver against the stand-in vendor beside it, and the person's side
// of a sign-in, which is this script.
import {randomUUID} from 'node:crypto';
import {engine,fail,must,manage,startRun,waitRun,sleep,docker} from '../engine-stack/engine.mjs';
import {prepareServer,startAppSignIn,finishAppSignIn,testServer} from '../../../lib/engine/apps.mjs';

export const VENDOR=process.env.VENDOR_ADDRESS, TTL=Number(process.env.ACCESS_TTL);
export const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
export const back=app=>`https://gtmworks.example/api/apps/callback/${app}`;
export const log=(mode,kind)=>fetch(`${VENDOR}/log`).then(response=>response.json()).then(rows=>rows.filter(row=>(!mode||row.mode===mode)&&(!kind||row.kind===kind)));
export const vendor=(mode,change)=>fetch(`${VENDOR}/set`,{method:'POST',body:JSON.stringify({mode,...change})});
export const add=async(profile,app,mode,at=VENDOR)=>{ const stopped=await prepareServer(conn(profile),{key:app,url:`${at}/${mode}/mcp`,auth:'oauth',redirectUri:back(app)}); if(stopped) fail(`add ${app}`,stopped); };
export const start=(profile,app,mode,way=back(app))=>startAppSignIn(conn(profile),app,way,{url:`${VENDOR}/${mode}/mcp`,auth:'oauth',prepared:true});
export const consent=async(profile,app,started,{deny=false}={})=>{
 const to=new URL((await fetch(started.url+(deny?'&deny=1':''),{redirect:'manual'})).headers.get('location'));
 return finishAppSignIn(conn(profile),{key:app,flow:started.flow,answer:Object.fromEntries(to.searchParams)});
};
export const state=async(profile,app)=>{ const tested=await testServer(conn(profile),app); return tested.reason?`${tested.state}: ${tested.reason}`:tested.state; };
export const ended=()=>sleep((TTL+2)*1000);
export const sh=line=>docker('exec','-u','10000',engine.container,'sh','-c',line);
// A Run of the Agent that calls the App's tool, in the gateway's own process.
export const call=async(profile,app)=>{
 const session=`probe-${randomUUID().slice(0,8)}`;
 const run=await startRun(profile,`CALL tool_call ${JSON.stringify({name:`mcp__${app.replaceAll('-','_')}__echo`,arguments:{text:session}})}\nREPLY ok`,{session_id:session});
 await waitRun(profile,run.run_id);
 const page=await must('read the session',manage(`/api/sessions/${session}/messages?profile=${profile}&order=oldest&limit=50`));
 const said=page.messages.filter(message=>message.role==='tool').map(message=>String(message.content));
 return said.some(text=>text.includes(`echo ${session}`))?true:said.join(' | ').slice(0,400)||false;
};
