import { uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { splitsCharacter } from '../public/quotes.mjs';

// The reviewer's comments on exact parts of a piece (#5839), saved with their answer in the same write (content.mjs
// answerContent): each names its channel, what it says, and what it is about — some of the channel's words with where they
// stand in it, a point on one of its pictures, or a second of one of its videos. Nothing of a comment is kept that the
// submission it answers does not hold. This file asks no database.
/** @typedef {import('./content.mjs').Channel} Channel */
/**
 * What a comment is about: `quote` the channel's words letter for letter and `start` where they start in its text (in
 * UTF-16 units, as a page counts); or `attachment` with `name`, and `x` and `y`, the point as shares of the picture's width and height from its
 * left and top, or `second` of the video.
 * @typedef {{channel:string,note:string,quote?:string,start?:number,attachment?:string,name?:string,x?:number,y?:number,second?:number}} Comment
 */
const most=Object.freeze({comments:50,note:4000});
const wrong=()=>new Refused(400,'contentCommentInvalid');
/** A share of a picture's side. @param {unknown} value @returns {value is number} */
const isShare=value=>typeof value==='number'&&value>=0&&value<=1;
const count=(/** @type {unknown} */ value)=>Number.isSafeInteger(value)&&Number(value)>=0;

/** The comments an answer was sent with, each with its own fields and nothing else, in the order they came. @param {unknown} given @returns {Comment[]} */
export function commentsGiven(given) {
 const listed=given??[];
 if(!Array.isArray(listed)) throw wrong();
 if(listed.length>most.comments) throw new Refused(400,'contentCommentsTooMany');
 return listed.map((one,at)=>{
  const {channel,note,quote,start,attachment,x,y,second}=one??{};
  if(typeof channel!=='string'||typeof note!=='string'||!note.trim()||note.includes('\0')||!note.isWellFormed()) throw wrong();
  if([...note].length>most.note) throw new Refused(400,'contentCommentTooLong',{number:at+1});
  if(quote!==undefined) { if(typeof quote!=='string'||!quote.trim()||!count(start)||attachment!==undefined) throw wrong(); return {channel,note,quote,start}; }
  if(typeof attachment!=='string'||!uuid.test(attachment)) throw wrong();
  if(second!==undefined) { if(!count(second)||x!==undefined||y!==undefined) throw wrong(); return {channel,note,attachment:attachment.toLowerCase(),second}; }
  if(!isShare(x)||!isShare(y)) throw wrong();
  return {channel,note,attachment:attachment.toLowerCase(),x:Math.round(x*1e4)/1e4,y:Math.round(y*1e4)/1e4};
 });
}
/**
 * The comments as they are kept, each found in the submission it answers: words that do not stand there, or a file the
 * channel does not hold, refuse the answer, with the comment's number.
 * @param {Comment[]} given @param {Channel[]} channels @param {Map<string,{name:string,type:string}>} files the submission's attachments
 * @returns {Comment[]}
 */
export function commentsPlaced(given,channels,files) {
 return given.map((one,at)=>{
  const gone=()=>new Refused(400,'contentCommentGone',{number:at+1}), channel=channels.find(there=>there.name===one.channel);
  if(!channel) throw gone();
  if(one.quote!==undefined) {
   const start=/** @type {number} */(one.start), end=start+one.quote.length;
   if(channel.text.slice(start,end)!==one.quote||splitsCharacter(channel.text,start)||splitsCharacter(channel.text,end)) throw gone();
   return one;
  }
  const file=channel.attachments.includes(/** @type {string} */(one.attachment))?files.get(/** @type {string} */(one.attachment)):undefined;
  if(!file||(one.second!==undefined)!==file.type.startsWith('video/')) throw gone();
  return {...one,name:file.name};
 });
}
/** Whether two answers' comments are the same, however the database orders their fields. @param {Comment[]} one @param {Comment[]} other */
export const sameComments=(one,other)=>{
 const say=(/** @type {Comment[]} */ list)=>JSON.stringify(list.map(({channel,note,quote,start,attachment,x,y,second})=>[channel,note,quote,start,attachment,x,y,second]));
 return say(one)===say(other);
};
/** Comments as they are read: each with its number, its place in the answer. @param {Comment[]|null} comments */
export const commentsRead=comments=>(comments??[]).map((one,at)=>({number:at+1,...one}));
/**
 * The comments of an earlier version beside a newer one: each with whether the words it quotes, or the file it is on, are
 * still there (`still`), in the channel of the same name, or in any where none has that name now.
 * @param {Comment[]|null} comments @param {Channel[]} channels the newer version's @param {Channel[]} [before] the earlier one's own, whose platform each comment's channel is read with
 */
export const commentsSince=(comments,channels,before=[])=>commentsRead(comments).map(one=>{
 const named=channels.filter(channel=>channel.name===one.channel), among=named.length?named:channels;
 const platform=before.find(channel=>channel.name===one.channel)?.platform;
 return {...one,...platform?{platform}:{},still:among.some(channel=>one.quote!==undefined?channel.text.includes(one.quote):channel.attachments.includes(/** @type {string} */(one.attachment)))};
});
