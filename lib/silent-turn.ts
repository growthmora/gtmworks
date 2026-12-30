import type { SessionMessage } from './engine.mjs';
import { isSilence } from './silent-reply.mjs';

// A Turn the Agent ended with nothing to say (#4679, lib/silent-reply.mjs), as a private Conversation and a Team chat draw it from
// the session: no reply, and its person's message is `silent`, answered all the same. Work the Turn did besides the reaction (a
// Step, a file, a sub-agent) is still drawn under the Agent's name: only the marker goes.

/** gtmworks's tool that puts the Agent's reaction on a person's message (lib/engine/gtmworks-plugin/reactions.py). */
const reactTool='gtmworks_react';
// The Engine's bridge offers that tool on request, so finding it is part of reacting and no work of its own.
const noWork=new Set([reactTool,'tool_search','tool_describe']);
const textOf=(content:unknown)=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';

/** Whether a row that made no call is the Agent's sign that it has nothing to say. */
export const silentRow=(message?:SessionMessage)=>message?.role==='assistant'&&!message.display_kind&&isSilence(textOf(message.content));

/** Whether a Turn that ended so left something to draw besides its reaction. */
export const leftWork=(turn:{steps?:{list:{tool:string}[]}|null,files?:unknown[],subagents?:unknown[],changed?:unknown[]})=>
 !!turn.steps?.list.some(step=>!noWork.has(step.tool))||!!turn.files?.length||!!turn.subagents?.length||!!turn.changed?.length;
