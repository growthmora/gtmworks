import { uuid } from '../contract.mjs';
import { imageTypes } from '../files.mjs';
import { platforms } from '../public/platforms.mjs';
import { Refused } from '../refused.mjs';
import { reviewerOf } from './reviewer.mjs';

// The channels of a Plan card's Content section (#5840): what the team writes for each now, before a submission and after
// one, a row each, so two people on two channels never write over each other. A submission takes them as they are and
// keeps them as its version (content.mjs), and the database sets the section to what was submitted
// (migrations/0051_content_channels.sql), so the section is always the present content and a version is never changed by it.
// A channel holds its pictures and videos by their ids: a file of two versions is one attachment, and taking it out of a
// channel deletes nothing.
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {{name:string,platform?:string,text:string,attachments:string[]}} Channel a channel as a submission keeps it */
/** @typedef {Channel&{id:string}} SectionChannel */

const videoType='video/mp4';
/** The most a piece holds: its channels, each one's attachments, and the characters of a name and a text. */
const most=Object.freeze({channels:10,attachments:20,name:60,text:16384});

/** Words of a body, trimmed and on one line, 1 to `longest` characters, or refused as `reason`. @param {unknown} value @param {number} longest @param {string} reason */
export function lineOf(value,longest,reason) {
 const said=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
 if(!said||[...said].length>longest||said.includes('\0')) throw new Refused(400,reason);
 return said;
}
/** The platform a channel is said to be on, by its key, or none; one that is not on the list is refused with the list. @param {unknown} said @param {string} channel @returns {{platform?:string}} */
function platformOf(said,channel) {
 if(said===undefined||said===null||said==='') return {};
 const platform=typeof said==='string'?said.trim().toLowerCase():'';
 if(!Object.hasOwn(platforms,platform)) throw new Refused(400,'contentPlatformUnknown',{channel,platforms:Object.keys(platforms)});
 return {platform};
}
/** One channel as a body says it; what it may not be is refused with its name. Its text may be empty while it is written (`unfinished`), never once it is submitted. @param {any} one @param {{unfinished?:boolean}} [how] @returns {Channel} */
export function channelOf(one,{unfinished=false}={}) {
 const name=lineOf(one?.name,most.name,'contentChannelName'), text=unfinished?one.text??'':one.text;
 if(typeof text!=='string'||(!unfinished&&!text.trim())) throw new Refused(400,'contentNoText',{channel:name});
 if([...text].length>most.text||text.includes('\0')) throw new Refused(400,'contentTextTooLong',{channel:name});
 const attachments=one.attachments??[];
 if(!Array.isArray(attachments)||attachments.length>most.attachments) throw new Refused(400,'contentTooManyAttachments',{channel:name});
 const ids=attachments.map(id=>{ if(typeof id!=='string'||!uuid.test(id)) throw new Refused(400,'contentAttachmentMissing',{channel:name,attachment:String(id).slice(0,64)}); return id.toLowerCase(); });
 if(new Set(ids).size!==ids.length) throw new Refused(400,'contentAttachmentTwice',{channel:name});
 return {name,...platformOf(one.platform,name),text,attachments:ids};
}
/** Refuses channels that are too many for one piece, or two of one name. @param {{name:string}[]} channels */
export function channelsFit(channels) {
 if(channels.length>most.channels) throw new Refused(400,'contentTooManyChannels');
 if(new Set(channels.map(one=>one.name.toLowerCase())).size!==channels.length) throw new Refused(400,'contentChannelTwice');
}
/** The channels a submission names, as its body says them. @param {unknown} said @returns {Channel[]} */
export function channelsOf(said) {
 if(!Array.isArray(said)||!said.length) throw new Refused(400,'contentNoChannels');
 if(said.length>most.channels) throw new Refused(400,'contentTooManyChannels');
 const channels=said.map(one=>channelOf(one));
 channelsFit(channels);
 return channels;
}
/** Refuses a channel that names what is no picture and no MP4 video of the card. @param {Connection} db @param {string} card @param {Channel[]} channels */
export async function checkAttachments(db,card,channels) {
 const held=new Map((await db.query('select id,name,type,url from plan_board.attachments where card_id=$1',[card])).map(row=>[row.id,row]));
 for(const channel of channels) for(const id of channel.attachments) {
  const attachment=held.get(id), about={channel:channel.name,attachment:attachment?.name??id};
  if(!attachment) throw new Refused(400,'contentAttachmentMissing',about);
  if(attachment.url) throw new Refused(400,'contentAttachmentLink',about);
  if(!imageTypes.includes(attachment.type)&&attachment.type!==videoType) throw new Refused(400,'contentAttachmentKind',about);
 }
}

/** The channels of a card's Content section now, in their order. @param {Connection} db @param {string} card @returns {Promise<SectionChannel[]>} */
export const channelsNow=async(db,card)=>(await db.query('select id,name,platform,text,attachments from plan_board.content_channels where card_id=$1 order by position,id',[card]))
 .map(({platform,...row})=>({...row,...platform?{platform}:{}}));

const said=(/** @type {Channel} */ one)=>JSON.stringify([one.name,one.platform??null,one.text,one.attachments]);
/** Whether two lists of channels are the same, in their order. @param {Channel[]} one @param {Channel[]} other */
export const sameChannels=(one,other)=>one.length===other.length&&one.every((channel,at)=>said(channel)===said(other[at]));
/** A channel as a writer says they read it, to be held to what it says now; one not said whole is refused, so no change goes unseen. @param {any} one @returns {Channel} */
export function asRead(one) {
 if(typeof one?.name!=='string'||typeof one.text!=='string'||!Array.isArray(one.attachments)) throw new Refused(400,'contentChannelInvalid');
 return {name:one.name,text:one.text,attachments:one.attachments,...one.platform?{platform:one.platform}:{}};
}
/** A channel that one of two lists holds and the other does not say letter for letter, or none. @param {Channel[]} read @param {Channel[]} now @returns {Channel|undefined} */
export function changedSince(read,now) {
 const lacks=(/** @type {Channel[]} */ one,/** @type {Channel[]} */ other)=>one.find(channel=>!other.some(each=>said(each)===said(channel)));
 return lacks(read,now)??lacks(now,read);
}
/**
 * What a card's section holds that no submission has: its channels that neither its newest submission (`sent`) nor the one
 * being made (`given`) says, letter for letter. An empty one is no writing, and a file deleted from the card since is no
 * difference: the section let it go by itself.
 * @param {Connection} db @param {string} card @param {SectionChannel[]} now @param {Channel[]} sent @param {Channel[]} given
 */
export async function unsent(db,card,now,sent,given) {
 const held=new Set((await db.query('select id from plan_board.attachments where card_id=$1',[card])).map(row=>row.id));
 const known=new Set([...given,...sent.map(one=>({...one,attachments:one.attachments.filter(id=>held.has(id))}))].map(said));
 return now.filter(one=>(one.text.trim()||one.attachments.length)&&!known.has(said(one)));
}

/**
 * A card's Content section copied onto its copy (#5840), with the copy's own attachments: `attachments` says which each
 * became, and one that was not copied is left out. Only onto a board that has a reviewer: another shows nothing of content.
 * No version is copied: the copy was submitted to nobody. @param {Connection} db @param {string} from @param {string} to @param {string} board the copy's @param {Map<string,string>} attachments
 */
export async function copyChannels(db,from,to,board,attachments) {
 const channels=await channelsNow(db,from);
 if(!channels.length||!await reviewerOf(db,board)) return;
 for(const [at,one] of channels.entries()) await db.query(`insert into plan_board.content_channels(company_id,card_id,name,platform,text,attachments,position)
  select company_id,id,$2,$3,$4,$5,$6 from plan_board.cards where id=$1`,[to,one.name,one.platform??null,one.text,one.attachments.flatMap(id=>attachments.get(id)??[]),at+1]);
}
